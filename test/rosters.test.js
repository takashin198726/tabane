import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MEMBERS,
  deleteRoster,
  expandRequest,
  loadRosters,
  membersFromMentions,
  parseRosters,
  putRoster,
  rostersForUser,
  saveRoster,
  watchRosters,
} from '../src/lib/rosters.js';

const ROS = { id: 'U0ROS', label: '@Rosario' };
const TIM = { id: 'U0TIM', label: '@Tim Guest' };
const ELI = { id: 'W0ELI', label: '@イライザ' };
const roster = (name, members) => ({ name, members });

const STORE = {
  version: 1,
  workspaces: {
    T0AAA: [roster('support', [ROS, TIM]), roster('all hands', [ROS, TIM, ELI])],
    E0ORG: [roster('partners', [TIM, ELI])],
  },
};

// ---- parseRosters ------------------------------------------------------------------------

test('a well-formed store survives parsing unchanged', () => {
  assert.deepEqual(parseRosters(STORE), STORE);
  assert.notEqual(parseRosters(STORE).workspaces.T0AAA[0].members, STORE.workspaces.T0AAA[0].members);
});

test('anything that is not a store parses to an empty one', () => {
  for (const raw of [undefined, null, 'x', 7, [], {}, { workspaces: [] }, { workspaces: 'T0AAA' }]) {
    assert.deepEqual(parseRosters(raw), { version: 1, workspaces: {} });
  }
});

test('malformed workspaces, rosters and members are dropped, the rest is kept', () => {
  const parsed = parseRosters({
    workspaces: {
      T0AAA: [
        roster('  support  ', [ROS, TIM, ROS, { id: 'U0TIM', label: '@Impostor' }, { id: 'S0GRP', label: '@group' }, { id: 'U0BAD' }, { id: ['U0ARR'], label: '@x' }, null, 'U0STR']),
        roster('support', [TIM, ELI]),
        roster('', [ROS, TIM]),
        roster('   ', [ROS, TIM]),
        roster('x'.repeat(51), [ROS, TIM]),
        roster('line\nbreak', [ROS, TIM]),
        roster(['array name'], [ROS, TIM]),
        roster('alone', [ROS]),
        roster('no members'),
        roster('labels', [
          ROS,
          { id: 'U0AAA', label: 'no-at' },
          { id: 'U0BBB', label: '@' },
          { id: 'U0CCC', label: '@ leading space' },
          { id: 'U0DDD', label: '@tab\there' },
          { id: 'U0EEE', label: `@${'y'.repeat(101)}` },
          { id: 'U0FFF', label: '@zero​width' },
          { id: 'U0GGG', label: '@Full Name 山田' },
        ]),
        null,
        'support',
      ],
      t0lower: [roster('support', [ROS, TIM])],
      S0GROUP: [roster('support', [ROS, TIM])],
      T0BBB: 'not a list',
    },
  });
  assert.deepEqual(parsed, {
    version: 1,
    workspaces: {
      T0AAA: [roster('support', [ROS, TIM]), roster('labels', [ROS, { id: 'U0GGG', label: '@Full Name 山田' }])],
    },
  });
});

test('a roster with more members than allowed is dropped whole', () => {
  const many = Array.from({ length: MAX_MEMBERS + 1 }, (_, i) => ({ id: `U0M${i}`, label: `@m${i}` }));
  const parsed = parseRosters({ workspaces: { T0AAA: [roster('big', many), roster('fits', many.slice(0, MAX_MEMBERS))] } });
  assert.deepEqual(parsed.workspaces.T0AAA.map((r) => r.name), ['fits']);
});

// ---- membersFromMentions -----------------------------------------------------------------

test('members are the people mentioned in the composer, each once, in order', () => {
  const mentions = [
    { id: 'U0TIM', label: '@Tim Guest' },
    { id: 'S0SUP', label: '@support-team' },
    { id: 'U0ROS', label: '@Rosario' },
    { id: 'U0TIM', label: '@Tim Guest' },
    { id: 'U0BAD', label: undefined },
    { id: undefined, label: '@nobody' },
    { id: 'W0ELI', label: '@イライザ' },
  ];
  assert.deepEqual(membersFromMentions(mentions), [TIM, ROS, ELI]);
  assert.deepEqual(membersFromMentions([]), []);
});

