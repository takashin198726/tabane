import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMOJI_GLYPHS, MAX_FIXED_EMOJI, emojiFace, emojiName, formatFixedEmoji, isPickerCell, parseFixedEmoji } from '../src/lib/fixed-emoji.js';
import { DEFAULTS, mergeSettings } from '../src/lib/settings.js';

test('the fixed emoji row is off and empty by default, and each part is kept or dropped on its own', () => {
  assert.deepEqual(DEFAULTS.fixedEmoji, { enabled: false, emoji: '' });
  assert.deepEqual(mergeSettings({ fixedEmoji: { enabled: true, emoji: ':tada:' } }).fixedEmoji, { enabled: true, emoji: ':tada:' });
  assert.deepEqual(mergeSettings({ fixedEmoji: { enabled: 'on', emoji: ['x'] } }).fixedEmoji, { enabled: false, emoji: '' });
});

test('a name reads the same in colons, bare, or as its glyph', () => {
  assert.equal(emojiName(':tada:'), 'tada');
  assert.equal(emojiName('tada'), 'tada');
  assert.equal(emojiName('🎉'), 'tada');
  assert.equal(emojiName('👍'), '+1');
  assert.equal(emojiName(':+1:'), '+1');
  assert.equal(emojiName(':Party_Parrot:'), 'party_parrot');
  assert.equal(emojiName('❤'), 'heart', 'a glyph with its variation selector dropped is still read');
  assert.equal(emojiName('⚠'), 'warning');
});

test('what is not an emoji name is not read', () => {
  for (const token of ['', ':', '::', ':a b:', 'a b', '🦄', '<img src=x>', ':tada', 'x'.repeat(101), '.', 'テスト']) {
    assert.equal(emojiName(token), null, JSON.stringify(token));
  }
});

test('the list keeps its order, drops repeats, and stops at ten', () => {
  assert.deepEqual(parseFixedEmoji(':tada: 👍, :pray:\n:tada:  eyes').names, ['tada', '+1', 'pray', 'eyes']);
  const twelve = Array.from({ length: 12 }, (_, i) => `e${i}`).join(' ');
  const parsed = parseFixedEmoji(twelve);
  assert.equal(MAX_FIXED_EMOJI, 10);
  assert.deepEqual(parsed.names, Array.from({ length: 10 }, (_, i) => `e${i}`));
  assert.equal(parsed.truncated, 2);
  // A repeat is not a cut one: ten different and one repeated is still ten and nothing cut.
  assert.deepEqual([parseFixedEmoji(`${twelve.split(' ').slice(0, 10).join(' ')} e0`).truncated], [0]);
});

test('what cannot be read is reported, not guessed', () => {
  const parsed = parseFixedEmoji(':tada: 🦄 ??? :pray:');
  assert.deepEqual(parsed.names, ['tada', 'pray']);
  assert.deepEqual(parsed.ignored, ['🦄', '???']);
  assert.deepEqual(parseFixedEmoji(undefined), { names: [], ignored: [], truncated: 0 });
  assert.deepEqual(parseFixedEmoji('   \n ').names, []);
});

test('the stored text reads back the same', () => {
  const names = parseFixedEmoji('🎉 👍 custom_one').names;
  assert.equal(formatFixedEmoji(names), ':tada: :+1: :custom_one:');
  assert.deepEqual(parseFixedEmoji(formatFixedEmoji(names)).names, names);
});

test('a button shows the glyph when the name is known, else its first letters', () => {
  assert.deepEqual(emojiFace('tada'), { glyph: '🎉' });
  assert.deepEqual(emojiFace('party_parrot'), { text: 'pa' });
});

test('every name in the glyph table is a name, and no two names share a glyph', () => {
  const glyphs = Object.values(EMOJI_GLYPHS).map((glyph) => glyph.replace(/\uFE0F/g, ''));
  assert.equal(new Set(glyphs).size, glyphs.length);
  for (const [name, glyph] of Object.entries(EMOJI_GLYPHS)) {
    assert.equal(emojiName(`:${name}:`), name);
    assert.equal(emojiName(glyph), name);
  }
});

test('only the plain cell of the same name is pressed in the picker', () => {
  assert.equal(isPickerCell('tada emoji', 'tada'), true);
  assert.equal(isPickerCell('thinking face emoji', 'thinking_face'), true);
  assert.equal(isPickerCell('+1 emoji', '+1'), true);
  assert.equal(isPickerCell(' 1 emoji', '-1'), true, 'live Slack shows the hyphen of "-1" as a space');
  assert.equal(isPickerCell('star struck emoji', 'star-struck'), true);
  // Other emoji that came up for the search, the skin tone variants, and a name that only starts the same.
  for (const alt of ['tada all emoji', 'flag sh emoji', 'tada2 emoji', 'party tada emoji', 'tada', '', undefined, null]) {
    assert.equal(isPickerCell(alt, 'tada'), false, String(alt));
  }
  assert.equal(isPickerCell('thinking_face emoji', 'thinking_face'), false);
});
