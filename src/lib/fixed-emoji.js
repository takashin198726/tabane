// The fixed emoji row under a message's hover toolbar: how the list the user typed in the
// options page is read, and how a name is matched to a cell of Slack's emoji picker. Pure; no DOM
// access.
//
// Emoji are kept by Slack name (`:tada:`), because that is what the picker's search finds:
// searching for the glyph itself finds nothing (checked on live Slack, 2026-12-22). A custom
// emoji is a name like any other. A glyph typed in the options page is turned into its name when
// it is in EMOJI_GLYPHS; the table is also what the button shows, so a name that is not in it is
// shown as its first letters.

export const MAX_FIXED_EMOJI = 10;

// name -> glyph, for the names people reach for most. Slack's own names.
export const EMOJI_GLYPHS = Object.freeze({
  '+1': '👍',
  '-1': '👎',
  tada: '🎉',
  pray: '🙏',
  heart: '❤️',
  joy: '😂',
  fire: '🔥',
  '100': '💯',
  heart_eyes: '😍',
  thinking_face: '🤔',
  cry: '😢',
  sob: '😭',
  clap: '👏',
  rocket: '🚀',
  bulb: '💡',
  sparkles: '✨',
  wave: '👋',
  blush: '😊',
  muscle: '💪',
  bow: '🙇',
  ok: '🆗',
  ok_hand: '👌',
  eyes: '👀',
  white_check_mark: '✅',
  raised_hands: '🙌',
  smile: '😄',
  laughing: '😆',
  sweat_smile: '😅',
  slightly_smiling_face: '🙂',
  wink: '😉',
  sunglasses: '😎',
  pleading_face: '🥺',
  handshake: '🤝',
  star: '⭐',
  question: '❓',
  exclamation: '❗',
  warning: '⚠️',
  bug: '🐛',
  memo: '📝',
  coffee: '☕',
  beer: '🍺',
  zzz: '💤',
  confetti_ball: '🎊',
  point_up: '☝️',
  v: '✌️',
});

const GLYPH_NAMES = new Map(Object.entries(EMOJI_GLYPHS).map(([name, glyph]) => [glyph.replace(/\uFE0F/g, ''), name]));
// Slack's names: lower case letters, digits, and _ + - '. The longest Slack accepts is 100.
const NAME = /^[a-z0-9_+\-']{1,100}$/;

// The Slack name a token stands for, or null: ":tada:", "tada" and "🎉" are all "tada".
export function emojiName(token) {
  const text = String(token).trim();
  const inColons = /^:([^:\s]+):$/.exec(text);
  const bare = (inColons ? inColons[1] : text).toLowerCase();
  if (NAME.test(bare)) {
    return bare;
  }
  return GLYPH_NAMES.get(text.replace(/\uFE0F/g, '')) ?? null;
}

// Reads the text typed in the options page. Tokens are separated by spaces, commas or line
// breaks. Returns { names, ignored, truncated }: the names in the order typed, without repeats
// and at most MAX_FIXED_EMOJI of them; what could not be read; how many readable ones were cut.
export function parseFixedEmoji(text) {
  const names = [];
  const ignored = [];
  let truncated = 0;
  for (const token of String(text ?? '').split(/[\s,、，]+/).filter(Boolean)) {
    const name = emojiName(token);
    if (name === null) {
      ignored.push(token);
    } else if (!names.includes(name)) {
      if (names.length < MAX_FIXED_EMOJI) {
        names.push(name);
      } else {
        truncated += 1;
      }
    }
  }
  return { names, ignored, truncated };
}

// The text to store: the names in colons, so what is saved reads back the same.
export function formatFixedEmoji(names) {
  return names.map((name) => `:${name}:`).join(' ');
}

// What to draw on a button: { glyph } for a name we know, else { text } with its first letters.
export function emojiFace(name) {
  const glyph = EMOJI_GLYPHS[name];
  return glyph ? { glyph } : { text: name.slice(0, 2) };
}

// Whether a cell of the picker's results is the emoji with this name. The cell's image says
// "<name> emoji" with underscores and hyphens shown as spaces ("-1" reads " 1 emoji", as seen on live Slack); the skin tone variants say "<name> all emoji"
// or the like and are not taken, so the plain one is the only match. Anything else is not a
// match: a different emoji is never pressed in its place.
export function isPickerCell(alt, name) {
  return typeof alt === 'string' && alt === `${name.replace(/[_-]/g, ' ')} emoji`;
}
