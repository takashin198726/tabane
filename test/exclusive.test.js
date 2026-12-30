import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acquire, heldBy } from '../src/lib/exclusive.js';

// A stand-in for the root element: only the attribute methods are used.
const root = () => {
  const attributes = new Map();
  return {
    hasAttribute: (name) => attributes.has(name),
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
};

test('the second feature is turned away while the first holds the claim, and gets it after the release', () => {
  const el = root();
  assert.equal(heldBy(el), null);
  const releaseEmoji = acquire(el, 'fixed-emoji');
  assert.equal(typeof releaseEmoji, 'function');
  assert.equal(heldBy(el), 'fixed-emoji');
  assert.equal(acquire(el, 'bookmarks'), null);
  assert.equal(acquire(el, 'fixed-emoji'), null, 'not even the holder takes it twice');
  releaseEmoji();
  assert.equal(heldBy(el), null);
  assert.equal(typeof acquire(el, 'bookmarks'), 'function');
  assert.equal(heldBy(el), 'bookmarks');
});

test('a release that comes late does not free a claim someone else holds now', () => {
  const el = root();
  const first = acquire(el, 'fixed-emoji');
  first();
  const second = acquire(el, 'bookmarks');
  first();
  assert.equal(heldBy(el), 'bookmarks');
  second();
  assert.equal(heldBy(el), null);
});
