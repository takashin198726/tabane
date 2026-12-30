// Loads the extension into a real browser with the fixed emoji row (src/fixed-emoji.js) AND the
// bookmark button (src/bookmarks.js) switched on together, against one stand-in Slack page, and
// checks how they get along on the same message:
//   (a) the row, the bookmark button and the other hover buttons do not overlap;
//   (b) while one of them drives a Slack popover, a press of the other does nothing to Slack
//       and says so, and the one under way finishes; afterwards both work again;
//   (c) the CSS that hides the menu one of them opens does not hide what the other one opens.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/combined-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. Slack is never contacted.
//
// The stand-in imitates what both features rely on: the toolbar exists only while the message
// is hovered; "add reaction" opens a picker and "More actions" opens a menu, each in a
// ReactModal popover; and, as in Slack, opening one popover closes the other. That last rule is
// what makes a mix-up visible: a second press that opened its popover would close the first's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const SLACK_URL = 'https://app.slack.com/client/T0AAA/C0AAA';

const message = (id) => `<div data-qa="message_container" class="c-message_kit__background" id="${id}" data-msg-ts="1700000000.00010${id.slice(1)}" style="position:relative;margin:${id === 'm1' ? 120 : 20}px 300px 0;padding:20px;width:500px;height:60px;background:#eee">
<span data-qa="message_sender_name">Haru</span> <a class="c-timestamp" href="https://acme.slack.com/archives/C0DEV/p170000000000010${id.slice(1)}" data-ts="1700000000.00010${id.slice(1)}">10:02</a>
<div class="p-rich_text_block body">message ${id}</div></div>`;