// ---- saveRoster --------------------------------------------------------------------------

test('saving adds a roster to its workspace and leaves the store it was given untouched', () => {
  const before = structuredClone(STORE);
  const { store, saved, replaced } = saveRoster(STORE, 'T0AAA', ' on call ', [ELI, ROS, ELI]);
  assert.deepEqual(saved, roster('on call', [ELI, ROS]));
  assert.equal(replaced, false);
  assert.deepEqual(store.workspaces.T0AAA.map((r) => r.name), ['support', 'all hands', 'on call']);
  assert.deepEqual(store.workspaces.E0ORG, STORE.workspaces.E0ORG);
  assert.deepEqual(STORE, before);
});

test('saving under an existing name replaces that roster in place', () => {
  const { store, replaced } = saveRoster(STORE, 'T0AAA', 'support', [ROS, ELI]);
  assert.equal(replaced, true);
  assert.equal(saveRoster(STORE, 'E0ORG', 'support', [ROS, ELI]).replaced, false);
  assert.deepEqual(store.workspaces.T0AAA, [roster('support', [ROS, ELI]), roster('all hands', [ROS, TIM, ELI])]);
});

test('saving into a workspace without rosters, or into an empty store, starts its list', () => {
  assert.deepEqual(saveRoster(STORE, 'T0NEW', 'support', [ROS, TIM]).store.workspaces.T0NEW, [roster('support', [ROS, TIM])]);
  assert.deepEqual(saveRoster(null, 'E0ORG', 'support', [ROS, TIM]).store, { version: 1, workspaces: { E0ORG: [roster('support', [ROS, TIM])] } });
});

test('names that differ only in how their characters are composed are the same name', () => {
  const composed = 'が';
  const decomposed = 'か\u3099';
  assert.notEqual(composed, decomposed);
  const first = saveRoster(null, 'T0AAA', decomposed, [ROS, TIM]);
  assert.equal(first.saved.name, composed);
  const second = saveRoster(first.store, 'T0AAA', composed, [ROS, ELI]);
  assert.equal(second.replaced, true);
  assert.deepEqual(second.store.workspaces.T0AAA, [roster(composed, [ROS, ELI])]);
});

test('a roster that could not be used is not saved, and the reason is given', () => {
  const many = Array.from({ length: MAX_MEMBERS + 1 }, (_, i) => ({ id: `U0M${i}`, label: `@m${i}` }));
  const cases = [
    [['T0AAA', '', [ROS, TIM]], 'name'],
    [['T0AAA', 'x'.repeat(51), [ROS, TIM]], 'name'],
    [['T0AAA', 'tab\tname', [ROS, TIM]], 'name'],
    [['T0AAA', 'support', [ROS]], 'members'],
    [['T0AAA', 'support', [ROS, ROS]], 'members'],
    [['T0AAA', 'support', [ROS, { id: 'S0SUP', label: '@group' }]], 'members'],
    [['T0AAA', 'support', many], 'members'],
    [[undefined, 'support', [ROS, TIM]], 'workspace'],
    [['C0GEN', 'support', [ROS, TIM]], 'workspace'],
  ];
  for (const [args, error] of cases) {
    assert.deepEqual(saveRoster(STORE, ...args), { store: parseRosters(STORE), error }, JSON.stringify(args));
  }
});

// ---- rostersForUser ----------------------------------------------------------------------

test('the rosters offered for a person are the ones of the workspace that contain them, by name', () => {
  assert.deepEqual(rostersForUser(STORE, 'T0AAA', 'U0ROS').map((r) => r.name), ['all hands', 'support']);
  assert.deepEqual(rostersForUser(STORE, 'T0AAA', 'W0ELI'), [roster('all hands', [ROS, TIM, ELI])]);
  assert.deepEqual(rostersForUser(STORE, 'E0ORG', 'U0TIM').map((r) => r.name), ['partners']);
});

