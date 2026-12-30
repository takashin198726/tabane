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
body { margin: 0; padding: 40px; background: #fff; font: 15px/1.4 sans-serif; }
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
  <div class="tabane-fixed-emoji" id="row"><div class="c-message_actions__group">${FACES.map((f) => `<button class="${BUTTON} tabane-fixed-emoji-button${f === 'ab' ? ' tabane-fixed-emoji-button--text' : ''}">${f === 'ab' ? f : `<span class="tabane-fixed-emoji-button-glyph">${f}</span>`}</button>`).join('')}</div></div>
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

// The width and height of the painted (non-white) pixels inside each of our buttons.
const INK = (png, scale, across = false) => `(async () => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(png)}), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes]));
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  return Array.from(document.querySelectorAll('#row button'), (button) => {
    const box = button.getBoundingClientRect();
    const x0 = Math.round(box.left * ${scale}), y0 = Math.round(box.top * ${scale}), w = Math.round(box.width * ${scale}), h = Math.round(box.height * ${scale});
    const d = ctx.getImageData(x0, y0, w, h).data;
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    }
    if (${across}) return right < 0 ? [0, 0] : [left / ${scale}, (right + 1) / ${scale}];
    return right < 0 ? [0, 0] : [(right - left + 1) / ${scale}, (bottom - top + 1) / ${scale}];
  });
})()`;

// Where the painted pixels of each button start and end across, in CSS px from the button's left edge.

// Every emoji must be drawn whole inside the 16px content box of its button (8px to 24px across).
// A user's 1x screen showed 👍 and 👀 cut off straight at their right edge, so this draws the row
// twice, once as it is and once with everything outside the content box clipped away, and asks
// for the same painted pixels both times. It covers 👀 (symmetric) and 👍 (drawn to the right edge).
test('no fixed emoji is cut off by its button, at any screen density', { skip, timeout: 120_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ open }) => {
    const page = await open('about:blank');
    await page.answer('https://stand-in.test/*', (url) => (url === SLACK_URL ? PAGE : null));
    await page.navigate(SLACK_URL);
    await sleep(1500);
    const shot = async (scale) => {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 400, deviceScaleFactor: scale, mobile: false });
      await sleep(300);
      const { result: { data } } = await page.send('Page.captureScreenshot', { format: 'png' });
      return page.evaluate(INK(data, scale, true));
    };
    const clipped = [];
    for (const scale of [1, 1.1, 1.2, 1.25, 1.3, 1.4, 1.5, 1.6, 2]) {
      const whole = await shot(scale);
      await page.evaluate(`(() => { const s = document.createElement('style'); s.id = 'clip'; s.textContent = '#row button { clip-path: inset(0 7px 0 7px) !important; }'; document.head.append(s); })()`);
      const cut = await shot(scale);
      await page.evaluate(`document.querySelector('#clip').remove()`);
      const spans = whole.filter((_, i) => FACES[i] !== 'ab');
      const centre = spans.reduce((sum, [l, r]) => sum + (l + r) / 2, 0) / spans.length;
      if (Math.abs(centre - 16) > 1) clipped.push(`${scale}x: the emoji are centred ${centre.toFixed(1)}px across their 32px button, expected 16`);
      FACES.forEach((face, i) => {
        if (face === 'ab') return;
        const [l, r] = whole[i], [cl, cr] = cut[i];
        if (Math.abs(l - cl) > 0.5 || Math.abs(r - cr) > 0.5) clipped.push(`${scale}x ${face}: painted ${l}..${r}px, ${cl}..${cr}px inside the 7..25px box (the 8..24px content box and 1px for anti-aliasing)`);
      });
    }
    assert.deepEqual(clipped, [], 'emoji reach past the content box');
  });
});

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

    // The drawn emoji, not the box: the ink of the glyph, measured in a screenshot, is the size
    // of Slack's 16x16 emoji image (16px) on a 1x and a 2x screen. Apple Color Emoji asked for
    // 16px comes out 20px wide on a 1x screen, which is what a font-size check cannot see.
    for (const scale of [1, 1.1, 1.2, 1.25, 1.3, 1.4, 1.5, 1.6, 1.75, 2]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 400, deviceScaleFactor: scale, mobile: false });
      await sleep(400);
      const { result: { data } } = await page.send('Page.captureScreenshot', { format: 'png' });
      const ink = await page.evaluate(INK(data, scale));
      const [w, h] = ink[FACES.indexOf('🎉')];
      assert.ok(Math.abs(w - 16) <= 1 && Math.abs(h - 16) <= 1, `at ${scale}x 🎉 is drawn ${w}x${h}px, Slack's emoji image is 16x16`);
      const [eyes] = ink[FACES.indexOf('👀')];
      assert.ok(Math.abs(eyes - 16) <= 1, `at ${scale}x 👀 is ${eyes}px wide, expected 16`);
    }
    assert.equal(m.tops.length, 1, 'ten buttons are on one line');
    assert.ok(m.rowBox.width <= 336, `the row is ${m.rowBox.width}px, within its 336px limit`);
    assert.ok(m.rowBox.height <= 4 + 32 + 0.5, `the row is ${m.rowBox.height}px high: the 4px gap and one line`);
  });
});
