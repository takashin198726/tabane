import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const SOURCE = await readFile(new URL('../src/mention-groups-main.js', import.meta.url), 'utf8');

const text = (insert) => ({ insert });
const mention = (id, label, isGroup = false) => ({
  insert: label,
  attributes: { slackmention: { id, label, mention: isGroup, unverified: false } },
});
const ROSARIO = mention('U0ROS', '@Rosario');
// What a menu item carries: the group, and "from", the user whose mention the menu was opened on.
const SUPPORT = { id: 'S0SUP', label: '@support-team', from: 'U0ROS' };
const SUPPORT_OP = mention('S0SUP', '@support-team', true);

// Merges neighbours with equal attributes, the way Quill reports its contents.
function compact(ops) {
  const out = [];
  for (const op of ops) {
    const last = out.at(-1);
    const bothText = typeof last?.insert === 'string' && typeof op.insert === 'string';
    if (bothText && JSON.stringify(last.attributes) === JSON.stringify(op.attributes)) {
      last.insert += op.insert;
    } else if (op.insert !== '') {
      out.push(structuredClone(op));
    }
  }
  return out;
}

// A stand-in for Slack's Quill instance: keeps one entry per UTF-16 unit (an embed counts as
// one) and applies deltas (retain / delete / insert) the way Quill does.
function fakeQuill(initialOps) {
  const units = (op) => (typeof op.insert === 'string' ? op.insert.split('') : [op.insert]).map((ch) => ({ ch, attributes: op.attributes }));
  const chars = compact(initialOps).flatMap(units);
  const calls = { updates: [], selections: [], focused: 0 };
  return {
    calls,
    getContents: () => ({ ops: compact(chars.map(({ ch, attributes }) => ({ insert: ch, ...(attributes && { attributes }) }))) }),
    updateContents(delta, source) {
      calls.updates.push({ delta: structuredClone(delta), source });
      let at = 0;
      for (const op of delta.ops) {
        if (op.retain !== undefined) {
          at += op.retain;
        } else if (op.delete !== undefined) {
          chars.splice(at, op.delete);
        } else {
          const inserted = units(op);
          chars.splice(at, 0, ...inserted);
          at += inserted.length;
        }
      }
    },
    setSelection: (index, length, source) => calls.selections.push({ index, length, source }),
    focus: () => {
      calls.focused += 1;
    },
  };
}

// Runs the real MAIN-world script against a fake document holding one composer and a menu.
// The composer renders one <ts-mention> per mention op unless "render" says otherwise.
const perOp = (ops) => ops.filter((op) => op.attributes?.slackmention).map((op) => ({ ...op.attributes.slackmention, text: op.insert }));
const MENU = '.tabane-mention-menu';
const MENU_ITEM = '.tabane-mention-menu__item';

function setup(initialOps, { withQuill = true, render = perOp } = {}) {
  const listeners = [];
  const document = { addEventListener: (type, listener, capture) => listeners.push({ type, listener, capture }) };
  vm.runInContext(SOURCE, vm.createContext({ document, console: { warn() {} } }));

  const quill = fakeQuill(initialOps);
  const container = { __quill: withQuill ? quill : undefined };
  const editor = {
    closest: (selector) => (selector === '.ql-container' ? container : null),
    querySelectorAll: (selector) => (selector === 'ts-mention' ? mentions() : []),
  };
  let rendered = null;
  function mentions() {
    rendered ??= render(quill.getContents().ops).map(({ id, label, text: textContent }) => {
      const element = {
        localName: 'ts-mention',
        isConnected: true,
        dataset: { id, label },
        textContent,
        closest: (selector) => ({ '.ql-editor': editor, '.ql-editor ts-mention': element })[selector] ?? null,
      };
      return element;
    });
    return rendered;
  }

  function click(target, { trusted = true } = {}) {
    for (const { type, listener, capture } of listeners) {
      if (type === 'click' && capture === true) {
        listener({ type, target, isTrusted: trusted });
      }
    }
  }

  const menu = { closest: (selector) => (selector === MENU ? menu : null) };
  function menuItem({ id, label, from }) {
    const item = {
      dataset: { groupId: id, label, from },
      attributes: {},
      setAttribute: (name, value) => {
        item.attributes[name] = value;
      },
      closest: (selector) => ({ [MENU]: menu, [MENU_ITEM]: item })[selector] ?? null,
    };
    return item;
  }
  // The item for a roster: its members as JSON, and "from" as for a group.
  function rosterItem({ members, from }) {
    const item = menuItem({ from });
    item.dataset = { members: typeof members === 'string' ? members : JSON.stringify(members), from };
    return item;
  }
  const swapped = (item) => item.attributes['data-swapped'] === 'true';

  // The user clicks a mention, then the menu item for "request". True when the script reports
  // the swap as done.
  function dispatch(target, request) {
    click(target);
    const item = menuItem(request);
    click(item);
    return swapped(item);
  }

  // The user clicks a mention, then the menu item of a roster.
  function expand(target, request) {
    click(target);
    const item = rosterItem(request);
    click(item);
    return swapped(item);
  }

  return { quill, mentions, click, menu, menuItem, rosterItem, swapped, dispatch, expand, ops: () => quill.getContents().ops };
}

