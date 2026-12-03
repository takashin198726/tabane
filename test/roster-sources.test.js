import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER_SOURCES, loadRosterSources, offeredRosters, watchRosterSources } from '../src/lib/roster-sources.js';

const ROS = { id: 'U0ROS', label: '@Rosario' };
const TIM = { id: 'U0TIM', label: '@Tim Guest' };
const ELI = { id: 'W0ELI', label: '@イライザ' };
const roster = (name, members) => ({ name, members });
const store = (workspaces) => ({ version: 1, workspaces });

// A seeded generator, so that a failing run can be repeated.
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const EMPTY = store({});

// A source whose answer can be swapped (an Error is thrown), which notifies its watchers on
// demand, and whose next load can be held back until release() is called.
function fakeSource(id, answer) {
  const watchers = [];
  let gate = null;
  const source = {
    id,
    label: id,
    answer,
    load: async () => {
      const current = source.answer;
      await gate;
      if (current instanceof Error) {
        throw current;
      }
      return current;
    },
    watch: (onChange) => watchers.push(onChange),
    changed: () => Promise.all(watchers.map((onChange) => onChange())),
    hold: () => {
      let release;
      gate = new Promise((resolve) => {
        release = resolve;
      });
      return () => {
        gate = null;
        release();
      };
    },
  };
  return source;
}

// ---- the registry ------------------------------------------------------------------------

test('the rosters the user saved are a source, the only one that can delete', () => {
  assert.deepEqual(ROSTER_SOURCES.map(({ id }) => id), ['personal']);
  const [personal] = ROSTER_SOURCES;
  assert.equal(personal.label, '');
  assert.equal(typeof personal.remove, 'function');
  assert.ok(Object.isFrozen(ROSTER_SOURCES));
});

test('every source has an id of its own, a label, and can be loaded and watched', () => {
  assert.equal(new Set(ROSTER_SOURCES.map(({ id }) => id)).size, ROSTER_SOURCES.length);
  for (const source of ROSTER_SOURCES) {
    assert.match(source.id, /^[a-z][a-z0-9-]*$/);
    assert.equal(typeof source.label, 'string');
    assert.equal(typeof source.load, 'function');
    assert.equal(typeof source.watch, 'function');
  }
});

test('the registered source reads, watches and deletes what chrome.storage.local holds', async () => {
  const items = { 'roster:T0AAA:support': roster('support', [ROS, TIM]), 'roster:T0AAA:partners': roster('partners', [TIM, ELI]) };
  const listeners = [];
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(items),
        remove: async (key) => {
          delete items[key];
        },
      },
      onChanged: { addListener: (listener) => listeners.push(listener) },
    },
  };
  const heard = [];
  watchRosterSources((loaded) => heard.push(loaded));
  const [{ source, store: loaded }] = await loadRosterSources();
  assert.equal(source, ROSTER_SOURCES[0]);
  assert.deepEqual(loaded.workspaces.T0AAA.map((r) => r.name), ['partners', 'support']);

  await source.remove('T0AAA', 'support');
  for (const listener of listeners) {
    listener({ 'roster:T0AAA:support': {} }, 'local');
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(heard,[[{ source, store: store({ T0AAA: [roster('partners', [TIM, ELI])] }) }]]);
});

// ---- loadRosterSources -------------------------------------------------------------------

test('each source is loaded and parsed, in the order of the sources', async () => {
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const company = fakeSource('company', {
    workspaces: { T0AAA: [roster(' partners ', [TIM, ELI, TIM]), roster('alone', [ROS])], bad: [roster('x', [ROS, TIM])] },
  });
  assert.deepEqual(await loadRosterSources([own, company]), [
    { source: own, store: store({ T0AAA: [roster('support', [ROS, TIM])] }) },
    { source: company, store: store({ T0AAA: [roster('partners', [TIM, ELI])] }) },
  ]);
  assert.deepEqual(await loadRosterSources([]), []);
});

test('a source that answers with nothing usable stands for no rosters', async () => {
  for (const answer of [undefined, null, 'rosters', [], { workspaces: 7 }]) {
    const odd = fakeSource('odd', answer);
    assert.deepEqual(await loadRosterSources([odd]), [{ source: odd, store: EMPTY }]);
  }
});

