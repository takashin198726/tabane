// Loads the extension into a real browser and checks the rules (the tree lines) the sidebar
// grouping draws (src/sidebar-grouping.js, src/sidebar-grouping.css) against a stand-in sidebar
// built like Slack's: rows are absolutely positioned and 28px high, the name is a block with
// overflow hidden, unread names are bold, muted ones are dimmer, and the page is Japanese with a
// Noto Sans JP font stack.
//
//   TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/sidebar-rules-browser.test.js
//   TABANE_SHOT=docs/trials/sidebar-rules/after.png ... also saves a picture of the list
//
// Skipped without TABANE_TEST_BROWSER. Slack is never contacted.
//
// What is checked, for every column of rules:
//   - the line of a column is at the same x in every row, whether the row is bold (unread),
//     dim (muted) or plain, and the label after the rules starts at the same x for the rows of a
//     depth (a first row's rule is not wider than the others');
//   - the line runs the whole height of its row, so the lines of two rows meet;
//   - the lines are one colour, whatever the state of the row.
// Folding by the first row's rule and the count shown for a folded group still work.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sleep, withBrowser } from '../tools/extension-browser.mjs';

const BROWSER = process.env.TABANE_TEST_BROWSER;
const skip = BROWSER ? false : 'set TABANE_TEST_BROWSER to a Chrome for Testing binary to run this';
const REPO = fileURLToPath(new URL('..', import.meta.url));
const SLACK_URL = 'https://app.slack.com/client/T0AAA/C0AAA';
const ROW_HEIGHT = 28;

// name, state ('unread' bold white, 'muted' dim, '' plain)
const CHANNELS = [
  ['proj-web', 'unread'],
  ['proj-カタカナ', ''],
  ['proj-docs', 'unread'],
  ['proj-site', ''],
  ['proj-blog', 'muted'],
  ['proj-api-auth', 'unread'],
  ['proj-api-billing', ''],
  ['proj-api-search', 'unread'],
  ['proj-api-users', ''],
  ['proj-mobile', 'unread'],
  ['random', ''],
];

const row = ([name, state], i) => `<div role="listitem" class="p-channel_sidebar__static_list__item" style="position:absolute;left:0;right:0;top:${6 + i * ROW_HEIGHT}px;height:${ROW_HEIGHT}px">
<div class="p-channel_sidebar__channel${state === 'unread' ? ' p-channel_sidebar__channel--unread' : ''}${state === 'muted' ? ' p-channel_sidebar__channel--muted' : ''}" data-qa-channel-sidebar-channel-type="channel"><span class="icon">#</span><span class="p-channel_sidebar__name" data-qa="${name}">${name}</span></div></div>`;

const PAGE = `<!doctype html><html lang="ja-JP"><head><meta charset="utf-8"><title>stand-in</title><style>
body { margin: 0; background: #3f0e40; color: #d3c6d6; font: 15px/28px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif; }
.p-channel_sidebar__static_list { position: relative; width: 320px; height: 330px; }
.p-channel_sidebar__channel { display: flex; align-items: center; height: ${ROW_HEIGHT}px; line-height: ${ROW_HEIGHT}px; padding-left: 12px; }
.p-channel_sidebar__channel .icon { width: 24px; }
.p-channel_sidebar__channel--unread { color: #fff; }
.p-channel_sidebar__channel--unread .p-channel_sidebar__name { font-weight: 700; }
.p-channel_sidebar__channel--muted { color: #8f7b99; }
.p-channel_sidebar__name { display: block; height: ${ROW_HEIGHT}px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style></head><body>
<div class="p-channel_sidebar__static_list" id="list">
${CHANNELS.map(row).join('\n')}
</div></body></html>`;

const KINDS = { '┬': 'first', '├': 'middle', '└': 'last', '│': 'pass', ' ': 'blank', '▸': 'folded' };

// Where each rule is drawn. A rule is the element the extension draws for it (a stem) or, if
// the glyph is a character, the glyph's own box.
const MEASURE = `(() => {
  const kinds = ${JSON.stringify(KINDS)};
  return Array.from(document.querySelectorAll('[role="listitem"]'), (item) => {
    const box = item.getBoundingClientRect();
    const rowEl = item.querySelector('.tabane-row');
    const columns = Array.from(rowEl?.querySelectorAll('.tabane-glyph') ?? [], (glyph) => {
      const kind = glyph.dataset.rule ?? kinds[glyph.textContent] ?? '?';
      const stem = glyph.querySelector('.tabane-rule-stem');
      const line = stem ?? glyph;
      const at = line.getBoundingClientRect();
      const cell = glyph.getBoundingClientRect();
      const style = getComputedStyle(line);
      return {
        kind,
        stem: Boolean(stem),
        x: stem ? at.left + at.width / 2 : cell.left + cell.width / 2,
        absTop: at.top,
        absBottom: at.bottom,
        top: at.top - box.top,
        bottom: box.bottom - at.bottom,
        color: stem ? style.backgroundColor : style.color,
      };
    });
    const leaf = item.querySelector('.tabane-leaf');
    return { name: item.querySelector('.p-channel_sidebar__name')?.dataset.qa, grouped: Boolean(rowEl), columns, leafX: leaf?.getBoundingClientRect().left ?? null, text: item.querySelector('.p-channel_sidebar__name')?.textContent };
  });
})()`;