test('the clicked user mention becomes the chosen group mention', () => {
  const { quill, mentions, dispatch, ops } = setup([text('tabane test '), ROSARIO, text(' \n')]);
  assert.equal(dispatch(mentions()[0], SUPPORT), true);
  assert.deepEqual(ops(), [text('tabane test '), SUPPORT_OP, text(' \n')]);
  assert.equal(quill.calls.updates.length, 1);
  assert.equal(quill.calls.updates[0].source, 'user');
  assert.equal(quill.calls.focused, 1);
});

test('positions count UTF-16 units and embeds, as the editor does', () => {
  const emoji = setup([text('😀 hi '), ROSARIO, text(' x\n')]);
  assert.equal(emoji.dispatch(emoji.mentions()[0], SUPPORT), true);
  assert.deepEqual(emoji.ops(), [text('😀 hi '), SUPPORT_OP, text(' x\n')]);
  assert.equal(emoji.quill.calls.selections[0].index, '😀 hi @support-team '.length);

  const image = { insert: { slackemoji: 'tada' } };
  const embed = setup([image, text(' '), ROSARIO, text(' x\n')]);
  assert.equal(embed.dispatch(embed.mentions()[0], SUPPORT), true);
  assert.deepEqual(embed.ops(), [image, text(' '), SUPPORT_OP, text(' x\n')]);
  assert.equal(embed.quill.calls.selections[0].index, 1 + ' @support-team '.length);
});

// Slack opens its own mention autocomplete while the caret sits right after a mention, and
// Enter then picks a suggestion instead of sending.
test('the caret lands one character past the new mention', () => {
  const { quill, mentions, dispatch } = setup([text('tabane test '), ROSARIO, text(', hi\n')]);
  dispatch(mentions()[0], SUPPORT);
  assert.deepEqual(quill.calls.selections, [{ index: 'tabane test @support-team,'.length, length: 0, source: 'user' }]);
});

test('a mention that ends a line gets a space after it, and the caret goes past the space', () => {
  const { quill, mentions, dispatch, ops } = setup([text('hi '), ROSARIO, text('\nnext line\n')]);
  assert.equal(dispatch(mentions()[0], SUPPORT), true);
  assert.deepEqual(ops(), [text('hi '), SUPPORT_OP, text(' \nnext line\n')]);
  assert.deepEqual(quill.calls.selections, [{ index: 'hi @support-team '.length, length: 0, source: 'user' }]);
});

test('a mention at the very start needs no leading retain', () => {
  const { quill, mentions, dispatch, ops } = setup([ROSARIO, text(' hi\n')]);
  assert.equal(dispatch(mentions()[0], SUPPORT), true);
  assert.deepEqual(ops(), [SUPPORT_OP, text(' hi\n')]);
  assert.equal(quill.calls.updates[0].delta.ops.some((op) => op.retain === 0), false);
});

