// Content script (isolated world): click a user mention in a message composer to replace it with
// a user group that person belongs to, or with everyone on a roster that person is on.
//
//   - Which user is in which group comes from data/usergroups.json, written by
//     tools/fetch-usergroups.mjs and handed over by the service worker (src/background.js), so
//     the page cannot fetch it.
//   - Rosters are lists of people, read from the sources in src/lib/roster-sources.js. The menu
//     also offers to save the people mentioned in the composer as a roster of the user's own
//     (src/lib/rosters.js: chrome.storage.local, one item per roster).
//   - The replacement itself is done by src/mention-groups-main.js in the page's MAIN world, which
//     watches for real clicks on the menu items built here. Each item says what it stands for
//     in data-* attributes (swapRequest / expandRequest); the other script marks an item it has
//     acted on with data-swapped="true".
//   - Opening the menu selects nothing. Only the arrow keys select, Enter or Space then pick,
//     and any other key closes the menu, so keys meant for the composer cannot change who is
//     mentioned. A key pressed before the menu is up keeps it from opening at all.
//
// Everything that depends on Slack's DOM lives in SELECTORS.
(async () => {
  if (window.top !== window) {
    return;
  }

  const SELECTORS = {
    // A mention inside a composer; data-id holds the user id (U…/W…) or group id (S…).
    composerMention: '.ql-editor ts-mention',
    mention: 'ts-mention',
    editor: '.ql-editor',
  };
  const ID_ATTR = 'data-id';
  const LABEL_ATTR = 'data-label';
  const USER_ID = /^[UW][A-Z0-9]+$/;
  const CLASS = {
    menu: 'tabane-mention-menu',
    item: 'tabane-mention-menu__item',
    handle: 'tabane-mention-menu__handle',
    name: 'tabane-mention-menu__name',
    workspace: 'tabane-mention-menu__workspace',
    action: 'tabane-mention-menu__action',
    form: 'tabane-mention-menu__form',
    input: 'tabane-mention-menu__input',
    save: 'tabane-mention-menu__save',
    note: 'tabane-mention-menu__note',
    error: 'tabane-mention-menu__note--error',
  };
  const SWAPPED_ATTR = 'data-swapped';
  // Items and the save action: what the arrow keys move through.
  const CHOICES = '[role="menuitem"]';
  const NAME_MAX_LENGTH = 50;
  const DIRECTORY_MAX_AGE_MS = 60_000;
  const EDGE_MARGIN_PX = 8;
  const GAP_PX = 4;

  const url = (path) => chrome.runtime.getURL(path);
  const [
    { DIRECTORY_REQUEST, createDirectoryCache, groupsForUser, directoryInfo, daysSince, menuKeyAction, nameKeyAction, placeFromPath, swapRequest },
    { MAX_MEMBERS, expandRequest, loadRosters, membersFromMentions, putRoster, saveRoster },
    { offeredRosters, watchRosterSources },
    { loadSettings, watchSettings },
  ] = await Promise.all([
    import(url('src/lib/mention-groups.js')),
    import(url('src/lib/rosters.js')),
    import(url('src/lib/roster-sources.js')),
    import(url('src/lib/settings.js')),
  ]);

  const SAVE_ERRORS = {
    name: `名前は 1〜${NAME_MAX_LENGTH} 文字で入力してください。`,
    members: `名簿にできるのは 2〜${MAX_MEMBERS} 人です。`,
    workspace: 'この画面では名簿を保存できません。',
    storage: '名簿を保存できませんでした。',
  };

  let enabled = (await loadSettings()).mentionGroups.enabled;
  watchSettings((settings) => {
    enabled = settings.mentionGroups.enabled;
    if (!enabled) {
      closeMenu();
    }
  });

  // ---- directory ---------------------------------------------------------------------------

  // Re-read at most once a minute, so a fresh run of the fetch script shows up without a reload.
  const currentDirectory = createDirectoryCache(() => chrome.runtime.sendMessage(DIRECTORY_REQUEST), {
    maxAgeMs: DIRECTORY_MAX_AGE_MS,
    onError: (error) => console.warn('[tabane] could not load the user group directory:', error),
  });

  const currentPlace = () => placeFromPath(window.location.pathname);

  // ---- rosters -----------------------------------------------------------------------------

  // [{ source, store }]: what every roster source holds.
  let rosters = [];
  function takeRosters(loaded) {
    rosters = loaded;
    for (const { source, error } of loaded) {
      if (error) {
        console.warn(`[tabane] could not load the rosters (${source.id}):`, error);
      }
    }
  }
  // Not awaited: the menu must not wait for a source that is slow to answer.
  const refreshRosters = watchRosterSources(takeRosters);
  refreshRosters();

  // The people mentioned in a composer who can go on a roster, and how many cannot.
  function composerPeople(editor) {
    const mentions = Array.from(editor.querySelectorAll(SELECTORS.mention), (el) => ({
      id: el.getAttribute(ID_ATTR) ?? '',
      label: el.getAttribute(LABEL_ATTR) ?? '',
    }));
    const members = membersFromMentions(mentions);
    const people = new Set(mentions.map(({ id }) => id).filter((id) => USER_ID.test(id)));
    return { members, left: people.size - members.length };
  }

  // ---- menu --------------------------------------------------------------------------------

  let menu = null;
  let menuMention = null;

  function closeMenu({ refocus = false } = {}) {
    if (!menu) {
      return;
    }
    const closing = menu;
    const editor = menuMention?.closest(SELECTORS.editor);
    // Removing the focused menu fires focusout, which calls back into closeMenu.
    menu = null;
    menuMention = null;
    closing.remove();
    if (refocus) {
      editor?.focus();
    }
  }

  function fetchedNote(info) {
    const days = daysSince(info?.fetchedAt ?? null);
    if (days === null) {
      return '対応表の取得日は不明';
    }
    return days === 0 ? '対応表は今日取得' : `対応表は ${days} 日前に取得`;
  }

  function showNote(message, { error = false } = {}) {
    const note = menu?.querySelector(`.${CLASS.note}`);
    if (note) {
      note.textContent = message;
      note.classList.toggle(CLASS.error, error);
      note.setAttribute('role', error ? 'alert' : 'status');
      if (menuMention.isConnected) {
        place(menuMention);
      }
    }
  }

  const showError = (message) => showNote(message, { error: true });

  // Runs after the MAIN-world script has handled the same click (it listens in the capture
  // phase on the document).
  function onItemClick(event) {
    if (event.currentTarget.getAttribute(SWAPPED_ATTR) === 'true') {
      closeMenu();
    } else {
      showError('差し替えできませんでした。メンションを入れ直してから試してください。');
    }
  }

  function place(anchor) {
    const anchorRect = anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const above = anchorRect.top - height - GAP_PX;
    const top = above >= EDGE_MARGIN_PX ? above : anchorRect.bottom + GAP_PX;
    const left = Math.min(Math.max(anchorRect.left, EDGE_MARGIN_PX), window.innerWidth - width - EDGE_MARGIN_PX);
    menu.style.top = `${Math.max(top, EDGE_MARGIN_PX)}px`;
    menu.style.left = `${Math.max(left, EDGE_MARGIN_PX)}px`;
  }

  function onMenuKeydown(event) {
    const items = Array.from(menu.querySelectorAll(CHOICES));
    const action = menuKeyAction(event.key, items.indexOf(document.activeElement), items.length);
    if (action.type === 'pass') {
      return;
    }
    // Slack listens further up and must not act on keys pressed in the menu.
    event.stopPropagation();
    if (action.type === 'focus') {
      event.preventDefault();
      items[action.index].focus();
    } else if (action.type === 'swallow') {
      event.preventDefault();
    } else if (action.type === 'close') {
      // Tab would otherwise move on from the composer; browser shortcuts keep their default.
      if (event.key === 'Tab') {
        event.preventDefault();
      }
      closeMenu({ refocus: true });
    }
    // 'pick' is left to the focused button, whose default action is its click.
  }

  function addItem(request, lead, detail, aside, title) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = CLASS.item;
    item.setAttribute('role', 'menuitem');
    Object.assign(item.dataset, request);
    for (const [className, text] of [[CLASS.handle, lead], [CLASS.name, detail], [CLASS.workspace, aside]]) {
      if (text) {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = text;
        item.append(span);
      }
    }
    item.title = title;
    item.addEventListener('click', onItemClick);
    menu.append(item);
  }

  async function saveComposerRoster(form, input, members, left) {
    const { workspaceId } = currentPlace();
    let result;
    try {
      result = saveRoster(await loadRosters(), workspaceId, input.value, members);
      if (!result.error) {
        await putRoster(workspaceId, result.saved);
        await refreshRosters();
      }
    } catch (error) {
      console.warn('[tabane] could not save the roster:', error);
      result = { error: 'storage' };
    }
    if (!menu?.contains(form)) {
      return;
    }
    if (result.error) {
      showError(SAVE_ERRORS[result.error]);
      input.focus();
      return;
    }
    const { saved, replaced } = result;
    const done = `「${saved.name}」を${replaced ? '上書き' : '保存'}しました（${saved.members.length} 人）。`;
    // Focus moves first: removing the focused field would close the menu.
    menu.focus();
    form.remove();
    showNote(left > 0 ? `${done}${left} 人は表示名を扱えないため入っていません。` : done);
  }

  // Replaces the save action with a field for the roster's name.
  function askName(action, members, left) {
    const form = document.createElement('div');
    form.className = CLASS.form;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = CLASS.input;
    input.maxLength = NAME_MAX_LENGTH;
    input.placeholder = '名簿の名前';
    input.setAttribute('aria-label', '名簿の名前');
    const save = document.createElement('button');
    save.type = 'button';
    save.className = CLASS.save;
    save.textContent = '保存';
    form.append(input, save);

    let saving = false;
    const submit = async () => {
      if (!saving) {
        saving = true;
        await saveComposerRoster(form, input, members, left);
        saving = false;
      }
    };
    save.addEventListener('click', submit);
    form.addEventListener('keydown', (event) => {
      // Neither Slack nor the menu's own keys may act on what is typed here.
      event.stopPropagation();
      // keyCode 229: a key taken by an input method before isComposing is set.
      const key = nameKeyAction(event.key, event.isComposing || event.keyCode === 229);
      // Tab moves between the field and the button and never out of the menu, which would close it.
      if (event.key === 'Tab' && event.target === (event.shiftKey ? input : save)) {
        event.preventDefault();
        (event.shiftKey ? save : input).focus();
      } else if (key === 'cancel') {
        event.preventDefault();
        closeMenu({ refocus: true });
      } else if (key === 'save' && event.target === input) {
        event.preventDefault();
        submit();
      }
    });

    action.before(form);
    // Focus moves first: removing the focused action would close the menu.
    input.focus();
    action.remove();
    place(menuMention);
  }

  function openMenu(mention, userId, { groups, offered, members, left, info }) {
    menu = document.createElement('div');
    menuMention = mention;
    menu.className = CLASS.menu;
    menu.tabIndex = -1;
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `${mention.textContent} の差し替え先`);

    for (const group of groups) {
      const handle = `@${group.handle}`;
      addItem(swapRequest(group, userId), handle, group.name, group.workspace, [handle, group.name, group.workspace].filter(Boolean).join(' · '));
    }
    for (const roster of offered) {
      const labels = roster.members.map((member) => member.label).join(' ');
      const from = roster.source.label;
      addItem(expandRequest(roster, userId), roster.name, `${roster.members.length} 人に展開`, from, [roster.name, from, labels].filter(Boolean).join(' · '));
    }
    if (members.length > 0) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = CLASS.action;
      action.setAttribute('role', 'menuitem');
      action.textContent = `この ${members.length} 人を名簿に保存`;
      action.addEventListener('click', () => askName(action, members, left));
      menu.append(action);
    }

    const note = document.createElement('div');
    note.className = CLASS.note;
    note.textContent = groups.length > 0 ? fetchedNote(info) : '';
    menu.append(note);

    menu.addEventListener('keydown', onMenuKeydown);
    menu.addEventListener('focusout', (event) => {
      if (menu && !menu.contains(event.relatedTarget)) {
        closeMenu();
      }
    });
    document.body.append(menu);
    place(mention);
    menu.focus();
  }

  // ---- wiring ------------------------------------------------------------------------------

  // Slack's handling of the same click puts focus back into the composer, so the menu may take
  // focus only once the click has been dispatched.
  const clickDispatched = () => new Promise((resolve) => setTimeout(resolve, 0));

  // Counts clicks and key presses outside the menu.
  let inputs = 0;

  async function onClick(event) {
    if (menu?.contains(event.target)) {
      return;
    }
    closeMenu();
    inputs += 1;
    const click = inputs;
    const mention = event.target.closest?.(SELECTORS.composerMention);
    const userId = mention?.getAttribute(ID_ATTR) ?? '';
    // event.isTrusted: the other script only follows real clicks, and the two must agree on
    // which mention the menu is for.
    if (!enabled || !event.isTrusted || !USER_ID.test(userId)) {
      return;
    }
    const [current] = await Promise.all([currentDirectory(), clickDispatched()]);
    // The menu takes focus, so it opens only if nothing was clicked or typed in the meantime,
    // and only for the mention as it was clicked.
    if (click !== inputs || !enabled || !mention.isConnected || mention.getAttribute(ID_ATTR) !== userId) {
      return;
    }
    const at = currentPlace();
    const groups = groupsForUser(current, at, userId);
    const offered = offeredRosters(rosters, at.workspaceId, userId);
    const people = composerPeople(mention.closest(SELECTORS.editor));
    // A roster needs a workspace to belong to and at least two people.
    const savable = Boolean(at.workspaceId) && people.members.length >= 2 && people.members.length <= MAX_MEMBERS;
    if (groups.length > 0 || offered.length > 0 || savable) {
      openMenu(mention, userId, {
        groups,
        offered,
        members: savable ? people.members : [],
        left: people.left,
        info: directoryInfo(current, at),
      });
    }
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (!menu?.contains(event.target)) {
        inputs += 1;
      }
    },
    true,
  );
  window.addEventListener('resize', () => closeMenu());
  document.addEventListener(
    'scroll',
    (event) => {
      if (!menu || menu.contains(event.target)) {
        return;
      }
      // A name being typed is not thrown away because the message list moved.
      if (menu.querySelector(`.${CLASS.form}`) && menuMention.isConnected) {
        place(menuMention);
      } else {
        closeMenu();
      }
    },
    true,
  );
})();
