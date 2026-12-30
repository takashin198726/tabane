// Loads the extension into a real browser and checks the bookmark buttons (src/bookmarks.js)
// against a stand-in Slack page that imitates what was read in the sandbox on 2026-12-22:
// the message's "More actions" menu with its data-qa="later" item in three states, the
// rail's "More" menu with Home, and Home's sidebar with the "Saved" row.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/bookmarks-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. Slack is never contacted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const SLACK_URL = 'https://app.slack.com/client/T0AAA/C0AAA';

// m1 not saved, m2 in To-do, m3 already saved, m4 a "More actions" that opens nothing,
// m5 a menu without the item, m6 for the double click.
const STATES = { m1: 'none', m2: 'todo', m3: 'saved', m4: 'none', m5: 'none', m6: 'none' };
const message = (id) => `<div data-qa="message_container" class="c-message_kit__background" id="${id}" data-msg-ts="1700000000.00010${id.slice(1)}" style="padding:12px">
<span data-qa="message_sender_name">Haru</span> <a class="c-timestamp" href="https://acme.slack.com/archives/C0DEV/p170000000000010${id.slice(1)}">10:02</a>
<div class="p-rich_text_block">message ${id}</div>
<div class="c-message_actions__group" data-qa="message-actions"><div class="c-message_actions__overflow_item"><button data-qa="add_to_later_todos">to-do</button></div><div class="c-message_actions__overflow_item"><button data-qa="more_message_actions">more</button></div></div></div>`;

