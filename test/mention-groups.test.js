import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIRECTORY_REQUEST,
  createDirectoryCache,
  daysSince,
  directoryInfo,
  groupsForUser,
  menuKeyAction,
  mergeWorkspace,
  nameKeyAction,
  parseDirectory,
  placeFromPath,
  swapRequest,
  toWorkspaceEntry,
} from '../src/lib/mention-groups.js';

const group = (id, handle, users, extra = {}) => ({ id, handle, name: handle.toUpperCase(), users, ...extra });

const DIRECTORY = {
  version: 1,
  workspaces: {
    T0AAA: {
      name: 'alpha',
      enterpriseId: 'E0ORG',
      fetchedAt: '2026-12-01T00:00:00.000Z',
      groups: [group('S0SUP', 'support-team', ['U0ROS', 'U0TIM']), group('S0SAL', 'sales-team', ['U0ROS', 'U0ELI'])],
      channels: ['C0GEN', 'C0SHARED'],
    },
    T0BBB: {
      name: 'beta',
      enterpriseId: 'E0ORG',
      fetchedAt: '2026-11-20T00:00:00.000Z',
      groups: [group('S0OPS', 'ops', ['U0ROS'])],
      channels: ['C0OPS', 'C0SHARED'],
    },
    T0CCC: {
      name: 'gamma',
      fetchedAt: '2026-12-02T00:00:00.000Z',
      groups: [group('S0DEV', 'dev', ['U0ROS'])],
    },
  },
};

// ---- parseDirectory ----------------------------------------------------------------------

test('ids must be strings of the exact shape, whatever else is in the file', () => {
  const ok = group('S0OK', 'ok', ['U0ROS']);
  const badGroups = [
    null,
    'S0SUP',
    [ok],
    { ...ok, id: ['S0ARR'] },
    { ...ok, id: 'xS0SUP' },
    { ...ok, id: 'S0SUP!' },
    { ...ok, id: 's0sup' },
    { ...ok, id: 'S1' },
    { ...ok, id: 'U0ROS' },
    { ...ok, handle: 'a@b' },
    { ...ok, handle: 'x'.repeat(101) },
    { ...ok, handle: 'zero\u200bwidth' },
    { ...ok, handle: '\u202eflipped' },
    { ...ok, handle: ['ok'] },
  ];
  const badUsers = [42, null, ['U0ARR'], 'U0ROS!', 'xU0ROS', 'u0ros', 'B0BOT', 'S0SUP', 'U1'];
  const parsed = parseDirectory({
    workspaces: {
      T0AAA: { name: 'alpha', enterpriseId: ['E0ORG'], groups: [...badGroups, { ...ok, users: [...badUsers, 'U0ROS', 'W0ELI'] }] },
      T: { groups: [ok] },
      xT0AAA: { groups: [ok] },
      'T0AAA ': { groups: [ok] },
      t0aaa: { groups: [ok] },
    },
  });
  assert.deepEqual(parsed, {
    version: 1,
    workspaces: { T0AAA: { name: 'alpha', fetchedAt: null, groups: [{ ...ok, users: ['U0ROS', 'W0ELI'] }] } },
  });
});

test('a well-formed directory survives parsing unchanged', () => {
  assert.deepEqual(parseDirectory(structuredClone(DIRECTORY)), DIRECTORY);
});

test('anything that is not a directory parses to an empty one', () => {
  for (const raw of [undefined, null, 'x', 42, [], {}, { workspaces: [] }, { workspaces: 'no' }]) {
    assert.deepEqual(parseDirectory(raw), { version: 1, workspaces: {} });
  }
});

