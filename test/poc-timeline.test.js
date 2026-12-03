import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTimeline } from '../poc/managed-policy/timeline.mjs';

const empty = { bytes: 2, rosters: 0, people: 0, first: null, changes: 0 };
const one = { bytes: 175, rosters: 1, people: 2, first: 'a', changes: 1 };
const S = 1000;

test('the first reading of a browser is its baseline, not a change', () => {
  const timeline = createTimeline();
  assert.equal(timeline.observe('a', one, 0), null);
});

test('a change is reported once, with the seconds since the files changed', () => {
  const timeline = createTimeline();
  timeline.observe('a', empty, 0);
  timeline.filesChanged(3 * S);
  assert.deepEqual(timeline.observe('a', one, 10 * S), { secondsAfterFilesChanged: 7, secondsAfterReload: null });
  assert.equal(timeline.observe('a', one, 12 * S), null);
});

test('before the files ever changed, the seconds since are unknown', () => {
  const timeline = createTimeline();
  timeline.observe('a', empty, 0);
  assert.deepEqual(timeline.observe('a', one, 5 * S), { secondsAfterFilesChanged: null, secondsAfterReload: null });
});

test('a change long after a reload carries how long ago that reload was', () => {
  const timeline = createTimeline();
  timeline.observe('a', empty, 0);
  timeline.filesChanged(4 * S);
  timeline.reloaded('a', 13 * S);
  assert.equal(timeline.observe('a', empty, 17 * S), null);
  assert.deepEqual(timeline.observe('a', one, 27 * S), { secondsAfterFilesChanged: 23, secondsAfterReload: 14 });
});

test('a later change of the files does not hide the reload that came before it', () => {
  const timeline = createTimeline();
  timeline.observe('a', empty, 0);
  timeline.filesChanged(3 * S);
  timeline.reloaded('a', 13 * S);
  timeline.filesChanged(15 * S);
  assert.deepEqual(timeline.observe('a', one, 15 * S), { secondsAfterFilesChanged: 0, secondsAfterReload: 2 });
});

test('every browser is tracked on its own', () => {
  const timeline = createTimeline();
  timeline.observe('a', empty, 0);
  timeline.observe('b', empty, 0);
  timeline.filesChanged(1 * S);
  timeline.reloaded('a', 2 * S);
  assert.equal(timeline.observe('a', empty, 6 * S), null);
  assert.deepEqual(timeline.observe('b', one, 6 * S), { secondsAfterFilesChanged: 5, secondsAfterReload: null });
});

test('the count of change events alone is not a change of what the extension holds', () => {
  const timeline = createTimeline();
  timeline.observe('a', one, 0);
  assert.equal(timeline.observe('a', { ...one, changes: 5 }, 2 * S), null);
});

test('a reading that failed and then works again is a change', () => {
  const timeline = createTimeline();
  timeline.observe('a', 'error: no page', 0);
  assert.notEqual(timeline.observe('a', empty, 2 * S), null);
});
