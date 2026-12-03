// Loads the extension into a real browser and checks what the unit tests cannot reach: the
// options page and the mention menu, which read rosters through src/lib/roster-sources.js.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. The browser must honour --load-extension (Chrome for
// Testing or Chromium; branded Chrome does not). Slack is never contacted: the request for
// https://app.slack.com/client/T0AAA/C0AAA is answered here with a page that holds a composer
// and three mentions. Slack's editor is not there, so expanding a roster is not covered.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const SLACK_URL = 'https://app.slack.com/client/T0AAA/C0AAA';

const ROS = { id: 'U0ROS', label: '@Rosario' };
const TIM = { id: 'U0TIM', label: '@Tim Guest' };
const ELI = { id: 'W0ELI', label: '@イライザ' };
const HOSTILE = '<img src=x onerror="window.__pwn=1">';

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body>
<div style="height:300px"></div>
<div class="ql-editor" contenteditable="true" style="padding:20px"><p>
${[ROS, TIM, ELI].map(({ id, label }) => `<ts-mention data-id="${id}" data-label="${label}" spellcheck="false">${label}</ts-mention>`).join('\n')}
</p></div></body></html>`;

const ROWS = `Array.from(document.querySelectorAll('#rosters li'), (li) => ({
  name: li.querySelector('strong')?.textContent ?? null,
  text: li.textContent,
  origin: li.querySelector('.origin')?.textContent ?? null,
  canDelete: Boolean(li.querySelector('button')),
}))`;
const MENU = `(() => {
  const menu = document.querySelector('.tabane-mention-menu');
  return menu && {
    items: Array.from(menu.querySelectorAll('.tabane-mention-menu__item'), (item) => ({
      text: Array.from(item.children, (child) => child.textContent),
      data: Object.keys(item.dataset).sort(),
    })),
    action: menu.querySelector('.tabane-mention-menu__action')?.textContent ?? null,
    note: menu.querySelector('.tabane-mention-menu__note')?.textContent ?? null,
  };
})()`;
const INJECTED = `({ images: document.querySelectorAll('img').length, pwned: window.__pwn ?? null })`;

// Hands run() the options page and the stand-in Slack page of a browser with the extension in
// extensionDir loaded.
async function withExtension(extensionDir, run) {
  await withBrowser({ binary: BROWSER, extensionDir }, async ({ extensionId, open }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    const consoleLines = await page.consoleLines();
    await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? PAGE : null));
    const click = async (selector) => {
      await page.click(selector);
      await sleep(700);
    };
    await run({
      options,
      page,
      click,
      consoleLines,
      type: page.type,
      key: async (name, code) => {
        await page.key(name, code);
        await sleep(700);
      },
      openSlack: async () => {
        await page.navigate(SLACK_URL);
        await sleep(2500);
      },
      menuFor: async (userId) => {
        await click(`ts-mention[data-id="${userId}"]`);
        return page.evaluate(MENU);
      },
    });
  });
}

const store = (rosters) => `chrome.storage.local.set(${JSON.stringify(rosters)}).then(() => 'stored')`;

test('the options page and the menu show, save and delete the rosters the user saved', { skip, timeout: 90_000 }, async () => {
  await withExtension(REPO, async ({ options, page, click, key, type, openSlack, menuFor, consoleLines }) => {
    await sleep(1500);
    assert.deepEqual(await options.evaluate(ROWS), []);
    assert.equal(await options.evaluate(`document.querySelector('[data-path="grouping.enabled"]').checked`), true);

    await options.evaluate(store({
      'roster:T0AAA:support': { name: 'support', members: [ROS, TIM] },
      'roster:T0AAA:broken': { name: 'broken', members: [ROS] },
      'roster:T0BBB:elsewhere': { name: 'elsewhere', members: [ROS, TIM] },
      [`roster:T0AAA:${HOSTILE}`]: { name: HOSTILE, members: [TIM, { id: 'U0HOS', label: `@${HOSTILE}` }] },
    }));
    await sleep(800);
    const listed = await options.evaluate(ROWS);
    assert.deepEqual(listed.map((row) => row.name).sort(), [HOSTILE, 'elsewhere', 'support']);
    assert.ok(listed.every((row) => row.canDelete && row.origin === null));
    assert.deepEqual(await options.evaluate(INJECTED), { images: 0, pwned: null });

    await openSlack();
    const forRos = await menuFor('U0ROS');
    assert.deepEqual(forRos.items, [{ text: ['support', '2 人に展開'], data: ['from', 'members'] }]);
    assert.equal(forRos.action, 'この 3 人を名簿に保存');

    await click('.tabane-mention-menu__action');
    await type('all hands');
    await key('Enter', 13);
    assert.match((await page.evaluate(MENU)).note, /「all hands」を保存しました（3 人）/);
    await key('Escape', 27);
    assert.equal(await page.evaluate(MENU), null);

    assert.deepEqual((await menuFor('W0ELI')).items.map((item) => item.text[0]), ['all hands']);
    await key('Escape', 27);

    const forTim = await menuFor('U0TIM');
    assert.deepEqual(forTim.items.map((item) => item.text[0]), [HOSTILE, 'all hands', 'support']);
    assert.deepEqual(await page.evaluate(INJECTED), { images: 0, pwned: null });
    await key('Escape', 27);

    await options.evaluate(`(() => {
      window.confirm = () => true;
      Array.from(document.querySelectorAll('#rosters li')).find((li) => li.querySelector('strong').textContent === 'support').querySelector('button').click();
    })()`);
    await sleep(1000);
    assert.deepEqual((await options.evaluate(ROWS)).map((row) => row.name).sort(), [HOSTILE, 'all hands', 'elsewhere']);
    assert.deepEqual((await menuFor('U0ROS')).items.map((item) => item.text[0]), ['all hands']);

    assert.deepEqual(consoleLines, []);
  });
});

// A fork adds a source as a file, its import and its entry in ROSTER_SOURCES. Three are added
// here: one that hands out rosters, one that never answers and one that cannot be watched.
function extensionWithMoreSources() {
  const dir = mkdtempSync(join(tmpdir(), 'tabane-browser-test-ext-'));
  for (const path of ['manifest.json', 'src', 'options', 'icons']) {
    cpSync(join(REPO, path), join(dir, path), { recursive: true });
  }
  writeFileSync(join(dir, 'src/lib/roster-source-extra.js'), `export const extra = [
  {
    id: 'handed-out',
    label: '配布',
    load: async () => (${JSON.stringify({
      version: 1,
      workspaces: {
        T0AAA: [
          { name: 'support', members: [ROS, ELI] },
          { name: 'board', members: [ROS, TIM, { id: 'U0BAD' }] },
          { name: 'alone', members: [ROS] },
        ],
      },
    })}),
    watch: () => {},
  },
  { id: 'silent', label: '無応答', load: () => new Promise(() => {}), watch: () => {} },
  { id: 'deaf', label: '', load: async () => null, watch: () => { throw new Error('cannot be watched'); } },
];
`);
  const registry = join(dir, 'src/lib/roster-sources.js');
  const before = readFileSync(registry, 'utf8');
  const after = before
    .replace("import { deleteRoster", "import { extra } from './roster-source-extra.js';\nimport { deleteRoster")
    .replace('Object.freeze([personal])', 'Object.freeze([personal, ...extra])');
  assert.equal(after.split('extra').length, 4, 'the registry no longer looks the way this test patches it');
  writeFileSync(registry, after);
  return dir;
}

test('one more source shows up read-only with its label, and a source that fails does not stop the rest', { skip, timeout: 90_000 }, async () => {
  const dir = extensionWithMoreSources();
  try {
    await withExtension(dir, async ({ options, openSlack, menuFor, consoleLines }) => {
      await options.evaluate(store({ 'roster:T0AAA:support': { name: 'support', members: [ROS, TIM] } }));
      await openSlack();
      // Longer than the time a source is given to answer (LOAD_TIMEOUT_MS).
      await sleep(5500);

      assert.equal(await options.evaluate(`document.querySelector('[data-path="grouping.enabled"]').checked`), true);
      const listed = await options.evaluate(ROWS);
      assert.deepEqual(listed.filter((row) => row.name).map(({ name, origin, canDelete }) => [name, origin, canDelete]), [
        ['support', null, true],
        ['support', '配布', false],
        ['board', '配布', false],
      ]);
      assert.equal(listed.filter((row) => !row.name).length, 1);
      assert.match(listed.find((row) => !row.name).text, /無応答.*読み込めません/);

      const forRos = await menuFor('U0ROS');
      assert.deepEqual(forRos.items, [
        { text: ['board', '2 人に展開', '配布'], data: ['from', 'members'] },
        { text: ['support', '2 人に展開'], data: ['from', 'members'] },
        { text: ['support', '2 人に展開', '配布'], data: ['from', 'members'] },
      ]);
      assert.equal(forRos.action, 'この 3 人を名簿に保存');

      assert.equal(consoleLines.length > 0, true);
      assert.ok(consoleLines.every((line) => /^warning: \[tabane\] could not (watch|load) the rosters \((deaf|silent)\)/.test(line)), consoleLines.join('\n'));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