test('malformed workspaces, groups and members are dropped, the rest is kept', () => {
  const parsed = parseDirectory({
    workspaces: {
      'not-a-team-id': { fetchedAt: '2026-12-01T00:00:00.000Z', groups: [] },
      T0BAD: 'nope',
      T0AAA: {
        name: 42,
        enterpriseId: 'not-an-enterprise',
        fetchedAt: 'yesterday',
        groups: [
          group('S0OK', 'ok', ['U0ONE', 'W0TWO', 'bogus', 7, 'U0ONE']),
          group('X0BAD', 'bad-id', ['U0ONE']),
          group('S0SPC', 'has space', ['U0ONE']),
          group('S0AT', '@at', ['U0ONE']),
          { id: 'S0NOH', name: 'no handle', users: ['U0ONE'] },
          { id: 'S0NOU', handle: 'no-users' },
          'junk',
        ],
      },
    },
  });
  assert.deepEqual(parsed, {
    version: 1,
    workspaces: {
      T0AAA: {
        name: '',
        fetchedAt: null,
        groups: [
          { id: 'S0OK', handle: 'ok', name: 'OK', users: ['U0ONE', 'W0TWO'] },
          { id: 'S0NOU', handle: 'no-users', name: 'no-users', users: [] },
        ],
      },
    },
  });
});

test('parsing never mutates its input', () => {
  const raw = structuredClone(DIRECTORY);
  parseDirectory(raw).workspaces.T0AAA.groups[0].users.push('U0NEW');
  assert.deepEqual(raw, DIRECTORY);
});

// ---- toWorkspaceEntry --------------------------------------------------------------------

const AUTH = { ok: true, team: 'tabane sandbox', team_id: 'T0AAA', enterprise_id: 'E0ORG' };
const LIST = {
  ok: true,
  usergroups: [
    { id: 'S0SUP', handle: 'support-team', name: 'Support Team', date_delete: 0, users: ['U0ROS', 'U0TIM'], user_count: 2 },
    { id: 'S0OLD', handle: 'old-team', name: 'Old Team', date_delete: 1796000000, users: ['U0ROS'] },
    { id: 'S0EMP', handle: 'empty-team', name: 'Empty Team', date_delete: 0 },
  ],
};

test('API responses become a workspace entry, without deleted groups', () => {
  const { teamId, entry } = toWorkspaceEntry({ auth: AUTH, usergroups: LIST, channels: ['C0GEN'], fetchedAt: '2026-12-02T12:00:00.000Z' });
  assert.equal(teamId, 'T0AAA');
  assert.deepEqual(entry, {
    name: 'tabane sandbox',
    enterpriseId: 'E0ORG',
    fetchedAt: '2026-12-02T12:00:00.000Z',
    groups: [
      { id: 'S0SUP', handle: 'support-team', name: 'Support Team', users: ['U0ROS', 'U0TIM'] },
      { id: 'S0EMP', handle: 'empty-team', name: 'Empty Team', users: [] },
    ],
    channels: ['C0GEN'],
  });
});

test('a workspace outside an Enterprise org has no enterpriseId', () => {
  const { entry } = toWorkspaceEntry({ auth: { ok: true, team: 'solo', team_id: 'T0AAA' }, usergroups: LIST, fetchedAt: '2026-12-02T12:00:00.000Z' });
  assert.equal('enterpriseId' in entry, false);
});

test('a failed API call is reported by its Slack error code', () => {
  const at = '2026-12-02T12:00:00.000Z';
  assert.throws(() => toWorkspaceEntry({ auth: { ok: false, error: 'invalid_auth' }, usergroups: LIST, fetchedAt: at }), /auth\.test: invalid_auth/);
  assert.throws(
    () => toWorkspaceEntry({ auth: AUTH, usergroups: { ok: false, error: 'plan_upgrade_required' }, fetchedAt: at }),
    /usergroups\.list: plan_upgrade_required/,
  );
  assert.throws(() => toWorkspaceEntry({ auth: { ok: true }, usergroups: LIST, fetchedAt: at }), /auth\.test: no team_id/);
  assert.throws(() => toWorkspaceEntry({ auth: AUTH, usergroups: { ok: true }, fetchedAt: at }), /usergroups\.list: no usergroups/);
});

// ---- mergeWorkspace ----------------------------------------------------------------------

test('a team id that is not a string is no team id', () => {
  const usergroups = { ok: true, usergroups: [] };
  assert.throws(() => toWorkspaceEntry({ auth: { ok: true, team_id: ['T0AAA'] }, usergroups, fetchedAt: null }), /auth\.test: no team_id/);
});