test('only the clicked one of two mentions of the same person is swapped', () => {
  const { mentions, dispatch, ops } = setup([ROSARIO, text(' and '), ROSARIO, text('\n')]);
  assert.equal(dispatch(mentions()[1], SUPPORT), true);
  assert.deepEqual(ops(), [ROSARIO, text(' and '), SUPPORT_OP, text(' \n')]);
});

test('other mentions and their order are left alone', () => {
  const tim = mention('U0TIM', '@Tim');
  const sales = mention('S0SAL', '@sales-team', true);
  const { mentions, dispatch, ops } = setup([tim, text(' '), sales, text(' '), ROSARIO, text(' x\n')]);
  assert.equal(dispatch(mentions()[2], SUPPORT), true);
  assert.deepEqual(ops(), [tim, text(' '), sales, text(' '), SUPPORT_OP, text(' x\n')]);
});

test('only real clicks count, on the mention and on the menu item alike', () => {
  const { quill, mentions, click, menuItem, swapped, ops } = setup([text('hi '), ROSARIO, text(' \n')]);
  const forged = menuItem(SUPPORT);
  click(mentions()[0]);
  click(forged, { trusted: false });
  assert.equal(swapped(forged), false);

  const unarmed = setup([text('hi '), ROSARIO, text(' \n')]);
  const item = unarmed.menuItem(SUPPORT);
  unarmed.click(unarmed.mentions()[0], { trusted: false });
  unarmed.click(item);
  assert.equal(unarmed.swapped(item), false);
  assert.equal(quill.calls.updates.length + unarmed.quill.calls.updates.length, 0);

  const real = menuItem(SUPPORT);
  click(real);
  assert.equal(swapped(real), true);
  assert.deepEqual(ops(), [text('hi '), SUPPORT_OP, text(' \n')]);
});

test('the mention to swap is the last thing clicked outside the menu', () => {
  const tim = mention('U0TIM', '@Tim');
  const doc = [ROSARIO, text(' and '), tim, text(' \n')];

  const moved = setup(doc);
  moved.click(moved.mentions()[0]);
  moved.click(moved.mentions()[1]);
  const forTim = moved.menuItem({ ...SUPPORT, from: 'U0TIM' });
  moved.click(forTim);
  assert.equal(moved.swapped(forTim), true);
  assert.deepEqual(moved.ops(), [ROSARIO, text(' and '), SUPPORT_OP, text(' \n')]);

  const left = setup(doc);
  left.click(left.mentions()[0]);
  left.click({ closest: () => null });
  const afterLeaving = left.menuItem(SUPPORT);
  left.click(afterLeaving);
  assert.equal(left.swapped(afterLeaving), false);

  const inside = setup(doc);
  inside.click(inside.mentions()[0]);
  inside.click(inside.menu);
  const afterNote = inside.menuItem(SUPPORT);
  inside.click(afterNote);
  assert.equal(inside.swapped(afterNote), true);

  const gone = setup(doc);
  gone.click(gone.mentions()[0]);
  gone.mentions()[0].isConnected = false;
  const afterRemoval = gone.menuItem(SUPPORT);
  gone.click(afterRemoval);
  assert.equal(gone.swapped(afterRemoval), false);
});

test('a mention that is no longer the person the menu was opened for is left alone', () => {
  const tim = mention('U0TIM', '@Tim');
  const { quill, mentions, dispatch } = setup([text('hi '), tim, text(' only\n')]);
  assert.equal(dispatch(mentions()[0], SUPPORT), false);
  assert.equal(dispatch(mentions()[0], { ...SUPPORT, from: 'U0TIM' }), true);
  assert.equal(quill.calls.updates.length, 1);
});

test('a group mention is never swapped', () => {
  const sales = mention('S0SAL', '@sales-team', true);
  const { quill, mentions, dispatch } = setup([text('hi '), sales, text(' \n')]);
  assert.equal(dispatch(mentions()[0], { ...SUPPORT, from: 'S0SAL' }), false);
  assert.equal(quill.calls.updates.length, 0);
});

