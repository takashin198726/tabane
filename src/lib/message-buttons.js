// The buttons tabane adds to a message besides "copy as Markdown", and how the link behind a
// message's timestamp is read. Pure; no DOM access.

export const MESSAGE_BUTTONS = Object.freeze([
  { id: 'link', label: 'ホバーツールバーに「リンクをコピー」を追加する', enabledByDefault: true },
  { id: 'markdown-link', label: 'ホバーツールバーに「Markdown リンクでコピー」を追加する', enabledByDefault: false },
  { id: 'open-tab', label: 'ホバーツールバーに「新しいタブで開く」を追加する', enabledByDefault: false },
  { id: 'thread-link', label: 'スレッド枠のヘッダに「スレッドのリンクをコピー」を追加する', enabledByDefault: true },
  { id: 'code', label: 'コードブロックに「コードをコピー」を追加する', enabledByDefault: false },
  { id: 'bookmark', label: 'ホバーツールバーに「ブックマークに追加」を追加する（Slack のメニューを拡張が押す）', enabledByDefault: false },
  { id: 'reminder', label: 'ホバーツールバーに「リマインダーを追加」を追加する（Slack のメニューの時刻の一覧を開く。時刻は自分で選ぶ）', enabledByDefault: false },
]);

const SLACK_HOST = /(^|\.)slack\.com$/;
const MESSAGE_PATH = /^\/archives\/([A-Z0-9]+)\/p(\d+)$/;
const THREAD_TS = /^\d+\.\d{6}$/;

// Reads the href of a message's timestamp: { url, onSlack, origin, channel, ts, threadTs },
// or null when it is not an https URL. onSlack: the host is slack.com or below it, with no
// credentials and no port, as Slack writes its links. channel, ts and threadTs are null unless
// the URL is a message permalink; threadTs is the "seconds.micros" of the thread's root, on
// replies only.
export function parsePermalink(href) {
  if (typeof href !== 'string') {
    return null;
  }
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') {
    return null;
  }
  const [, channel = null, ts = null] = MESSAGE_PATH.exec(url.pathname) ?? [];
  const threadTs = url.searchParams.get('thread_ts');
  return {
    url: url.href,
    onSlack: SLACK_HOST.test(url.hostname) && url.port === '' && url.username === '' && url.password === '',
    origin: url.origin,
    channel,
    ts,
    threadTs: channel !== null && threadTs !== null && THREAD_TS.test(threadTs) ? threadTs : null,
  };
}

// The permalink of the message that starts the thread href belongs to: the root a reply
// names, or the message itself. null when href is not a message permalink.
export function threadRootLink(href) {
  const link = parsePermalink(href);
  if (!link || link.channel === null) {
    return null;
  }
  return `${link.origin}/archives/${link.channel}/p${link.threadTs ? link.threadTs.replace('.', '') : link.ts}`;
}

// The thread root, given the timestamp hrefs of the messages a thread pane shows. A reply
// names the root, so the first one that does is believed; without one the first message
// stands in (the root itself, when it is on screen).
export function threadRootFromLinks(hrefs) {
  const links = hrefs.map(parsePermalink).filter((link) => link && link.channel !== null);
  const link = links.find(({ threadTs }) => threadTs) ?? links[0];
  return link ? threadRootLink(link.url) : null;
}
