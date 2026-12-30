// Loads the extension into a real browser and checks the reminder button (src/reminder.js)
// against a stand-in Slack page that imitates what was read in the sandbox on 2026-12-30:
// the message's "More actions" menu has an item data-qa="remind_me" (aria-haspopup) whose
// submenu of times opens when the pointer comes onto the item (not on a click), both menus are
// popovers in .ReactModal__Overlay, and Escape on a menu closes it.
//
// The button must open the list of times and leave it open; pick no time; say so when it cannot;
// not hold the one-popover-at-a-time claim while the user chooses; and be off until switched on.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/reminder-browser.test.js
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

// m1 works; m2 "More actions" opens nothing; m3 a menu without the reminder item; m4 an item
// whose submenu never opens.
const message = (id) => `<div data-qa="message_container" id="${id}" style="position:relative;margin:60px 300px;padding:12px;width:600px;height:60px">
<span data-qa="message_sender_name">Haru</span> message ${id}
<div class="c-message_actions__group" data-qa="message-actions" style="position:absolute;top:-16px;right:0;display:flex"><div class="c-message_actions__overflow_item"><button data-qa="add_to_later_todos">to-do</button></div><div class="c-message_actions__overflow_item"><button data-qa="more_message_actions">more</button></div></div></div>`;

const FAKE_SLACK = `
window.__picked = [];
const popover = (html) => {
  const overlay = document.createElement('div');
  overlay.className = 'ReactModal__Overlay';
  overlay.innerHTML = '<div class="ReactModal__Content popover c-popover__content"><div data-qa="menu_items" role="menu" tabindex="-1">' + html + '</div></div>';
  const menu = overlay.querySelector('[data-qa="menu_items"]');
  menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') overlay.remove(); });
  menu.addEventListener('click', (event) => { const b = event.target.closest('button'); if (b && b.dataset.time) window.__picked.push(b.dataset.time); });
  document.body.append(overlay);
  return { overlay, menu };
};
document.addEventListener('click', (event) => {
  const more = event.target.closest('[data-qa="more_message_actions"]');
  if (!more) return;
  const id = more.closest('[data-qa="message_container"]').id;
  if (id === 'm2') return;
  const remind = id === 'm3' ? '' : '<button data-qa="remind_me" role="menuitem" aria-haspopup="true" id="remind-' + id + '">Add a reminder</button>';
  const { menu } = popover('<button data-qa="later" role="menuitem">Add to saved</button>' + remind);
  const item = menu.querySelector('[data-qa="remind_me"]');
  // Opens on the pointer coming onto the item: hover, not click.
  item?.addEventListener('mouseenter', () => {
    if (id === 'm4' || document.querySelectorAll('[data-qa="menu_items"]').length > 1) return;
    popover(['In 30 mins', 'In 1 hour', 'In 3 hours', 'Tomorrow at 9:00 AM', 'Custom…'].map((t) => '<button data-qa="menu_item_button" data-time="' + t + '">' + t + '</button>').join(''));
  });
});
document.addEventListener('tabane:reminder', (event) => (window.__outcome = event.detail.outcome));
`;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body>
${['m1', 'm2', 'm3', 'm4'].map(message).join('\n')}
<script>${FAKE_SLACK}</script></body></html>`;

test('the reminder button opens Slack\'s list of times, leaves it open, and picks nothing', { skip, timeout: 120_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? PAGE : null));
    await sleep(1500);
    const hover = async (id) => {
      await page.evaluate(`document.getElementById('${id}').scrollIntoView({ block: 'center' })`);
      await page.hover(`#${id} [data-qa="message_sender_name"]`);
      await sleep(500);
    };
    const menus = () => page.evaluate(`document.querySelectorAll('[data-qa="menu_items"]').length`);
    const toast = () => page.evaluate(`document.querySelector('.tabane-reminder-toast')?.textContent ?? null`);
    const claim = () => page.evaluate(`document.documentElement.getAttribute('data-tabane-exclusive')`);
    const press = async (id) => {
      await page.evaluate(`window.__outcome = null`);
      await hover(id);
      await page.click(`#${id} [data-tabane-button="reminder"] button`);
      await sleep(1800);
      return page.evaluate('window.__outcome');
    };
    const escape = () => page.evaluate(`[...document.querySelectorAll('[data-qa="menu_items"]')].reverse().forEach((m) => m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))`);

    // Off by default: no button.
    await page.navigate(SLACK_URL);
    await sleep(1200);
    await hover('m1');
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-tabane-button="reminder"]').length`), 0, 'off by default: no button');
    // The options page offers the switch, off.
    assert.equal(await options.evaluate(`document.querySelector('[data-path="messageButtons.reminder"]')?.checked`), false);
    await options.evaluate(`document.querySelector('[data-path="messageButtons.reminder"]').click()`);
    await sleep(900);

    // On: the button is in the toolbar, before "More actions".
    await hover('m1');
    assert.equal(await page.evaluate(`document.querySelector('#m1 [data-tabane-button="reminder"]').nextElementSibling.querySelector('[data-qa="more_message_actions"]') !== null`), true, 'the button sits before More actions');

    // Pressed: both menus are up, nothing is picked, and the claim is not held while the list is open.
    assert.equal(await press('m1'), 'opened');
    assert.equal(await menus(), 2, 'the menu and its list of times are open');
    assert.deepEqual(await page.evaluate('window.__picked'), [], 'no time was picked');
    assert.equal(await page.evaluate(`[...document.querySelectorAll('[data-time]')].length`), 5, 'the list is Slack\'s own five times');
    assert.equal(await claim(), null, 'the one-popover claim is let go once the list is up');
    assert.equal(await toast(), null, 'no message when it worked');
    // Still open a while later, and Escape closes it as it would any menu.
    await sleep(2500);
    assert.equal(await menus(), 2, 'left open until the user closes it');
    await escape();
    await sleep(300);
    assert.equal(await menus(), 0, 'Escape closes both');

    // Pressed again while open: a fresh open, not two stacked.
    assert.equal(await press('m1'), 'opened');
    assert.equal(await press('m1'), 'opened');
    assert.equal(await menus(), 2, 'two presses leave one menu and its list');
    await escape();
    await sleep(300);

    // Failures press nothing, leave no menu open, and say so.
    assert.equal(await press('m2'), 'no-menu');
    assert.match(await toast(), /「その他」メニューが開きませんでした/);
    assert.equal(await press('m3'), 'no-item');
    assert.match(await toast(), /「リマインダーを追加する」がありません/);
    assert.equal(await menus(), 0, 'no menu left open after no-item');
    assert.equal(await press('m4'), 'no-submenu');
    assert.match(await toast(), /時刻の一覧が開きませんでした/);
    assert.equal(await menus(), 0, 'no menu left open after no-submenu');
    assert.deepEqual(await page.evaluate('window.__picked'), [], 'still no time picked');
    assert.equal(await claim(), null, 'the claim is released after a failure too');

    // Turned off again: the button goes.
    await options.evaluate(`document.querySelector('[data-path="messageButtons.reminder"]').click()`);
    await sleep(900);
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-tabane-button="reminder"]').length`), 0, 'off again: the button is gone');
  });
});
