// Bookmarks (Slack's "Saved"): how the extension reads the state of Slack's own menu item and
// what it tells the user. Pure apart from waitFor's timers; no DOM access.
//
// tabane does not save anything itself. src/bookmarks.js presses Slack's own controls:
//   hover button  "More actions" -> the menu item data-qa="later" ("Add to saved")
//   rail button   Home -> the sidebar item data-qa="channel_sidebar_pbookmarks" ("Saved")
// See docs/decisions/0008-bookmarks-by-pressing-slacks-own-controls.md.

// The menu item data-qa="later" has one data-qa for three states (read in the sandbox,
// 2026-12-22, English UI):
//   not saved        "Add to saved"       icon data-qa="bookmark"
//   in To-do         "Move to Saved"      icon data-qa="bookmark"
//   already saved    "Remove from Saved"  icon data-qa="bookmark-filled", class ...--saved
// Its wording depends on the UI language, so only the icon and the class are read.
// Returns 'saved' | 'unsaved' | 'unknown'. 'unsaved' covers "Move to Saved" too.
export function savedItemState({ className = '', icon = '' } = {}) {
  const classes = String(className).split(/\s+/);
  const filled = icon === 'bookmark-filled' || classes.some((name) => /--saved$/.test(name));
  if (filled) {
    return 'saved';
  }
  return icon === 'bookmark' ? 'unsaved' : 'unknown';
}

// What the user is told, by outcome. Outcomes other than 'saved' leave Slack unchanged.
export const BOOKMARK_MESSAGES = Object.freeze({
  saved: 'ブックマークに追加しました',
  already: 'すでにブックマーク済みです（外すときは Slack のメニューから）',
  'no-menu': 'ブックマークに追加できませんでした: 「その他」メニューが開きませんでした',
  'no-item': 'ブックマークに追加できませんでした: メニューに「ブックマークに追加」がありません',
  'unknown-item': 'ブックマークに追加できませんでした: メニューの項目の状態を読めませんでした',
  unconfirmed: 'ブックマークに入ったことを確かめられませんでした。Slack の「ブックマーク」で確かめてください',
  busy: '前の操作が終わるまでお待ちください',
  'no-home': 'ブックマークの一覧を開けませんでした: ホームを開けませんでした',
  'no-saved': 'ブックマークの一覧がまだありません。投稿を 1 件ブックマークすると、Slack がサイドバーに作ります',
});

// Resolves with the first truthy value check() returns, polling every intervalMs, or with
// null once timeoutMs has passed. check() is called at once, then after each interval.
export async function waitFor(check, { timeoutMs = 1500, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value) {
      return value;
    }
    if (Date.now() >= deadline) {
      return null;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

// One operation at a time across both buttons: run(task) resolves with task()'s result, or
// with 'busy' without calling task while another is under way.
export function createLock() {
  let running = false;
  return {
    get running() {
      return running;
    },
    async run(task) {
      if (running) {
        return 'busy';
      }
      running = true;
      try {
        return await task();
      } finally {
        running = false;
      }
    },
  };
}
