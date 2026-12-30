// Every feature has one switch: a boolean in the settings, one switch in the options page,
// and a content script that reads it. A feature added without its row in FEATURES, or a row
// without any of the three, fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULTS } from '../src/lib/settings.js';

// [setting, scripts of the feature, what one of them must contain to be reading the switch]
const FEATURES = {
  'チャンネルのツリー': ['grouping.enabled', ['src/sidebar-grouping.js'], 'grouping.enabled'],
  'ツリーの折りたたみ': ['grouping.folding', ['src/sidebar-grouping.js'], 'grouping.folding'],
  'バナーを隠す': ['noise.enabled', ['src/noise.js'], 'noise.enabled'],
  'ブラウザで開く': ['openInBrowser.enabled', ['src/open-in-browser.js'], 'openInBrowser?.enabled'],
  'リンクをコピー': ['messageButtons.link', ['src/message-buttons.js'], "id: 'link'"],
  '固定絵文字': ['fixedEmoji.enabled', ['src/fixed-emoji.js'], 'fixedEmoji.enabled'],
  'スレッドのリンクをコピー': ['messageButtons.thread-link', ['src/message-buttons.js'], "id: 'thread-link'"],
  '新しいタブで開く': ['messageButtons.open-tab', ['src/message-buttons.js'], "id: 'open-tab'"],
  'ワークスペース列': ['workspaceSwitcher.column', ['src/workspace-column.js', 'src/workspace-switcher.js'], 'workspaceSwitcher?.column'],
  'ブックマークに追加': ['messageButtons.bookmark', ['src/bookmarks.js'], 'messageButtons.bookmark'],
  'レールのブックマーク': ['bookmarks.rail', ['src/bookmarks.js'], 'bookmarks.rail'],
  'リマインダーを追加': ['messageButtons.reminder', ['src/reminder.js'], 'messageButtons.reminder'],
};

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const booleanPaths = (object, prefix = '') =>
  Object.entries(object).flatMap(([key, value]) => {
    if (typeof value === 'boolean') {
      return [prefix + key];
    }
    return value !== null && typeof value === 'object' ? booleanPaths(value, `${prefix}${key}.`) : [];
  });

const settingPaths = Object.values(FEATURES).map(([path]) => path);

test('every feature has exactly one switch in the settings, and every switch belongs to a feature', () => {
  assert.equal(new Set(settingPaths).size, settingPaths.length);
  assert.deepEqual(booleanPaths(DEFAULTS).sort(), [...settingPaths].sort());
});

test('every switch has exactly one control in the options page, with its own name and description', () => {
  const html = read('options/options.html');
  const inputs = [...html.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map(([tag]) => tag);
  assert.deepEqual(inputs.map((tag) => tag.match(/data-path="([^"]+)"/)?.[1]).sort(), [...settingPaths].sort());
  // The text of the one element with this id, without the tags inside it.
  const textOf = (id) => {
    const found = [...html.matchAll(new RegExp(`<span\\b[^>]*\\bid="${id}"[^>]*>((?:<code>[^<]*</code>|[^<])*)</span>`, 'g'))];
    assert.equal(found.length, 1, `one element with id ${id}`);
    return found[0][1].replace(/<[^>]+>/g, '').trim();
  };
  const names = inputs.map((tag) => {
    assert.match(tag, /role="switch"/);
    const [name, description] = ['aria-labelledby', 'aria-describedby'].map((attribute) => {
      const id = tag.match(new RegExp(`${attribute}="([^" ]+)"`))?.[1];
      assert.ok(id, `${attribute} on ${tag}`);
      return textOf(id);
    });
    assert.ok(name, tag);
    assert.ok(description, tag);
    return name;
  });
  assert.equal(new Set(names).size, names.length, 'no two switches share a name');
  assert.equal(html.includes('常時 ON'), false);
});

test('every content script belongs to a feature, and each feature reads its switch', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const injected = new Set(manifest.content_scripts.flatMap((entry) => entry.js ?? []));
  assert.deepEqual([...injected].sort(), [...new Set(Object.values(FEATURES).flatMap(([, scripts]) => scripts))].sort());
  for (const [name, [, scripts, reads]] of Object.entries(FEATURES)) {
    assert.ok(scripts.some((script) => read(script).includes(reads)), `${name}: no script contains ${reads}`);
  }
});

test('every button the message button script adds has a setting', () => {
  const ids = [...read('src/message-buttons.js').matchAll(/\bid: '([a-z-]+)'/g)].map(([, id]) => id);
  assert.ok(ids.length > 0);
  for (const id of ids) {
    assert.equal(typeof DEFAULTS.messageButtons[id], 'boolean', id);
  }
});
