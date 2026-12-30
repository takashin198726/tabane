import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as markdown from '../src/lib/markdown.js';

const { treeToMarkdown, treeToHtml, formatSourceHeader, formatMessageLink, codeBlockText } = markdown;
const await_import = markdown;

// Tree nodes mirror what src/copy-markdown.js builds from the DOM:
//   { type: 'text', text }  |  { type: 'el', tag, attrs: {}, classes: [], children: [] }
const t = (text) => ({ type: 'text', text });
const el = (tag, attrs = {}, children = [], classes = []) => ({ type: 'el', tag, attrs, classes, children });
const s = (type, extra = {}) => ({ 'data-stringify-type': type, ...extra });
const section = (...children) => el('div', {}, children, ['p-rich_text_section']);
const block = (...children) => el('div', {}, children, ['p-rich_text_block']);

test('inline formatting maps to GFM', () => {
  const tree = block(section(
    el('b', s('bold'), [t('bold')]), t(' '),
    el('i', s('italic'), [t('italic')]), t(' '),
    el('s', s('strike'), [t('gone')]), t(' '),
    el('code', s('code'), [t('x = 1')]),
  ));
  assert.equal(treeToMarkdown(tree), '**bold** _italic_ ~~gone~~ `x = 1`');
});

test('line breaks and paragraph breaks', () => {
  const tree = block(section(t('one'), el('br'), t('two'), el('span', s('paragraph-break'), [], ['c-mrkdwn__br']), t('three')));
  assert.equal(treeToMarkdown(tree), 'one\ntwo\n\nthree');
});

test('emoji, mentions and replaced timestamps become plain text', () => {
  const tree = block(section(
    el('span', {}, [el('img', s('emoji', { 'data-stringify-emoji': ':trophy:' }))], ['c-emoji']),
    t(' '),
    el('a', s('mention', { 'data-stringify-label': '@William', href: 'https://x.slack.com/team/U1' }), [t('@William')], ['c-link', 'c-member_slug']),
    t(' '),
    el('span', s('replace', { 'data-stringify-text': '2026-09-08' }), [t('Sep 8th')]),
  ));
  assert.equal(treeToMarkdown(tree), ':trophy: @William 2026-09-08');
});

test('links keep their URL; a bare URL stays bare', () => {
  const tree = block(section(
    el('a', { href: 'https://example.com/doc', 'data-stringify-link': 'https://example.com/doc' }, [t('the doc')], ['c-link']),
    t(' '),
    el('a', { href: 'https://example.com/', 'data-stringify-link': 'https://example.com/' }, [t('https://example.com/')], ['c-link']),
  ));
  assert.equal(treeToMarkdown(tree), '[the doc](https://example.com/doc) https://example.com/');
});

test('code blocks become fenced blocks on their own lines', () => {
  const tree = block(section(t('before')), el('pre', s('pre'), [t('retry: 3\ntimeout: 30')], ['c-mrkdwn__pre']), section(t('after')));
  assert.equal(treeToMarkdown(tree), 'before\n\n```\nretry: 3\ntimeout: 30\n```\n\nafter');
});

test('quotes prefix every line', () => {
  const tree = block(el('blockquote', s('quote'), [t('first'), el('br'), t('second')], ['c-mrkdwn__quote']));
  assert.equal(treeToMarkdown(tree), '> first\n> second');
});

test('bullet and numbered lists, with Slack-style flat items carrying an indent', () => {
  const tree = block(
    el('ul', s('unordered-list'), [
      el('li', { 'data-stringify-indent': '0' }, [t('a')]),
      el('li', { 'data-stringify-indent': '1' }, [t('a-1')]),
      el('li', { 'data-stringify-indent': '0' }, [t('b')]),
    ], ['p-rich_text_list']),
    el('ol', s('ordered-list'), [
      el('li', { 'data-stringify-indent': '0' }, [t('one')]),
      el('li', { 'data-stringify-indent': '0' }, [t('two')]),
    ], ['p-rich_text_list']),
  );
  assert.equal(treeToMarkdown(tree), '- a\n  - a-1\n- b\n\n1. one\n2. two');
});

test('unknown wrappers are transparent and surrounding whitespace is trimmed', () => {
  const tree = block(section(el('span', { 'data-sk': 'tooltip_parent' }, [t('  hello  ')]), el('div', {}, [t('world')])));
  assert.equal(treeToMarkdown(tree), 'hello  world');
});

test('HTML output mirrors the structure for pasting back into Slack', () => {
  const tree = block(
    section(el('b', s('bold'), [t('bold')]), t(' & '), el('a', { href: 'https://example.com/?a=1&b=2' }, [t('link')], ['c-link']), el('br'), el('code', s('code'), [t('<x>')])),
    el('pre', s('pre'), [t('a < b')], ['c-mrkdwn__pre']),
    el('blockquote', s('quote'), [t('q')], ['c-mrkdwn__quote']),
    el('ul', s('unordered-list'), [el('li', { 'data-stringify-indent': '0' }, [t('item')])], ['p-rich_text_list']),
  );
  assert.equal(
    treeToHtml(tree),
    '<p><b>bold</b> &amp; <a href="https://example.com/?a=1&amp;b=2">link</a><br><code>&lt;x&gt;</code></p><pre>a &lt; b</pre><blockquote><p>q</p></blockquote><ul><li>item</li></ul>',
  );
});

