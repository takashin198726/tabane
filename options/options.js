import { MAX_FIXED_EMOJI, formatFixedEmoji, parseFixedEmoji } from '../src/lib/fixed-emoji.js';
import { loadSettings, saveSettings } from '../src/lib/settings.js';

const getPath = (obj, path) => path.split('.').reduce((o, key) => o?.[key], obj);
const setPath = (obj, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, key) => (o[key] ??= {}), obj)[last] = value;
};

function fill(settings) {
  for (const el of document.querySelectorAll('[data-path]')) {
    const value = getPath(settings, el.dataset.path);
    if (el.type === 'checkbox') {
      el.checked = value === true;
    } else {
      el.value = String(value);
    }
  }
  // What only refines a switched-off feature cannot be changed.
  for (const el of document.querySelectorAll('[data-needs]')) {
    el.disabled = getPath(settings, el.dataset.needs) !== true;
  }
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
    notes.push('いまは OFF のため表示されません。上のスイッチを入れると表示されます');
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

// The settings as last read from or written to storage: what a failed save goes back to.
let saved;

// Says in the row itself that its change was not saved, and takes that back once one is.
function showSaveError(el, message) {
  const row = el.closest('.row');
  row.querySelector('.error')?.remove();
  if (message) {
    const note = document.createElement('p');
    note.className = 'error';
    note.setAttribute('role', 'alert');
    note.textContent = message;
    row.append(note);
  }
}

async function save(el, value) {
  try {
    const settings = await loadSettings();
    setPath(settings, el.dataset.path, value);
    await saveSettings(settings);
    saved = settings;
  } catch {
    if (el.type === 'text') {
      // What was typed stays, so that it can be saved again.
      showSaveError(el, '保存できませんでした。入力は残してあります。Enter か欄の外を押す操作を、もう一度試してください');
    } else {
      showSaveError(el, '保存できませんでした。元の状態に戻しました');
      if (el.type === 'checkbox') {
        el.checked = getPath(saved, el.dataset.path) === true;
      } else {
        el.value = String(getPath(saved, el.dataset.path));
      }
    }
    return;
  }
  showSaveError(el, '');
  fill(saved);
}

// One save at a time: each reads what the one before it wrote.
let queue = Promise.resolve();

function onChange(event) {
  const el = event.target;
  if (!el.dataset.path) {
    return;
  }
  // Read now: an earlier save redraws the page before this one's turn comes.
  let value = el.type === 'checkbox' ? el.checked : el.dataset.type === 'number' ? Number(el.value) : el.value;
  if (el.dataset.path === 'fixedEmoji.emoji') {
    // Saved as the names it reads as, at most MAX_FIXED_EMOJI of them.
    const parsed = parseFixedEmoji(value);
    droppedFixedEmoji = { ignored: parsed.ignored, truncated: parsed.truncated };
    value = formatFixedEmoji(parsed.names);
  }
  queue = queue.then(() => save(el, value));
}

saved = await loadSettings();
fill(saved);
document.addEventListener('change', onChange);
