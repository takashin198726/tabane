import { MAX_FIXED_EMOJI, formatFixedEmoji, parseFixedEmoji } from '../src/lib/fixed-emoji.js';
import { MESSAGE_BUTTONS } from '../src/lib/message-buttons.js';
import { NOISE_RULES } from '../src/lib/noise.js';
import { loadSettings, saveSettings } from '../src/lib/settings.js';

const getPath = (obj, path) => path.split('.').reduce((o, key) => o?.[key], obj);
const setPath = (obj, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, key) => (o[key] ??= {}), obj)[last] = value;
};

// One checkbox per entry ({ id, label }) of a registry, stored under `${prefix}.${id}`.
function renderToggles(containerId, prefix, entries, className = '') {
  const container = document.getElementById(containerId);
  for (const entry of entries) {
    const label = document.createElement('label');
    label.className = className;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.path = `${prefix}.${entry.id}`;
    label.append(input, ` ${entry.label}`);
    container.append(label);
  }
}

function fill(settings) {
  for (const el of document.querySelectorAll('[data-path]')) {
    const value = getPath(settings, el.dataset.path);
    if (el.type === 'checkbox') {
      el.checked = value === true;
    } else {
      el.value = String(value);
    }
  }
  document.getElementById('noise-fieldset').disabled = !settings.noise.enabled;
  renderFixedEmojiStatus(settings);
}

// What the last edit of the list left out; the saved text no longer shows it.
let droppedFixedEmoji = { ignored: [], truncated: 0 };

function renderFixedEmojiStatus(settings) {
  const { names } = parseFixedEmoji(settings.fixedEmoji.emoji);
  const { ignored, truncated } = droppedFixedEmoji;
  const notes = [`${names.length} / ${MAX_FIXED_EMOJI} 個`];
  if (names.length === 0) {
    notes.push('空のあいだは何も表示しません');
  }
  // Typed but not switched on: nothing shows on the toolbar, and the page would otherwise only say "N / 10".
  const off = names.length > 0 && settings.fixedEmoji.enabled !== true;
  if (off) {
    notes.push('いまは OFF のため表示されません。上のチェックを入れると表示されます');
  }
  if (truncated > 0) {
    notes.push(`${MAX_FIXED_EMOJI} 個を超えた ${truncated} 個は使いません`);
  }
  if (ignored.length > 0) {
    notes.push(`読み取れず外した: ${ignored.join(' ')}`);
  }
  const status = document.getElementById('fixed-emoji-status');
  status.textContent = notes.join('。');
  status.toggleAttribute('data-off', off); // darker and bold in the CSS, besides the words

}

async function onChange(event) {
  const el = event.target;
  if (!el.dataset.path) {
    return;
  }
  const settings = await loadSettings();
  let value = el.type === 'checkbox' ? el.checked : el.dataset.type === 'number' ? Number(el.value) : el.value;
  if (el.dataset.path === 'fixedEmoji.emoji') {
    // Saved as the names it reads as, at most MAX_FIXED_EMOJI of them.
    const parsed = parseFixedEmoji(value);
    droppedFixedEmoji = { ignored: parsed.ignored, truncated: parsed.truncated };
    value = formatFixedEmoji(parsed.names);
  }
  setPath(settings, el.dataset.path, value);
  await saveSettings(settings);
  fill(settings);
}

renderToggles('message-buttons', 'messageButtons', MESSAGE_BUTTONS);
renderToggles('noise-rules', 'noise.rules', NOISE_RULES, 'sub');
fill(await loadSettings());
document.addEventListener('change', onChange);
