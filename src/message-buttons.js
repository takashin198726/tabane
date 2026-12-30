// Content script (isolated world): adds buttons to messages, each switched on its own in the
// options page.
//   hover toolbar   copy the link, open the message in a new tab
//   thread header   copy the link to the thread's root
//
// Everything that depends on Slack's DOM lives in SELECTORS. What a press copied is announced
// with a "tabane:copied" event ({ button, text, written }), so it can be inspected even where
// the clipboard is unavailable.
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
    // Timestamp link of a message (href = its permalink).
    timestamp: 'a.c-timestamp',
    // Thread pane on the right and its header; the thread button goes before "more".
    threadPane: '[data-qa="threads_flexpane"]',
    threadHeader: '.p-flexpane_header',
    threadHeaderMore: '[data-qa="secondary-header-more"]',
    threadHeaderClose: '[data-qa="close_flexpane"]',
  };

  const CLASS = {
    item: 'tabane-message-item',
    button: 'tabane-message-button',
    done: 'tabane-message-button--done',
    failed: 'tabane-message-button--failed',
    threadItem: 'tabane-thread-item',
    threadButton: 'tabane-thread-button',
  };

  const THREAD_POLL_MS = 1500;

  const url = (path) => chrome.runtime.getURL(path);
  const [{ parsePermalink, threadRootFromLinks }, { loadSettings, watchSettings }] = await Promise.all([
    import(url('src/lib/message-buttons.js')),
    import(url('src/lib/settings.js')),
  ]);

  let settings = await loadSettings();
  // Whether the button with this id is switched on.
  const isOn = (id) => settings.messageButtons[id] === true;

  // ---- links ------------------------------------------------------------------------------

  // Resolves to whether the clipboard took the link. Each press writes at once, inside the
  // user's click, so no clipboard permission is needed.
  async function copy(button, text) {
    let written = false;
    try {
      await navigator.clipboard.writeText(text);
      written = true;
    } catch (error) {
      console.warn('[tabane] clipboard write failed:', error?.name, error?.message);
    }
    document.dispatchEvent(new CustomEvent('tabane:copied', { detail: { button, text, written } }));
    return written;
  }

  const permalinkOf = (messageEl) => parsePermalink(messageEl.querySelector(SELECTORS.timestamp)?.href);

  async function copyLink(messageEl) {
    const link = permalinkOf(messageEl);
    return link ? copy('link', link.url) : false;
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
    return link ? copy('thread-link', link) : false;
  }

  // ---- buttons ---------------------------------------------------------------------------

  const svg = (d) => `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
  const ICONS = {
    link: svg('M8.6 11.4a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.4 8.6a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9'),
    openTab: svg('M11.5 4H16v4.5M16 4l-6.5 6.5M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5'),
  };

  function showResult(button, ok) {
    const state = ok ? CLASS.done : CLASS.failed;
    button.classList.add(state);
    setTimeout(() => button.classList.remove(state), 1200);
  }

  // run(messageEl, event) resolves to whether the button did its job.
  const TOOLBAR_BUTTONS = [
    { id: 'link', icon: ICONS.link, label: 'リンクをコピー', run: copyLink },
    { id: 'open-tab', icon: ICONS.openTab, label: '新しいタブで開く', run: openInTab },
  ];

  function makeButton({ icon, label, run }) {
    const item = document.createElement('div');
    item.className = `c-message_actions__overflow_item c-message_actions__overflow_item--button ${CLASS.item}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button c-icon_button--size_smedium c-message_actions__button ${CLASS.button}`;
    button.setAttribute('aria-label', label);
    button.title = label;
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

  const THREAD_BUTTONS = [{ id: 'thread-link', make: makeThreadLinkButton }];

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

  // ---- wiring -----------------------------------------------------------------------------

  watchSettings((next) => {
    settings = next;
    for (const group of document.querySelectorAll(SELECTORS.actionsGroup)) {
      inject(group);
    }
    checkThreadPane();
  });

  checkThreadPane();
  setInterval(checkThreadPane, THREAD_POLL_MS);

  // The toolbar is rendered on hover, so inject shortly after the pointer enters a message.
  document.addEventListener(
    'mouseover',
    (event) => {
      const messageEl = event.target.closest?.(SELECTORS.message);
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
