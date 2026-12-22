import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOKMARK_MESSAGES, createLock, savedItemState, waitFor } from '../src/lib/bookmarks.js';
import { MESSAGE_BUTTONS } from '../src/lib/message-buttons.js';
import { NOISE_RULES } from '../src/lib/noise.js';
import { DEFAULTS, mergeSettings } from '../src/lib/settings.js';

// The three states of Slack's data-qa="later" menu item, as read in the sandbox (2026-12-22).
const NOT_SAVED = { className: 'c-button-unstyled p-message_actions_menu__later c-menu_item__button c-menu_item--compact', icon: 'bookmark' };
const IN_TODO = NOT_SAVED; // "Move to Saved": same class and icon, other wording
const SAVED = { className: 'c-button-unstyled p-message_actions_menu__later p-saved_item__action--saved c-menu_item__button c-menu_item--compact', icon: 'bookmark-filled' };

test('the menu item is read by its icon and class, not its wording', () => {
  assert.equal(savedItemState(NOT_SAVED), 'unsaved');
  assert.equal(savedItemState(IN_TODO), 'unsaved');
  assert.equal(savedItemState(SAVED), 'saved');
});

test('either sign of "already saved" is enough, so a saved message is never pressed off', () => {
  assert.equal(savedItemState({ className: NOT_SAVED.className, icon: 'bookmark-filled' }), 'saved');
  assert.equal(savedItemState({ className: SAVED.className, icon: 'bookmark' }), 'saved');
  assert.equal(savedItemState({ className: SAVED.className, icon: '' }), 'saved');
});

test('an item whose state cannot be read is unknown, and is not pressed', () => {
  assert.equal(savedItemState({ className: NOT_SAVED.className, icon: '' }), 'unknown');
  assert.equal(savedItemState({ className: NOT_SAVED.className, icon: 'bookmark-outline' }), 'unknown');
  assert.equal(savedItemState({}), 'unknown');
  assert.equal(savedItemState(), 'unknown');
});

test('every outcome the content script reports has a message', () => {
  for (const outcome of ['saved', 'already', 'no-menu', 'no-item', 'unknown-item', 'unconfirmed', 'busy', 'no-home', 'no-saved']) {
    assert.ok(BOOKMARK_MESSAGES[outcome]?.length > 0, outcome);
  }
});

test('waitFor returns the first truthy value, or null once the time is up', async () => {
  let calls = 0;
  assert.equal(await waitFor(() => (++calls >= 3 ? 'found' : null), { timeoutMs: 1000, intervalMs: 5 }), 'found');
  assert.equal(calls, 3);
  const started = Date.now();
  assert.equal(await waitFor(() => false, { timeoutMs: 60, intervalMs: 10 }), null);
  assert.ok(Date.now() - started >= 60);
});

test('the lock runs one task at a time and answers "busy" to the next without running it', async () => {
  const lock = createLock();
  let release;
  let runs = 0;
  const first = lock.run(async () => {
    runs += 1;
    await new Promise((resolve) => (release = resolve));
    return 'saved';
  });
  assert.equal(lock.running, true);
  assert.equal(await lock.run(async () => (runs += 1)), 'busy');
  release();
  assert.equal(await first, 'saved');
  assert.equal(runs, 1);
  assert.equal(lock.running, false);
  assert.equal(await lock.run(async () => 'again'), 'again');
});

test('the lock is released when a task throws', async () => {
  const lock = createLock();
  await assert.rejects(lock.run(async () => {
    throw new Error('boom');
  }));
  assert.equal(lock.running, false);
});

test('both buttons and the to-do rule are off by default and can be switched on', () => {
  assert.equal(MESSAGE_BUTTONS.find((button) => button.id === 'bookmark')?.enabledByDefault, false);
  assert.equal(DEFAULTS.messageButtons.bookmark, false);
  assert.equal(DEFAULTS.bookmarks.rail, false);
  assert.equal(NOISE_RULES.find((rule) => rule.id === 'action-todo')?.enabledByDefault, false);
  const merged = mergeSettings({ messageButtons: { bookmark: true }, bookmarks: { rail: true }, noise: { rules: { 'action-todo': true } } });
  assert.equal(merged.messageButtons.bookmark, true);
  assert.equal(merged.bookmarks.rail, true);
  assert.equal(merged.noise.rules['action-todo'], true);
  assert.equal(mergeSettings({ bookmarks: { rail: 'yes' } }).bookmarks.rail, false);
});
