// The options page says so when the fixed emoji list has names but the box above it is not ticked:
// nothing shows on the toolbar then, and "N / 10" alone reads as if the feature were broken. The
// notice changes with the checkbox and the list without reloading the page, shows only in that
// state, and sits alongside the notes about names that were cut or could not be read.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/options-fixed-emoji-off-notice-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. Slack is never contacted.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const OFF_NOTICE = /いまは OFF のため表示されません。上のチェックを入れると表示されます/;

test('the options page says a typed emoji list is not shown while the box is off', { skip, timeout: 90_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    await sleep(1200);
    const status = () => options.evaluate(`(() => { const el = document.getElementById('fixed-emoji-status'); return { text: el.textContent, role: el.getAttribute('role'), off: el.hasAttribute('data-off'), weight: getComputedStyle(el).fontWeight }; })()`);
    const setList = async (text) => {
      await options.evaluate(`(() => { const el = document.querySelector('#fixed-emoji-input'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await sleep(800);
    };
    const toggle = async () => {
      await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').click()`);
      await sleep(800);
    };

    // The defaults: off and empty. The note is the plain one.
    let s = await status();
    assert.equal(s.role, 'status');
    assert.doesNotMatch(s.text, OFF_NOTICE, 'empty and off: no notice');
    assert.match(s.text, /0 \/ 10 個.*空のあいだは何も表示しません/);

    // Names typed, box off: the notice.
    await setList(':tada:');
    s = await status();
    assert.match(s.text, /1 \/ 10 個/);
    assert.match(s.text, OFF_NOTICE, 'names listed and off: the notice shows');
    assert.equal(s.off, true);
    assert.ok(Number(s.weight) >= 600, `the notice is bold, besides the words (font-weight ${s.weight})`);
    assert.equal(s.role, 'status', 'still a status region');

    // Box ticked: back to the plain count, with no page reload.
    await toggle();
    s = await status();
    assert.doesNotMatch(s.text, OFF_NOTICE, 'on: no notice');
    assert.equal(s.off, false);
    assert.match(s.text, /^1 \/ 10 個$/);

    // Ticked off again: the notice is back.
    await toggle();
    assert.match((await status()).text, OFF_NOTICE, 'off again: the notice is back');

    // Emptied while off: the empty-list note, no notice.
    await setList('');
    s = await status();
    assert.doesNotMatch(s.text, OFF_NOTICE, 'emptied: no notice');
    assert.match(s.text, /空のあいだは何も表示しません/);

    // Too many and an unreadable word, while off: all three notes are in the one status, readable.
    await setList('👍 🎉 :sob: a1 a2 a3 a4 a5 a6 a7 a8 a9 🦄');
    s = await status();
    assert.match(s.text, /10 \/ 10 個.*いまは OFF のため表示されません。上のチェックを入れると表示されます.*2 個は使いません.*読み取れず外した: 🦄/);

    // Nothing was switched on by typing.
    assert.equal(await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').checked`), false);
  });
});