test('a source that cannot be read is reported with its error, and the others still load', async () => {
  const failure = new Error('storage is gone');
  const broken = fakeSource('broken', failure);
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  assert.deepEqual(await loadRosterSources([broken, own]), [
    { source: broken, store: EMPTY, error: failure },
    { source: own, store: store({ T0AAA: [roster('support', [ROS, TIM])] }) },
  ]);
});

test('a source that throws before it returns a promise is reported the same way', async () => {
  const failure = new TypeError('chrome.storage.managed is undefined');
  const broken = {
    id: 'broken',
    label: '',
    load: () => {
      throw failure;
    },
    watch: () => {},
  };
  assert.deepEqual(await loadRosterSources([broken]), [{ source: broken, store: EMPTY, error: failure }]);
});

test('a source that never answers is given up on, and the others still load', async () => {
  const silent = { id: 'silent', label: '', load: () => new Promise(() => {}), watch: () => {} };
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const [first, second] = await loadRosterSources([silent, own], { timeoutMs: 20 });
  assert.deepEqual(first.store, EMPTY);
  assert.match(first.error.message, /silent.*20 ms/);
  assert.deepEqual(second, { source: own, store: store({ T0AAA: [roster('support', [ROS, TIM])] }) });
});

test('a source that answers in time is not reported as late, and leaves no timer behind', async () => {
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const [entry] = await loadRosterSources([own], { timeoutMs: 60_000 });
  assert.equal(entry.error, undefined);
  // A timer left running would keep this test file from finishing for a minute.
});

// ---- watchRosterSources ------------------------------------------------------------------

test('watching returns a refresh that loads every source and is heard like a change', async () => {
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const heard = [];
  const refresh = watchRosterSources((loaded) => heard.push(loaded), [own]);
  await refresh();
  assert.deepEqual(heard, [[{ source: own, store: store({ T0AAA: [roster('support', [ROS, TIM])] }) }]]);
});

test('a refresh that finishes after a newer change is not heard', async () => {
  const slow = fakeSource('slow', store({ T0AAA: [roster('old', [ROS, TIM])] }));
  const heard = [];
  const refresh = watchRosterSources((loaded) => heard.push(loaded[0].store.workspaces.T0AAA[0].name), [slow]);
  const release = slow.hold();
  const first = refresh();
  slow.answer = store({ T0AAA: [roster('new', [ROS, TIM])] });
  const second = slow.changed();
  release();
  await Promise.all([first, second]);
  assert.deepEqual(heard, ['new']);
});

test('a source that cannot be watched is reported and does not keep the others from being watched', async () => {
  const failure = new Error('no such storage area');
  const deaf = {
    id: 'deaf',
    label: '',
    load: async () => EMPTY,
    watch: () => {
      throw failure;
    },
  };
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const warned = [];
  const warn = console.warn;
  console.warn = (...args) => warned.push(args);
  const heard = [];
  try {
    watchRosterSources((loaded) => heard.push(loaded), [deaf, own]);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned.length, 1);
  assert.match(String(warned[0][0]), /deaf/);
  assert.equal(warned[0][1], failure);
  await own.changed();
  assert.equal(heard.length, 1);
});

test('a watcher is not left waiting by a source that stops answering', async () => {
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const heard = [];
  watchRosterSources((loaded) => heard.push(loaded), [own], { timeoutMs: 20 });
  own.hold();
  await own.changed();
  assert.equal(heard.length, 1);
  assert.match(heard[0][0].error.message, /20 ms/);
});

test('a watcher hears every source again whenever one of them changes', async () => {
  const own = fakeSource('own', store({ T0AAA: [roster('support', [ROS, TIM])] }));
  const company = fakeSource('company', EMPTY);
  const heard = [];
  watchRosterSources((loaded) => heard.push(loaded), [own, company]);
  assert.deepEqual(heard, []);

  company.answer = store({ T0AAA: [roster('partners', [TIM, ELI])] });
  await company.changed();
  assert.deepEqual(heard, [
    [
      { source: own, store: store({ T0AAA: [roster('support', [ROS, TIM])] }) },
      { source: company, store: store({ T0AAA: [roster('partners', [TIM, ELI])] }) },
    ],
  ]);

  own.answer = EMPTY;
  await own.changed();
  assert.equal(heard.length, 2);
  assert.deepEqual(heard[1].map((entry) => entry.store), [EMPTY, store({ T0AAA: [roster('partners', [TIM, ELI])] })]);
});

