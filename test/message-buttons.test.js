import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_BUTTONS, parsePermalink, threadRootFromLinks, threadRootLink } from '../src/lib/message-buttons.js';

const HOST = 'https://acme.slack.com';
const NOT_PERMALINKS = [
  '',
  'not a url',
  '/archives/C0AAA/p1700000000000100',
  'http://acme.slack.com/archives/C0AAA/p1700000000000100',
  'javascript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'file:///etc/passwd',
  'chrome-extension://abc/archives/C0AAA/p1',
  null,
  undefined,
  42,
  {},
];

test('the registry lists the buttons that can be switched on, each with a label and a default', () => {
  assert.deepEqual(MESSAGE_BUTTONS.map((button) => button.id), ['link', 'markdown-link', 'open-tab', 'thread-link', 'code', 'bookmark', 'reminder']);
  for (const button of MESSAGE_BUTTONS) {
    assert.equal(typeof button.label, 'string');
    assert.ok(button.label.length > 0);
    assert.equal(typeof button.enabledByDefault, 'boolean');
  }
});

test('a permalink is read into its parts', () => {
  assert.deepEqual(parsePermalink(`${HOST}/archives/C0AAA/p1700000000000100`), {
    url: `${HOST}/archives/C0AAA/p1700000000000100`,
    onSlack: true,
    origin: HOST,
    channel: 'C0AAA',
    ts: '1700000000000100',
    threadTs: null,
  });
  const reply = parsePermalink(`${HOST}/archives/C0AAA/p1700000300000200?thread_ts=1700000000.000100&cid=C0AAA`);
  assert.equal(reply.ts, '1700000300000200');
  assert.equal(reply.threadTs, '1700000000.000100');
});

test('only slack.com and its subdomains count as Slack', () => {
  const path = '/archives/C0AAA/p1700000000000100';
  for (const origin of ['https://acme.slack.com', 'https://e0abc-xyz.slack.com', 'https://acme.enterprise.slack.com', 'https://slack.com', 'https://ACME.Slack.com']) {
    assert.equal(parsePermalink(origin + path).onSlack, true, origin);
  }
  for (const origin of ['https://evilslack.com', 'https://slack.com.evil.test', 'https://acme.slack.com.evil.test', 'https://demo.invalid', 'https://slack.co']) {
    const link = parsePermalink(origin + path);
    assert.equal(link.onSlack, false, origin);
    assert.equal(link.channel, 'C0AAA', origin);
  }
  assert.equal(parsePermalink('https://evil.test/archives/C0AAA/p1?x=acme.slack.com').onSlack, false);
  assert.equal(parsePermalink('https://acme.slack.com@evil.test/archives/C0AAA/p1').onSlack, false);
});

test('a link carrying credentials or a port is not taken for Slack', () => {
  for (const origin of ['https://user:pw@acme.slack.com', 'https://user@acme.slack.com', 'https://:pw@acme.slack.com', 'https://acme.slack.com:8443']) {
    assert.equal(parsePermalink(`${origin}/archives/C0AAA/p1700000000000100`).onSlack, false, origin);
  }
  assert.equal(parsePermalink('https://acme.slack.com:443/archives/C0AAA/p1700000000000100').onSlack, true);
});

test('an https link that is not a message has no channel, timestamp or thread', () => {
  for (const href of [`${HOST}/`, `${HOST}/team/U0AAA`, `${HOST}/archives/C0AAA`, `${HOST}/archives/C0AAA/1700000000000100`, `${HOST}/archives/c0aaa/p17`, `${HOST}/archives/C0AAA/p17/extra`, `${HOST}/x/archives/C0AAA/p17`]) {
    const link = parsePermalink(`${href}?thread_ts=1700000000.000100`);
    assert.deepEqual([link.channel, link.ts, link.threadTs], [null, null, null], href);
  }
});

test('what is not an https URL is no permalink', () => {
  for (const href of NOT_PERMALINKS) {
    assert.equal(parsePermalink(href), null, String(href));
  }
});

test('a thread_ts that is not a Slack timestamp is ignored', () => {
  for (const threadTs of ['', 'abc', '1700000000', '1700000000.1', '1700000000.0001000', '1700000000.000100x', '-1.000100', '../C0BBB/p1.000100']) {
    const link = parsePermalink(`${HOST}/archives/C0AAA/p1700000300000200?thread_ts=${encodeURIComponent(threadTs)}`);
    assert.equal(link.threadTs, null, threadTs);
    assert.equal(threadRootLink(link.url), `${HOST}/archives/C0AAA/p1700000300000200`, threadTs);
  }
});