test('other workspaces, unknown people and ids that merely look alike find nothing', () => {
  assert.deepEqual(rostersForUser(STORE, 'E0ORG', 'U0ROS'), []);
  assert.deepEqual(rostersForUser(STORE, 'T0ZZZ', 'U0ROS'), []);
  assert.deepEqual(rostersForUser(STORE, undefined, 'U0ROS'), []);
  assert.deepEqual(rostersForUser(STORE, 'T0AAA', 'U0RO'), []);
  assert.deepEqual(rostersForUser(STORE, 'T0AAA', 'U0ROSA'), []);
  assert.deepEqual(rostersForUser(null, 'T0AAA', 'U0ROS'), []);
});

// ---- expandRequest -----------------------------------------------------------------------

test('an expand request names the members and the person it replaces', () => {
  const request = expandRequest(roster('support', [ROS, TIM]), 'U0TIM');
  assert.deepEqual(Object.keys(request).sort(), ['from', 'members']);
  assert.equal(request.from, 'U0TIM');
  assert.deepEqual(JSON.parse(request.members), [ROS, TIM]);
});

// ---- properties --------------------------------------------------------------------------

test('whatever is saved can be found again by each of its members, and parsing changes nothing', () => {
  let seed = 5;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const people = [ROS, TIM, ELI, { id: 'U0ANA', label: '@Ana' }, { id: 'U0BEN', label: '@Ben B' }];
  const names = ['support', 'on call', '夜間対応', 'a', 'support'];
  for (let run = 0; run < 300; run++) {
    let store = null;
    const expected = new Map();
    for (let step = 0, steps = 1 + next(6); step < steps; step++) {
      const workspaceId = ['T0AAA', 'E0ORG'][next(2)];
      const name = names[next(names.length)];
      const members = people.filter(() => next(2));
      const result = saveRoster(store, workspaceId, name, members);
      store = result.store;
      if (members.length >= 2) {
        assert.equal(result.error, undefined);
        expected.set(`${workspaceId}/${name}`, members);
      } else {
        assert.equal(result.error, 'members');
      }
    }
    assert.deepEqual(parseRosters(store), store);
    for (const [key, members] of expected) {
      const [workspaceId, name] = key.split('/');
      for (const person of people) {
        const found = rostersForUser(store, workspaceId, person.id).some((r) => r.name === name);
        assert.equal(found, members.includes(person), `${key} ${person.id}`);
      }
    }
    const count = Object.values(store?.workspaces ?? {}).reduce((sum, list) => sum + list.length, 0);
    assert.equal(count, expected.size);
  }
});

// ---- chrome.storage ----------------------------------------------------------------------

// A chrome.storage.local whose calls resolve a turn later, as the real one does.
function fakeStorage(initial = {}) {
  const items = structuredClone(initial);
  const listeners = [];
  const later = () => new Promise((resolve) => setImmediate(resolve));
  const notify = (changes, area = 'local') => Promise.all(listeners.map((listener) => listener(changes, area)));
  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          await later();
          assert.equal(keys, null);
          return structuredClone(items);
        },
        async set(values) {
          await later();
          const changes = {};
          for (const [key, value] of Object.entries(values)) {
            changes[key] = { oldValue: items[key], newValue: value };
            items[key] = structuredClone(value);
          }
          await notify(changes);
        },
        async remove(key) {
          await later();
          const changes = { [key]: { oldValue: items[key] } };
          delete items[key];
          await notify(changes);
        },
      },
      onChanged: { addListener: (listener) => listeners.push(listener) },
    },
  };
  return { items, notify };
}

test('a stored roster comes back, and a deleted one does not', async () => {
  const { items } = fakeStorage();
  await putRoster('T0AAA', roster('support', [ROS, TIM]));
  await putRoster('E0ORG', roster('partners', [TIM, ELI]));
  assert.deepEqual(await loadRosters(), {
    version: 1,
    workspaces: { E0ORG: [roster('partners', [TIM, ELI])], T0AAA: [roster('support', [ROS, TIM])] },
  });
  await deleteRoster('T0AAA', 'support');
  assert.deepEqual(await loadRosters(), { version: 1, workspaces: { E0ORG: [roster('partners', [TIM, ELI])] } });
  assert.equal(Object.keys(items).length, 1);
});