test('merging replaces one workspace and keeps the others', () => {
  const entry = { name: 'alpha', fetchedAt: '2026-12-03T00:00:00.000Z', groups: [group('S0NEW', 'new', ['U0ROS'])] };
  const merged = mergeWorkspace(DIRECTORY, 'T0AAA', entry);
  assert.deepEqual(merged.workspaces.T0AAA, entry);
  assert.deepEqual(merged.workspaces.T0BBB, DIRECTORY.workspaces.T0BBB);
  assert.deepEqual(Object.keys(merged.workspaces).sort(), ['T0AAA', 'T0BBB', 'T0CCC']);
  assert.equal(DIRECTORY.workspaces.T0AAA.groups.length, 2);
});

// ---- groupsForUser -----------------------------------------------------------------------

const handles = (groups) => groups.map((g) => g.handle);
const at = (workspaceId, channelId) => ({ workspaceId, channelId });

test('a team id finds the groups of that workspace only, sorted by handle, whatever the channel', () => {
  assert.deepEqual(groupsForUser(DIRECTORY, at('T0AAA', 'C0GEN'), 'U0ROS'), [
    { id: 'S0SAL', handle: 'sales-team', name: 'SALES-TEAM' },
    { id: 'S0SUP', handle: 'support-team', name: 'SUPPORT-TEAM' },
  ]);
  assert.deepEqual(handles(groupsForUser(DIRECTORY, at('T0AAA', 'C0NOTLISTED'), 'U0TIM')), ['support-team']);
  assert.deepEqual(handles(groupsForUser(DIRECTORY, at('T0AAA'), 'U0TIM')), ['support-team']);
  assert.deepEqual(handles(groupsForUser(DIRECTORY, at('T0CCC'), 'U0ROS')), ['dev']);
});

test('an enterprise id finds only the groups of the workspace the channel belongs to', () => {
  assert.deepEqual(groupsForUser(DIRECTORY, at('E0ORG', 'C0GEN'), 'U0ROS'), [
    { id: 'S0SAL', handle: 'sales-team', name: 'SALES-TEAM' },
    { id: 'S0SUP', handle: 'support-team', name: 'SUPPORT-TEAM' },
  ]);
  assert.deepEqual(groupsForUser(DIRECTORY, at('E0ORG', 'C0OPS'), 'U0ROS'), [{ id: 'S0OPS', handle: 'ops', name: 'OPS' }]);
  assert.deepEqual(groupsForUser(DIRECTORY, at('E0ORG', 'C0OPS'), 'U0TIM'), []);
});

test('a channel shared by several workspaces of the org finds the groups of each, named by workspace', () => {
  assert.deepEqual(groupsForUser(DIRECTORY, at('E0ORG', 'C0SHARED'), 'U0ROS'), [
    { id: 'S0OPS', handle: 'ops', name: 'OPS', workspace: 'beta' },
    { id: 'S0SAL', handle: 'sales-team', name: 'SALES-TEAM', workspace: 'alpha' },
    { id: 'S0SUP', handle: 'support-team', name: 'SUPPORT-TEAM', workspace: 'alpha' },
  ]);
  const nameless = structuredClone(DIRECTORY);
  nameless.workspaces.T0BBB.name = '';
  assert.deepEqual(groupsForUser(nameless, at('E0ORG', 'C0SHARED'), 'U0ROS')[0], { id: 'S0OPS', handle: 'ops', name: 'OPS', workspace: 'T0BBB' });
});

test('in an Enterprise org, a channel no fetched workspace lists finds nothing', () => {
  for (const channelId of ['C0NOTLISTED', 'D0DIRECT', undefined, null, ['C0GEN'], 'C0GE']) {
    assert.deepEqual(groupsForUser(DIRECTORY, at('E0ORG', channelId), 'U0ROS'), [], String(channelId));
  }
  const noChannels = structuredClone(DIRECTORY);
  delete noChannels.workspaces.T0AAA.channels;
  assert.deepEqual(groupsForUser(noChannels, at('E0ORG', 'C0GEN'), 'U0ROS'), []);
  assert.deepEqual(handles(groupsForUser(noChannels, at('E0ORG', 'C0SHARED'), 'U0ROS')), ['ops']);
  assert.deepEqual(groupsForUser(DIRECTORY, at('E0OTHER', 'C0GEN'), 'U0ROS'), []);
});

