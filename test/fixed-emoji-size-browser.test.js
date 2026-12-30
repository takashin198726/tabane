// The fixed emoji buttons are the same size as Slack's own one-click reaction buttons in the
// hover toolbar: a 32x32 box, padding 4px 8px, radius 8px, an emoji drawn at 16px (Slack's emoji
// image is 16x16). Slack's own rule gives its buttons font-size 18px, which used to win over
// ours and made each of our buttons 37px wide (the glyph is text, so it sets the width).
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/fixed-emoji-size-browser.test.js
//
// The stand-in page reproduces the part of Slack's styling that matters (computed values read
// from Slack's toolbar: button 32x32, padding 4px 8px, radius 8px, font-size 18px, line-height
// 18px, a 16x16 emoji image) and loads src/fixed-emoji.css as it is. Skipped without
// TABANE_TEST_BROWSER. Slack is never contacted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
// Not a Slack address, so the extension's own scripts leave the page (and its row) alone.
const SLACK_URL = 'https://stand-in.test/size';
const CSS = readFileSync(new URL('../src/fixed-emoji.css', import.meta.url), 'utf8');

const BUTTON = 'c-button-unstyled c-message_actions__button c-message_actions__emoji_button';
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const FACES = ['👍', '🎉', '👀', '✅', '🙌', '🔥', '❤️', '🚀', '💯', 'ab'];

const PAGE = `<!doctype html><html lang="ja-JP"><head><meta charset="utf-8"><title>stand-in</title><style>
body { margin: 0; padding: 40px; font: 15px/1.4 sans-serif; }
.c-button-unstyled { background: none; border: 0; margin: 0; cursor: pointer; }
/* Slack's own look for toolbar buttons; more specific than a single class, like Slack's. */
.c-message_actions__container .c-message_actions__button { display: inline-flex; align-items: center; justify-content: center; padding: 4px 8px; border-radius: 8px; font-size: 18px; line-height: 18px; }
.c-message_actions__container #slack { box-sizing: border-box; width: 32px; height: 32px; } /* Slack sizes its own buttons; ours get no such rule */
.c-emoji__small { width: 16px; height: 16px; }
.c-message_actions__container { position: relative; width: 400px; }
.c-message_actions__group { display: flex; }
${CSS}
</style></head><body>
<div class="c-message_actions__container">
  <div class="c-message_actions__group" id="native"><button class="${BUTTON}" id="slack"><img class="c-emoji c-emoji__small" src="${PIXEL}"></button></div>
  <div class="tabane-fixed-emoji" id="row"><div class="c-message_actions__group">${FACES.map((f) => `<button class="${BUTTON} tabane-fixed-emoji-button${f === 'ab' ? ' tabane-fixed-emoji-button--text' : ''}">${f}</button>`).join('')}</div></div>
</div></body></html>`;

const MEASURE = `(() => {
  const read = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return { width: box.width, height: box.height, padding: style.padding, radius: style.borderRadius, fontSize: style.fontSize };
  };
  const row = document.querySelector('#row');
  return {
    slack: read(document.querySelector('#slack')),
    buttons: Array.from(row.querySelectorAll('button'), read),
    rowBox: row.getBoundingClientRect().toJSON(),
    tops: Array.from(new Set(Array.from(row.querySelectorAll('button'), (b) => Math.round(b.getBoundingClientRect().top)))),
  };
})()`;

test('the fixed emoji buttons are the size of Slack\'s own reaction buttons, and ten fit on one line', { skip, timeout: 60_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ open }) => {
    const page = await open('about:blank');
    await page.answer('https://stand-in.test/*', (url) => (url === SLACK_URL ? PAGE : null));
    await page.navigate(SLACK_URL);
    await sleep(1500);

    const m = await page.evaluate(MEASURE);
    assert.deepEqual([m.slack.width, m.slack.height], [32, 32], 'the stand-in reproduces Slack\'s 32x32 button');
    m.buttons.forEach((b, i) => {
      assert.equal(`${b.width}x${b.height}`, `${m.slack.width}x${m.slack.height}`, `button ${i} (${FACES[i]}) is ${b.width}x${b.height}, Slack's is ${m.slack.width}x${m.slack.height}`);
      assert.equal(b.padding, m.slack.padding, `button ${i} padding`);
      assert.equal(b.radius, m.slack.radius, `button ${i} radius`);
      if (FACES[i] !== 'ab') {
        assert.equal(b.fontSize, '16px', `button ${i}: the emoji is drawn at the 16px of Slack's emoji image`);
      }
    });
    assert.equal(m.buttons.length, 10);
    assert.equal(m.tops.length, 1, 'ten buttons are on one line');
    assert.ok(m.rowBox.width <= 336, `the row is ${m.rowBox.width}px, within its 336px limit`);
    assert.ok(m.rowBox.height <= 4 + 32 + 0.5, `the row is ${m.rowBox.height}px high: the 4px gap and one line`);
  });
});