test('storing under an existing name replaces that roster only', async () => {
  fakeStorage();
  await putRoster('T0AAA', roster('support', [ROS, TIM]));
  await putRoster('T0AAA', roster('support 2', [ROS, ELI]));
  await putRoster('T0AAA', roster('support', [TIM, ELI]));
  assert.deepEqual((await loadRosters()).workspaces.T0AAA, [roster('support', [TIM, ELI]), roster('support 2', [ROS, ELI])]);
  await deleteRoster('T0AAA', 'support');
  assert.deepEqual((await loadRosters()).workspaces.T0AAA, [roster('support 2', [ROS, ELI])]);
});

test('rosters saved or deleted at the same moment do not undo one another', async () => {
  fakeStorage();
  const save = async (workspaceId, name, members) => {
    const { saved } = saveRoster(await loadRosters(), workspaceId, name, members);
    await putRoster(workspaceId, saved);
  };
  await Promise.all([save('T0AAA', 'alpha', [ROS, TIM]), save('T0AAA', 'beta', [TIM, ELI])]);
  assert.deepEqual((await loadRosters()).workspaces.T0AAA.map((r) => r.name), ['alpha', 'beta']);
  await Promise.all([deleteRoster('T0AAA', 'alpha'), save('T0AAA', 'gamma', [ROS, ELI])]);
  assert.deepEqual((await loadRosters()).workspaces.T0AAA.map((r) => r.name), ['beta', 'gamma']);
});

test('what is stored is the roster as parsed, under its parsed name', async () => {
  const { items } = fakeStorage();
  await putRoster('T0AAA', { name: ' support ', members: [ROS, TIM, ROS], extra: true });
  assert.deepEqual(items, { 'roster:T0AAA:support': roster('support', [ROS, TIM]) });
});

test('a roster that is not usable is refused rather than stored', async () => {
  const { items } = fakeStorage();
  await assert.rejects(putRoster('T0AAA', roster('alone', [ROS])));
  await assert.rejects(putRoster('C0GEN', roster('support', [ROS, TIM])));
  await assert.rejects(putRoster('T0AAA', { name: 'support' }));
  assert.deepEqual(items, {});
});

test('whatever else storage holds is ignored, and what is malformed is dropped', async () => {
  fakeStorage({
    'roster:T0AAA:support': roster('support', [ROS, TIM]),
    'roster:T0AAA:broken': { name: 'broken', members: [ROS] },
    'roster:T0AAA:text': 'support',
    'roster:t0lower:support': roster('support', [ROS, TIM]),
    'roster:__proto__:support': roster('support', [ROS, TIM]),
    'roster:T0BBB': roster('support', [ROS, TIM]),
    'rosterT0AAA:other': roster('other', [ROS, TIM]),
    'folds:T0AAA': { members: [ROS, TIM], name: 'folds' },
    rosters: STORE,
  });
  assert.deepEqual(await loadRosters(), { version: 1, workspaces: { T0AAA: [roster('support', [ROS, TIM])] } });
});

test('a watcher is called whenever a roster is stored or deleted, and for nothing else', async () => {
  const { notify } = fakeStorage();
  let heard = 0;
  watchRosters(() => {
    heard += 1;
  });
  await putRoster('T0AAA', roster('support', [ROS, TIM]));
  assert.equal(heard, 1);
  await deleteRoster('T0AAA', 'support');
  assert.equal(heard, 2);
  await notify({ 'roster:T0AAA:support': { newValue: roster('support', [ROS, TIM]) } }, 'sync');
  await notify({ 'folds:T0AAA': { newValue: 1 } }, 'local');
  await notify({ settings: { newValue: {} } }, 'local');
  assert.equal(heard, 2);
});
