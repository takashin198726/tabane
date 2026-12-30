// Loads the extension into a real browser and checks what the unit tests cannot reach: the
// options page, the mention menu (both read rosters through src/lib/roster-sources.js) and
// the buttons added to messages.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
//
// Skipped without TABANE_TEST_BROWSER. The browser must honour --load-extension (Chrome for
// Testing or Chromium; branded Chrome does not). Slack is never contacted: the request for
// https://app.slack.com/client/T0AAA/C0AAA is answered here with a stand-in page: a composer
// with three mentions, or a few messages and a thread pane. Slack's editor is not there, so
// expanding a roster is not covered.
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

// Hands run() the options page and the stand-in Slack page (pageHtml) of a browser with the
// extension in extensionDir loaded.
async function withExtension(extensionDir, run, pageHtml = PAGE) {
  await withBrowser({ binary: BROWSER, extensionDir }, async ({ extensionId, open, pageUrls }) => {
    const options = await open(`chrome-extension://${extensionId}/options/options.html`);
    const page = await open('about:blank');
    const consoleLines = await page.consoleLines();
    await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? pageHtml : null));
    const click = async (selector) => {
      await page.click(selector);
      await sleep(700);
    };
    await run({
      options,
      page,
      pageUrls,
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

const ROOT_LINK = 'https://acme.slack.com/archives/C0DEV/p1700000000000100';
const toolbar = '<div class="c-message_actions__group" data-qa="message-actions"><div class="c-message_actions__overflow_item"><button data-qa="more_message_actions">more</button></div></div>';
const message = (id, sender, href, body) => `<div data-qa="message_container" id="${id}" style="padding:12px">
<span data-qa="message_sender_name">${sender}</span> <a class="c-timestamp" href="${href}" data-ts="1700000000.000100">10:02</a>
<div class="p-rich_text_block">${body}</div>${toolbar}</div>`;
const MESSAGES_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body>
<div data-qa="channel_name">#dev</div>
<div class="c-scrollbar__hider" style="width:600px">
${message('m1', 'Haru [ops]', ROOT_LINK, '<div class="p-rich_text_section">deploy config</div><pre class="c-mrkdwn__pre" data-stringify-type="pre" style="margin:0;padding:8px;background:#eee">retry: 3\ntimeout: 30\n</pre>')}
${message('m2', 'Mio', 'https://demo.invalid/archives/C0DEV/p1700000100000200', '<div class="p-rich_text_section">not on Slack</div>')}
${message('m3', 'Ren', 'javascript:window.__pwn=1', '<div class="p-rich_text_section">no link</div>')}
</div>
<div data-qa="threads_flexpane" style="width:600px"><div class="p-flexpane_header"><span><button data-qa="secondary-header-more">more</button></span><button data-qa="close_flexpane">close</button></div>
${message('r1', 'Mio', 'https://acme.slack.com/archives/C0DEV/p1700000300000300?thread_ts=1700000000.000100&amp;cid=C0DEV', '<div class="p-rich_text_section">a reply</div>')}
</div></body></html>`;

const buttonsIn = (selector) => `Array.from(document.querySelectorAll(${JSON.stringify(`${selector} [data-tabane-button]`)}), (item) => item.dataset.tabaneButton)`;
const LAST_COPIED = `(() => { const detail = (window.__copied ?? []).at(-1); return detail ? { ...detail } : null; })()`;
const CODE_BUTTON = `(() => {
  const button = document.querySelector('.tabane-code-button');
  if (!button || button.hidden) {
    return null;
  }
  const box = button.getBoundingClientRect();
  const pre = document.querySelector('#m1 pre').getBoundingClientRect();
  return { inBody: button.parentElement === document.body, overBlock: box.top >= pre.top && box.bottom <= pre.bottom && box.right <= pre.right && box.left > pre.left + pre.width / 2 };
})()`;

test('each message button is added and removed by its own setting, and does what it says', { skip, timeout: 90_000 }, async () => {
  await withExtension(REPO, async ({ options, page, pageUrls, click, openSlack, consoleLines }) => {
    await sleep(1500);
    const setting = (id) => `[data-path="messageButtons.${id}"]`;
    const toggles = `Array.from(document.querySelectorAll('[data-path^="messageButtons."]'), (input) => [input.dataset.path.split('.')[1], input.checked])`;
    assert.deepEqual(await options.evaluate(toggles), [['link', true], ['markdown-link', false], ['open-tab', false], ['thread-link', true], ['code', false], ['bookmark', false], ['reminder', false]]);

    await openSlack();
    await page.evaluate(`document.addEventListener('tabane:copied', (event) => (window.__copied ??= []).push(event.detail))`);
    const hover = async (selector) => {
      await page.hover(selector);
      await sleep(500);
    };
    const press = (selector, id) => click(`${selector} [data-tabane-button="${id}"] button`);
    const toggle = async (id) => {
      await options.evaluate(`document.querySelector(${JSON.stringify(setting(id))}).click()`);
      await sleep(800);
    };

    // By default: Markdown and the link in the toolbar, both thread buttons, no code button.
    await hover('#m1 [data-qa="message_sender_name"]');
    assert.deepEqual(await page.evaluate(buttonsIn('#m1')), ['markdown', 'link']);
    assert.equal(await page.evaluate(`document.querySelector('#m1 [data-qa="message-actions"]').lastElementChild.querySelector('[data-qa="more_message_actions"]') !== null`), true);
    await sleep(1600);
    assert.deepEqual(await page.evaluate(buttonsIn('[data-qa="threads_flexpane"] .p-flexpane_header')), ['thread-markdown', 'thread-link']);
    await hover('#m1 pre');
    assert.equal(await page.evaluate(CODE_BUTTON), null);

    await press('#m1', 'link');
    assert.deepEqual(await page.evaluate(LAST_COPIED), { button: 'link', markdown: ROOT_LINK, written: true });

    await press('[data-qa="threads_flexpane"]', 'thread-link');
    assert.deepEqual(await page.evaluate(LAST_COPIED), { button: 'thread-link', markdown: ROOT_LINK, written: true });

    // Switched on one by one in the options page, they appear without another hover.
    await toggle('markdown-link');
    assert.deepEqual(await page.evaluate(buttonsIn('#m1')), ['markdown', 'link', 'markdown-link']);
    await toggle('open-tab');
    await toggle('code');
    assert.deepEqual(await page.evaluate(buttonsIn('#m1')), ['markdown', 'link', 'markdown-link', 'open-tab']);

    await press('#m1', 'markdown-link');
    const linked = await page.evaluate(LAST_COPIED);
    assert.equal(linked.button, 'markdown-link');
    assert.match(linked.markdown, /^\[Haru \\\[ops\\\] · \d{4}-\d\d-\d\d \d\d:\d\d · #dev\]\(https:\/\/acme\.slack\.com\/archives\/C0DEV\/p1700000000000100\)$/);
    assert.match(linked.html, /^<a href="https:\/\/acme\.slack\.com\/archives\/C0DEV\/p1700000000000100">Haru \[ops\] · [\d\- :]+ · #dev<\/a>$/);
    assert.equal(linked.written, true);

    // The code button lies over the block without being added to the message.
    await hover('#m1 pre');
    assert.deepEqual(await page.evaluate(CODE_BUTTON), { inBody: true, overBlock: true });
    assert.equal(await page.evaluate(`document.querySelector('#m1 pre').childElementCount`), 0);
    await click('.tabane-code-button');
    assert.deepEqual(await page.evaluate(LAST_COPIED), { button: 'code', markdown: 'retry: 3\ntimeout: 30', written: true });
    await press('#m1', 'markdown');
    assert.equal((await page.evaluate(LAST_COPIED)).markdown, 'deploy config\n\n```\nretry: 3\ntimeout: 30\n```');
    await hover('#m2 .p-rich_text_block');
    assert.equal(await page.evaluate(CODE_BUTTON), null);

    // A new tab opens for a Slack permalink the user clicked, and for nothing else.
    const before = await pageUrls();
    await hover('#m2 [data-qa="message_sender_name"]');
    await hover('#m3 [data-qa="message_sender_name"]');
    await press('#m2', 'open-tab');
    await press('#m3', 'open-tab');
    await page.evaluate(`document.querySelector('#m1 [data-tabane-button="open-tab"] button').click()`);
    await sleep(700);
    assert.deepEqual(await pageUrls(), before);
    await press('#m1', 'open-tab');
    const opened = (await pageUrls()).filter((url) => !before.includes(url));
    assert.deepEqual(opened, [ROOT_LINK]);

    // A message without an https link copies nothing; one off Slack still copies its link.
    const copies = await page.evaluate('window.__copied.length');
    await press('#m3', 'link');
    await press('#m3', 'markdown-link');
    assert.equal(await page.evaluate('window.__copied.length'), copies);
    assert.equal(await page.evaluate(`document.querySelector('#m3 [data-tabane-button="markdown-link"] button').classList.contains('tabane-copy-button--failed')`), true);
    await press('#m2', 'link');
    assert.equal((await page.evaluate(LAST_COPIED)).markdown, 'https://demo.invalid/archives/C0DEV/p1700000100000200');
    assert.equal(await page.evaluate('window.__pwn ?? null'), null);

    // Switched off, each goes away on its own; the code button at once, even while shown.
    await hover('#m1 pre');
    assert.notEqual(await page.evaluate(CODE_BUTTON), null);
    await toggle('code');
    assert.equal(await page.evaluate(CODE_BUTTON), null);
    await toggle('link');
    await toggle('thread-link');
    await options.evaluate(`document.querySelector('[data-path="copyMarkdown.enabled"]').click()`);
    await sleep(2400);
    assert.deepEqual(await page.evaluate(buttonsIn('#m1')), ['markdown-link', 'open-tab']);
    assert.deepEqual(await page.evaluate(buttonsIn('[data-qa="threads_flexpane"] .p-flexpane_header')), []);
    assert.deepEqual(await page.evaluate(buttonsIn('#r1')), ['markdown-link', 'open-tab']);

    // Switched back on, a button returns to its place in the row.
    await toggle('link');
    assert.deepEqual(await page.evaluate(buttonsIn('#m1')), ['link', 'markdown-link', 'open-tab']);
    await hover('#m1 pre');
    assert.equal(await page.evaluate(CODE_BUTTON), null);

    // A thread header that has lost the buttons ours sit next to still loses ours.
    await toggle('thread-link');
    await sleep(1600);
    assert.deepEqual(await page.evaluate(buttonsIn('[data-qa="threads_flexpane"] .p-flexpane_header')), ['thread-link']);
    await page.evaluate(`document.querySelectorAll('[data-qa="secondary-header-more"], [data-qa="close_flexpane"]').forEach((button) => button.remove())`);
    await toggle('thread-link');
    await sleep(1600);
    assert.deepEqual(await page.evaluate(buttonsIn('[data-qa="threads_flexpane"] .p-flexpane_header')), []);
    // Switched on again, it has nowhere to go: nothing is added and nothing fails.
    await toggle('thread-link');
    await sleep(1600);
    assert.deepEqual((await page.evaluate(buttonsIn('[data-qa="threads_flexpane"]'))).filter((id) => id.startsWith('thread-')), []);

    assert.deepEqual(consoleLines, []);
  }, MESSAGES_PAGE);
});

// A stand-in for the toolbar and the emoji picker of Slack's message pane. The toolbar exists
// only while the message is hovered, as Slack's does. The picker is added to <body> when
// "add_reaction" is pressed; typing in it lists cells after window.__delay ms from RESULTS, and a
// pressed cell records the reaction and closes it. window.__mode breaks it: 'noinput' (no search
// field), 'stuck' (a pressed cell does nothing).
const REACTION_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>stand-in</title></head><body style="margin:0">
<div id="m1" data-qa="message_container" style="position:relative;margin:120px 300px;padding:20px;width:500px;height:60px;background:#eee">
<span class="body">a message</span></div>
<div id="m2" data-qa="message_container" style="position:relative;margin:0 300px;padding:20px;width:500px;height:60px;background:#ddd">
<span class="body">the next message</span></div>
<script>
window.__reactions = [];
window.__delay = 0;
window.__mode = 'ok';
const RESULTS = {
  '+1': ['+1 emoji', '+1 all emoji'],
  tada: ['flag sh emoji', 'tada emoji'],
  sob: ['sob emoji'],
  thinking_face: ['thinking face emoji'],
  only_skin: ['only skin all emoji'],
  nothing: [],
};
for (const msg of document.querySelectorAll('[data-qa="message_container"]')) {
  msg.addEventListener('mouseenter', () => {
    const box = document.createElement('div');
    box.className = 'c-message_actions__container c-message__actions';
    box.style.cssText = 'position:absolute;top:-16px;right:17px;z-index:1';
    box.innerHTML = '<div class="c-message_actions__group" data-qa="message-actions" style="display:flex;width:328px;height:40px;background:#fff"><div class="c-message_actions__overflow_item"><button data-qa="add_reaction" style="width:32px;height:32px">+</button></div><div class="c-message_actions__overflow_item"><button data-qa="more_message_actions" style="width:32px;height:32px">...</button></div></div>';
    box.querySelector('[data-qa="add_reaction"]').addEventListener('click', () => {
      const picker = document.createElement('div');
      picker.setAttribute('data-qa', 'emoji-picker');
      picker.style.cssText = 'position:fixed;left:10px;top:10px;width:300px;height:200px;background:#fff';
      if (window.__mode !== 'noinput') {
        const input = document.createElement('input');
        input.setAttribute('data-qa', 'emoji_picker_input');
        input.addEventListener('input', () => setTimeout(() => {
          picker.querySelector('.results')?.remove();
          const list = document.createElement('div');
          list.className = 'results';
          for (const alt of RESULTS[input.value] ?? []) {
            const cell = document.createElement('button');
            cell.setAttribute('data-qa', 'emoji_list_item');
            cell.innerHTML = '<img class="c-emoji" alt="' + alt + '">';
            cell.addEventListener('click', () => {
              if (window.__mode === 'stuck') return;
              window.__reactions.push({ message: msg.id, alt });
              picker.remove();
            });
            list.append(cell);
          }
          picker.append(list);
        }, window.__delay));
        picker.append(input);
      }
      document.addEventListener('keydown', (event) => event.key === 'Escape' && picker.remove());
      document.body.append(picker);
    });
    msg.append(box);
  });
  msg.addEventListener('mouseleave', () => msg.querySelector('.c-message_actions__container')?.remove());
}
</script></body></html>`;

test('the fixed emoji row is off by default, holds at most ten, survives the pointer crossing to it, and adds a reaction only through the picker', { skip, timeout: 120_000 }, async () => {
  await withExtension(REPO, async ({ options, page, click, openSlack, consoleLines }) => {
    await sleep(1500);
    const input = '#fixed-emoji-input';
    const setList = async (text) => {
      await options.evaluate(`(() => { const el = document.querySelector('${input}'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await sleep(800);
    };
    const rowNames = `Array.from(document.querySelectorAll('#m1 .tabane-fixed-emoji [data-tabane-fixed-emoji]'), (b) => b.dataset.tabaneFixedEmoji)`;
    const state = `({ reactions: window.__reactions.map((r) => r.message + ':' + r.alt), pickers: document.querySelectorAll('[data-qa="emoji-picker"]').length })`;
    const buttonState = (name) => `(() => { const b = document.querySelector('#m1 [data-tabane-fixed-emoji="${name}"]'); return { done: b.classList.contains('tabane-fixed-emoji-button--done'), failed: b.classList.contains('tabane-fixed-emoji-button--failed'), title: b.title }; })()`;
    const hover = async (selector) => {
      await page.hover(selector);
      await sleep(500);
    };

    assert.equal(await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').checked`), false);
    assert.equal(await options.evaluate(`document.querySelector('${input}').value`), '');

    // Off: the toolbar has no row, whatever the list says.
    await openSlack();
    await hover('#m1 .body');
    assert.equal(await page.evaluate('document.querySelectorAll(".tabane-fixed-emoji").length'), 0);
    await setList(':+1: :tada:');
    await hover('#m1 .body');
    assert.equal(await page.evaluate('document.querySelectorAll(".tabane-fixed-emoji").length'), 0);

    // On with nothing listed: no row. Twelve listed: the first ten, in order, and the options page says what was cut.
    await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').click()`);
    await sleep(700); // each change reads, then writes, all the settings: let one finish before the next
    await setList('');
    await sleep(400);
    assert.equal(await page.evaluate('document.querySelectorAll(".tabane-fixed-emoji").length'), 0);
    await setList('👍 🎉 :sob: a1 a2 a3 a4 a5 a6 a7 a8 a9 🦄');
    assert.equal(await options.evaluate(`document.querySelector('${input}').value`), ':+1: :tada: :sob: :a1: :a2: :a3: :a4: :a5: :a6: :a7:');
    assert.match(await options.evaluate(`document.getElementById('fixed-emoji-status').textContent`), /10 \/ 10 個.*2 個は使いません.*読み取れず外した: 🦄/);
    await sleep(400);
    assert.deepEqual(await page.evaluate(rowNames), ['+1', 'tada', 'sob', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']);
    const faces = await page.evaluate(`Array.from(document.querySelectorAll('#m1 [data-tabane-fixed-emoji]'), (b) => b.textContent).slice(0, 4)`);
    assert.deepEqual(faces, ['👍', '🎉', '😭', 'a1']);
    assert.equal(await page.evaluate(`document.querySelector('#m1 .tabane-fixed-emoji').getBoundingClientRect().height < 60`), true, 'ten fit on one line');

    await setList(':+1: :tada: :thinking_face: :nothing: :only_skin: :sob:');
    await sleep(400);
    assert.deepEqual(await page.evaluate(rowNames), ['+1', 'tada', 'thinking_face', 'nothing', 'only_skin', 'sob']);

    // The pointer goes from the toolbar to the row in small steps: the row stays, and so does the toolbar.
    await hover('#m1 [data-qa="add_reaction"]');
    const from = await page.centre('#m1 [data-qa="add_reaction"]');
    const to = await page.centre('#m1 [data-tabane-fixed-emoji="tada"]');
    for (let i = 1; i <= 20; i++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + ((to.x - from.x) * i) / 20, y: from.y + ((to.y - from.y) * i) / 20 });
      await sleep(30);
      assert.equal(await page.evaluate('document.querySelectorAll("#m1 .tabane-fixed-emoji").length'), 1, `the row was gone at step ${i}`);
    }

    // Pressing one adds that reaction through the picker, which is closed afterwards.
    await click('#m1 [data-tabane-fixed-emoji="tada"]');
    assert.deepEqual(await page.evaluate(state), { reactions: ['m1:tada emoji'], pickers: 0 });
    assert.equal((await page.evaluate(buttonState('tada'))).done, true);

    // The row follows the pointer to another message, and adds the reaction to that one.
    await hover('#m2 .body');
    await click('#m2 [data-tabane-fixed-emoji="+1"]');
    assert.deepEqual((await page.evaluate(state)).reactions, ['m1:tada emoji', 'm2:+1 emoji']);

    // Pressed twice at once while the picker is slow: one reaction, not two.
    await page.evaluate('window.__delay = 700');
    await hover('#m1 .body');
    await page.click('#m1 [data-tabane-fixed-emoji="sob"]');
    await page.click('#m1 [data-tabane-fixed-emoji="sob"]');
    await page.click('#m1 [data-tabane-fixed-emoji="tada"]');
    await sleep(2500);
    assert.deepEqual((await page.evaluate(state)).reactions, ['m1:tada emoji', 'm2:+1 emoji', 'm1:sob emoji']);
    await page.evaluate('window.__delay = 0');

    // When a step fails nothing is added, the picker is closed, and the button says why.
    const before = (await page.evaluate(state)).reactions;
    const fails = async (name, reason) => {
      await hover('#m1 .body');
      await click(`#m1 [data-tabane-fixed-emoji="${name}"]`);
      // The script gives a step up to 2.5 s before it fails; the red lasts 2.5 s after that.
      let result = await page.evaluate(buttonState(name));
      for (let waited = 0; !result.failed && waited < 4000; waited += 250) {
        await sleep(250);
        result = await page.evaluate(buttonState(name));
      }
      assert.equal(result.failed, true, `${name} did not show a failure`);
      assert.match(result.title, reason, name);
      assert.deepEqual(await page.evaluate(state), { reactions: before, pickers: 0 }, name);
    };
    await fails('nothing', /:nothing:.*見つかりません/); // the picker finds no such emoji
    await fails('only_skin', /:only_skin:.*見つかりません/); // it finds only a skin tone variant: not pressed in its place
    await page.evaluate("window.__mode = 'stuck'");
    await fails('sob', /閉じませんでした/); // a pressed cell that does nothing
    await page.evaluate("window.__mode = 'noinput'");
    await fails('sob', /検索欄が見つかりません/);
    await page.evaluate("window.__mode = 'ok'");

    // And it works again afterwards.
    await hover('#m1 .body');
    await click('#m1 [data-tabane-fixed-emoji="sob"]');
    assert.deepEqual((await page.evaluate(state)).reactions, [...before, 'm1:sob emoji']);

    // Switched off, the row goes at once.
    await options.evaluate(`document.querySelector('[data-path="fixedEmoji.enabled"]').click()`);
    await sleep(800);
    assert.equal(await page.evaluate('document.querySelectorAll(".tabane-fixed-emoji").length'), 0);

    assert.ok(consoleLines.every((line) => /^warning: \[tabane\] could not add :(nothing|only_skin|sob):/.test(line)), consoleLines.join('\n'));
    assert.equal(consoleLines.length, 4);
  }, REACTION_PAGE);
});