// Adjacent mentions of one person share their format, so the editor reports them as one op.
test('nothing changes when the editor holds fewer mention ops than the composer shows mentions', () => {
  const three = () => Array.from({ length: 3 }, () => ({ id: 'U0ROS', label: '@Rosario', text: '@Rosario' }));
  const { quill, mentions, dispatch } = setup([ROSARIO, ROSARIO, text(' x '), ROSARIO, text('\n')], { render: three });
  for (const element of mentions()) {
    assert.equal(dispatch(element, SUPPORT), false);
  }
  assert.equal(quill.calls.updates.length, 0);
});

test('nothing changes when the element and the editor contents disagree', () => {
  const { quill, mentions, dispatch, ops } = setup([text('hi '), ROSARIO, text('\n')]);
  const before = ops();
  const original = mentions()[0];
  original.dataset = { id: 'U0OTHER', label: '@Other' };
  assert.equal(dispatch(original, { ...SUPPORT, from: 'U0OTHER' }), false);
  original.dataset = { id: 'U0ROS', label: '@Rosario' };
  original.textContent = '@Rosie';
  assert.equal(dispatch(original, SUPPORT), false);
  assert.deepEqual(ops(), before);
  assert.equal(quill.calls.updates.length, 0);
});

test('a menu item that does not name a group is ignored', () => {
  const { quill, mentions, dispatch } = setup([text('hi '), ROSARIO, text('\n')]);
  const bad = [
    { id: 'S0SUP', label: '@support-team' },
    { ...SUPPORT, from: 'S0SAL' },
    { ...SUPPORT, id: undefined },
    { ...SUPPORT, id: 'U0ROS', label: '@Rosario' },
    { ...SUPPORT, label: undefined },
    { ...SUPPORT, label: 'support-team' },
    { ...SUPPORT, label: '@support team' },
    { ...SUPPORT, label: '@support@team' },
    { ...SUPPORT, label: '@support\u200bteam' },
    { ...SUPPORT, label: '@\u202emaet' },
    { ...SUPPORT, label: `@${'x'.repeat(200)}` },
    { ...SUPPORT, id: 's0sup' },
    { ...SUPPORT, id: 'W0SUP' },
    { ...SUPPORT, id: 'xS0SUP' },
    { ...SUPPORT, id: 'S0SUP!' },
  ];
  for (const request of bad) {
    assert.equal(dispatch(mentions()[0], request), false, JSON.stringify(request));
  }
  assert.equal(quill.calls.updates.length, 0);
});

test('clicks on anything but a composer mention arm nothing', () => {
  const { quill, mentions, dispatch } = setup([text('hi '), ROSARIO, text('\n')]);
  assert.equal(dispatch({ localName: 'span', closest: () => null }, SUPPORT), false);
  assert.equal(dispatch(null, SUPPORT), false);
  const elsewhere = { ...mentions()[0] };
  elsewhere.closest = (selector) => (selector === '.ql-editor ts-mention' ? elsewhere : mentions()[0].closest(selector));
  assert.equal(dispatch(elsewhere, SUPPORT), false); // not one of the editor's own mentions
  assert.equal(quill.calls.updates.length, 0);
});

test('a composer without a Quill instance is left alone', () => {
  const { mentions, dispatch } = setup([text('hi '), ROSARIO, text('\n')], { withQuill: false });
  assert.equal(dispatch(mentions()[0], SUPPORT), false);
});

test('an editor that throws does not take the page down', () => {
  const { quill, mentions, dispatch } = setup([text('hi '), ROSARIO, text('\n')]);
  const target = mentions()[0];
  quill.updateContents = () => {
    throw new Error('boom');
  };
  assert.equal(dispatch(target, SUPPORT), false);
});

