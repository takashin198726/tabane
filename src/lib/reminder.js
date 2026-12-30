// The reminder button (src/reminder.js): what the user is told, by outcome. Pure.
//
// tabane sets no reminder. The button opens Slack's own "More actions" menu with its "Add a
// reminder" submenu (30 minutes, 1 hour, ..., custom) showing, and leaves it open for the user to
// pick a time in. See docs/decisions/0009-reminder-button-opens-slacks-submenu.md.
export const REMINDER_MESSAGES = Object.freeze({
  'no-menu': 'リマインダーのメニューを開けませんでした: 「その他」メニューが開きませんでした',
  'no-item': 'リマインダーのメニューを開けませんでした: メニューに「リマインダーを追加する」がありません',
  'no-submenu': 'リマインダーのメニューを開けませんでした: 時刻の一覧が開きませんでした',
  busy: '前の操作が終わるまでお待ちください',
});