test('a workspace outside any org is never found by an enterprise id', () => {
  const directory = structuredClone(DIRECTORY);
  directory.workspaces.T0CCC.channels = ['C0GEN'];
  assert.deepEqual(groupsForUser(directory, at(undefined, 'C0GEN'), 'U0ROS'), []);
  assert.deepEqual(handles(groupsForUser(directory, at('E0ORG', 'C0GEN'), 'U0ROS')), ['sales-team', 'support-team']);
});

test('a user id that merely starts like a member id is not a member', () => {
  const directory = { version: 1, workspaces: { T0AAA: { name: '', fetchedAt: null, groups: [group('S0SUP', 'support-team', ['U0ROSA'])] } } };
  assert.deepEqual(groupsForUser(directory, at('T0AAA'), 'U0ROS'), []);
  assert.deepEqual(groupsForUser(directory, at('T0AAA'), 'U0ROSAB'), []);
  assert.equal(groupsForUser(directory, at('T0AAA'), 'U0ROSA').length, 1);
});

test('unknown workspaces, unknown users and users without groups find nothing', () => {
  assert.deepEqual(groupsForUser(DIRECTORY, at('T0ZZZ', 'C0GEN'), 'U0ROS'), []);
  assert.deepEqual(groupsForUser(DIRECTORY, at('T0AAA'), 'U0NOBODY'), []);
  assert.deepEqual(groupsForUser(DIRECTORY, at(undefined), 'U0ROS'), []);
  assert.deepEqual(groupsForUser(DIRECTORY, undefined, 'U0ROS'), []);
  assert.deepEqual(groupsForUser(parseDirectory(null), at('T0AAA'), 'U0ROS'), []);
});

test('the same group listed by two workspaces is offered once, under the first', () => {
  const directory = structuredClone(DIRECTORY);
  directory.workspaces.T0BBB.groups.push(group('S0SUP', 'support-team', ['U0ROS']));
  const found = groupsForUser(directory, at('E0ORG', 'C0SHARED'), 'U0ROS');
  assert.deepEqual(handles(found), ['ops', 'sales-team', 'support-team']);
  assert.equal(found[2].workspace, 'alpha');
});

test('two groups with the same handle in different workspaces are both offered', () => {
  const directory = structuredClone(DIRECTORY);
  directory.workspaces.T0BBB.groups.push(group('S0ASUP', 'support-team', ['U0ROS']));
  assert.deepEqual(
    groupsForUser(directory, at('E0ORG', 'C0SHARED'), 'U0ROS').filter((g) => g.handle === 'support-team'),
    [
      { id: 'S0ASUP', handle: 'support-team', name: 'SUPPORT-TEAM', workspace: 'beta' },
      { id: 'S0SUP', handle: 'support-team', name: 'SUPPORT-TEAM', workspace: 'alpha' },
    ],
  );
});