// Property: for any document and any clicked user mention, the result equals the document
// with exactly that mention op replaced (plus a space when it ended a line), and the caret is
// one character past the new mention; a clicked group mention changes nothing. The oracle
// works on ops; the script works on indexes.
test('swapping any mention in any document replaces exactly that mention', () => {
  let seed = 20261202;
  const random = (n) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  const people = [ROSARIO, mention('U0TIM', '@Tim'), mention('W0ELI', '@Eliza'), mention('S0SAL', '@sales-team', true)];
  const words = ['', ' ', 'hi ', 'a', '\n', ' and ', '日本語 ', '@plain ', '😀'];

  for (let run = 0; run < 300; run++) {
    const doc = [];
    for (let i = 0, n = 1 + random(8); i < n; i++) {
      doc.push(random(2) ? people[random(people.length)] : text(words[random(words.length)]));
    }
    doc.push(text('\n'));
    const { quill, mentions, dispatch, ops } = setup(doc);
    const before = ops();
    const count = mentions().length;
    if (count === 0) {
      continue;
    }
    const nth = random(count);

    let seen = -1;
    let start = 0;
    const expected = [];
    before.forEach((op, i) => {
      if (!(op.attributes?.slackmention && ++seen === nth)) {
        expected.push(op);
        return;
      }
      start = before.slice(0, i).reduce((sum, earlier) => sum + earlier.insert.length, 0);
      const endsLine = !before[i + 1] || before[i + 1].insert.startsWith('\n');
      expected.push(SUPPORT_OP, ...(endsLine ? [text(' ')] : []));
    });

    const context = `nth=${nth} doc=${JSON.stringify(before)}`;
    const target = mentions()[nth];
    const request = { ...SUPPORT, from: target.dataset.id };
    if (target.dataset.id.startsWith('S')) {
      assert.equal(dispatch(target, request), false, context);
      assert.deepEqual(ops(), before, context);
      continue;
    }
    assert.equal(dispatch(target, request), true, context);
    assert.deepEqual(ops(), compact(expected), context);
    assert.deepEqual(quill.calls.selections, [{ index: start + SUPPORT.label.length + 1, length: 0, source: 'user' }], context);
  }
});

test('the menu item the other script builds for a group is one this script accepts', async () => {
  const { groupsForUser, swapRequest } = await import('../src/lib/mention-groups.js');
  const directory = { version: 1, workspaces: { T0AAA: { name: 'alpha', fetchedAt: null, groups: [{ id: SUPPORT.id, handle: SUPPORT.label.slice(1), name: 'Support', users: ['U0ROS'] }] } } };
  const [group] = groupsForUser(directory, { workspaceId: 'T0AAA' }, 'U0ROS');
  const { mentions, click, swapped, ops } = setup([text('hi '), ROSARIO, text(' \n')]);
  const item = { dataset: swapRequest(group, 'U0ROS'), attributes: {}, setAttribute: (name, value) => (item.attributes[name] = value) };
  item.closest = (selector) => (selector === '.tabane-mention-menu__item' ? item : selector === '.tabane-mention-menu' ? {} : null);
  click(mentions()[0]);
  click(item);
  assert.equal(swapped(item), true);
  assert.equal(ops()[1].attributes.slackmention.id, SUPPORT.id);
});

// ---- rosters -------------------------------------------------------------------------------

const TIM = mention('U0TIM', '@Tim Guest');
const ELIZA = mention('W0ELI', '@イライザ');
const member = (op) => ({ id: op.attributes.slackmention.id, label: op.insert });
const TEAM = { members: [member(ROSARIO), member(TIM), member(ELIZA)], from: 'U0ROS' };

test('the clicked mention becomes one mention per roster member, in roster order', () => {
  const { quill, mentions, expand, ops } = setup([text('hi '), ROSARIO, text(' please look\n')]);
  assert.equal(expand(mentions()[0], TEAM), true);
  assert.deepEqual(ops(), [text('hi '), ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' please look\n')]);
  assert.equal(quill.calls.updates.length, 1);
  assert.equal(quill.calls.updates[0].source, 'user');
  const length = '@Rosario @Tim Guest @イライザ'.length;
  assert.deepEqual(quill.calls.selections, [{ index: 3 + length + 1, length: 0, source: 'user' }]);
  assert.equal(quill.calls.focused, 1);
});

test('any member can be the one that was clicked, and keeps the roster order', () => {
  const { mentions, expand, ops } = setup([TIM, text(' hello\n')]);
  assert.equal(expand(mentions()[0], { ...TEAM, from: 'U0TIM' }), true);
  assert.deepEqual(ops(), [ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' hello\n')]);
});