test('the thread root of a reply is the message its thread_ts names; a root is its own', () => {
  assert.equal(
    threadRootLink(`${HOST}/archives/C0AAA/p1700000300000200?thread_ts=1700000000.000100&cid=C0AAA`),
    `${HOST}/archives/C0AAA/p1700000000000100`,
  );
  assert.equal(threadRootLink(`${HOST}/archives/C0AAA/p1700000000000100`), `${HOST}/archives/C0AAA/p1700000000000100`);
  assert.equal(threadRootLink(`${HOST}/archives/C0AAA/p1700000000000100?foo=bar#frag`), `${HOST}/archives/C0AAA/p1700000000000100`);
});

test('what is not a message has no thread root', () => {
  for (const href of [...NOT_PERMALINKS, `${HOST}/`, `${HOST}/team/U0AAA?thread_ts=1700000000.000100`]) {
    assert.equal(threadRootLink(href), null, String(href));
  }
});

test('for any thread, every reply leads to the same root link, and the root link leads to itself', () => {
  let seed = 20261204;
  const random = (n) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  const digits = (n) => Array.from({ length: n }, () => random(10)).join('');
  const id = () => `${'CGD'[random(3)]}${Array.from({ length: 8 + random(4) }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'[random(34)]).join('')}`;
  const origins = ['https://acme.slack.com', 'https://e0abc-xyz.slack.com', 'https://demo.invalid'];

  for (let run = 0; run < 300; run++) {
    const origin = origins[random(origins.length)];
    const channel = id();
    const rootSeconds = `1${digits(9)}`;
    const rootMicros = digits(6);
    const root = `${origin}/archives/${channel}/p${rootSeconds}${rootMicros}`;
    const extras = ['', `&cid=${channel}`, '&foo=bar', `&cid=${channel}#x`][random(4)];
    const reply = `${origin}/archives/${channel}/p1${digits(9)}${digits(6)}?thread_ts=${rootSeconds}.${rootMicros}${extras}`;

    assert.equal(threadRootLink(reply), root, reply);
    assert.equal(threadRootLink(root), root, root);
    assert.equal(threadRootLink(threadRootLink(reply)), root, reply);
    const parsed = parsePermalink(threadRootLink(reply));
    assert.deepEqual([parsed.channel, parsed.threadTs], [channel, null], reply);
  }
});

test('the thread pane gives the root whichever of its messages are on screen', () => {
  const root = `${HOST}/archives/C0AAA/p1700000000000100`;
  const reply = (ts) => `${HOST}/archives/C0AAA/p${ts}?thread_ts=1700000000.000100&cid=C0AAA`;
  assert.equal(threadRootFromLinks([root, reply('1700000300000200'), reply('1700000400000300')]), root);
  assert.equal(threadRootFromLinks([reply('1700000400000300'), reply('1700000500000400')]), root);
  assert.equal(threadRootFromLinks([root]), root);
  assert.equal(threadRootFromLinks(['javascript:alert(1)', `${HOST}/team/U0AAA`, reply('1700000300000200')]), root);
});

test('a reply that names the root is believed over a message that names none', () => {
  const root = `${HOST}/archives/C0AAA/p1700000000000100`;
  const unnamed = `${HOST}/archives/C0AAA/p1700000300000200?cid=C0AAA`;
  const named = `${HOST}/archives/C0AAA/p1700000400000300?thread_ts=1700000000.000100&cid=C0AAA`;
  assert.equal(threadRootFromLinks([unnamed, named]), root);
  assert.equal(threadRootFromLinks([unnamed]), `${HOST}/archives/C0AAA/p1700000300000200`);
  assert.equal(threadRootFromLinks([`${HOST}/team/U0AAA`, unnamed]), `${HOST}/archives/C0AAA/p1700000300000200`);
});

test('a thread pane with no message link gives nothing', () => {
  assert.equal(threadRootFromLinks([]), null);
  assert.equal(threadRootFromLinks(NOT_PERMALINKS), null);
  assert.equal(threadRootFromLinks([`${HOST}/team/U0AAA`]), null);
});