// The stand-in for Slack's behaviour: menus are popovers in .ReactModal__Content, closed by
// Escape on the menu; the later item adds, moves or removes; a saved message carries the
// label class; Home shows a sidebar whose "Saved" row exists once something was saved here.
const FAKE_SLACK = `
const state = ${JSON.stringify(STATES)};
window.__presses = {};
window.__menuOpacity = [];
window.__events = [];
document.addEventListener('tabane:bookmark', (event) => window.__events.push(event.detail.button + ':' + event.detail.outcome));
let view = 'slackbot';
// Slack adds the sidebar's "Saved" row once the user saves something; m3 stands for a
// message saved elsewhere, so the row starts absent.
let savedRow = false;
const savedAny = () => savedRow;
function render() {
  for (const [id, s] of Object.entries(state)) {
    document.getElementById(id).classList.toggle('c-message_kit__background--labels--later', s === 'saved');
  }
  const sidebar = document.getElementById('sidebar');
  const selected = sidebar.querySelector('#Pbookmarks')?.classList.contains('p-channel_sidebar__static_list__item--selected');
  sidebar.innerHTML = view === 'home'
    ? '<div class="c-scrollbar__hider"><div data-qa="channel_sidebar_pdrafts">Drafts</div>' +
      (savedAny() ? '<div id="Pbookmarks" class="p-channel_sidebar__static_list__item' + (selected ? ' p-channel_sidebar__static_list__item--selected' : '') + '"><div data-qa="channel_sidebar_pbookmarks">Saved</div></div>' : '') +
      '</div>'
    // Other views have sidebar items too (DMs lists conversations), but never "Saved".
    : '<div class="c-scrollbar__hider"><div data-qa="channel_sidebar_dm_U0ROS">Rosario</div></div>';
}
function popover(items, onPick) {
  const overlay = document.createElement('div');
  overlay.className = 'ReactModal__Overlay';
  overlay.innerHTML = '<div class="ReactModal__Content popover c-popover__content"><div data-qa="menu_items" role="menu">' + items + '</div></div>';
  const menu = overlay.querySelector('[data-qa="menu_items"]');
  menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') overlay.remove(); });
  menu.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) { overlay.remove(); onPick(button); render(); }
  });
  document.body.append(overlay);
  window.__menuOpacity.push(getComputedStyle(overlay.firstElementChild).opacity);
}
document.addEventListener('click', (event) => {
  const more = event.target.closest('[data-qa="more_message_actions"]');
  if (more) {
    const id = more.closest('[data-qa="message_container"]').id;
    if (id === 'm4') return;
    const s = state[id];
    const later = id === 'm5' ? '' : s === 'saved'
      ? '<button data-qa="later" role="menuitem" class="c-button-unstyled p-message_actions_menu__later p-saved_item__action--saved"><svg data-qa="bookmark-filled"></svg>Remove from Saved</button>'
      : '<button data-qa="later" role="menuitem" class="c-button-unstyled p-message_actions_menu__later"><svg data-qa="bookmark"></svg>' + (s === 'todo' ? 'Move to Saved' : 'Add to saved') + '</button>';
    popover('<button data-qa="edit_message" role="menuitem">Edit</button>' + later, (button) => {
      if (button.dataset.qa !== 'later') return;
      window.__presses[id] = (window.__presses[id] ?? 0) + 1;
      state[id] = s === 'saved' ? 'none' : 'saved';
      savedRow = true;
    });
    return;
  }
  if (event.target.closest('[data-qa="tab_rail_browse_button"]')) {
    popover('<button data-qa="menu_item_button" role="menuitemradio"><svg data-qa="direct-messages"></svg>DMs</button><button data-qa="menu_item_button" role="menuitemradio"><svg data-qa="home"></svg>Home</button>', (button) => {
      if (button.querySelector('svg[data-qa="home"]')) view = 'home';
    });
    return;
  }
  if (event.target.closest('[data-qa="tab_rail_slackbot_button"]')) { view = 'slackbot'; render(); return; }
  if (event.target.closest('[data-qa="channel_sidebar_pbookmarks"]')) {
    document.getElementById('Pbookmarks').classList.add('p-channel_sidebar__static_list__item--selected');
    document.getElementById('header').textContent = 'Saved';
  }
});
render();
`;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body>
<div data-qa="tab_rail_desktop" class="p-tab_rail"><div data-qa="tabs_full_width_class" role="tablist">
<div><button role="tab" data-qa="tab_rail_slackbot_button">Slackbot</button></div>
<div><button role="tab" data-qa="tab_rail_browse_button">More</button></div>
</div></div>
<div id="sidebar"></div><div id="header">Slackbot</div>
${Object.keys(STATES).map(message).join('\n')}
<script>${FAKE_SLACK}</script>
</body></html>`;

const read = (expression) => `(() => (${expression}))()`;
const EVENTS = 'window.__events.slice()';
const LAST_TOAST = read(`document.querySelector('.tabane-bookmarks-toast')?.textContent ?? null`);
const OPEN_MENUS = `document.querySelectorAll('[data-qa="menu_items"]').length`;
const RAIL = read(`(() => { const b = document.querySelector('.tabane-bookmarks-rail button'); return b && { label: b.getAttribute('aria-label'), active: b.classList.contains('tabane-bookmarks-rail__button--active'), beforeMore: b.parentElement.nextElementSibling?.querySelector('[data-qa="tab_rail_browse_button"]') !== null }; })()`);

test('the bookmark buttons press Slack\'s own controls, once, and say when they cannot', { skip, timeout: 120_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    const consoleLines = await page.consoleLines();
    await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? PAGE : null));
    await sleep(1500);
    const toggle = async (path) => {
      await options.evaluate(`document.querySelector('[data-path="${path}"]').click()`);
      await sleep(900);
    };
    // The messages run below the fold; whatever is clicked is first scrolled into view.
    const clickOn = async (selector) => {
      await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
      await page.click(selector);
    };
    const hover = async (id) => {
      await page.evaluate(`document.getElementById('${id}').scrollIntoView({ block: 'center' })`);
      await page.hover(`#${id} [data-qa="message_sender_name"]`);
      await sleep(500);
    };
    const press = async (id) => {
      await hover(id);
      await page.click(`#${id} [data-tabane-button="bookmark"] button`);
      // Longer than the time the menu is given to open (MENU_TIMEOUT_MS).
      await sleep(2500);
    };
    const lastEvent = async () => (await page.evaluate(EVENTS)).at(-1);

    await page.navigate(SLACK_URL);
    await sleep(2500);

    // Off by default: neither button is there.
    assert.equal(await options.evaluate(`document.querySelector('[data-path="messageButtons.bookmark"]').checked`), false);
    assert.equal(await options.evaluate(`document.querySelector('[data-path="bookmarks.rail"]').checked`), false);
    await hover('m1');
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-tabane-button="bookmark"]').length`), 0);
    assert.equal(await page.evaluate(RAIL), null);

    await toggle('messageButtons.bookmark');
    await toggle('bookmarks.rail');
    await sleep(1600);
    assert.deepEqual(await page.evaluate(RAIL), { label: 'ブックマーク', active: false, beforeMore: true });

    // Nothing saved yet: the rail opens Home through "More", finds no "Saved" row and says so.
    await clickOn('.tabane-bookmarks-rail button');
    // Longer than opening Home and waiting for the "Saved" row (VIEW_TIMEOUT_MS).
    await sleep(4500);
    assert.equal(await lastEvent(), 'bookmarks-rail:no-saved');
    assert.match(await page.evaluate(LAST_TOAST), /一覧がまだありません/);
    assert.equal(await page.evaluate(`document.querySelector('[data-qa="channel_sidebar_pdrafts"]') !== null`), true);
    assert.equal(await page.evaluate(OPEN_MENUS), 0);

    // Not saved: one press of "Add to saved", the message carries the label, the menu was
    // never visible and is closed.
    await press('m1');
    assert.equal(await lastEvent(), 'bookmark:saved');
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1 });
    assert.equal(await page.evaluate(`document.getElementById('m1').classList.contains('c-message_kit__background--labels--later')`), true);
    assert.equal(await page.evaluate(OPEN_MENUS), 0);

    // Already saved: the item says "Remove", so nothing is pressed.
    await press('m1');
    assert.equal(await lastEvent(), 'bookmark:already');
    await press('m3');
    assert.equal(await lastEvent(), 'bookmark:already');
    assert.match(await page.evaluate(LAST_TOAST), /すでにブックマーク済み/);
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1 });

    // In To-do: "Move to Saved" is pressed.
    await press('m2');
    assert.equal(await lastEvent(), 'bookmark:saved');
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1, m2: 1 });

    // A menu that does not open, a menu without the item: nothing pressed, menus closed, told.
    await press('m4');
    assert.equal(await lastEvent(), 'bookmark:no-menu');
    assert.match(await page.evaluate(LAST_TOAST), /メニューが開きませんでした/);
    await press('m5');
    assert.equal(await lastEvent(), 'bookmark:no-item');
    assert.equal(await page.evaluate(OPEN_MENUS), 0);

    // Two clicks in a row: the second is turned away while the first runs.
    await hover('m6');
    await page.evaluate(`(() => { const b = document.querySelector('#m6 [data-tabane-button="bookmark"] button'); b.click(); b.click(); })()`);
    await sleep(1500);
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1, m2: 1, m6: 1 });
    assert.deepEqual((await page.evaluate(EVENTS)).slice(-2).sort(), ['bookmark:busy', 'bookmark:saved']);

    // Every menu the extension opened was out of sight while it was open.
    const opacities = await page.evaluate('window.__menuOpacity');
    // The rail's "More" once, then m1 twice, m3, m2, m5 and m6 (m4 opens none).
    assert.equal(opacities.length, 7, String(opacities));
    assert.ok(opacities.every((opacity) => opacity === '0'), String(opacities));

    // From another view, the rail opens Home and the "Saved" list, and shows itself selected.
    await clickOn('[data-qa="tab_rail_slackbot_button"]');
    await sleep(500);
    await clickOn('.tabane-bookmarks-rail button');
    // Longer than opening Home and waiting for the "Saved" row (VIEW_TIMEOUT_MS).
    await sleep(4500);
    assert.equal(await lastEvent(), 'bookmarks-rail:opened');
    assert.equal(await page.evaluate(`document.getElementById('header').textContent`), 'Saved');
    assert.equal((await page.evaluate(RAIL)).active, true);
    await clickOn('[data-qa="tab_rail_slackbot_button"]');
    await sleep(1800);
    assert.equal((await page.evaluate(RAIL)).active, false);

    // Switched off, both go.
    await toggle('messageButtons.bookmark');
    await toggle('bookmarks.rail');
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-tabane-button="bookmark"]').length`), 0);
    assert.equal(await page.evaluate(RAIL), null);

    assert.deepEqual(consoleLines, []);
  });
});