test('members already mentioned elsewhere in the composer are not mentioned twice', () => {
  const { mentions, expand, ops } = setup([ELIZA, text(' and '), ROSARIO, text(' ok\n')]);
  assert.equal(expand(mentions()[1], TEAM), true);
  assert.deepEqual(ops(), [ELIZA, text(' and '), ROSARIO, text(' '), TIM, text(' ok\n')]);
});

test('the clicked person stays even when mentioned a second time elsewhere', () => {
  const { mentions, expand, ops } = setup([ROSARIO, text(' and '), ROSARIO, text(' ok\n')]);
  assert.equal(expand(mentions()[1], TEAM), true);
  assert.deepEqual(ops(), [ROSARIO, text(' and '), ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' ok\n')]);
});

test('the clicked mention itself is kept as it is, whatever name the roster remembers', () => {
  const renamed = mention('U0ROS', '@Rosario New');
  const { mentions, expand, ops } = setup([text('hi '), renamed, text(' x\n')]);
  assert.equal(expand(mentions()[0], TEAM), true);
  assert.deepEqual(ops(), [text('hi '), renamed, text(' '), TIM, text(' '), ELIZA, text(' x\n')]);
});

test('an expansion that ends a line gets a space after it, and the caret goes past the space', () => {
  const { quill, mentions, expand, ops } = setup([ROSARIO, text('\n')]);
  assert.equal(expand(mentions()[0], TEAM), true);
  assert.deepEqual(ops(), [ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' \n')]);
  assert.deepEqual(quill.calls.selections, [{ index: '@Rosario @Tim Guest @イライザ'.length + 1, length: 0, source: 'user' }]);
});

test('a group mention among the others is left alone and does not count as a person', () => {
  const { mentions, expand, ops } = setup([SUPPORT_OP, text(' '), ROSARIO, text(' x\n')]);
  assert.equal(expand(mentions()[1], TEAM), true);
  assert.deepEqual(ops(), [SUPPORT_OP, text(' '), ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' x\n')]);
});

test('a roster item that is not a usable list of people is ignored', () => {
  const people = TEAM.members;
  const many = Array.from({ length: 101 }, (_, i) => ({ id: `U0M${i}`, label: `@m${i}` }));
  const bad = [
    '',
    'not json',
    'null',
    '{}',
    '"U0ROS"',
    JSON.stringify([people[0]]),
    JSON.stringify([...many.slice(0, 99), people[0], people[1]]),
    JSON.stringify([people[0], people[0]]),
    JSON.stringify([people[0], null]),
    JSON.stringify([people[0], 'U0TIM']),
    JSON.stringify([people[0], { id: 'S0SUP', label: '@support-team' }]),
    JSON.stringify([people[0], { id: 'U0TIM' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: 'Tim' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: '@Tim\nGuest' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: '@Tim\tGuest' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: '@Tim\u200bGuest' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: '@ Tim' }]),
    JSON.stringify([people[0], { id: ['U0TIM'], label: '@Tim' }]),
    JSON.stringify([people[0], { id: 'U0TIM', label: `@${'y'.repeat(101)}` }]),
  ];
  for (const members of bad) {
    const { mentions, expand, ops } = setup([text('hi '), ROSARIO, text(' \n')]);
    assert.equal(expand(mentions()[0], { members, from: 'U0ROS' }), false, members.slice(0, 60));
    assert.deepEqual(ops(), [text('hi '), ROSARIO, text(' \n')]);
  }
  const accepted = setup([text('hi '), ROSARIO, text(' \n')]);
  assert.equal(accepted.expand(accepted.mentions()[0], { members: [...many.slice(0, 99), people[0]], from: 'U0ROS' }), true);
});

test('a roster is expanded only from a mention of one of its members', () => {
  const outsider = setup([mention('U0ANA', '@Ana'), text(' \n')]);
  assert.equal(outsider.expand(outsider.mentions()[0], { ...TEAM, from: 'U0ANA' }), false);
  const mismatch = setup([TIM, text(' \n')]);
  assert.equal(mismatch.expand(mismatch.mentions()[0], TEAM), false);
  const group = setup([SUPPORT_OP, text(' \n')]);
  assert.equal(group.expand(group.mentions()[0], { ...TEAM, from: 'S0SUP' }), false);
  assert.deepEqual(group.ops(), [SUPPORT_OP, text(' \n')]);
});