const close = (a, b, tolerance = 0.05) => Math.abs(a - b) <= tolerance;

test('the sidebar rules line up whatever the row is like, meet between rows, and still fold', { skip, timeout: 90_000 }, async () => {
  await withBrowser({ binary: BROWSER, extensionDir: REPO }, async ({ open }) => {
    const page = await open('about:blank');
    const consoleLines = await page.consoleLines();
    await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? PAGE : null));
    await page.navigate(SLACK_URL);
    await sleep(3000);

    const rows = await page.evaluate(MEASURE);
    assert.equal(rows.filter((r) => r.grouped).length, 10, 'the ten proj channels are grouped');
    assert.equal(rows.at(-1).grouped, false, 'a channel with no neighbour is left alone');

    if (process.env.TABANE_SHOT) {
      const { result: { data } } = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 320, height: 300, scale: 2 } });
      mkdirSync(dirname(process.env.TABANE_SHOT), { recursive: true });
      writeFileSync(process.env.TABANE_SHOT, Buffer.from(data, 'base64'));
    }

    const grouped = rows.filter((r) => r.grouped);
    // The line of a column is at one x, in every row that has one there.
    for (const column of [0, 1]) {
      const lines = grouped.map((r) => ({ name: r.name, rule: r.columns[column] })).filter(({ rule }) => rule && rule.kind !== 'blank');
      assert.ok(lines.length >= 4, `column ${column} has rules`);
      for (const { name, rule } of lines) {
        assert.ok(close(rule.x, lines[0].rule.x), `column ${column}: the ${rule.kind} rule of ${name} is at x=${rule.x.toFixed(1)}, the first one at ${lines[0].rule.x.toFixed(1)}`);
      }
    }
    // The label after the rules starts at one x for the rows of a depth.
    for (const depth of [1, 2]) {
      const leaves = grouped.filter((r) => r.columns.length === depth);
      assert.ok(leaves.length >= 3, `depth ${depth} has rows`);
      for (const r of leaves) {
        assert.ok(close(r.leafX, leaves[0].leafX), `depth ${depth}: ${r.name} starts at x=${r.leafX.toFixed(1)}, ${leaves[0].name} at ${leaves[0].leafX.toFixed(1)}`);
      }
    }
    // A line runs the whole height of its row, so the lines of two rows meet. The first row's
    // starts at the middle, the last row's ends there.
    for (const r of grouped) {
      r.columns.forEach((rule, column) => {
        if (rule.kind === 'blank') {
          return;
        }
        const half = ROW_HEIGHT / 2;
        const top = rule.kind === 'first' ? half : 0;
        const bottom = rule.kind === 'last' ? half : 0;
        assert.ok(close(rule.top, top, 1) && close(rule.bottom, bottom, 1), `${r.name} column ${column} (${rule.kind}): ${rule.top.toFixed(1)} from the top and ${rule.bottom.toFixed(1)} from the bottom of the row, expected ${top} and ${bottom}`);
      });
    }
    // The reported case: a first row (┬) above a middle row (├) whose leaf is Japanese. Their
    // stems are at the same x (difference 0) and there is no break between them (gap 0 px).
    const [first, second] = grouped;
    assert.equal(first.columns[0].kind, 'first');
    assert.equal(second.columns[0].kind, 'middle');
    assert.ok(Math.abs(first.columns[0].x - second.columns[0].x) <= 0.05, `x difference between the first and middle stems: ${(first.columns[0].x - second.columns[0].x).toFixed(2)}px`);
    for (let i = 0; i + 1 < grouped.length; i++) {
      grouped[i].columns.forEach((a, column) => {
        const b = grouped[i + 1].columns[column];
        if (['first', 'middle', 'pass'].includes(a.kind) && ['middle', 'last', 'pass'].includes(b?.kind)) {
          const gap = b.absTop - a.absBottom;
          assert.ok(Math.abs(gap) <= 0.05, `${grouped[i].name} -> ${grouped[i + 1].name} column ${column}: the line breaks by ${gap.toFixed(2)}px`);
        }
      });
    }
    // One colour, bold or dim or plain.
    const colours = new Set(grouped.flatMap((r) => r.columns.filter((rule) => rule.kind !== 'blank').map((rule) => rule.color)));
    assert.equal(colours.size, 1, `the rules are one colour, found: ${[...colours].join(' | ')}`);

    // Folding: pressing the first row's rule folds the group into that row with its count.
    await page.click('.tabane-glyph--fold');
    await sleep(900);
    const folded = await page.evaluate(`Array.from(document.querySelectorAll('[role="listitem"]'), (item) => [item.hasAttribute('data-tabane-hidden'), item.querySelector('.p-channel_sidebar__name')?.textContent])`);
    assert.deepEqual(folded.filter(([hidden]) => hidden).length, 9);
    assert.match(folded[0][1], /proj.*▸.*10/);
    await page.click('.tabane-glyph--fold');
    await sleep(900);
    assert.equal(await page.evaluate(`document.querySelectorAll('[data-tabane-hidden]').length`), 0);

    assert.deepEqual(consoleLines, []);
  });
});