test('in any directory, every group found is one the person is in, from a workspace that covers the place', () => {
  let seed = 11;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const pick = (list) => list[next(list.length)];
  const TEAMS = ['T0AAA', 'T0BBB', 'T0CCC', 'T0DDD'];
  const ORGS = ['E0ORG', 'E0OTHER', undefined];
  const CHANNELS = ['C0ONE', 'C0TWO', 'C0THREE'];
  const USERS = ['U0ROS', 'U0TIM', 'U0ELI'];
  for (let run = 0; run < 400; run++) {
    const workspaces = {};
    for (const teamId of TEAMS.filter(() => next(3) > 0)) {
      workspaces[teamId] = {
        name: teamId.toLowerCase(),
        enterpriseId: pick(ORGS),
        fetchedAt: null,
        groups: ['S0ONE', 'S0TWO', `S0${teamId}`].filter(() => next(2)).map((id) => group(id, `h-${id.toLowerCase()}`, USERS.filter(() => next(2)))),
        ...(next(3) > 0 && { channels: CHANNELS.filter(() => next(2)) }),
      };
    }
    const directory = parseDirectory({ version: 1, workspaces });
    const place = at(pick([...TEAMS, 'E0ORG', 'E0OTHER', undefined]), pick([...CHANNELS, 'C0NONE', undefined]));
    const userId = pick(USERS);
    const covers = ([teamId, workspace]) =>
      teamId === place.workspaceId || (workspace.enterpriseId !== undefined && workspace.enterpriseId === place.workspaceId && (workspace.channels ?? []).includes(place.channelId));
    const covering = Object.entries(directory.workspaces).filter(covers);
    const expected = new Set(covering.flatMap(([, workspace]) => workspace.groups.filter((g) => g.users.includes(userId)).map((g) => g.id)));
    const found = groupsForUser(directory, place, userId);
    assert.deepEqual(new Set(found.map((g) => g.id)), expected, JSON.stringify({ workspaces, place, userId }));
    assert.equal(found.length, expected.size);
    assert.equal(found.every((g) => 'workspace' in g === covering.length > 1), true);
  }
});

// ---- placeFromPath -----------------------------------------------------------------------

test('the place is read from the path of the Slack client', () => {
  assert.deepEqual(placeFromPath('/client/E0ORG/C0GEN'), at('E0ORG', 'C0GEN'));
  assert.deepEqual(placeFromPath('/client/T0AAA/C0GEN/thread/C0GEN-1700000000.000100'), at('T0AAA', 'C0GEN'));
  assert.deepEqual(placeFromPath('/client/E0ORG/D0DIRECT'), at('E0ORG', 'D0DIRECT'));
  assert.deepEqual(placeFromPath('/client/E0ORG/threads'), at('E0ORG', undefined));
  assert.deepEqual(placeFromPath('/client/E0ORG'), at('E0ORG', undefined));
  assert.deepEqual(placeFromPath('/client/X0ORG/C0GEN'), at(undefined, undefined));
  assert.deepEqual(placeFromPath('/client/E0ORGx/C0GEN'), at(undefined, undefined));
  assert.deepEqual(placeFromPath('/client/E0ORG/C0GENx'), at('E0ORG', undefined));
  assert.deepEqual(placeFromPath('/archives/C0GEN'), at(undefined, undefined));
  assert.deepEqual(placeFromPath('/redirect/client/E0ORG/C0GEN'), at(undefined, undefined));
});

// ---- directoryInfo / daysSince -----------------------------------------------------------

test('directory info reports the group count and the oldest fetch of the workspaces covering the place', () => {
  assert.deepEqual(directoryInfo(DIRECTORY, at('T0AAA')), { groupCount: 2, fetchedAt: '2026-12-01T00:00:00.000Z' });
  assert.deepEqual(directoryInfo(DIRECTORY, at('E0ORG', 'C0SHARED')), { groupCount: 3, fetchedAt: '2026-11-20T00:00:00.000Z' });
  assert.deepEqual(directoryInfo(DIRECTORY, at('E0ORG', 'C0OPS')), { groupCount: 1, fetchedAt: '2026-11-20T00:00:00.000Z' });
  assert.equal(directoryInfo(DIRECTORY, at('E0ORG', 'C0NOTLISTED')), null);
  assert.equal(directoryInfo(DIRECTORY, at('T0ZZZ')), null);
});

test('days since a fetch are whole days, never negative, null when unknown', () => {
  const now = new Date('2026-12-02T12:00:00.000Z');
  assert.equal(daysSince('2026-12-02T00:00:00.000Z', now), 0);
  assert.equal(daysSince('2026-12-01T11:00:00.000Z', now), 1);
  assert.equal(daysSince('2026-11-20T00:00:00.000Z', now), 12);
  assert.equal(daysSince('2026-12-05T00:00:00.000Z', now), 0);
  assert.equal(daysSince(null, now), null);
  assert.equal(daysSince('yesterday', now), null);
});

// ---- menu keys -------------------------------------------------------------------------------