const FAKE_SLACK = `
window.__reactions = [];
window.__presses = {};
window.__events = [];
window.__delay = 0;      // ms before the picker lists what was typed
window.__menuDelay = 0;  // ms before "More actions" opens its menu
const RESULTS = { tada: ['tada emoji'], '+1': ['+1 emoji'], sob: ['sob emoji'] };
document.addEventListener('tabane:bookmark', (event) => window.__events.push(event.detail.button + ':' + event.detail.outcome));

// One popover at a time, as in Slack: opening one closes the other.
function closePopovers() { document.querySelectorAll('.ReactModal__Overlay').forEach((el) => el.remove()); }
function popover(inner) {
  closePopovers();
  const overlay = document.createElement('div');
  overlay.className = 'ReactModal__Overlay';
  overlay.innerHTML = '<div class="ReactModal__Content" style="position:fixed;left:10px;top:10px;width:300px;height:200px;background:#fff">' + inner + '</div>';
  document.body.append(overlay);
  return overlay;
}

function openPicker(msg) {
  const overlay = popover('<div data-qa="emoji-picker"><input data-qa="emoji_picker_input"><div class="results"></div></div>');
  const picker = overlay.querySelector('[data-qa="emoji-picker"]');
  const input = picker.querySelector('input');
  input.addEventListener('input', () => setTimeout(() => {
    const list = picker.querySelector('.results');
    if (!list) return;
    list.innerHTML = '';
    for (const alt of RESULTS[input.value] ?? []) {
      const cell = document.createElement('button');
      cell.setAttribute('data-qa', 'emoji_list_item');
      cell.innerHTML = '<img class="c-emoji" alt="' + alt + '">';
      cell.addEventListener('click', () => { window.__reactions.push({ message: msg.id, alt }); overlay.remove(); });
      list.append(cell);
    }
  }, window.__delay));
  overlay.addEventListener('keydown', (event) => { if (event.key === 'Escape') overlay.remove(); });
}

function openMenu(msg) {
  setTimeout(() => {
    const saved = msg.classList.contains('c-message_kit__background--labels--later');
    const overlay = popover('<div data-qa="menu_items" role="menu"><button data-qa="later" role="menuitem" class="c-button-unstyled p-message_actions_menu__later' + (saved ? ' p-saved_item__action--saved' : '') + '"><svg data-qa="' + (saved ? 'bookmark-filled' : 'bookmark') + '"></svg>' + (saved ? 'Remove from Saved' : 'Add to saved') + '</button></div>');
    const menu = overlay.querySelector('[data-qa="menu_items"]');
    menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') overlay.remove(); });
    menu.addEventListener('click', (event) => {
      if (!event.target.closest('[data-qa="later"]')) return;
      overlay.remove();
      window.__presses[msg.id] = (window.__presses[msg.id] ?? 0) + 1;
      msg.classList.add('c-message_kit__background--labels--later');
    });
  }, window.__menuDelay);
}

for (const msg of document.querySelectorAll('[data-qa="message_container"]')) {
  msg.addEventListener('mouseenter', () => {
    const box = document.createElement('div');
    box.className = 'c-message_actions__container c-message__actions';
    box.style.cssText = 'position:absolute;top:-16px;right:17px;z-index:1';
    box.innerHTML = '<div class="c-message_actions__group" data-qa="message-actions" style="display:flex;width:328px;height:40px;background:#fff">'
      + '<div class="c-message_actions__overflow_item"><button data-qa="add_reaction" style="width:32px;height:32px">+</button></div>'
      + '<div class="c-message_actions__overflow_item"><button data-qa="more_message_actions" style="width:32px;height:32px">...</button></div></div>';
    box.querySelector('[data-qa="add_reaction"]').addEventListener('click', () => openPicker(msg));
    box.querySelector('[data-qa="more_message_actions"]').addEventListener('click', () => openMenu(msg));
    msg.append(box);
  });
  msg.addEventListener('mouseleave', () => msg.querySelector('.c-message_actions__container')?.remove());
}
`;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body style="margin:0">
${message('m1')}
${message('m2')}
<script>${FAKE_SLACK}</script></body></html>`;

const EVENTS = 'window.__events.slice()';
const POPOVERS = `({ pickers: document.querySelectorAll('[data-qa="emoji-picker"]').length, menus: document.querySelectorAll('[data-qa="menu_items"]').length })`;
const TOAST = `document.querySelector('.tabane-bookmarks-toast')?.textContent ?? null`;
const BOOKMARK = (id) => `#${id} [data-tabane-button="bookmark"] button`;
const EMOJI = (id, name) => `#${id} [data-tabane-fixed-emoji="${name}"]`;
const emojiButton = (id, name) => `(() => { const b = document.querySelector('${EMOJI(id, name)}'); return { busy: b.classList.contains('tabane-fixed-emoji-button--busy'), done: b.classList.contains('tabane-fixed-emoji-button--done'), failed: b.classList.contains('tabane-fixed-emoji-button--failed'), title: b.title }; })()`;

