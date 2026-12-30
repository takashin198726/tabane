// Content script (isolated world): a row of fixed emoji under a message's hover toolbar. Pressing
// one adds that reaction. tabane holds no Slack token (docs/decisions/0001-*), so the reaction is
// added the way a person would: the script presses the toolbar's own "add reaction" button, types
// the name in Slack's emoji picker and presses the cell it finds. If any step does not work the
// picker is closed, nothing is added, and the button turns red with the reason.
//
// Everything that depends on Slack's DOM lives in SELECTORS.
(async () => {
  if (window.top !== window) {
    return;
  }

  const SELECTORS = {
    message: '[data-qa="message_container"]',
    // The hover toolbar's positioned box: the row goes inside it, so it goes when the toolbar does.
    toolbarBox: '.c-message_actions__container',
    actionsGroup: '[data-qa="message-actions"]',
    addReaction: '[data-qa="add_reaction"]',
    picker: '[data-qa="emoji-picker"]',
    pickerInput: '[data-qa="emoji_picker_input"]',
    // A result cell of the picker; its image's alt reads "<name> emoji".
    pickerCell: '[data-qa="emoji_list_item"]',
  };
  const CLASS = {
    row: 'tabane-fixed-emoji',
    button: 'tabane-fixed-emoji-button',
    busy: 'tabane-fixed-emoji-button--busy',
    done: 'tabane-fixed-emoji-button--done',
    failed: 'tabane-fixed-emoji-button--failed',
    working: 'tabane-fixed-emoji-working',
  };

  // How long each step may take before the whole attempt is given up.
  const PICKER_MS = 2000;
  const RESULT_MS = 2500;
  const CLOSE_MS = 1000;
  const FEEDBACK_MS = 2500;
  const POLL_MS = 50;

  const url = (path) => chrome.runtime.getURL(path);
  const [{ parseFixedEmoji, emojiFace, isPickerCell }, { acquire }, { loadSettings, watchSettings }] = await Promise.all([
    import(url('src/lib/fixed-emoji.js')),
    import(url('src/lib/exclusive.js')),
    import(url('src/lib/settings.js')),
  ]);

  let settings = await loadSettings();
  const wanted = () => (settings.fixedEmoji.enabled ? parseFixedEmoji(settings.fixedEmoji.emoji).names : []);

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Polls until check() answers something other than null/false/undefined, or ms is up (then null).
  async function waitFor(check, ms) {
    for (let waited = 0; ; waited += POLL_MS) {
      const found = check();
      if (found) {
        return found;
      }
      if (waited >= ms) {
        return null;
      }
      await wait(POLL_MS);
    }
  }

  // ---- driving Slack's emoji picker -----------------------------------------------------------

  class StepFailed extends Error {}

  const setNativeValue = (input, value) => {
    // Slack's input is controlled by React, which only hears the native setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  async function closePicker(input) {
    const picker = document.querySelector(SELECTORS.picker);
    if (!picker) {
      return;
    }
    for (const target of [input, picker, document.body]) {
      target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      if (await waitFor(() => !document.querySelector(SELECTORS.picker), CLOSE_MS / 3)) {
        return;
      }
    }
  }

  // Adds the reaction `name` to the message whose toolbar box is `box`. Throws StepFailed with the
  // reason in Japanese (it is shown to the user); the picker is closed on every path.
  async function addReaction(box, name) {
    const open = box.querySelector(SELECTORS.addReaction);
    if (!open) {
      throw new StepFailed('Slack の「リアクションを追加」ボタンが見つかりません');
    }
    if (document.querySelector(SELECTORS.picker)) {
      throw new StepFailed('絵文字ピッカーが開いたままです。閉じてからやり直してください');
    }
    let input = null;
    try {
      open.click();
      const picker = await waitFor(() => document.querySelector(SELECTORS.picker), PICKER_MS);
      input = picker?.querySelector(SELECTORS.pickerInput) ?? (await waitFor(() => document.querySelector(`${SELECTORS.picker} ${SELECTORS.pickerInput}`), PICKER_MS));
      if (!picker || !input) {
        throw new StepFailed('絵文字ピッカーの検索欄が見つかりません');
      }
      setNativeValue(input, name);
      const cell = await waitFor(
        () => Array.from(document.querySelectorAll(`${SELECTORS.picker} ${SELECTORS.pickerCell}`)).find((el) => isPickerCell(el.querySelector('img')?.alt, name)),
        RESULT_MS,
      );
      if (!cell) {
        throw new StepFailed(`「:${name}:」が絵文字ピッカーで見つかりません`);
      }
      cell.click();
      // A pressed cell closes the picker by itself. One that stays open means the press did nothing.
      if (!(await waitFor(() => !document.querySelector(SELECTORS.picker), CLOSE_MS))) {
        throw new StepFailed('絵文字を選んでもピッカーが閉じませんでした。リアクションは付いていない可能性があります');
      }
    } catch (error) {
      await closePicker(input);
      throw error;
    }
  }

  // ---- the row -----------------------------------------------------------------------------

  // One attempt at a time, for the whole page: the picker is shared, so a second press while one
  // is under way would drive the same picker twice.
  let busy = false;

  const feedbackTimers = new WeakMap();

  function clearResult(button) {
    clearTimeout(feedbackTimers.get(button));
    button.classList.remove(CLASS.done, CLASS.failed);
    button.title = button.dataset.label;
    button.setAttribute('aria-label', button.dataset.label);
  }

  function showResult(button, ok, reason = '') {
    clearResult(button);
    button.classList.remove(CLASS.busy);
    button.classList.add(ok ? CLASS.done : CLASS.failed);
    button.title = ok ? button.dataset.label : `${button.dataset.label}: ${reason}`;
    button.setAttribute('aria-label', button.title);
    feedbackTimers.set(button, setTimeout(() => clearResult(button), FEEDBACK_MS));
  }

  async function onPress(event, box, name, button) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.isTrusted || busy) {
      return;
    }
    // Another feature (the bookmark buttons) may be driving a Slack popover: opening the picker
    // now would close its menu under it. Turn this press away, as a failed step is: nothing is
    // pressed and the button says why.
    const release = acquire(document.documentElement, 'fixed-emoji');
    if (!release) {
      showResult(button, false, 'ブックマークの操作が終わるまでお待ちください');
      return;
    }
    busy = true;
    clearResult(button);
    button.classList.add(CLASS.busy);
    document.documentElement.classList.add(CLASS.working);
    try {
      await addReaction(box, name);
      showResult(button, true);
    } catch (error) {
      const reason = error instanceof StepFailed ? error.message : '予期しないエラー';
      console.warn(`[tabane] could not add :${name}:`, error);
      showResult(button, false, reason);
    } finally {
      document.documentElement.classList.remove(CLASS.working);
      busy = false;
      release();
    }
  }

  function makeRow(box, names) {
    const row = document.createElement('div');
    row.className = CLASS.row;
    row.dataset.names = names.join(' ');
    const group = document.createElement('div');
    group.className = 'c-message_actions__group c-message-actions--hover-actions';
    for (const name of names) {
      const item = document.createElement('div');
      item.className = 'c-message_actions__overflow_item';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `c-button-unstyled c-message_actions__button c-message_actions__emoji_button ${CLASS.button}`;
      button.dataset.label = `:${name}: でリアクション`;
      button.dataset.tabaneFixedEmoji = name;
      button.title = button.dataset.label;
      button.setAttribute('aria-label', button.dataset.label);
      const face = emojiFace(name);
      if (face.glyph) {
        // A span, so the CSS can size and centre the glyph itself: at small sizes Apple Color
        // Emoji is drawn up to 25% larger than its font-size.
        const glyph = document.createElement('span');
        glyph.className = `${CLASS.button}-glyph`;
        glyph.textContent = face.glyph;
        button.replaceChildren(glyph);
      } else {
        button.textContent = face.text;
        button.classList.add(`${CLASS.button}--text`);
      }
      button.addEventListener('click', (event) => onPress(event, box, name, button));
      item.append(button);
      group.append(item);
    }
    row.append(group);
    return row;
  }

  // Copies the toolbar's position, width and edge colours onto its box, for the row to use (see the
  // CSS). The colours are read once, before the row exists: with a row present the toolbar's own
  // box-shadow is the one the CSS here sets, which has no soft shadow to read.
  function matchLook(box, bar, readColours) {
    box.style.setProperty('--tabane-bar-left', `${bar.offsetLeft}px`);
    box.style.setProperty('--tabane-bar-width', `${bar.offsetWidth}px`);
    if (readColours) {
      const [ring, soft] = getComputedStyle(bar).boxShadow.match(/rgba?\([^)]*\)/g) ?? [];
      if (ring) box.style.setProperty('--tabane-ring', ring);
      if (soft) box.style.setProperty('--tabane-soft', soft);
    }
  }

  const barResize = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const box = target.parentElement;
      if (box && box.querySelector(`:scope > .${CLASS.row}`)) matchLook(box, target, false);
    }
  });

  // Makes the box hold the row the settings call for: none, or one with the names in order.
  function sync(box) {
    const names = wanted();
    const row = box.querySelector(`:scope > .${CLASS.row}`);
    if (names.length === 0) {
      row?.remove();
    } else if (!row || row.dataset.names !== names.join(' ')) {
      row?.remove();
      const bar = box.querySelector(`:scope > ${SELECTORS.actionsGroup}`);
      const next = makeRow(box, names);
      if (bar) {
        matchLook(box, bar, !box.style.getPropertyValue('--tabane-ring') && !row);
        barResize.observe(bar);
        // The CSS opens the toolbar's bottom edge only once the colours are known.
        if (box.style.getPropertyValue('--tabane-ring')) next.dataset.look = '1';
      }
      box.append(next);
    }
  }

  const syncAll = () => document.querySelectorAll(SELECTORS.toolbarBox).forEach(sync);

  watchSettings((next) => {
    settings = next;
    syncAll();
  });

  // Slack renders the toolbar on hover, and again when the message changes under the pointer.
  new MutationObserver((records) => {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && !node.classList.contains(CLASS.row)) {
          (node.matches(SELECTORS.toolbarBox) ? [node] : Array.from(node.querySelectorAll(SELECTORS.toolbarBox))).forEach(sync);
        }
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener(
    'mouseover',
    (event) => {
      const messageEl = event.target.closest?.(SELECTORS.message);
      if (messageEl) {
        setTimeout(() => messageEl.querySelectorAll(SELECTORS.toolbarBox).forEach(sync), 100);
      }
    },
    true,
  );

  syncAll();
})();