test('arrow keys move through the items and wrap, starting from no selection', () => {
  assert.deepEqual(menuKeyAction('ArrowDown', -1, 3), { type: 'focus', index: 0 });
  assert.deepEqual(menuKeyAction('ArrowDown', 0, 3), { type: 'focus', index: 1 });
  assert.deepEqual(menuKeyAction('ArrowDown', 2, 3), { type: 'focus', index: 0 });
  assert.deepEqual(menuKeyAction('ArrowUp', -1, 3), { type: 'focus', index: 2 });
  assert.deepEqual(menuKeyAction('ArrowUp', 2, 3), { type: 'focus', index: 1 });
  assert.deepEqual(menuKeyAction('ArrowUp', 0, 3), { type: 'focus', index: 2 });
});

test('Enter and Space pick only an item the arrow keys have moved onto', () => {
  for (const key of ['Enter', ' ']) {
    assert.deepEqual(menuKeyAction(key, -1, 3), { type: 'swallow' });
    assert.deepEqual(menuKeyAction(key, 0, 3), { type: 'pick' });
    assert.deepEqual(menuKeyAction(key, 2, 3), { type: 'pick' });
  }
});

test('any key that is not for the menu closes it, so typing on never picks a group', () => {
  for (const key of ['Escape', 'Tab', 'End', 'Home', 'PageDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'a', 'あ', 'Process', 'Unidentified']) {
    for (const current of [-1, 0, 2]) {
      assert.deepEqual(menuKeyAction(key, current, 3), { type: 'close' }, `${key} at ${current}`);
    }
  }
});

test('a modifier key on its own does nothing', () => {
  for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) {
    assert.deepEqual(menuKeyAction(key, 1, 3), { type: 'pass' });
  }
});

test('in the name field Enter saves and Escape cancels, unless the key belongs to an input method', () => {
  assert.equal(nameKeyAction('Enter', false), 'save');
  assert.equal(nameKeyAction('Escape', false), 'cancel');
  assert.equal(nameKeyAction('Enter', true), 'type');
  assert.equal(nameKeyAction('Escape', true), 'type');
});

test('every other key in the name field is typed, including the ones that work the menu', () => {
  for (const key of ['a', 'あ', ' ', 'ArrowDown', 'ArrowUp', 'Backspace', 'Tab', 'Home', 'Process', 'Shift']) {
    for (const composing of [false, true]) {
      assert.equal(nameKeyAction(key, composing), 'type', `${key} composing=${composing}`);
    }
  }
});

test('no key sequence picks a group without an arrow key first', () => {
  const keys = ['Enter', ' ', 'End', 'Home', 'Tab', 'a', 'Shift', 'Escape', 'PageUp'];
  let seed = 7;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let run = 0; run < 500; run++) {
    let current = -1;
    for (let step = 0; step < 6; step++) {
      const action = menuKeyAction(keys[next(keys.length)], current, 1 + next(4));
      assert.notEqual(action.type, 'pick');
      assert.notEqual(action.type, 'focus');
      if (action.type === 'close') {
        break;
      }
    }
  }
});

// ---- swap request ----------------------------------------------------------------------------

test('a swap request names the group, its mention label and the person it replaces', () => {
  assert.deepEqual(swapRequest({ id: 'S0SUP', handle: 'support-team', name: 'Support' }, 'U0ROS'), {
    groupId: 'S0SUP',
    label: '@support-team',
    from: 'U0ROS',
  });
});

// ---- directory cache -------------------------------------------------------------------------

const LOADED = { version: 1, workspaces: { T0AAA: { name: 'alpha', fetchedAt: null, groups: [group('S0SUP', 'support', ['U0ROS'])] } } };

function cacheSetup(load) {
  const clock = { now: 1_000_000 };
  const errors = [];
  const cache = createDirectoryCache(load, { maxAgeMs: 60_000, now: () => clock.now, onError: (error) => errors.push(error) });
  return { clock, errors, cache };
}

test('the directory request is the one message the worker answers', () => {
  assert.deepEqual(DIRECTORY_REQUEST, { type: 'tabane:usergroups' });
});

