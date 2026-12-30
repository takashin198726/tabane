// Content script (isolated world): a hover-toolbar button that opens Slack's "Add a reminder"
// submenu. It opens "More actions" and points at its "Add a reminder" item, which opens Slack's own
// list of times (in 30 minutes, in 1 hour, ..., custom); the menu is then left open, in Slack's own
// place, for the user to choose a time in or to close (Escape, a click outside). tabane picks no
// time, sets no reminder and keeps no list of times of its own.
// Switched on in the options page (messageButtons.reminder); off by default. Why, and how this
// breaks: docs/decisions/0009-*.
//
// Everything that depends on Slack's DOM lives in SELECTORS. Outcomes are announced with a
// "tabane:reminder" event ({ outcome }) as well as shown, so they can be inspected.
(async () => {
  if (window.top !== window) {
    return;
  }

  const SELECTORS = {
    message: '[data-qa="message_container"]',
    actionsGroup: '[data-qa="message-actions"]',
    overflowItem: '.c-message_actions__overflow_item',
    moreActions: '[data-qa="more_message_actions"]',
    menu: '[data-qa="menu_items"]',
    // The item with the submenu. Found by data-qa, not by its wording (the UI language differs).
    remindItem: '[data-qa="remind_me"]',
  };
  const CLASS = { item: 'tabane-reminder-item', button: 'tabane-reminder-button', failed: 'tabane-reminder-button--failed', toast: 'tabane-reminder-toast' };
  const MENU_TIMEOUT_MS = 1500;
  const SUBMENU_TIMEOUT_MS = 1500;
  const TOAST_MS = 4000;

  const url = (path) => chrome.runtime.getURL(path);
  const [{ REMINDER_MESSAGES }, { waitFor }, { acquire }, { loadSettings, watchSettings }] = await Promise.all([
    import(url('src/lib/reminder.js')),
    import(url('src/lib/bookmarks.js')),
    import(url('src/lib/exclusive.js')),
    import(url('src/lib/settings.js')),
  ]);

  let settings = await loadSettings();
  const isOn = () => settings.messageButtons.reminder === true;
  // One popover at a time with the other buttons (src/lib/exclusive.js), but only while this one
  // is opening the menu: once the list of times is up the claim is let go, so the other buttons
  // are not stuck for as long as the user takes to choose. They press their own controls, which
  // is what Slack does with its one menu anyway.
  let running = false;

  const openMenus = () => Array.from(document.querySelectorAll(SELECTORS.menu));
  const escapeKey = () => new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true });

  async function closeMenus() {
    // The innermost first: a submenu closes with the menu it belongs to, but not the other way round.
    for (const menu of openMenus().reverse()) {
      menu.dispatchEvent(escapeKey());
    }
    await waitFor(() => openMenus().length === 0, { timeoutMs: 500 });
  }

  // The events a pointer coming onto the item raises. Slack's submenu opens on these (read in
  // the sandbox, 2026-12-30: a click and the arrow key are not needed).
  function pointAt(item) {
    const options = { bubbles: true, cancelable: true, view: window };
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) {
      item.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, options) : new MouseEvent(type, options));
    }
  }

  // Resolves to 'opened' or a key of REMINDER_MESSAGES. On anything but 'opened' no menu is left open.
  async function openReminderMenu(messageEl) {
    const more = messageEl.querySelector(SELECTORS.moreActions);
    if (!more) {
      return 'no-menu';
    }
    if (running) {
      return 'busy';
    }
    const release = acquire(document.documentElement, 'reminder');
    if (!release) {
      return 'busy';
    }
    running = true;
    try {
      await closeMenus();
      more.click();
      const menu = await waitFor(() => openMenus()[0], { timeoutMs: MENU_TIMEOUT_MS });
      if (!menu) {
        return 'no-menu';
      }
      const item = await waitFor(() => menu.querySelector(SELECTORS.remindItem), { timeoutMs: 300 });
      if (!item) {
        await closeMenus();
        return 'no-item';
      }
      pointAt(item);
      const submenu = await waitFor(() => openMenus().find((other) => other !== menu && !other.contains(item)), { timeoutMs: SUBMENU_TIMEOUT_MS });
      if (!submenu) {
        await closeMenus();
        return 'no-submenu';
      }
      return 'opened';
    } finally {
      running = false;
      release();
    }
  }

  // ---- telling the user -------------------------------------------------------------------

  function toast(text) {
    document.querySelector(`.${CLASS.toast}`)?.remove();
    const box = document.createElement('div');
    box.className = CLASS.toast;
    box.setAttribute('role', 'alert');
    box.textContent = text;
    document.body.append(box);
    setTimeout(() => box.remove(), TOAST_MS);
  }

  function report(button, outcome) {
    document.dispatchEvent(new CustomEvent('tabane:reminder', { detail: { outcome } }));
    if (outcome === 'opened') {
      return;
    }
    button.classList.add(CLASS.failed);
    setTimeout(() => button.classList.remove(CLASS.failed), 1200);
    toast(REMINDER_MESSAGES[outcome] ?? outcome);
  }

  // ---- the button -------------------------------------------------------------------------

  const CLOCK = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6v4.2l2.8 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function makeItem() {
    const item = document.createElement('div');
    item.className = `c-message_actions__overflow_item c-message_actions__overflow_item--button ${CLASS.item}`;
    item.dataset.tabaneButton = 'reminder';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button c-icon_button--size_smedium c-message_actions__button ${CLASS.button}`;
    button.setAttribute('aria-label', 'リマインダーを追加');
    button.title = 'リマインダーを追加（Slack のメニューを開きます。時刻は自分で選びます）';
    button.innerHTML = CLOCK;
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const messageEl = button.closest(SELECTORS.message);
      if (messageEl) {
        report(button, await openReminderMenu(messageEl));
      }
    });
    item.append(button);
    return item;
  }

  function inject(group) {
    const existing = group.querySelector(`.${CLASS.item}`);
    if (!isOn()) {
      existing?.remove();
      return;
    }
    const more = group.querySelector(SELECTORS.moreActions)?.closest(SELECTORS.overflowItem);
    if (!existing && more) {
      group.insertBefore(makeItem(), more);
    }
  }

  watchSettings((next) => {
    settings = next;
    for (const group of document.querySelectorAll(SELECTORS.actionsGroup)) {
      inject(group);
    }
  });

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