test('a roster item only counts when really clicked', () => {
  const { mentions, click, rosterItem, swapped, ops } = setup([text('hi '), ROSARIO, text(' \n')]);
  click(mentions()[0]);
  const forged = rosterItem(TEAM);
  click(forged, { trusted: false });
  assert.equal(swapped(forged), false);
  assert.deepEqual(ops(), [text('hi '), ROSARIO, text(' \n')]);
});

test('the roster item the other script builds is one this script accepts', async () => {
  const { expandRequest, rostersForUser } = await import('../src/lib/rosters.js');
  const store = { version: 1, workspaces: { T0AAA: [{ name: 'team', members: TEAM.members }] } };
  const [roster] = rostersForUser(store, 'T0AAA', 'U0ROS');
  const { mentions, click, rosterItem, swapped, ops } = setup([ROSARIO, text(' x\n')]);
  const item = rosterItem(TEAM);
  item.dataset = expandRequest(roster, 'U0ROS');
  click(mentions()[0]);
  click(item);
  assert.equal(swapped(item), true);
  assert.deepEqual(ops(), [ROSARIO, text(' '), TIM, text(' '), ELIZA, text(' x\n')]);
});

test('expanding any mention in any document adds exactly the members that were missing', () => {
  let seed = 20261203;
  const random = (n) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  const people = [ROSARIO, TIM, ELIZA, mention('U0ANA', '@Ana'), mention('U0BEN', '@Ben B')];
  const others = [...people, mention('S0SAL', '@sales-team', true)];
  const words = ['', ' ', 'hi ', 'a', '\n', ' and ', '日本語 ', '@plain ', '😀'];

  for (let run = 0; run < 300; run++) {
    const doc = [];
    for (let i = 0, n = 1 + random(8); i < n; i++) {
      doc.push(random(2) ? others[random(others.length)] : text(words[random(words.length)]));
    }
    doc.push(text('\n'));
    const { quill, mentions, expand, ops } = setup(doc);
    const before = ops();
    const count = mentions().length;
    if (count === 0) {
      continue;
    }
    const nth = random(count);
    const target = mentions()[nth];
    const from = target.dataset.id;
    const roster = people.filter((op) => op.attributes.slackmention.id === from || random(2));
    const request = { members: roster.map(member), from };
    const context = `nth=${nth} roster=${roster.map((op) => op.insert)} doc=${JSON.stringify(before)}`;
    if (from.startsWith('S') || roster.length < 2) {
      assert.equal(expand(target, request), false, context);
      assert.deepEqual(ops(), before, context);
      continue;
    }

    let seen = -1;
    let at = -1;
    before.forEach((op, i) => {
      if (op.attributes?.slackmention && ++seen === nth) {
        at = i;
      }
    });
    const elsewhere = before.filter((op, i) => i !== at && op.attributes?.slackmention).map((op) => op.attributes.slackmention.id);
    const added = roster
      .filter((op) => op.attributes.slackmention.id === from || !elsewhere.includes(op.attributes.slackmention.id))
      .map((op) => (op.attributes.slackmention.id === from ? before[at] : op));
    const block = added.flatMap((op, i) => (i > 0 ? [text(' '), op] : [op]));
    const endsLine = !before[at + 1] || before[at + 1].insert.startsWith('\n');
    const start = before.slice(0, at).reduce((sum, earlier) => sum + earlier.insert.length, 0);
    const length = block.reduce((sum, op) => sum + op.insert.length, 0);

    assert.equal(expand(target, request), true, context);
    assert.deepEqual(ops(), compact([...before.slice(0, at), ...block, ...(endsLine ? [text(' ')] : []), ...before.slice(at + 1)]), context);
    assert.deepEqual(quill.calls.selections, [{ index: start + length + 1, length: 0, source: 'user' }], context);
  }
});
