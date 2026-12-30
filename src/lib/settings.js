// Settings: defaults, merging with what is stored, and the chrome.storage plumbing.
// mergeSettings is pure and unit-tested; the load/save/watch helpers wrap chrome.storage.

export const DEFAULTS = Object.freeze({
  grouping: Object.freeze({ enabled: true, maxDepth: 3, folding: true }),
  // One switch per button on a message or a thread header.
  messageButtons: Object.freeze({ link: true, 'open-tab': false, 'thread-link': true, bookmark: false, reminder: false }),
  // emoji: names as typed in the options page; src/lib/fixed-emoji.js reads them.
  fixedEmoji: Object.freeze({ enabled: false, emoji: '' }),
  bookmarks: Object.freeze({ rail: false }),
  workspaceSwitcher: Object.freeze({ column: true }),
  // Hiding trial, upsell and hint banners.
  noise: Object.freeze({ enabled: true }),
  // Following "use Slack in your browser" on the pages that would open the desktop app.
  // src/open-in-browser.js reads this from storage by itself: it cannot import this module.
  openInBrowser: Object.freeze({ enabled: true }),
});

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function mergeInto(defaults, stored) {
  const result = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = isPlainObject(stored) ? stored[key] : undefined;
    if (isPlainObject(fallback)) {
      result[key] = mergeInto(fallback, value);
    } else {
      result[key] = typeof value === typeof fallback ? value : fallback;
    }
  }
  return result;
}

// Deep-merges stored values over DEFAULTS. Unknown keys are dropped and values of the wrong
// type fall back to the default. Always returns a fresh, mutable object.
export function mergeSettings(stored) {
  const merged = mergeInto(DEFAULTS, stored);
  // Banners used to have two switches, noise.enabled and noise.heuristic, and either one being
  // off hid nothing. Whoever stored either as off keeps banners shown.
  if (stored?.noise?.heuristic === false) {
    merged.noise.enabled = false;
  }
  return merged;
}

export async function loadSettings() {
  const stored = await chrome.storage.sync.get(null);
  return mergeSettings(stored);
}

export async function saveSettings(settings) {
  await chrome.storage.sync.set(mergeSettings(settings));
}

// Calls back with the merged settings whenever they change.
export function watchSettings(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') {
      loadSettings().then(callback);
    }
  });
}
