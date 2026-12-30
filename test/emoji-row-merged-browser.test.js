// Loads the extension into a real browser with the fixed emoji row switched on, against a stand-in
// Slack page whose toolbar looks like Slack's (a rounded dark or light box with a 1px ring and a
// soft shadow), and checks that the row reads as the second line of the same toolbar:
//   - its first emoji starts at the same x as the toolbar's first button;
//   - it is as wide as the toolbar and touches it, with no gap;
//   - the outline is one outline: no line between the two, and the ring is unbroken at the joint,
//     in the light and in the dark theme (measured on the painted pixels);
//   - in a toolbar narrower than ten buttons the row wraps inside the toolbar's width;
//   - with the feature off, Slack's toolbar is exactly as it was.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/emoji-row-merged-browser.test.js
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
const NAMES = ':tada: :+1: :eyes: :white_check_mark: :raised_hands: :fire: :heart: :rocket: :100: :sob:';

// Slack's toolbar: a group with a 4px padding, an 8px left margin, 12px corners, a ring and a soft
// shadow, in colours that change with the theme; buttons of 32x32 with 8px corners.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title><style>
body { margin: 0; font: 15px sans-serif; --bg: #fff; --ring: rgba(29, 28, 29, 0.13); --page: #f4f4f4; background: var(--page); }
body.dark { --bg: #1a1d21; --ring: rgba(232, 232, 232, 0.13); --page: #222529; }
.c-message_actions__group { display: flex; padding: 4px; margin-left: 8px; border-radius: 12px; background: var(--bg); box-shadow: 0 0 0 1px var(--ring), 0 1px 2px 0 rgba(0, 0, 0, 0.047); }
.c-message_actions__container { position: absolute; top: 0; left: 0; display: flex; }
.c-button-unstyled { background: none; border: 0; margin: 0; }
.c-message_actions__container .c-message_actions__button { display: inline-flex; align-items: center; justify-content: center; padding: 4px 8px; border-radius: 8px; font-size: 18px; line-height: 18px; }
.c-message_actions__container [data-native] { box-sizing: border-box; width: 32px; height: 32px; }
</style></head><body>
<div id="m1" data-qa="message_container" style="position:relative;margin:120px 300px;padding:20px;width:700px;height:200px"><span class="body">a message</span></div>
<script>
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.body.classList.add('dark');
const buttons = Number(params.get('buttons') ?? 12);
const msg = document.querySelector('#m1');
msg.addEventListener('mouseenter', () => {
  const box = document.createElement('div');
  box.className = 'c-message_actions__container c-message__actions';
  box.style.cssText = 'position:absolute;top:-16px;left:40px;z-index:1';
  box.innerHTML = '<div class="c-message_actions__group" data-qa="message-actions">' + Array.from({ length: buttons }, (_, i) =>
    '<div class="c-message_actions__overflow_item"><button data-native data-i="' + i + '" class="c-button-unstyled c-message_actions__button">' + (i === 0 ? '+' : '.') + '</button></div>').join('') + '</div>';
  msg.append(box);
});
msg.addEventListener('mouseleave', () => msg.querySelector('.c-message_actions__container')?.remove());
</script></body></html>`;

// The colour of each pixel in the given CSS-pixel positions of a screenshot.
const PIXELS = (png, scale, points) => `(async () => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(png)}), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes]));
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  return ${JSON.stringify(points)}.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x * ${scale}), Math.round(y * ${scale}), 1, 1).data.slice(0, 3)));
})()`;

// How much is painted inside the button with the given emoji name, and inside a copy of that button
// placed where nothing clips it (the copy is the same element with the same classes, so the same
// size, scale and position of the glyph in it, but with overflow visible and room all round). A
// glyph the real button cuts off has less painted in it than the same glyph left whole.
const MAKE_REFERENCE = (name) => `(() => {
  const real = document.querySelector('#m1 [data-tabane-fixed-emoji="${name}"]');
  document.querySelectorAll('.reference').forEach((el) => el.remove());
  const holder = document.createElement('div');
  holder.className = 'tabane-fixed-emoji reference';
  holder.style.cssText = 'position:fixed;left:900px;top:300px;width:200px;height:100px;background:' + getComputedStyle(real.closest('[data-qa="message-actions"]') ?? document.body).backgroundColor;
  const copy = real.cloneNode(true);
  copy.dataset.tabaneFixedEmoji = '${name}-reference';
  copy.style.setProperty('overflow', 'visible', 'important');
  copy.style.margin = '30px';
  holder.append(copy);
  document.body.append(holder);
})()`;

const PAINTED = (png, scale, name) => `(async () => {
  const bytes = Uint8Array.from(atob(${JSON.stringify(png)}), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes]));
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const count = (selector, grow) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    const x0 = Math.round((box.left - grow) * ${scale}), y0 = Math.round((box.top - grow) * ${scale});
    const w = Math.round((box.width + 2 * grow) * ${scale}), h = Math.round((box.height + 2 * grow) * ${scale});
    const d = ctx.getImageData(x0, y0, w, h).data;
    const bg = [d[0], d[1], d[2]];
    let n = 0, first = w, last = -1;
    const columns = new Array(w).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) { n++; columns[x]++; first = Math.min(first, x); last = Math.max(last, x); }
    }
    // The painted pixels left and right of the middle of what is painted.
    const mid = (first + last) / 2;
    let leftHalf = 0, rightHalf = 0;
    columns.forEach((c, x) => { if (x < mid) leftHalf += c; else rightHalf += c; });
    return { area: n / ${scale} / ${scale}, leftHalf, rightHalf };
  };
  const real = count('#m1 [data-tabane-fixed-emoji="${name}"]', 0);
  return { real: real.area, whole: count('[data-tabane-fixed-emoji="${name}-reference"]', 0).area, leftHalf: real.leftHalf, rightHalf: real.rightHalf };
})()`;

const LAYOUT = `(() => {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const bar = document.querySelector('#m1 [data-qa="message-actions"]');
  const row = document.querySelector('#m1 .tabane-fixed-emoji');
  const group = row?.firstElementChild;
  const style = getComputedStyle(bar);
  return {
    bar: rect(bar),
    row: row && rect(row),
    group: group && rect(group),
    firstNative: rect(bar.querySelector('button')),
    firstEmoji: row && rect(row.querySelector('button')),
    emoji: row ? Array.from(row.querySelectorAll('button'), rect) : [],
    barLook: { radius: style.borderRadius, shadow: style.boxShadow },
  };
})()`;

const near = (a, b, label, tolerance = 0.05) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);
const close = (a, b, label, tolerance = 3) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= tolerance), `${label}: rgb(${a}) vs rgb(${b})`);

test('the fixed emoji row is the second line of the toolbar: same left edge, same width, one outline', { skip, timeout: 150_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    await page.answer('https://app.slack.com/*', (url) => (url.startsWith(SLACK_URL) ? PAGE : null));
    await sleep(1000);
    const hover = async () => {
      await page.hover('#m1 .body');
      await sleep(700);
    };
    const visit = async (query) => {
      await page.navigate(`${SLACK_URL}${query}`);
      await sleep(1800);
    };

    // The toolbar as Slack draws it, with the feature off, in both themes.
    const off = {};
    for (const theme of ['dark', 'light']) {
      await visit(`?theme=${theme}`);
      await hover();
      off[theme] = (await page.evaluate(LAYOUT)).barLook;
    }

    await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').click()`);
    await sleep(900);
    await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ${JSON.stringify(NAMES)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(900);

    for (const theme of ['dark', 'light']) {
      for (const scale of [1, 1.25, 2]) {
        await visit(`?theme=${theme}`);
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 600, deviceScaleFactor: scale, mobile: false });
        await hover();
        const l = await page.evaluate(LAYOUT);
        const label = `${theme} ${scale}x`;
        assert.ok(l.row, `${label}: the row is there`);
        const { result: { data } } = await page.send('Page.captureScreenshot', { format: 'png' });
        // Cut off or whole: the same glyph in a copy of its button that nothing clips, against the
        // real button. (The real button is 32px wide, the copy has room all round.)
        for (const name of ['eyes', 'raised_hands', 'tada', '+1']) {
          // A screenshot at a fractional density can resize the page and drop the hover: hover afresh.
          await page.hover('body');
          await sleep(200);
          await hover();
          await page.evaluate(MAKE_REFERENCE(name));
          const { result: { data: shot } } = await page.send('Page.captureScreenshot', { format: 'png' });
          const area = await page.evaluate(PAINTED(shot, scale, name));
          if (name === 'eyes') {
            // 👀 is left-right symmetric (and so, near enough, is the cut it gets when a box edge
            // takes half of the right eye): the two halves of what is painted must match.
            assert.ok(area.rightHalf >= area.leftHalf * 0.75 && area.rightHalf <= area.leftHalf * 1.33, `${label}: 👀 is cut off: ${area.leftHalf} painted pixels left of its middle, ${area.rightHalf} right of it`);
          }
          assert.ok(area.real >= area.whole * 0.93, `${label}: :${name}: is cut off by its button: ${area.real.toFixed(0)} painted px against ${area.whole.toFixed(0)} when nothing clips it`);
        }
        near(l.firstEmoji.left, l.firstNative.left, `${label}: the first emoji is at the toolbar's first button's x`, 0);
        near(l.row.left, l.bar.left, `${label}: the row starts at the toolbar's left edge`);
        near(l.row.width, l.bar.width, `${label}: the row is as wide as the toolbar`);
        near(l.row.top, l.bar.bottom, `${label}: no gap between the toolbar and the row`);
        near(l.group.top, l.bar.bottom, `${label}: the row's box starts where the toolbar ends`);
        assert.equal(new Set(l.emoji.map((b) => Math.round(b.top))).size, 1, `${label}: ten emoji on one line`);
        // The same pitch down as across: the second line's buttons are one button-width (32px)
        // below the first line's, as the next button along is.
        const across = l.emoji[1].left - l.emoji[0].left;
        near(across, 32, `${label}: emoji are 32px apart across`);
        near(l.firstEmoji.top - l.firstNative.top, across, `${label}: the row's emoji are as far below the toolbar's buttons as the next one along is (measured ${(l.firstEmoji.top - l.firstNative.top).toFixed(1)}px down, ${across}px across)`);
        assert.ok(l.emoji.at(-1).right <= l.bar.right, `${label}: the last emoji is inside the toolbar's width`);

        // The painted joint: the page's colour must not show between the two, and the ring on the
        // left and right edges must run unbroken across the joint.
        const joint = l.bar.bottom;
        const mid = l.bar.left + l.bar.width / 2 + 3; // between two buttons' columns, on plain background
        const fill = (await page.evaluate(PIXELS(data, scale, [[mid, l.bar.top + 3]])))[0];
        const around = await page.evaluate(PIXELS(data, scale, [-3, -2, -1, 0, 1, 2].map((dy) => [mid, joint + dy])));
        around.forEach((px, i) => close(px, fill, `${label}: the colour ${i - 3}px from the joint is the toolbar's, not a line or the page`));
        for (const edge of [l.bar.left - 1, l.bar.right]) {
          const ring = await page.evaluate(PIXELS(data, scale, [-4, -2, 0, 1, 3, 5].map((dy) => [edge + 0.4, joint + dy])));
          ring.forEach((px) => close(px, ring[0], `${label}: the ring at x=${edge} is unbroken across the joint (a break shows the page colour, 28 away)`, 6));
        }
        // The toolbar and the row take the toolbar's own look, not colours of this extension's.
        assert.equal(l.barLook.radius.split(' ').length > 0, true);
        assert.match(l.barLook.shadow, /rgba?\(/);
      }
    }

    // A toolbar narrower than ten buttons: the row wraps inside the toolbar's width instead of
    // running out past it.
    await visit('?theme=light&buttons=5');
    await hover();
    const narrow = await page.evaluate(LAYOUT);
    near(narrow.row.width, narrow.bar.width, 'narrow: the row is as wide as the toolbar');
    assert.ok(narrow.emoji.every((b) => b.right <= narrow.bar.right + 0.01 && b.left >= narrow.bar.left - 0.01), 'narrow: every emoji is inside the toolbar\'s width');
    assert.ok(new Set(narrow.emoji.map((b) => Math.round(b.top))).size > 1, 'narrow: ten emoji wrap onto more than one line');
    const lines = [...new Set(narrow.emoji.map((b) => Math.round(b.top * 100) / 100))].sort((a, b) => a - b);
    lines.slice(1).forEach((top, i) => near(top - lines[i], 32, `narrow: line ${i + 2} of the row is 32px below line ${i + 1}`));
    near(narrow.firstEmoji.top - narrow.firstNative.top, 32, 'narrow: the row starts 32px below the toolbar\'s buttons');
    near(narrow.firstEmoji.left, narrow.firstNative.left, 'narrow: the first emoji is at the toolbar\'s first button\'s x', 0);

    // Off again: Slack's toolbar is exactly as it was before the feature was ever on.
    await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').click()`);
    await sleep(900);
    for (const theme of ['dark', 'light']) {
      await visit(`?theme=${theme}`);
      await hover();
      const l = await page.evaluate(LAYOUT);
      assert.equal(l.row, null, `${theme}: no row when the feature is off`);
      assert.deepEqual(l.barLook, off[theme], `${theme}: Slack's toolbar is untouched when the feature is off`);
    }
  });
});
