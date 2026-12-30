// Loads the extension into a real browser and switches all of its features on, then all off,
// from the options page: on, each leaves its mark on a stand-in Slack page; off, the page is
// exactly what the server sent, the browser is not disguised and a message link stays put.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/switches-browser.test.js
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
const LINK_URL = 'https://acme.slack.com/archives/C0DEV/p1700000000000100';

const row = (name, i) => `<div role="listitem" style="position:absolute;top:${i * 28}px;height:28px"><div class="p-channel_sidebar__channel" data-qa-channel-sidebar-channel-type="channel"><span class="p-channel_sidebar__name" data-qa="${name}">${name}</span></div></div>`;
const message = (id) => `<div data-qa="message_container" id="${id}" style="position:relative;padding:40px 12px"><span data-qa="message_sender_name">Mio</span> <a class="c-timestamp" href="${LINK_URL}">10:02</a>
<div class="c-message_actions__container"><div data-qa="message-actions"><div class="c-message_actions__overflow_item"><button data-qa="add_reaction">+</button></div><div class="c-message_actions__overflow_item"><button data-qa="more_message_actions">...</button></div></div></div></div>`;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title><style>.p-workspace_switcher_prototype { display: none; }</style></head><body>
<div class="p-client_workspace_wrapper"><div class="p-workspace_switcher_prototype">ws</div></div>
<div data-qa="tab_rail_desktop"><div data-qa="tabs_full_width_class" role="tablist"><div><button role="tab" data-qa="tab_rail_browse_button">More</button></div></div></div>
<div class="p-upsell_banner">Start your free trial</div>
<div class="p-channel_sidebar__static_list" style="position:relative;height:100px">${row('proj-web', 0)}${row('proj-docs', 1)}</div>
${message('m1')}
<div data-qa="threads_flexpane"><div class="p-flexpane_header"><button data-qa="close_flexpane">close</button></div>${message('r1')}</div>
<script>window.__sent = document.body.innerHTML;</script></body></html>`;
const OPENER = `<!doctype html><html><body><a href="${SLACK_URL}">use Slack in your browser</a></body></html>`;

// One entry per feature that leaves something in the page.
const MARKS = [
  '.tabane-row',
  '.tabane-glyph--fold',
  '[data-tabane-noise]',
  '#m1 [data-tabane-button="link"]',
  '#m1 [data-tabane-button="open-tab"]',
  '[data-tabane-button="thread-link"]',
  '#m1 [data-tabane-button="bookmark"]',
  '#m1 [data-tabane-button="reminder"]',
  '#m1 .tabane-fixed-emoji',
  '.tabane-bookmarks-rail',
];

test('each feature shows up when switched on, and nothing is left of any when switched off', { skip, timeout: 150_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    const consoleLines = await page.consoleLines();
    await page.answer('https://*.slack.com/*', (url) => (url === SLACK_URL ? PAGE : url === LINK_URL ? OPENER : null));
    await sleep(1500);

    const boxes = () => options.evaluate(`Array.from(document.querySelectorAll('input[type="checkbox"]'), (b) => [b.dataset.path, b.checked])`);
    const click = async (path) => {
      await options.evaluate(`document.querySelector('[data-path="${path}"]').click()`);
      await sleep(400);
    };
    const load = async (url) => {
      await page.navigate('about:blank');
      await sleep(300);
      await page.navigate(url);
      await sleep(3000);
    };
    const userAgent = () => page.evaluate('navigator.userAgent');
    const present = () => page.evaluate(`${JSON.stringify(MARKS)}.filter((selector) => document.querySelector(selector))`);
    const columnStyle = () => page.evaluate(`[getComputedStyle(document.querySelector('.p-client_workspace_wrapper')).marginLeft, getComputedStyle(document.querySelector('.p-workspace_switcher_prototype')).display]`);

    assert.equal((await boxes()).length, 12);
    for (const [path, checked] of await boxes()) {
      if (!checked) {
        await click(path);
      }
    }
    await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ':tada:'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(600);
    await load(SLACK_URL);
    await page.hover('#m1 [data-qa="message_sender_name"]');
    await sleep(1800);
    assert.deepEqual(await present(), MARKS);
    assert.deepEqual(await columnStyle(), ['60px', 'block']);
    assert.match(await userAgent(), /CrOS/);

    // All off, with no Slack tab open. Bottom up: folding goes before the tree disables it.
    await page.navigate('about:blank');
    await sleep(300);
    for (const [path] of (await boxes()).reverse()) {
      await click(path);
    }
    assert.deepEqual((await boxes()).filter(([, checked]) => checked), []);
    assert.equal(await options.evaluate(`document.querySelector('[data-path="grouping.folding"]').disabled && document.querySelector('[data-path="grouping.maxDepth"]').disabled`), true);

    await load(LINK_URL);
    assert.equal(await page.evaluate('location.href'), LINK_URL);

    // The first load only tells the MAIN world script; from the next one it leaves the browser alone.
    await load(SLACK_URL);
    await load(SLACK_URL);
    await page.hover('#m1 [data-qa="message_sender_name"]');
    await sleep(1800);
    assert.doesNotMatch(await userAgent(), /CrOS/);
    assert.equal(await page.evaluate('navigator.userAgentData?.platform === "Chrome OS"'), false);
    assert.deepEqual(await present(), []);
    assert.equal(await page.evaluate('document.body.innerHTML === window.__sent'), true);
    assert.deepEqual(await columnStyle(), ['0px', 'none']);

    await click('openInBrowser.enabled');
    await load(LINK_URL);
    assert.equal(await page.evaluate('location.href'), SLACK_URL);

    assert.deepEqual(consoleLines.filter((line) => line.startsWith('exception') || line.startsWith('error')), []);
  });
});
