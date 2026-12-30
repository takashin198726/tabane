// The options page as a page to operate: what only refines a switched-off feature cannot be
// changed, the switches work from the keyboard, a failed save is said and taken back, nothing
// sticks out sideways at 360px, and the text can be read in the light and the dark theme.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/options-layout-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. Slack is never contacted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));

const withOptions = (run) =>
  withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    await sleep(1200);
    await run(options);
  });

const control = (path) => `[data-path="${path}"]`;
const state = (path) => `(() => { const el = document.querySelector('${control(path)}'); return { checked: el.checked, disabled: el.disabled }; })()`;
const stored = (key) => `chrome.storage.sync.get('${key}').then((all) => all['${key}'] ?? null)`;
const press = async (tab, key, code, keyCode, text) => {
  await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, text });
  await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
};

test('what refines a switched-off tree is shown but cannot be changed; the emoji list still can', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    const shown = (path) => options.evaluate(`document.querySelector('${control(path)}').getClientRects().length > 0`);
    for (const path of ['grouping.folding', 'grouping.maxDepth']) {
      assert.equal((await options.evaluate(state(path))).disabled, false);
    }
    await options.click(control('grouping.enabled'));
    await sleep(600);
    for (const path of ['grouping.folding', 'grouping.maxDepth']) {
      assert.equal((await options.evaluate(state(path))).disabled, true, path);
      assert.equal(await shown(path), true, `${path} is still on the page`);
    }
    assert.equal((await options.evaluate(state('fixedEmoji.emoji'))).disabled, false);
  });
});

test('a switch is reached with Tab, shows the focus, and turns with Space', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    await options.send('Page.bringToFront');
    await press(options, 'Tab', 'Tab', 9);
    const focused = await options.evaluate(`(() => { const el = document.activeElement; const css = getComputedStyle(el); return { path: el.dataset.path, outline: css.outlineStyle, width: parseFloat(css.outlineWidth) }; })()`);
    assert.equal(focused.path, 'grouping.enabled');
    assert.notEqual(focused.outline, 'none');
    assert.ok(focused.width >= 2, `outline ${focused.width}px`);
    await press(options, ' ', 'Space', 32, ' ');
    await sleep(600);
    assert.equal((await options.evaluate(state('grouping.enabled'))).checked, false);
    assert.equal((await options.evaluate(stored('grouping'))).enabled, false);
  });
});

test('pressing a row turns its switch; opening its details does not', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    const column = 'workspaceSwitcher.column';
    await options.click('#d-column');
    await sleep(600);
    assert.equal((await options.evaluate(state(column))).checked, false);
    await options.click('li:has(#d-column) summary');
    await sleep(600);
    assert.equal(await options.evaluate(`document.querySelector('li:has(#d-column) details').open`), true);
    assert.equal((await options.evaluate(state(column))).checked, false, 'as it was');
  });
});

test('a change that cannot be saved is said in its row and taken back', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    const rowError = (path) => options.evaluate(`(() => { const el = document.querySelector('${control(path)}').closest('.row').querySelector('.error'); return el && { role: el.getAttribute('role'), text: el.textContent }; })()`);
    await options.evaluate(`(window.__set = chrome.storage.sync.set.bind(chrome.storage.sync), chrome.storage.sync.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded')), true)`);

    await options.click(control('messageButtons.link'));
    await sleep(600);
    assert.equal((await options.evaluate(state('messageButtons.link'))).checked, true, 'back to on');
    assert.deepEqual(await rowError('messageButtons.link'), { role: 'alert', text: '保存できませんでした。元の状態に戻しました' });

    await options.evaluate(`(() => { const el = document.querySelector('${control('grouping.maxDepth')}'); el.value = '1'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(600);
    assert.equal(await options.evaluate(`document.querySelector('${control('grouping.maxDepth')}').value`), '3');

    // What was typed is not thrown away.
    await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ':tada:'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(600);
    assert.equal(await options.evaluate(`document.querySelector('#fixed-emoji-input').value`), ':tada:');
    assert.match((await rowError('fixedEmoji.emoji')).text, /保存できませんでした。入力は残してあります/);

    // Once a save works again, the notice of that row goes.
    await options.evaluate(`(chrome.storage.sync.set = window.__set, true)`);
    await options.click(control('messageButtons.link'));
    await sleep(600);
    assert.equal(await rowError('messageButtons.link'), null);
    assert.equal((await options.evaluate(stored('messageButtons'))).link, false);
  });
});

// Every details open, and the longest things the page can be made to say: an unreadable word
// with nowhere to break, and the error of a failed save.
const fillTheWorstCase = async (options) => {
  await options.evaluate(`document.querySelectorAll('details').forEach((el) => (el.open = true))`);
  await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ':tada: ' + 'x'.repeat(120); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(600);
  await options.evaluate(`(chrome.storage.sync.set = () => Promise.reject(new Error('full')), true)`);
  await options.click(control('messageButtons.link'));
  await sleep(600);
};

test('nothing sticks out sideways at 360px', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    await options.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: false });
    await fillTheWorstCase(options);
    assert.match(await options.evaluate(`document.getElementById('fixed-emoji-status').textContent`), /x{120}/);
    // The page is longer than the window: where the scrollbar takes room, less than 360px is left.
    const { scrollWidth, clientWidth } = await options.evaluate(`({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`);
    assert.ok(scrollWidth <= clientWidth, `content ${scrollWidth}px in ${clientWidth}px`);
    const outside = await options.evaluate(`Array.from(document.querySelectorAll('body *:not(.hidden)')).filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > document.documentElement.clientWidth + 0.5 || r.left < -0.5); }).map((el) => el.tagName + '.' + el.className)`);
    assert.deepEqual(outside, []);
  });
});

// Contrast ratios (WCAG 2) of every piece of text against what is behind it, and of the
// switches against their card.
const CONTRASTS = `(() => {
  const rgba = (colour) => colour.match(/[\\d.]+/g).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [hi, lo] = [lum(rgba(a)), lum(rgba(b))].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const behind = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (rgba(c)[3] !== 0) return c; } throw new Error('no background'); };
  const texts = [];
  for (const el of document.querySelectorAll('body *:not(.hidden, option, script)')) {
    const own = Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim());
    if (own && el.getClientRects().length > 0) texts.push({ what: el.textContent.trim().slice(0, 30), ratio: ratio(getComputedStyle(el).color, behind(el)) });
  }
  const input = document.querySelector('#fixed-emoji-input');
  texts.push({ what: 'placeholder', ratio: ratio(getComputedStyle(input, '::placeholder').color, behind(input)) });
  const switches = Array.from(document.querySelectorAll('[role="switch"]'), (el) => ({ what: el.dataset.path, ratio: ratio(getComputedStyle(el).borderTopColor, behind(el.parentElement)) }));
  return { texts, switches, page: getComputedStyle(document.body).backgroundColor };
})()`;

test('the text and the switches can be made out in the light and the dark theme', { skip, timeout: 90_000 }, async () => {
  await withOptions(async (options) => {
    await fillTheWorstCase(options);
    const pages = new Set();
    for (const scheme of ['light', 'dark']) {
      await options.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await sleep(600);
      const { texts, switches, page } = await options.evaluate(CONTRASTS);
      pages.add(page);
      assert.ok(texts.length > 40, `${texts.length} texts`);
      assert.deepEqual(texts.filter((t) => t.ratio < 4.5), [], `${scheme}: text under 4.5:1`);
      assert.deepEqual(switches.filter((s) => s.ratio < 3), [], `${scheme}: switch under 3:1`);
    }
    assert.equal(pages.size, 2, 'the two themes differ');
  });
});