test('the source header quotes sender, time, channel and permalink', () => {
  const header = formatSourceHeader({ sender: 'takashin', timestamp: '2026-09-08 15:04', channel: '#all-dev', permalink: 'https://x.slack.com/archives/C1/p1' });
  assert.equal(header.markdown, '**takashin** · [2026-09-08 15:04](https://x.slack.com/archives/C1/p1) · #all-dev');
  assert.equal(header.html, '<b>takashin</b> · <a href="https://x.slack.com/archives/C1/p1">2026-09-08 15:04</a> · #all-dev');
});

test('quoting a message prefixes every markdown line and wraps the html', () => {
  const tree = block(section(t('a'), el('br'), t('b')));
  const header = formatSourceHeader({ sender: 's', timestamp: 't', channel: '#c', permalink: 'https://p' });
  assert.equal(treeToMarkdown(tree, { header }), '> **s** · [t](https://p) · #c\n>\n> a\n> b');
  assert.equal(treeToHtml(tree, { header }), '<blockquote><p><b>s</b> · <a href="https://p">t</a> · #c</p><p>a<br>b</p></blockquote>');
});

test('whitespace between blocks (DOM indentation) produces no empty paragraphs', () => {
  const tree = block(t('\n  '), section(t('a')), t('\n  '), el('pre', s('pre'), [t('x')], ['c-mrkdwn__pre']), t('\n'));
  assert.equal(treeToMarkdown(tree), 'a\n\n```\nx\n```');
  assert.equal(treeToHtml(tree), '<p>a</p><pre>x</pre>');
});

test('a quote may contain blocks (sections, code); each line is prefixed', () => {
  const tree = block(el('blockquote', s('quote'), [section(t('intro')), el('pre', s('pre'), [t('x = 1')], ['c-mrkdwn__pre'])], ['c-mrkdwn__quote']));
  assert.equal(treeToMarkdown(tree), '> intro\n>\n> ```\n> x = 1\n> ```');
  assert.equal(treeToHtml(tree), '<blockquote><p>intro</p><pre>x = 1</pre></blockquote>');
});

test('a link whose visible text is only the start of its URL (Slack slug) becomes the bare URL', () => {
  const href = 'https://x.slack.com/archives/C1/p1?thread_ts=2&cid=C1';
  const slug = el('a', { href }, [el('div', s('replace', { 'data-stringify-text': 'https://x.slack.com/' }), [t('x.slack.com')], ['p-rich_text_slug'])], ['c-link']);
  assert.equal(treeToMarkdown(block(section(slug))), href);
  assert.equal(treeToHtml(block(section(slug))), `<p><a href="${href.replace(/&/g, '&amp;')}">${href.replace(/&/g, '&amp;')}</a></p>`);
});

test('a forwarded message renders as a quote with an attribution line on top', () => {
  // src/copy-markdown.js builds this shape for [data-qa="forwarded_message_card"]
  const attribution = section(el('b', s('bold'), [t('マエス')]), t(' · '), el('a', { href: 'https://p' }, [t('9月2日')], ['c-link']), t(' · '), t('all_自己紹介 内のスレッド'));
  const tree = block(el('blockquote', s('quote'), [attribution, section(t('本文'), el('br'), t('二行目'))], ['tabane-forwarded']));
  assert.equal(treeToMarkdown(tree), '> **マエス** · [9月2日](https://p) · all_自己紹介 内のスレッド\n>\n> 本文\n> 二行目');
  assert.equal(treeToHtml(tree), '<blockquote><p><b>マエス</b> · <a href="https://p">9月2日</a> · all_自己紹介 内のスレッド</p><p>本文<br>二行目</p></blockquote>');
});

test('sourceLineNode builds an attribution line usable at the top of a message or thread entry', () => {
  const { sourceLineNode } = await_import;
  const line = sourceLineNode({ sender: 's', timestamp: 't', channel: '#c', permalink: 'https://p' });
  assert.equal(treeToMarkdown(block(line, section(t('body')))), '**s** · [t](https://p) · #c\n\nbody');
  assert.equal(treeToHtml(block(line)), '<p><b>s</b> · <a href="https://p">t</a> · #c</p>');
  const noLink = sourceLineNode({ sender: 's', timestamp: 't', channel: '', permalink: '' });
  assert.equal(treeToMarkdown(block(noLink)), '**s** · t');
});

