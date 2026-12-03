import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MEMBERS, parseRosters } from '../src/lib/rosters.js';
import { runPipeline, storeProblems } from '../tools/roster-pipeline.mjs';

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
const STORE = store({ T0AAA: [roster('support', [ROS, TIM]), roster('all hands', [ROS, TIM, ELI])], E0ORG: [roster('partners', [TIM, ELI])] });

// ---- storeProblems -----------------------------------------------------------------------

test('a store the extension takes whole has no problems', () => {
  assert.deepEqual(storeProblems(STORE), []);
  assert.deepEqual(storeProblems(store({})), []);
});

test('a name that only needs trimming or composing, and an empty list, are not problems', () => {
  const raw = { workspaces: { T0AAA: [roster('  support ', [ROS, TIM]), roster('が', [TIM, ELI])], T0BBB: [] } };
  assert.deepEqual(storeProblems(raw), []);
  assert.deepEqual(parseRosters(raw).workspaces.T0AAA.map((r) => r.name), ['support', 'が']);
});

test('what is not a store at all is one problem', () => {
  for (const raw of [undefined, null, 'x', 7, [], {}, { workspaces: [] }, { workspaces: 'T0AAA' }]) {
    const problems = storeProblems(raw);
    assert.equal(problems.length, 1, JSON.stringify(raw));
    assert.match(problems[0], /not a roster store/);
  }
});

test('each thing the extension would drop is named by where it is', () => {
  const many = Array.from({ length: MAX_MEMBERS + 1 }, (_, i) => ({ id: `U0M${i}`, label: `@m${i}` }));
  const problems = storeProblems({
    workspaces: {
      T0AAA: [
        roster('fine', [ROS, TIM]),
        roster('', [ROS, TIM]),
        roster('alone', [ROS]),
        roster('crowd', many),
        roster('mixed', [ROS, TIM, ROS, { id: 'S0GRP', label: '@group' }, { id: 'U0BAD' }]),
        roster(' fine ', [TIM, ELI]),
        'support',
        null,
        Object.assign([], roster('array with a name', [ROS, TIM])),
      ],
      t0lower: [roster('support', [ROS, TIM]), roster('other', [ROS, TIM])],
      T0BBB: 'not a list',
    },
  });
  assert.deepEqual(problems.map((line) => line.split(':')[0]), [
    'T0AAA[1]',
    'T0AAA[2]',
    'T0AAA[3]',
    'T0AAA[4] "mixed"',
    'T0AAA[5]',
    'T0AAA[6]',
    'T0AAA[7]',
    'T0AAA[8]',
    't0lower',
    'T0BBB',
  ]);
  assert.match(problems[0], /name/);
  assert.match(problems[1], /2 to 100/);
  assert.match(problems[2], /2 to 100/);
  assert.match(problems[3], /3 of 5 members/);
  assert.match(problems[4], /second roster named "fine"/);
  for (const line of problems.slice(5, 8)) {
    assert.match(line, /not a roster/);
  }
  assert.match(problems[8], /workspace id/);
  assert.match(problems[9], /list/);
});

test('problems name places and roster names, never the people', () => {
  const problems = storeProblems({ workspaces: { T0AAA: [roster('mixed', [ROS, TIM, { id: 'U0SECRET', label: 'Hidden Name' }])] } });
  assert.equal(problems.length, 1);
  assert.doesNotMatch(problems.join('\n'), /U0SECRET|Hidden Name|Rosario|U0ROS/);
});

test('an entry the extension drops for not being a plain object is a problem even if it has a name and members', () => {
  const entry = Object.assign([], roster('lost', [ROS, TIM]));
  const raw = { workspaces: { T0AAA: [roster('kept', [ROS, TIM]), entry] } };
  assert.deepEqual(parseRosters(raw).workspaces.T0AAA.map((r) => r.name), ['kept']);
  assert.equal(storeProblems(raw).length, 1);
});

test('a workspace key that would break the line is printed the way JSON writes it', () => {
  const problems = storeProblems({ workspaces: { 'T0AAA\nT0BBB: all fine': 'not a list' } });
  assert.equal(problems.length, 1);
  assert.doesNotMatch(problems[0], /\n/);
  assert.match(problems[0], /^T0AAA\\nT0BBB/);
});

test('there are no problems exactly when parsing keeps every roster and every member', () => {
  const random = mulberry32(20261203);
  const next = (n) => Math.floor(random() * n);
  const members = [ROS, TIM, ELI, { id: 'U0ANA', label: '@Ana' }, { id: 'S0GRP', label: '@group' }, { id: 'U0BAD', label: 'no-at' }, 'U0STR', null];
  const names = ['support', ' support', 'on call', '夜間対応', '', 'tab\tname', 7];
  const workspaceIds = ['T0AAA', 'E0ORG', 't0lower', 'C0GEN'];
  const count = (workspaces, of) => Object.values(workspaces).reduce((sum, list) => sum + (Array.isArray(list) ? list.reduce((n, r) => n + of(r), 0) : 0), 0);
  let clean = 0;
  for (let run = 0; run < 2000; run++) {
    const workspaces = {};
    for (let w = 0, n = next(3); w < n; w++) {
      const list = Array.from({ length: next(4) }, () => roster(names[next(names.length)], Array.from({ length: next(5) }, () => members[next(next(4) ? 4 : members.length)])));
      workspaces[workspaceIds[next(next(3) ? 2 : workspaceIds.length)]] = next(12) ? list : 'not a list';
    }
    const raw = { workspaces };
    const parsed = parseRosters(raw).workspaces;
    const whole =
      count(parsed, () => 1) === count(workspaces, () => 1) &&
      count(parsed, (r) => r.members.length) === count(workspaces, (r) => (Array.isArray(r?.members) ? r.members.length : 0)) &&
      Object.values(workspaces).every(Array.isArray);
    assert.equal(storeProblems(raw).length === 0, whole, JSON.stringify(raw));
    clean += whole ? 1 : 0;
  }
  // Both outcomes must have been generated often enough for the comparison to mean something.
  assert.ok(clean > 100 && clean < 1900, `${clean} of 2000 stores were whole`);
});