test('the directory is loaded once and then reused until it is a minute old', async () => {
  let loads = 0;
  const { clock, cache, errors } = cacheSetup(async () => {
    loads += 1;
    return LOADED;
  });
  assert.deepEqual(await cache(), parseDirectory(LOADED));
  clock.now += 60_000;
  await cache();
  assert.equal(loads, 1);
  clock.now += 1;
  await cache();
  assert.equal(loads, 2);
  assert.deepEqual(errors, []);
});

test('whatever is loaded goes through the parser', async () => {
  const { cache } = cacheSetup(async () => ({ workspaces: { nonsense: 1 } }));
  assert.deepEqual(await cache(), parseDirectory(null));
  const missing = cacheSetup(async () => null);
  assert.deepEqual(await missing.cache(), parseDirectory(null));
});

test('a failed load is reported, keeps the last good directory and is retried on the next call', async () => {
  const outcomes = [() => LOADED, () => Promise.reject(new Error('no worker')), () => { throw new Error('context invalidated'); }, () => ({ version: 1, workspaces: {} })];
  let loads = 0;
  const { clock, cache, errors } = cacheSetup(() => outcomes[loads++]());
  await cache();
  clock.now += 60_001;
  assert.deepEqual(await cache(), parseDirectory(LOADED));
  assert.deepEqual(errors.map((error) => error.message), ['no worker']);
  assert.deepEqual(await cache(), parseDirectory(LOADED));
  assert.deepEqual(errors.map((error) => error.message), ['no worker', 'context invalidated']);
  assert.deepEqual(await cache(), parseDirectory(null));
  assert.equal(loads, 4);
});

test('a load that fails before any has succeeded yields an empty directory', async () => {
  const { cache, errors } = cacheSetup(() => Promise.reject(new Error('no worker')));
  assert.deepEqual(await cache(), parseDirectory(null));
  assert.equal(errors.length, 1);
});

test('calls made while a load is under way share it', async () => {
  let loads = 0;
  let release;
  const loading = new Promise((resolve) => (release = resolve));
  const { cache } = cacheSetup(() => {
    loads += 1;
    return loading;
  });
  const both = Promise.all([cache(), cache()]);
  release(LOADED);
  const [first, second] = await both;
  assert.equal(loads, 1);
  assert.deepEqual(first, second);
});

// ---- channels --------------------------------------------------------------------------------

test('a workspace keeps its channel list, without duplicates or anything that is not a channel id', () => {
  const parsed = parseDirectory({
    version: 1,
    workspaces: {
      T0AAA: { name: 'alpha', groups: [], channels: ['C0GEN', 'G0PRIV', 'C0GEN', 'D0DIRECT', 'c0lower', ['C0NEST'], 7, null, 'C0'] },
      T0BBB: { name: 'beta', groups: [], channels: 'C0GEN' },
      T0CCC: { name: 'gamma', groups: [] },
    },
  });
  assert.deepEqual(parsed.workspaces.T0AAA.channels, ['C0GEN', 'G0PRIV']);
  assert.equal('channels' in parsed.workspaces.T0BBB, false);
  assert.equal('channels' in parsed.workspaces.T0CCC, false);
});

test('a workspace in an Enterprise org is fetched with its channels', () => {
  const { entry } = toWorkspaceEntry({ auth: AUTH, usergroups: LIST, channels: ['C0GEN', 'C0OPS'], fetchedAt: '2026-12-02T12:00:00.000Z' });
  assert.deepEqual(entry.channels, ['C0GEN', 'C0OPS']);
  assert.throws(() => toWorkspaceEntry({ auth: AUTH, usergroups: LIST, fetchedAt: '2026-12-02T12:00:00.000Z' }), /conversations\.list: no channels/);
});

test('a workspace outside an Enterprise org needs no channels', () => {
  const { enterprise_id: _, ...auth } = AUTH;
  const { entry } = toWorkspaceEntry({ auth, usergroups: LIST, fetchedAt: '2026-12-02T12:00:00.000Z' });
  assert.equal('channels' in entry, false);
});
