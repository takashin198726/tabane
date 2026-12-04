// Content script (isolated world): adds buttons to messages, each switched on its own in the
// options page.
//   hover toolbar   copy as Markdown (Shift+click adds a source line: sender, time, channel,
//                   permalink, and quotes the body), copy the link, copy the link as a
//                   Markdown link, open the message in a new tab
//   thread header   copy the whole thread as Markdown, copy the link to the thread's root
//   code block      copy the code
//
// Markdown copies put two flavours on the clipboard: text/plain holds Markdown (for editors
// and GitHub), text/html holds simple HTML (so pasting back into Slack keeps the formatting).
//
// Everything that depends on Slack's DOM lives in SELECTORS.
(async () => {
  if (window.top !== window) {
    return;
  }

  const SELECTORS = {
    // One message in the pane or a thread.
    message: '[data-qa="message_container"]',
    // The hover toolbar inside a message; appears when the message is hovered.
    actionsGroup: '[data-qa="message-actions"]',
    // One button wrapper in that toolbar; our button gets the same wrapper.
    overflowItem: '.c-message_actions__overflow_item',
    // "More actions" button; our button is inserted before its wrapper.
    moreActions: '[data-qa="more_message_actions"]',
    // Rendered rich text of the message (one or more per message).
    richText: '.p-rich_text_block',
    // Sender name and timestamp link (href = permalink, data-ts = unix seconds).
    sender: '[data-qa="message_sender_name"]',
    timestamp: 'a.c-timestamp',
    // Channel name in the pane header.
    channelName: '[data-qa="channel_name"]',
    // Attachments below the body: forwarded messages carry the original text here.
    attachment: '.c-message_attachment',
    forwardedCard: '[data-qa="forwarded_message_card"]',
    cardByline: '[class^="byline"]', // author + date link
    cardContext: '[class^="context"]', // e.g. "all_自己紹介 内のスレッド"
    // Thread pane on the right and its header; the thread button goes before "more".
    threadPane: '[data-qa="threads_flexpane"]',
    threadHeader: '.p-flexpane_header',
    threadHeaderMore: '[data-qa="secondary-header-more"]',
    threadHeaderClose: '[data-qa="close_flexpane"]',
    // Scroll container of a virtual list (the thread's, the message pane's).
    threadScroller: '.c-scrollbar__hider',
    // A code block in a message body.
    codeBlock: '[data-qa="message_container"] .p-rich_text_block pre',
    // Unix timestamp attribute on a message container (also on a.c-timestamp as data-ts).
    messageTsAttr: 'data-msg-ts',
  };

  const CLASS = {
    item: 'tabane-copy-item',
    button: 'tabane-copy-button',
    done: 'tabane-copy-button--done',
    failed: 'tabane-copy-button--failed',
    threadItem: 'tabane-copy-thread-item',
    threadButton: 'tabane-copy-thread-button',
    busy: 'tabane-copy-thread-button--busy',
    ready: 'tabane-copy-thread-button--ready',
    hint: 'tabane-copy-hint',
    codeButton: 'tabane-code-button',
    fallback: 'tabane-copy-fallback',
  };

  const THREAD_POLL_MS = 1500;
  // Slack's virtual list re-renders after a scroll event; this is how long that takes.
  const SCROLL_SETTLE_MS = 600;
  const MAX_SCROLL_STEPS = 300;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const url = (path) => chrome.runtime.getURL(path);
  const [
    { treeToMarkdown, treeToHtml, formatSourceHeader, formatMessageLink, codeBlockText, sourceLineNode },
    { parsePermalink, threadRootFromLinks },
    { loadSettings, watchSettings },
  ] = await Promise.all([import(url('src/lib/markdown.js')), import(url('src/lib/message-buttons.js')), import(url('src/lib/settings.js'))]);

  let settings = await loadSettings();
  // Whether the button with this id is switched on. The two Markdown buttons share a setting.
  const isOn = (id) => (id === 'markdown' || id === 'thread-markdown' ? settings.copyMarkdown.enabled : settings.messageButtons[id] === true);

  // ---- DOM -> plain tree (see src/lib/markdown.js) ----------------------------------------

  function toTree(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return { type: 'text', text: node.nodeValue };
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }
    const attrs = {};
    for (const { name, value } of node.attributes) {
      if (name === 'href' || name === 'alt' || name.startsWith('data-stringify')) {
        attrs[name] = value;
      }
    }
    if (attrs.href !== undefined) {
      attrs.href = node.href; // absolute
    }
    return {
      type: 'el',
      tag: node.tagName.toLowerCase(),
      attrs,
      classes: Array.from(node.classList),
      children: Array.from(node.childNodes, toTree).filter(Boolean),
    };
  }

  function formatTime(unixSeconds) {
    const date = new Date(Number.parseFloat(unixSeconds) * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  // Continuation messages (same sender within a few minutes) carry no sender element.
  function findSender(messageEl) {
    let el = messageEl;
    while (el) {
      const sender = el.querySelector?.(SELECTORS.sender);
      if (sender) {
        return sender.textContent.trim();
      }
      el = el.previousElementSibling ?? el.parentElement?.previousElementSibling ?? null;
      if (el && !el.querySelector?.(SELECTORS.message) && !el.matches?.(SELECTORS.message)) {
        el = el.querySelector?.(SELECTORS.message) ?? el;
      }
    }
    return '';
  }

  const element = (tag, attrs, children, classes = []) => ({ type: 'el', tag, attrs, classes, children });
  const richTextIn = (el) => Array.from(el.querySelectorAll(SELECTORS.richText));

  // True when the blocks contain no text outside links (a forwarded message's own body is
  // just a link to the original, which the attachment quote already carries).
  function isLinkOnly(blocks) {
    for (const block of blocks) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (walker.currentNode.nodeValue.trim() !== '' && !walker.currentNode.parentElement.closest('a')) {
          return false;
        }
      }
    }
    return true;
  }

  // An attachment becomes a quote: attribution line (author · date link · context) when it
  // is a forwarded message, then the attached rich text.
  function attachmentToQuote(attachmentEl) {
    const blocks = richTextIn(attachmentEl);
    const card = attachmentEl.querySelector(SELECTORS.forwardedCard);
    if (blocks.length === 0 && !card) {
      return null;
    }
    const children = [];
    if (card) {
      const dateLink = card.querySelector('a[href]');
      const date = dateLink?.textContent.trim() ?? '';
      const byline = card.querySelector(SELECTORS.cardByline)?.textContent.trim() ?? '';
      const author = date && byline.endsWith(date) ? byline.slice(0, -date.length).trim() : byline;
      const context = card.querySelector(SELECTORS.cardContext)?.textContent.trim() ?? '';
      if (author || date || context) {
        children.push(sourceLineNode({ sender: author, timestamp: date, channel: context, permalink: dateLink?.href ?? '' }));
      }
    }
    children.push(...blocks.flatMap((block) => toTree(block).children));
    return element('blockquote', { 'data-stringify-type': 'quote' }, children, ['tabane-attachment']);
  }

  function sourceOf(messageEl) {
    const timestamp = messageEl.querySelector(SELECTORS.timestamp);
    return {
      sender: findSender(messageEl),
      timestamp: timestamp?.dataset.ts ? formatTime(timestamp.dataset.ts) : '',
      permalink: timestamp?.href ?? '',
      channel: document.querySelector(SELECTORS.channelName)?.textContent.trim() ?? '',
    };
  }

  function collect(messageEl) {
    const bodyBlocks = richTextIn(messageEl).filter((block) => !block.closest(SELECTORS.attachment));
    const quotes = Array.from(messageEl.querySelectorAll(SELECTORS.attachment), attachmentToQuote).filter(Boolean);
    const bodyChildren = quotes.length > 0 && isLinkOnly(bodyBlocks) ? [] : bodyBlocks.flatMap((block) => toTree(block).children);
    const root = { type: 'el', tag: 'div', attrs: {}, classes: [], children: [...bodyChildren, ...quotes] };
    return { root, meta: sourceOf(messageEl) };
  }

  // ---- clipboard --------------------------------------------------------------------------

  // Writes through a synthetic copy event. Unlike navigator.clipboard this does not need a
  // recent user gesture: the extension's clipboardWrite permission covers it, which matters
  // for the thread copy, whose scrolling can outlive the click's activation window.
  function writeViaCopyEvent(text, html) {
    let handled = false;
    const onCopy = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.clipboardData.setData('text/plain', text);
      if (html !== undefined) {
        event.clipboardData.setData('text/html', html);
      }
      handled = true;
    };
    window.addEventListener('copy', onCopy, { capture: true });
    try {
      return document.execCommand('copy') && handled;
    } catch {
      return false;
    } finally {
      window.removeEventListener('copy', onCopy, { capture: true });
    }
  }

  // Returns true when the clipboard accepted the content. Without html, text is the only
  // flavour written.
  async function writeClipboard(text, html) {
    try {
      const flavours = { 'text/plain': new Blob([text], { type: 'text/plain' }) };
      if (html !== undefined) {
        flavours['text/html'] = new Blob([html], { type: 'text/html' });
      }
      await navigator.clipboard.write([new ClipboardItem(flavours)]);
      return true;
    } catch {
      // Refused (no recent gesture, or rich writes unsupported): try the other routes.
    }
    if (writeViaCopyEvent(text, html)) {
      return true;
    }
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      console.warn('[tabane] clipboard write failed:', error?.name, error?.message);
      return false;
    }
  }

  // Resolves to true on success. Always dispatches "tabane:copied" with what the button
  // (detail.button) produced, so it can be inspected even where the clipboard is unavailable.
  // detail.markdown is the text/plain flavour whatever the button, detail.html the text/html
  // one when there is one.
  async function copyAndReport(button, text, html, extra = {}) {
    const written = await writeClipboard(text, html);
    document.dispatchEvent(new CustomEvent('tabane:copied', { detail: { button, markdown: text, html, written, ...extra } }));
    return written;
  }

  function copyMessage(messageEl, withSource) {
    const { root, meta } = collect(messageEl);
    const header = withSource ? formatSourceHeader(meta) : undefined;
    return copyAndReport('markdown', treeToMarkdown(root, { header }), treeToHtml(root, { header }));
  }

  // ---- links ------------------------------------------------------------------------------

  const permalinkOf = (messageEl) => parsePermalink(messageEl.querySelector(SELECTORS.timestamp)?.href);

  async function copyLink(messageEl) {
    const link = permalinkOf(messageEl);
    return link ? copyAndReport('link', link.url) : false;
  }

  async function copyMarkdownLink(messageEl) {
    const link = permalinkOf(messageEl);
    if (!link) {
      return false;
    }
    const { markdown, html } = formatMessageLink({ ...sourceOf(messageEl), permalink: link.url });
    return copyAndReport('markdown-link', markdown, html);
  }

  // Opens only a message permalink on Slack, and only for a click the user made: the href is
  // read from the page, so anything else stays unopened.
  function openInTab(messageEl, event) {
    const link = permalinkOf(messageEl);
    if (!event.isTrusted || !link?.onSlack || link.channel === null) {
      return false;
    }
    window.open(link.url, '_blank', 'noopener');
    return true;
  }

  function copyThreadLink(pane) {
    const link = threadRootFromLinks(Array.from(pane.querySelectorAll(`${SELECTORS.message} ${SELECTORS.timestamp}`), (a) => a.href));
    return link ? copyAndReport('thread-link', link) : false;
  }

  // ---- thread copy ------------------------------------------------------------------------

  // The thread pane is a virtual list: only the messages near the viewport exist in the DOM.
  // Walk the scroller from top to bottom, collecting each message once by timestamp, then
  // put the scroll position back. Slack only re-renders on an explicit scroll event.
  async function collectThread(pane) {
    const seen = new Map();
    const gather = () => {
      for (const messageEl of pane.querySelectorAll(SELECTORS.message)) {
        const ts =
          messageEl.getAttribute(SELECTORS.messageTsAttr) ??
          messageEl.querySelector(SELECTORS.timestamp)?.dataset.ts ??
          `unknown-${seen.size}`;
        if (!seen.has(ts)) {
          seen.set(ts, collect(messageEl));
        }
      }
    };

    gather();
    const scroller = pane.querySelector(SELECTORS.threadScroller);
    if (scroller) {
      const original = scroller.scrollTop;
      const scrollTo = async (top) => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await wait(SCROLL_SETTLE_MS);
        gather();
      };
      await scrollTo(0);
      for (let i = 0; i < MAX_SCROLL_STEPS; i += 1) {
        const before = scroller.scrollTop;
        await scrollTo(before + scroller.clientHeight * 0.9);
        if (scroller.scrollTop === before) {
          break;
        }
      }
      await scrollTo(original);
    }

    const entries = Array.from(seen.entries()).sort(([a], [b]) => Number.parseFloat(a) - Number.parseFloat(b));
    const children = entries.flatMap(([, { root, meta }], i) => [
      // The channel is the same for every reply; name it once, on the root message.
      sourceLineNode(i === 0 ? meta : { ...meta, channel: '' }),
      ...root.children,
    ]);
    return { type: 'el', tag: 'div', attrs: {}, classes: [], children, count: entries.length };
  }

  // Shown when the clipboard refuses the write (the user gesture has expired after a long
  // scroll): the Markdown in a textarea, already selected, for a manual Cmd/Ctrl+C.
  function showFallback(markdown) {
    document.querySelector(`.${CLASS.fallback}`)?.remove();
    const overlay = document.createElement('div');
    overlay.className = CLASS.fallback;
    const box = document.createElement('div');
    const note = document.createElement('p');
    note.textContent = 'クリップボードに書き込めなかったので、内容を選択した状態で表示しています。Cmd/Ctrl+C でコピーしてください。';
    const textarea = document.createElement('textarea');
    textarea.value = markdown;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '閉じる';
    close.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        overlay.remove();
      }
    });
    box.append(note, textarea, close);
    overlay.append(box);
    document.body.append(overlay);
    textarea.focus();
    textarea.select();
  }

  // Gathers the thread and tries to write it. When the write is refused (the click is too
  // old by then), the content is kept and the button asks for a second click, which is a
  // fresh gesture. Returns { written, markdown, html }.
  async function copyThread(pane) {
    const root = await collectThread(pane);
    const markdown = treeToMarkdown(root);
    const html = treeToHtml(root);
    const written = await copyAndReport('thread-markdown', markdown, html, { thread: true, count: root.count });
    return { written, markdown, html };
  }

  // ---- buttons ---------------------------------------------------------------------------

  const svg = (body) => `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">${body}</svg>`;
  const stroke = (d) => `<path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
  const ICONS = {
    markdown: svg(
      '<rect x="2.25" y="4.25" width="15.5" height="11.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
        '<path fill="currentColor" d="M4.5 13V7h1.6l1.9 2.4L9.9 7h1.6v6H9.9V9.7L8 12.1 6.1 9.7V13z"/>' +
        '<path fill="currentColor" d="M13.4 7h1.6v3.3h1.4L14.2 13l-2.2-2.7h1.4z"/>',
    ),
    link: svg(stroke('M8.6 11.4a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.4 8.6a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9')),
    markdownLink: svg(stroke('M6.5 4H3.5v12h3M13.5 4h3v12h-3M7.5 10h5')),
    openTab: svg(stroke('M11.5 4H16v4.5M16 4l-6.5 6.5M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5')),
    copy: svg(stroke('M8.5 7h6A1.5 1.5 0 0 1 16 8.5v6a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 7 14.5v-6A1.5 1.5 0 0 1 8.5 7zM4 12.5v-7A1.5 1.5 0 0 1 5.5 4h7')),
  };

  function showResult(button, ok) {
    const state = ok ? CLASS.done : CLASS.failed;
    button.classList.add(state);
    setTimeout(() => button.classList.remove(state), 1200);
  }

  // run(messageEl, event) resolves to whether the button did its job.
  const TOOLBAR_BUTTONS = [
    {
      id: 'markdown',
      icon: ICONS.markdown,
      label: 'Markdown でコピー（Shift: 引用元付き）',
      title: 'Markdown でコピー（Shift+クリックで引用元付き）',
      run: (messageEl, event) => copyMessage(messageEl, event.shiftKey),
    },
    { id: 'link', icon: ICONS.link, label: 'リンクをコピー', run: copyLink },
    { id: 'markdown-link', icon: ICONS.markdownLink, label: 'Markdown リンクでコピー', run: copyMarkdownLink },
    { id: 'open-tab', icon: ICONS.openTab, label: '新しいタブで開く', run: openInTab },
  ];

  function makeButton({ icon, label, title = label, run }) {
    const item = document.createElement('div');
    item.className = `c-message_actions__overflow_item c-message_actions__overflow_item--button ${CLASS.item}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button c-icon_button--size_smedium c-message_actions__button ${CLASS.button}`;
    button.setAttribute('aria-label', label);
    button.title = title;
    button.innerHTML = icon;
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const messageEl = button.closest(SELECTORS.message);
      if (messageEl) {
        showResult(button, await run(messageEl, event));
      }
    });
    item.append(button);
    return item;
  }

  // Keeps one item (marked data-tabane-button) per switched-on spec inside container, in the
  // order of specs, and removes the items of specs that are switched off. place(item, next)
  // puts a new item in, next being the following item already there, if any; without place
  // nothing is added.
  function syncButtons(container, specs, itemClass, make, place) {
    const find = ({ id }) => container.querySelector(`.${itemClass}[data-tabane-button="${id}"]`);
    specs.forEach((spec, i) => {
      const existing = find(spec);
      if (!isOn(spec.id)) {
        existing?.remove();
        return;
      }
      if (existing || !place) {
        return;
      }
      const item = make(spec);
      item.dataset.tabaneButton = spec.id;
      place(item, specs.slice(i + 1).map(find).find(Boolean) ?? null);
    });
  }

  function inject(group) {
    const more = group.querySelector(SELECTORS.moreActions)?.closest(SELECTORS.overflowItem) ?? null;
    syncButtons(group, TOOLBAR_BUTTONS, CLASS.item, makeButton, (item, next) => group.insertBefore(item, next ?? more));
  }

  function makeThreadButton() {
    const wrapper = document.createElement('span');
    wrapper.className = CLASS.threadItem;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button ${CLASS.threadButton}`;
    button.setAttribute('aria-label', 'スレッド全体を Markdown でコピー');
    button.title = 'スレッド全体を Markdown でコピー（自動でスクロールして全件を集めます）';
    button.innerHTML = ICONS.markdown;
    let pending = null; // content gathered but not yet written; waits for a second click

    const flash = (state) => {
      button.classList.add(state);
      setTimeout(() => button.classList.remove(state), 1200);
    };
    const setHint = (text) => {
      wrapper.querySelector(`.${CLASS.hint}`)?.remove();
      if (text) {
        const hint = document.createElement('span');
        hint.className = CLASS.hint;
        hint.textContent = text;
        wrapper.append(hint);
      }
    };

    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (button.classList.contains(CLASS.busy)) {
        return;
      }

      // Second click: write what was gathered, inside this fresh gesture.
      if (pending) {
        const { markdown, html } = pending;
        pending = null;
        button.classList.remove(CLASS.ready);
        setHint('');
        const written = await writeClipboard(markdown, html);
        flash(written ? CLASS.done : CLASS.failed);
        if (!written) {
          showFallback(markdown);
        }
        return;
      }

      const pane = button.closest(SELECTORS.threadPane);
      if (!pane) {
        return;
      }
      button.classList.add(CLASS.busy);
      let result = null;
      try {
        result = await copyThread(pane);
      } finally {
        button.classList.remove(CLASS.busy);
      }
      if (!result) {
        flash(CLASS.failed);
        return;
      }
      if (result.written) {
        flash(CLASS.done);
        return;
      }
      pending = { markdown: result.markdown, html: result.html };
      button.classList.add(CLASS.ready);
      setHint('もう一度クリックでコピー');
    });
    wrapper.append(button);
    return wrapper;
  }

  function makeThreadLinkButton() {
    const wrapper = document.createElement('span');
    wrapper.className = CLASS.threadItem;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button ${CLASS.threadButton}`;
    button.setAttribute('aria-label', 'スレッドのリンクをコピー');
    button.title = 'スレッドのリンクをコピー（スレッドの最初のメッセージへのリンク）';
    button.innerHTML = ICONS.link;
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const pane = button.closest(SELECTORS.threadPane);
      if (pane) {
        showResult(button, await copyThreadLink(pane));
      }
    });
    wrapper.append(button);
    return wrapper;
  }

  const THREAD_BUTTONS = [
    { id: 'thread-markdown', make: makeThreadButton },
    { id: 'thread-link', make: makeThreadLinkButton },
  ];

  // The thread pane is created when a thread opens; poll for it like the sidebar list.
  function checkThreadPane() {
    const pane = document.querySelector(SELECTORS.threadPane);
    if (!pane) {
      return;
    }
    const header = pane.querySelector(SELECTORS.threadHeader);
    const anchorButton = header?.querySelector(SELECTORS.threadHeaderMore) ?? header?.querySelector(SELECTORS.threadHeaderClose);
    const anchor = anchorButton?.parentElement?.tagName === 'SPAN' ? anchorButton.parentElement : anchorButton;
    // Without the button ours go next to, none is added; those switched off still go.
    syncButtons(pane, THREAD_BUTTONS, CLASS.threadItem, (spec) => spec.make(), anchor && ((item, next) => (next ?? anchor).before(item)));
  }

  // ---- code block button ------------------------------------------------------------------

  // One button for the whole page, laid over the top-right corner of the code block under the
  // pointer. It lives in <body>, not in the message: Slack's markup stays as Slack rendered it.
  let codeBlock = null;
  const codeButton = document.createElement('button');
  codeButton.type = 'button';
  codeButton.className = `c-button-unstyled ${CLASS.codeButton}`;
  codeButton.setAttribute('aria-label', 'コードをコピー');
  codeButton.title = 'コードをコピー';
  codeButton.innerHTML = ICONS.copy;
  codeButton.hidden = true;
  codeButton.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (codeBlock?.isConnected) {
      showResult(codeButton, await copyAndReport('code', codeBlockText(toTree(codeBlock))));
    }
  });

  function showCodeButton(pre) {
    codeBlock = pre;
    if (!codeButton.isConnected) {
      document.body.append(codeButton);
    }
    const box = pre.getBoundingClientRect();
    // A block taller than the list starts above it; keep the button inside the list.
    const top = Math.max(box.top, pre.closest(SELECTORS.threadScroller)?.getBoundingClientRect().top ?? 0);
    codeButton.style.top = `${top + 4}px`;
    codeButton.style.left = `${box.right - 32}px`;
    codeButton.hidden = false;
  }

  function hideCodeButton() {
    codeBlock = null;
    codeButton.hidden = true;
  }

  // The button is placed in viewport coordinates, which a scroll or a resize invalidates.
  document.addEventListener('scroll', hideCodeButton, true);
  window.addEventListener('resize', hideCodeButton);

  // ---- wiring -----------------------------------------------------------------------------

  watchSettings((next) => {
    settings = next;
    for (const group of document.querySelectorAll(SELECTORS.actionsGroup)) {
      inject(group);
    }
    checkThreadPane();
    if (!isOn('code')) {
      hideCodeButton();
    }
  });

  checkThreadPane();
  setInterval(checkThreadPane, THREAD_POLL_MS);

  // The toolbar is rendered on hover, so inject shortly after the pointer enters a message.
  // The same listener follows the pointer onto and off code blocks.
  document.addEventListener(
    'mouseover',
    (event) => {
      if (!event.target.closest) {
        return;
      }
      const pre = isOn('code') ? event.target.closest(SELECTORS.codeBlock) : null;
      if (pre) {
        showCodeButton(pre);
      } else if (event.target !== codeButton && !codeButton.contains(event.target)) {
        hideCodeButton();
      }
      const messageEl = event.target.closest(SELECTORS.message);
      if (!messageEl) {
        return;
      }
      const attempt = () => {
        const group = messageEl.querySelector(SELECTORS.actionsGroup);
        if (group) {
          inject(group);
        }
      };
      requestAnimationFrame(attempt);
      setTimeout(attempt, 150);
    },
    true,
  );
})();