test('the fixed emoji row and the bookmark button sit together, do not mix their popovers, and do not hide each other\'s', { skip, timeout: 150_000 }, async () => {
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
    const hover = async (id) => {
      await page.hover(`#${id} .body`);
      await sleep(600);
    };
    const settle = async (check, ms = 5000) => {
      for (let waited = 0; waited < ms; waited += 100) {
        if (await page.evaluate(check)) {
          return true;
        }
        await sleep(100);
      }
      return false;
    };

    // Everything on: the hover buttons that add to the toolbar's group, and the row under it.
    for (const path of ['messageButtons.markdown-link', 'messageButtons.open-tab', 'messageButtons.bookmark', 'fixedEmoji.enabled']) {
      await toggle(path);
    }
    await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ':tada: :+1: :sob:'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(900);
    await page.navigate(SLACK_URL);
    await sleep(2500);

    // (a) one row, one bookmark button, one of each other button, and no two of them overlap.
    const layout = () => page.evaluate(`(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      const group = document.querySelector('#m1 [data-qa="message-actions"]');
      const row = document.querySelector('#m1 .tabane-fixed-emoji');
      return {
        tabane: Array.from(group.querySelectorAll('[data-tabane-button]'), (el) => el.dataset.tabaneButton),
        rows: document.querySelectorAll('#m1 .tabane-fixed-emoji').length,
        rowNames: Array.from(row?.querySelectorAll('[data-tabane-fixed-emoji]') ?? [], (b) => b.dataset.tabaneFixedEmoji),
        group: rect(group),
        row: row && rect(row),
        toolbarButtons: Array.from(group.querySelectorAll('button'), (b) => ({ id: b.closest('[data-tabane-button]')?.dataset.tabaneButton ?? b.dataset.qa, ...rect(b) })),
        rowButtons: Array.from(row?.querySelectorAll('button') ?? [], (b) => ({ id: b.dataset.tabaneFixedEmoji, ...rect(b) })),
      };
    })()`);
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const checkLayout = async (label) => {
      await hover('m1');
      const l = await layout();
      // Each script adds its button when it gets to the toolbar, so the order between them varies.
      assert.deepEqual([...l.tabane].sort(), ['bookmark', 'link', 'markdown', 'markdown-link', 'open-tab'], `${label}: the message buttons, once each`);
      assert.equal(l.rows, 1, `${label}: one row`);
      assert.deepEqual(l.rowNames, ['tada', '+1', 'sob'], `${label}: the row's emoji`);
      const all = [...l.toolbarButtons, ...l.rowButtons];
      for (let i = 0; i < all.length; i += 1) {
        for (let j = i + 1; j < all.length; j += 1) {
          assert.equal(overlaps(all[i], all[j]), false, `${label}: ${all[i].id} overlaps ${all[j].id}`);
        }
      }
      assert.ok(l.row.top >= l.group.bottom - 1, `${label}: the row is under the toolbar (${l.row.top} vs ${l.group.bottom})`);
      assert.ok(l.row.right <= l.group.right + 1, `${label}: the row does not stick out to the right`);
      assert.ok(l.toolbarButtons.every((b) => b.left >= 0 && b.right <= 1200), `${label}: every button is on screen`);
    };
    await checkLayout('first hover');
    await hover('m2');
    await checkLayout('hover again after another message');
    await toggle('messageButtons.bookmark');
    await toggle('messageButtons.bookmark');
    await sleep(600);
    await hover('m2');
    await checkLayout('after switching the bookmark button off and on');

    // (b1) the emoji is under way (the picker waits 1.2 s to list its result) when the bookmark
    // button is pressed: the press is turned away, Slack's menu is never opened, the picker is
    // not closed under the emoji, and the reaction lands.
    await page.evaluate('window.__delay = 1200');
    await hover('m1');
    await page.click(EMOJI('m1', 'tada'));
    await sleep(350);
    assert.equal((await page.evaluate(POPOVERS)).pickers, 1, 'the picker is open while the emoji is under way');
    await page.click(BOOKMARK('m1'));
    await sleep(350);
    assert.equal((await page.evaluate(EVENTS)).at(-1), 'bookmark:busy');
    assert.match(await page.evaluate(TOAST), /前の操作が終わるまで/);
    assert.deepEqual(await page.evaluate(POPOVERS), { pickers: 1, menus: 0 }, 'the bookmark press opened nothing and closed nothing');
    assert.deepEqual(await page.evaluate('window.__presses'), {});
    assert.equal(await settle(`window.__reactions.length === 1 && document.querySelectorAll('[data-qa="emoji-picker"]').length === 0`), true, 'the emoji finished');
    assert.deepEqual(await page.evaluate('window.__reactions.map((r) => r.message + ":" + r.alt)'), ['m1:tada emoji']);
    assert.equal((await page.evaluate(emojiButton('m1', 'tada'))).done, true);
    assert.equal(await page.evaluate('window.__presses.m1 ?? 0'), 0, 'nothing was saved by the turned-away press');
    await page.evaluate('window.__delay = 0');

    // (b2) the bookmark is under way (the menu opens 1 s after the press) when an emoji is
    // pressed: the emoji is turned away with a reason, its picker is never opened, and the
    // bookmark is saved.
    await page.evaluate('window.__menuDelay = 1000');
    await sleep(2600); // the "done" look and the toast of the earlier steps are gone
    await hover('m1');
    await page.click(BOOKMARK('m1'));
    await sleep(350);
    await page.click(EMOJI('m1', '+1'));
    await sleep(350);
    const turnedAway = await page.evaluate(emojiButton('m1', '+1'));
    assert.equal(turnedAway.failed, true, JSON.stringify(turnedAway));
    assert.match(turnedAway.title, /終わるまで/);
    assert.equal((await page.evaluate(POPOVERS)).pickers, 0, 'the emoji press opened no picker');
    assert.equal(await settle(`window.__events.at(-1) === 'bookmark:saved'`), true, 'the bookmark finished');
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1 });
    assert.deepEqual(await page.evaluate('window.__reactions.map((r) => r.message + ":" + r.alt)'), ['m1:tada emoji'], 'no reaction came of the turned-away press');
    assert.deepEqual(await page.evaluate(POPOVERS), { pickers: 0, menus: 0 });

    // Both work again once the other is done.
    await page.evaluate('window.__menuDelay = 0');
    await sleep(2600);
    await hover('m2');
    await page.click(EMOJI('m2', 'sob'));
    assert.equal(await settle(`window.__reactions.length === 2`), true);
    await sleep(300);
    await page.click(BOOKMARK('m2'));
    assert.equal(await settle(`window.__presses.m2 === 1`), true);
    assert.deepEqual(await page.evaluate('window.__presses'), { m1: 1, m2: 1 });
    assert.deepEqual(await page.evaluate('window.__reactions.map((r) => r.message + ":" + r.alt)'), ['m1:tada emoji', 'm2:sob emoji']);

    // (c) the CSS of one does not hide the popover of the other, in the moments both are in force
    // (the bookmark class stays 200 ms after its menu closes). The popovers are built here, so the
    // checks do not wait on a feature to open them; a picker may hold a menu of its own (skin tones).
    const shown = (setup) => page.evaluate(`(() => {
      const root = document.documentElement;
      const made = [];
      const popover = (inner) => { const o = document.createElement('div'); o.className = 'ReactModal__Overlay'; o.innerHTML = '<div class="ReactModal__Content">' + inner + '</div>'; document.body.append(o); made.push(o); return o; };
      const picker = popover('<div data-qa="emoji-picker"><input></div>').querySelector('[data-qa="emoji-picker"]');
      const pickerWithMenu = popover('<div data-qa="emoji-picker"><div data-qa="menu_items">skin tone</div></div>').querySelector('[data-qa="emoji-picker"]');
      const menu = popover('<div data-qa="menu_items"><button data-qa="later">later</button></div>').querySelector('[data-qa="menu_items"]');
      const visible = (el) => { const cs = getComputedStyle(el.closest('.ReactModal__Overlay')); const own = getComputedStyle(el); return cs.opacity !== '0' && cs.pointerEvents !== 'none' && own.opacity !== '0' && own.pointerEvents !== 'none'; };
      (${setup})(root);
      const result = { picker: visible(picker), pickerWithMenu: visible(pickerWithMenu), menu: visible(menu) };
      root.classList.remove('tabane-bookmarks-hide-menu', 'tabane-fixed-emoji-working');
      made.forEach((el) => el.remove());
      return result;
    })()`);
    // Only the bookmark's hiding is in force: a picker, even one holding a menu, stays; a menu goes.
    assert.deepEqual(await shown(`(root) => root.classList.add('tabane-bookmarks-hide-menu')`), { picker: true, pickerWithMenu: true, menu: false });
    // Only the emoji's hiding is in force: pickers go, a menu stays.
    assert.deepEqual(await shown(`(root) => root.classList.add('tabane-fixed-emoji-working')`), { picker: false, pickerWithMenu: false, menu: true });

    assert.deepEqual(consoleLines, []);
  });
});
