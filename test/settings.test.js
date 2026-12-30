import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, mergeSettings } from '../src/lib/settings.js';

test('defaults are returned when nothing is stored', () => {
  assert.deepEqual(mergeSettings(undefined), DEFAULTS);
  assert.deepEqual(mergeSettings({}), DEFAULTS);
});

test('stored values override defaults, key by key, nested', () => {
  const merged = mergeSettings({ grouping: { enabled: false } });
  assert.equal(merged.grouping.enabled, false);
  assert.equal(merged.grouping.maxDepth, DEFAULTS.grouping.maxDepth);
  assert.equal(merged.noise.enabled, DEFAULTS.noise.enabled);
});

test('unknown keys are dropped and wrong types fall back to defaults', () => {
  const merged = mergeSettings({ bogus: 1, grouping: { enabled: 'yes', maxDepth: 'many' }, noise: 'off' });
  assert.equal('bogus' in merged, false);
  assert.equal(merged.grouping.enabled, DEFAULTS.grouping.enabled);
  assert.equal(merged.grouping.maxDepth, DEFAULTS.grouping.maxDepth);
  assert.deepEqual(merged.noise, DEFAULTS.noise);
});

test('merging never mutates the defaults', () => {
  const before = JSON.stringify(DEFAULTS);
  const merged = mergeSettings({ grouping: { enabled: false } });
  merged.grouping.maxDepth = 99;
  assert.equal(JSON.stringify(DEFAULTS), before);
});

test('the workspace column is on by default', () => {
  assert.equal(DEFAULTS.workspaceSwitcher.column, true);
  assert.equal(mergeSettings({ workspaceSwitcher: { column: false } }).workspaceSwitcher.column, false);
});

test('group folding is on by default', () => {
  assert.equal(DEFAULTS.grouping.folding, true);
});

test('of the message buttons, the link and the thread link are on by default; each can be switched', () => {
  assert.deepEqual(DEFAULTS.messageButtons, { link: true, 'open-tab': false, 'thread-link': true, bookmark: false, reminder: false });
  const merged = mergeSettings({ messageButtons: { link: false, reminder: true, 'open-tab': 'yes', todo: true } });
  assert.deepEqual(merged.messageButtons, { link: false, 'open-tab': false, 'thread-link': true, bookmark: false, reminder: true });
});

test('either of the two old banner switches stored as off keeps banners shown', () => {
  for (const noise of [{ enabled: false }, { heuristic: false }, { enabled: true, heuristic: false }, { enabled: false, heuristic: true }]) {
    assert.deepEqual(mergeSettings({ noise }).noise, { enabled: false }, JSON.stringify(noise));
  }
  assert.deepEqual(mergeSettings({ noise: { enabled: true, heuristic: true } }).noise, { enabled: true });
});

test('keys left over from removed features are dropped, and the rest of what was saved holds', () => {
  const merged = mergeSettings({
    copyMarkdown: { enabled: true },
    mentionGroups: { enabled: true, mode: 'members' },
    noise: { enabled: true, rules: { rail: false } },
    messageButtons: { link: false, code: true, 'markdown-link': true, bookmark: true },
    grouping: { enabled: false },
  });
  assert.deepEqual(merged, {
    ...DEFAULTS,
    grouping: { ...DEFAULTS.grouping, enabled: false },
    messageButtons: { ...DEFAULTS.messageButtons, link: false, bookmark: true },
  });
});