test('a load that finishes after a newer one is not heard', async () => {
  const slow = fakeSource('slow', store({ T0AAA: [roster('old', [ROS, TIM])] }));
  const heard = [];
  watchRosterSources((loaded) => heard.push(loaded[0].store.workspaces.T0AAA[0].name), [slow]);

  const release = slow.hold();
  const first = slow.changed();
  slow.answer = store({ T0AAA: [roster('new', [ROS, TIM])] });
  const second = slow.changed();
  release();
  await Promise.all([first, second]);
  assert.deepEqual(heard, ['new']);
});

// ---- offeredRosters ----------------------------------------------------------------------

const own = { id: 'personal', label: '' };
const company = { id: 'managed', label: '配布' };
const LOADED = [
  { source: own, store: store({ T0AAA: [roster('support', [ROS, TIM]), roster('all hands', [ROS, TIM, ELI])], E0ORG: [roster('partners', [TIM, ELI])] }) },
  { source: company, store: store({ T0AAA: [roster('support', [ROS, ELI]), roster('board', [ROS, ELI])] }) },
];

test('the rosters offered for a person come from every source, each naming its source', () => {
  assert.deepEqual(offeredRosters(LOADED, 'T0AAA', 'W0ELI'), [
    { ...roster('all hands', [ROS, TIM, ELI]), source: own },
    { ...roster('board', [ROS, ELI]), source: company },
    { ...roster('support', [ROS, ELI]), source: company },
  ]);
});

test('rosters of the same name are both offered, in the order of the sources', () => {
  const offered = offeredRosters(LOADED, 'T0AAA', 'U0ROS');
  assert.deepEqual(offered.map((r) => [r.name, r.source.id]), [
    ['all hands', 'personal'],
    ['board', 'managed'],
    ['support', 'personal'],
    ['support', 'managed'],
  ]);
  const reversed = offeredRosters([...LOADED].reverse(), 'T0AAA', 'U0ROS');
  assert.deepEqual(reversed.filter((r) => r.name === 'support').map((r) => r.source.id), ['managed', 'personal']);
});

test('other workspaces, unknown people and nothing loaded offer nothing', () => {
  assert.deepEqual(offeredRosters(LOADED, 'E0ORG', 'U0ROS'), []);
  assert.deepEqual(offeredRosters(LOADED, 'T0ZZZ', 'U0ROS'), []);
  assert.deepEqual(offeredRosters(LOADED, undefined, 'U0ROS'), []);
  assert.deepEqual(offeredRosters(LOADED, 'T0AAA', 'U0NOBODY'), []);
  assert.deepEqual(offeredRosters([], 'T0AAA', 'U0ROS'), []);
});

test('what is offered is what each source alone would offer, put together', () => {
  const random = mulberry32(31);
  const next = (n) => Math.floor(random() * n);
  const people = [ROS, TIM, ELI, { id: 'U0ANA', label: '@Ana' }];
  const names = ['support', 'on call', '夜間対応', 'a'];
  for (let run = 0; run < 200; run++) {
    const loaded = Array.from({ length: next(4) }, (_, i) => {
      const workspaces = {};
      for (const name of names.filter(() => next(2))) {
        const members = people.filter(() => next(3));
        if (members.length >= 2) {
          (workspaces[['T0AAA', 'E0ORG'][next(2)]] ??= []).push(roster(name, members));
        }
      }
      return { source: { id: `s${i}`, label: `S${i}` }, store: store(workspaces) };
    });
    for (const workspaceId of ['T0AAA', 'E0ORG']) {
      for (const person of people) {
        const offered = offeredRosters(loaded, workspaceId, person.id);
        const expected = loaded.flatMap(({ source, store: s }) =>
          (s.workspaces[workspaceId] ?? []).filter((r) => r.members.some((m) => m.id === person.id)).map((r) => ({ ...r, source })),
        );
        assert.equal(offered.length, expected.length);
        for (const entry of expected) {
          assert.ok(offered.some((r) => r.source === entry.source && r.name === entry.name), `${entry.source.id}/${entry.name}`);
        }
        const namesOffered = offered.map((r) => r.name);
        assert.deepEqual(namesOffered, [...namesOffered].sort());
      }
    }
  }
});