// ---- runPipeline -------------------------------------------------------------------------

const recorder = (name, log) => async (given) => {
  log.push([name, given]);
  return `${name} done`;
};

test('the source is checked, parsed and handed to every sink in order', async () => {
  const log = [];
  const raw = { workspaces: { T0AAA: [roster(' support ', [ROS, TIM])], E0ORG: [roster('partners', [TIM, ELI, ROS])] } };
  const result = await runPipeline({ source: async () => raw, sinks: [recorder('first', log), recorder('second', log)] });
  const expected = store({ T0AAA: [roster('support', [ROS, TIM])], E0ORG: [roster('partners', [TIM, ELI, ROS])] });
  assert.deepEqual(log, [['first', expected], ['second', expected]]);
  assert.deepEqual(result, { rosters: 2, members: 5, reports: ['first done', 'second done'] });
});

test('a source may answer without a promise, and a sink may report nothing', async () => {
  const result = await runPipeline({ source: () => STORE, sinks: [() => {}] });
  assert.deepEqual(result, { rosters: 3, members: 7, reports: [] });
});

test('a sink that changes what it was given does not change what the next one gets', async () => {
  const log = [];
  const vandal = async (given) => {
    given.workspaces.T0AAA[0].members.length = 0;
    delete given.workspaces.E0ORG;
  };
  await runPipeline({ source: async () => STORE, sinks: [vandal, recorder('after', log)] });
  assert.deepEqual(log, [['after', STORE]]);
});

test('a store with problems reaches no sink, and the error lists the problems', async () => {
  const log = [];
  const raw = { workspaces: { T0AAA: [roster('support', [ROS, TIM]), roster('alone', [ROS])] } };
  await assert.rejects(runPipeline({ source: async () => raw, sinks: [recorder('sink', log)] }), (error) => {
    assert.match(error.message, /T0AAA\[1\]/);
    return true;
  });
  assert.deepEqual(log, []);
});

test('a long list of problems is cut short, with the number left out', async () => {
  const raw = { workspaces: { T0AAA: Array.from({ length: 45 }, (_, i) => roster(`alone ${i}`, [ROS])) } };
  await assert.rejects(runPipeline({ source: async () => raw, sinks: [() => {}] }), (error) => {
    assert.equal(error.message.split('\n').filter((line) => /T0AAA\[\d+\]/.test(line)).length, 20);
    assert.match(error.message, /25 more/);
    return true;
  });
});

test('a source without a single roster reaches no sink', async () => {
  const log = [];
  for (const raw of [store({}), store({ T0AAA: [] })]) {
    await assert.rejects(runPipeline({ source: async () => raw, sinks: [recorder('sink', log)] }), /no roster/);
  }
  assert.deepEqual(log, []);
});

test('a source that fails reaches no sink', async () => {
  const log = [];
  const source = async () => {
    throw new Error('directory unreachable');
  };
  await assert.rejects(runPipeline({ source, sinks: [recorder('sink', log)] }), /directory unreachable/);
  assert.deepEqual(log, []);
});

test('a sink that fails stops the run before the sinks after it', async () => {
  const log = [];
  const broken = async () => {
    throw new Error('upload refused');
  };
  await assert.rejects(runPipeline({ source: async () => STORE, sinks: [recorder('first', log), broken, recorder('last', log)] }), /upload refused/);
  assert.deepEqual(log.map(([name]) => name), ['first']);
});

test('with deliver off the source is checked and no sink runs', async () => {
  const log = [];
  const result = await runPipeline({ source: async () => STORE, sinks: [recorder('sink', log)] }, { deliver: false });
  assert.deepEqual(result, { rosters: 3, members: 7, reports: [] });
  assert.deepEqual(log, []);
  await assert.rejects(runPipeline({ source: async () => store({}), sinks: [recorder('sink', log)] }, { deliver: false }), /no roster/);
  assert.deepEqual(log, []);
});

test('with deliver off the sinks are still checked, so that a run that delivers cannot fail on them later', async () => {
  for (const sinks of [undefined, [], ['file']]) {
    await assert.rejects(runPipeline({ source: async () => STORE, sinks }, { deliver: false }), TypeError);
  }
});

test('a config without a source function and a list of sink functions is refused before anything runs', async () => {
  let ran = false;
  const source = async () => {
    ran = true;
    return STORE;
  };
  const cases = [undefined, null, {}, { source }, { source, sinks: 'file' }, { source, sinks: [] }, { source, sinks: ['file'] }, { source: STORE, sinks: [() => {}] }];
  for (const config of cases) {
    await assert.rejects(runPipeline(config), TypeError, JSON.stringify(config));
  }
  assert.equal(ran, false);
});