test('a message link names its source: sender, time and channel as the text, the permalink as the target', () => {
  const link = formatMessageLink({ sender: 'takashin', timestamp: '2026-09-08 15:04', channel: '#all-dev', permalink: 'https://x.slack.com/archives/C1/p1' });
  assert.equal(link.markdown, '[takashin · 2026-09-08 15:04 · #all-dev](https://x.slack.com/archives/C1/p1)');
  assert.equal(link.html, '<a href="https://x.slack.com/archives/C1/p1">takashin · 2026-09-08 15:04 · #all-dev</a>');

  const reply = formatMessageLink({ sender: 'A & B', timestamp: '', channel: '', permalink: 'https://x.slack.com/archives/C1/p2?thread_ts=1.000001&cid=C1' });
  assert.equal(reply.markdown, '[A & B](https://x.slack.com/archives/C1/p2?thread_ts=1.000001&cid=C1)');
  assert.equal(reply.html, '<a href="https://x.slack.com/archives/C1/p2?thread_ts=1.000001&amp;cid=C1">A &amp; B</a>');
});

test('a message link leaves out what is unknown, and falls back to the URL as its text', () => {
  const permalink = 'https://x.slack.com/archives/C1/p1';
  assert.equal(formatMessageLink({ sender: '', timestamp: '2026-09-08 15:04', channel: '', permalink }).markdown, `[2026-09-08 15:04](${permalink})`);
  assert.equal(formatMessageLink({ sender: 'Mio\n  Sato', timestamp: '', channel: ' #dev ', permalink }).markdown, `[Mio Sato · #dev](${permalink})`);
  assert.deepEqual(formatMessageLink({ sender: '', timestamp: '', channel: '', permalink }), {
    markdown: `[${permalink}](${permalink})`,
    html: `<a href="${permalink}">${permalink}</a>`,
  });
  assert.deepEqual(formatMessageLink({ permalink }), formatMessageLink({ sender: '', timestamp: '', channel: '', permalink }));
});

test('a name cannot start an HTML tag in the Markdown link, nor in the HTML one', () => {
  const link = formatMessageLink({ sender: '<img src=x onerror=alert(1)>', timestamp: '', channel: '', permalink: 'https://x.slack.com/archives/C1/p1' });
  assert.equal(link.markdown, '[\\<img src=x onerror=alert(1)>](https://x.slack.com/archives/C1/p1)');
  assert.equal(link.html, '<a href="https://x.slack.com/archives/C1/p1">&lt;img src=x onerror=alert(1)&gt;</a>');
});

// Reads "[text](target)" back the way a Markdown renderer would: null when the string is not
// exactly one link.
function readMarkdownLink(markdown) {
  if (markdown[0] !== '[') {
    return null;
  }
  let text = '';
  let i = 1;
  for (; i < markdown.length && markdown[i] !== ']'; i++) {
    if (markdown[i] === '[') {
      return null;
    }
    if (markdown[i] === '\\') {
      i += 1;
    }
    text += markdown[i];
  }
  const target = /^\]\(([^()\s]*)\)$/.exec(markdown.slice(i));
  return target && { text, target: target[1] };
}

test('whatever the names and the permalink contain, the link reads back as that text and that target', () => {
  let seed = 20261204;
  const random = (n) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  const pieces = ['a', 'Mio', '[', ']', '(', ')', '\\', '](', '<b>', '&', '"', "'", '*', '_', '`', '日本語', '😀', ' ', '#dev', '](https://evil.test)', '\\]'];
  const word = () => Array.from({ length: random(6) }, () => pieces[random(pieces.length)]).join('');
  const queries = ['', '?x=(a)', '?q=%5Bb%5D', '?a=1&b=2', '?x=)(', "?q='\"<>"];
  const unescapeHtml = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

  for (let run = 0; run < 500; run++) {
    const meta = { sender: word(), timestamp: word(), channel: word() };
    const permalink = new URL(`https://x.slack.com/archives/C1/p${run}${queries[random(queries.length)]}`).href;
    const expected = [meta.sender, meta.timestamp, meta.channel].map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ') || permalink;
    const { markdown, html } = formatMessageLink({ ...meta, permalink });

    const read = readMarkdownLink(markdown);
    assert.notEqual(read, null, markdown);
    assert.equal(read.text, expected, markdown);
    assert.equal(new URL(read.target).href.replace(/%28/g, '(').replace(/%29/g, ')'), permalink, markdown);

    const parts = /^<a href="([^"<>]*)">([^<>]*)<\/a>$/.exec(html);
    assert.notEqual(parts, null, html);
    assert.equal(unescapeHtml(parts[1]), permalink, html);
    assert.equal(unescapeHtml(parts[2]), expected, html);
  }
});

test('the text of a code block is what the fenced block holds', () => {
  const pre = el('pre', s('pre'), [t('retry: 3\n'), el('span', {}, [t('timeout: 30')]), el('br'), t('  indent: kept\n')], ['c-mrkdwn__pre']);
  assert.equal(codeBlockText(pre), 'retry: 3\ntimeout: 30\n  indent: kept');
  assert.equal(treeToMarkdown(block(pre)), `\`\`\`\n${codeBlockText(pre)}\n\`\`\``);
  assert.equal(codeBlockText(el('pre', s('pre'), [])), '');
});
