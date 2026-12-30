// Content script (isolated world): bookmarks (Slack's "Saved") in one click.
//   hover toolbar  "ブックマークに追加": opens Slack's "More actions" menu out of sight and
//                  presses its "Add to saved" item (data-qa="later")
//   left rail      "ブックマーク": opens Home and presses the sidebar's "Saved" item
// tabane presses Slack's own controls; it holds no token and sends no request of its own.
// Each is switched on in the options page (messageButtons.bookmark, bookmarks.rail); both
// are off by default. Why, and how this breaks: docs/decisions/0008-*.
//
// Everything that depends on Slack's DOM lives in SELECTORS. Outcomes are announced with a
// "tabane:bookmark" event ({ button, outcome }) as well as shown, so they can be inspected.
(async () => {
  if (window.top !== window) {
    return;
  }

  const SELECTORS = {
    message: '[data-qa="message_container"]',
    actionsGroup: '[data-qa="message-actions"]',
    overflowItem: '.c-message_actions__overflow_item',
    moreActions: '[data-qa="more_message_actions"]',
    // A popover menu (the message's "More actions", the rail's "More").
    menu: '[data-qa="menu_items"]',
    // "Add to saved" / "Move to Saved" / "Remove from Saved" in the message menu.
    savedItem: '[data-qa="later"]',
    // Class Slack puts on a saved message ("Saved for later" label above it).
    savedMessageClass: 'c-message_kit__background--labels--later',
    msgTsAttr: 'data-msg-ts',
    // Left rail and its tabs. Home is in the rail or, when the user left it out, in "More".
    rail: '[data-qa="tab_rail_desktop"]',
    railTabs: '[data-qa="tab_rail_desktop"] [data-qa="tabs_full_width_class"]',
    railTab: '[data-qa="tab_rail_desktop"] [role="tab"]',
    railMore: '[data-qa="tab_rail_browse_button"]',
    homeIcon: 'svg[data-qa="home"]',
    railHomeIcon: 'svg[data-qa^="home"]',
    // Home's sidebar and its "Saved" row (rendered once something has been saved). Other
    // views (DMs, for one) have channel_sidebar_ items too, so they do not tell Home apart.
    sidebarItem: '[data-qa^="channel_sidebar_"]',
    savedRow: '#Pbookmarks',
    savedLink: '[data-qa="channel_sidebar_pbookmarks"]',
    selectedRowClass: 'p-channel_sidebar__static_list__item--selected',
    scroller: '.c-scrollbar__hider',
  };

  const CLASS = {
    item: 'tabane-bookmark-item',
    button: 'tabane-bookmark-button',
    done: 'tabane-bookmark-button--done',
    failed: 'tabane-bookmark-button--failed',
    hideMenu: 'tabane-bookmarks-hide-menu',
    rail: 'tabane-bookmarks-rail',
    railButton: 'tabane-bookmarks-rail__button',
    railActive: 'tabane-bookmarks-rail__button--active',
    toast: 'tabane-bookmarks-toast',
  };

  const RAIL_POLL_MS = 1500;
  const MENU_TIMEOUT_MS = 1500;
  const CONFIRM_TIMEOUT_MS = 3000;
  const VIEW_TIMEOUT_MS = 2500;
  const TOAST_MS = 4000;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const url = (path) => chrome.runtime.getURL(path);
  const [{ savedItemState, BOOKMARK_MESSAGES, waitFor, createLock }, { acquire }, { loadSettings, watchSettings }] = await Promise.all([
    import(url('src/lib/bookmarks.js')),
    import(url('src/lib/exclusive.js')),
    import(url('src/lib/settings.js')),
  ]);

  let settings = await loadSettings();
  const hoverOn = () => settings.messageButtons.bookmark === true;
  const railOn = () => settings.bookmarks.rail === true;
  const ownLock = createLock();
  // Also one at a time with the fixed emoji row, which drives Slack's emoji picker: see
  // src/lib/exclusive.js. The one turned away gets 'busy' and nothing is pressed.
  const lock = {
    run: (task) =>
      ownLock.run(async () => {
        const release = acquire(document.documentElement, 'bookmarks');
        if (!release) {
          return 'busy';
        }
        try {
          return await task();
        } finally {
          release();
        }
      }),
  };

  // ---- telling the user -------------------------------------------------------------------

  function announce(button, outcome) {
    document.dispatchEvent(new CustomEvent('tabane:bookmark', { detail: { button, outcome } }));
  }

  function toast(text, kind) {
    document.querySelector(`.${CLASS.toast}`)?.remove();
    const box = document.createElement('div');
    box.className = `${CLASS.toast} ${CLASS.toast}--${kind}`;
    box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    box.textContent = text;
    document.body.append(box);
    setTimeout(() => box.remove(), TOAST_MS);
  }

  // ---- Slack's menus ----------------------------------------------------------------------

  const openMenus = () => Array.from(document.querySelectorAll(SELECTORS.menu));

  // Escape on the menu closes it (as a key press would). Menus are hidden meanwhile.
  async function closeMenus() {
    for (const menu of openMenus()) {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
    }
    await waitFor(() => openMenus().length === 0, { timeoutMs: 500 });
  }

  // Runs task with Slack's popover menus out of sight and out of the pointer's way, so the
  // menu the extension opens is not seen (or seen for a frame). The class stays a moment
  // after, while the menu plays its closing animation.
  async function withMenusHidden(task) {
    document.documentElement.classList.add(CLASS.hideMenu);
    try {
      return await task();
    } finally {
      await closeMenus();
      setTimeout(() => document.documentElement.classList.remove(CLASS.hideMenu), 200);
    }
  }

  // ---- hover button: add the message to Saved --------------------------------------------

  const isSavedMessage = (messageEl, ts) => {
    const el = messageEl.isConnected ? messageEl : ts && document.querySelector(`${SELECTORS.message}[${SELECTORS.msgTsAttr}="${CSS.escape(ts)}"]`);
    return Boolean(el?.classList.contains(SELECTORS.savedMessageClass));
  };

  // Resolves to one of the outcomes in BOOKMARK_MESSAGES. Presses nothing but Slack's own
  // "Add to saved" (or "Move to Saved") item, and that only when the item says it adds.
  function bookmarkMessage(messageEl) {
    const more = messageEl.querySelector(SELECTORS.moreActions);
    if (!more) {
      return 'no-menu';
    }
    const ts = messageEl.getAttribute(SELECTORS.msgTsAttr);
    return withMenusHidden(async () => {
      const before = new Set(openMenus());
      more.click();
      const item = await waitFor(() => openMenus().map((menu) => menu.querySelector(SELECTORS.savedItem)).find(Boolean), { timeoutMs: MENU_TIMEOUT_MS });
      if (!item) {
        return openMenus().some((menu) => !before.has(menu)) ? 'no-item' : 'no-menu';
      }
      const state = savedItemState({ className: item.className, icon: item.querySelector('svg[data-qa]')?.dataset.qa });
      if (state !== 'unsaved') {
        return state === 'saved' ? 'already' : 'unknown-item';
      }
      item.click();
      const confirmed = await waitFor(() => isSavedMessage(messageEl, ts), { timeoutMs: CONFIRM_TIMEOUT_MS });
      return confirmed ? 'saved' : 'unconfirmed';
    });
  }

  const svg = (size, body) => `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
  const BOOKMARK_PATH = '<path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M5.5 3.5h9a.5.5 0 0 1 .5.5v12.3a.3.3 0 0 1-.5.2L10 13l-4.5 3.5a.3.3 0 0 1-.5-.2V4a.5.5 0 0 1 .5-.5z"/>';

  function flash(button, ok) {
    const state = ok ? CLASS.done : CLASS.failed;
    button.classList.add(state);
    setTimeout(() => button.classList.remove(state), 1200);
  }

  function report(button, name, outcome) {
    announce(name, outcome);
    if (outcome === 'saved' || outcome === 'opened') {
      if (button) {
        flash(button, true);
      }
      return;
    }
    if (button) {
      flash(button, outcome === 'already');
    }
    toast(BOOKMARK_MESSAGES[outcome] ?? outcome, outcome === 'already' || outcome === 'busy' ? 'info' : 'error');
  }

  function makeHoverItem() {
    const item = document.createElement('div');
    item.className = `c-message_actions__overflow_item c-message_actions__overflow_item--button ${CLASS.item}`;
    item.dataset.tabaneButton = 'bookmark';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled c-icon_button c-icon_button--size_smedium c-message_actions__button ${CLASS.button}`;
    button.setAttribute('aria-label', 'ブックマークに追加');
    button.title = 'ブックマークに追加（Slack の「その他」→「保存に追加」を押します）';
    button.innerHTML = svg(16, BOOKMARK_PATH);
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const messageEl = button.closest(SELECTORS.message);
      if (messageEl) {
        report(button, 'bookmark', await lock.run(() => bookmarkMessage(messageEl)));
      }
    });
    item.append(button);
    return item;
  }

  function injectHover(group) {
    const existing = group.querySelector(`.${CLASS.item}`);
    if (!hoverOn()) {
      existing?.remove();
      return;
    }
    const more = group.querySelector(SELECTORS.moreActions)?.closest(SELECTORS.overflowItem);
    if (!existing && more) {
      group.insertBefore(makeHoverItem(), more);
    }
  }

  // ---- rail button: open the list of saved messages ---------------------------------------

  const findSavedLink = () => document.querySelector(`${SELECTORS.savedRow} ${SELECTORS.savedLink}, ${SELECTORS.savedLink}`);

  // Presses Home: the rail's own Home tab, or else Home in the rail's "More" menu (found by
  // the icon, not the wording). Pressing it while Home is open changes nothing. Resolves to
  // whether Home could be pressed.
  async function openHome() {
    const railHome = Array.from(document.querySelectorAll(SELECTORS.railTab)).find((tab) => tab.querySelector(SELECTORS.railHomeIcon));
    if (railHome) {
      railHome.click();
      return true;
    }
    const more = document.querySelector(SELECTORS.railMore);
    if (!more) {
      return false;
    }
    return withMenusHidden(async () => {
      more.click();
      const home = await waitFor(() => openMenus().flatMap((menu) => Array.from(menu.querySelectorAll('button'))).find((button) => button.querySelector(SELECTORS.homeIcon)), { timeoutMs: MENU_TIMEOUT_MS });
      home?.click();
      return Boolean(home);
    });
  }

  // The sidebar is a virtual list: a row far above the scroll position is not in the DOM.
  // "Saved" sits near the top, so scroll the sidebar to the top once and look again.
  async function scrollSidebarToTop() {
    const scroller = Array.from(document.querySelectorAll(SELECTORS.scroller)).find((el) => el.querySelector(SELECTORS.sidebarItem));
    if (scroller && scroller.scrollTop > 0) {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await wait(300);
    }
  }

  async function openSaved() {
    let link = findSavedLink();
    if (!link) {
      if (!(await openHome())) {
        return 'no-home';
      }
      link = await waitFor(findSavedLink, { timeoutMs: VIEW_TIMEOUT_MS });
      if (!link) {
        await scrollSidebarToTop();
        link = await waitFor(findSavedLink, { timeoutMs: 500 });
      }
    }
    if (!link) {
      return 'no-saved';
    }
    link.click();
    return 'opened';
  }

  // Slack marks the "Saved" row as selected while the list is open (its URL does not change).
  const savedIsOpen = () => Boolean(document.querySelector(SELECTORS.savedRow)?.classList.contains(SELECTORS.selectedRowClass));

  function makeRailItem() {
    const wrapper = document.createElement('div');
    wrapper.className = CLASS.rail;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `c-button-unstyled p-tab_rail__button ${CLASS.railButton}`;
    button.setAttribute('aria-label', 'ブックマーク');
    button.title = 'ブックマーク（Slack のホームの「保存済み」を開きます）';
    button.innerHTML = `<span class="c-tabs__tab_content"><div class="p-tab_rail__button__icon"><div class="p-tab_rail__button__icon_inner">${svg(20, BOOKMARK_PATH)}</div></div><div class="p-tab_rail__button__label">ブックマーク</div></span>`;
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const outcome = await lock.run(openSaved);
      report(null, 'bookmarks-rail', outcome);
      syncRail();
    });
    wrapper.append(button);
    return wrapper;
  }

  // Keeps the rail button in place (Slack re-renders the rail) and its selected look in step
  // with the "Saved" row.
  function syncRail() {
    const existing = document.querySelector(`.${CLASS.rail}`);
    if (!railOn()) {
      existing?.remove();
      return;
    }
    const tabs = document.querySelector(SELECTORS.railTabs);
    let item = existing;
    if (!item && tabs) {
      item = makeRailItem();
      const more = tabs.querySelector(SELECTORS.railMore);
      const moreWrapper = more && Array.from(tabs.children).find((child) => child.contains(more));
      tabs.insertBefore(item, moreWrapper ?? null);
    }
    const button = item?.querySelector('button');
    if (button) {
      const open = savedIsOpen();
      button.classList.toggle(CLASS.railActive, open);
      button.classList.toggle('p-tab_rail__button--active', open);
      if (open) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    }
  }

  // ---- wiring -----------------------------------------------------------------------------

  watchSettings((next) => {
    settings = next;
    for (const group of document.querySelectorAll(SELECTORS.actionsGroup)) {
      injectHover(group);
    }
    syncRail();
  });

  syncRail();
  setInterval(syncRail, RAIL_POLL_MS);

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
          injectHover(group);
        }
      };
      requestAnimationFrame(attempt);
      setTimeout(attempt, 150);
    },
    true,
  );
})();
