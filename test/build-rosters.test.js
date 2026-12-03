import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseRosters } from '../src/lib/rosters.js';
import { jsonFile } from '../tools/roster-sinks.mjs';

const CLI = fileURLToPath(new URL('../tools/build-rosters.mjs', import.meta.url));
const SINKS = new URL('../tools/roster-sinks.mjs', import.meta.url).href;
const STORE = {
  version: 1,
  workspaces: { T0AAA: [{ name: 'support', members: [{ id: 'U0ROS', label: '@Rosario' }, { id: 'U0TIM', label: '@Tim Guest' }] }] },
};

async function inTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), 'tabane-build-rosters-'));
  try {
    return await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A config whose source answers with the given store and whose sink writes out.json beside it.
function writeConfig(dir, store, name = 'tabane.config.mjs') {
  const out = join(dir, 'out.json');
  writeFileSync(
    join(dir, name),
    `import { jsonFile } from ${JSON.stringify(SINKS)};
export default { rosters: { source: async () => (${JSON.stringify(store)}), sinks: [jsonFile(${JSON.stringify(out)})] } };
`,
  );
  return out;
}

const run = (dir, ...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });

// ---- jsonFile ----------------------------------------------------------------------------

test('the file sink writes the store as JSON, making the directory and replacing what was there', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'deep', 'er', 'rosters.json');
    const report = await jsonFile(path)(STORE);
    assert.match(report, /rosters\.json/);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), STORE);
    assert.ok(readFileSync(path, 'utf8').endsWith('}\n'));

    const smaller = { version: 1, workspaces: {} };
    await jsonFile(pathToFileURL(path))(smaller);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), smaller);
    assert.deepEqual(readdirSync(join(dir, 'deep', 'er')), ['rosters.json']);
  });
});

test('the file sink puts a new file in place rather than writing into the one being read', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'rosters.json');
    await jsonFile(path)(STORE);
    const before = statSync(path).ino;
    await jsonFile(path)(STORE);
    assert.notEqual(statSync(path).ino, before);
  });
});

test('writes that overlap all succeed, and leave one whole file and nothing else', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'rosters.json');
    const stores = Array.from({ length: 8 }, (_, i) => ({ version: 1, workspaces: { T0AAA: [{ name: `roster ${i}`, members: STORE.workspaces.T0AAA[0].members }] } }));
    await Promise.all(stores.map((store) => jsonFile(path)(store)));
    const written = JSON.parse(readFileSync(path, 'utf8'));
    assert.ok(stores.some((store) => JSON.stringify(store) === JSON.stringify(written)));
    assert.deepEqual(readdirSync(dir), ['rosters.json']);
  });
});

test('a write that fails leaves nothing behind', async () => {
  await inTempDir(async (dir) => {
    mkdirSync(join(dir, 'taken'));
    await assert.rejects(jsonFile(join(dir, 'taken'))(STORE));
    assert.deepEqual(readdirSync(dir), ['taken']);
    assert.deepEqual(readdirSync(join(dir, 'taken')), []);
  });
});

test('a file: URL written as text is a URL, and what cannot name a file is refused when the sink is made', async () => {
  await inTempDir(async (dir) => {
    const path = join(dir, 'as text.json');
    await jsonFile(pathToFileURL(path).href)(STORE);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), STORE);
  });
  for (const target of [undefined, null, '', 7, {}]) {
    assert.throws(() => jsonFile(target), TypeError, String(target));
  }
});

// ---- the command -------------------------------------------------------------------------

test('the command runs tabane.config.mjs of the working directory', async () => {
  await inTempDir((dir) => {
    const out = writeConfig(dir, STORE);
    const result = run(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^1 rosters, 2 members$/m);
    assert.match(result.stdout, /out\.json/);
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), parseRosters(STORE));
  });
});

test('--config names another file, and --check delivers nothing', async () => {
  await inTempDir((dir) => {
    const out = writeConfig(dir, STORE, 'elsewhere.mjs');
    const checked = run(dir, '--config', 'elsewhere.mjs', '--check');
    assert.equal(checked.status, 0, checked.stderr);
    assert.equal(checked.stderr, '');
    assert.match(checked.stdout, /^1 rosters, 2 members$/m);
    assert.match(checked.stdout, /nothing was delivered/);
    assert.equal(existsSync(out), false);

    assert.equal(run(dir, '--config', join(dir, 'elsewhere.mjs')).status, 0);
    assert.equal(existsSync(out), true);
  });
});

test('a store the extension would not take whole fails the command and writes nothing', async () => {
  await inTempDir((dir) => {
    const broken = structuredClone(STORE);
    broken.workspaces.T0AAA.push({ name: 'alone', members: [{ id: 'U0ROS', label: '@Rosario' }] });
    const out = writeConfig(dir, broken);
    const result = run(dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^build-rosters: /);
    assert.match(result.stderr, /T0AAA\[1\]/);
    assert.equal(result.stdout, '');
    assert.equal(existsSync(out), false);
  });
});

test('a missing config fails the command and names the example to copy', async () => {
  await inTempDir((dir) => {
    const result = run(dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tabane\.config\.mjs/);
    assert.match(result.stderr, /tabane\.config\.example\.mjs/);
  });
});

test('a config that fails to load reports its own error, not a missing file', async () => {
  await inTempDir((dir) => {
    writeFileSync(join(dir, 'tabane.config.mjs'), `import './not-there.mjs';\nexport default {};\n`);
    const result = run(dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not-there\.mjs/);
    assert.doesNotMatch(result.stderr, /tabane\.config\.example\.mjs/);
  });
});

test('a source or a sink that never finishes fails the command instead of ending it quietly', async () => {
  await inTempDir((dir) => {
    writeFileSync(join(dir, 'tabane.config.mjs'), 'export default { rosters: { source: () => new Promise(() => {}), sinks: [() => {}] } };\n');
    const stuckSource = run(dir);
    assert.equal(stuckSource.status, 1);
    assert.match(stuckSource.stderr, /^build-rosters: .*never finished/m);

    const out = writeConfig(dir, STORE, 'stuck-sink.mjs');
    const config = readFileSync(join(dir, 'stuck-sink.mjs'), 'utf8').replace('sinks: [', 'sinks: [() => new Promise(() => {}), ');
    writeFileSync(join(dir, 'stuck-sink.mjs'), config);
    const stuckSink = run(dir, '--config', 'stuck-sink.mjs');
    assert.equal(stuckSink.status, 1);
    assert.match(stuckSink.stderr, /never finished/);
    assert.equal(stuckSink.stdout, '');
    assert.equal(existsSync(out), false);
  });
});

test('whatever a source throws is reported in one line', async () => {
  await inTempDir((dir) => {
    for (const thrown of ["'a string'", 'null', 'undefined', '{ code: 7 }']) {
      writeFileSync(join(dir, 'tabane.config.mjs'), `export default { rosters: { source: () => { throw ${thrown}; }, sinks: [() => {}] } };\n`);
      const result = run(dir);
      assert.equal(result.status, 1, thrown);
      assert.match(result.stderr, /^build-rosters: .+\n$/, thrown);
      assert.doesNotMatch(result.stderr, /TypeError|undefined\n$/, thrown);
    }
  });
});

test('--check also fails on a config whose sinks could not be run', async () => {
  await inTempDir((dir) => {
    writeFileSync(join(dir, 'tabane.config.mjs'), `export default { rosters: { source: () => (${JSON.stringify(STORE)}) } };\n`);
    const result = run(dir, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /sinks/);
  });
});

test('a config without a rosters section fails the command', async () => {
  await inTempDir((dir) => {
    writeFileSync(join(dir, 'tabane.config.mjs'), 'export default {};\n');
    const result = run(dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /source/);
  });
});

// ---- the example -------------------------------------------------------------------------

test('the example config is a config the command accepts', async () => {
  const { default: config } = await import('../tabane.config.example.mjs');
  assert.equal(typeof config.rosters.source, 'function');
  assert.ok(config.rosters.sinks.length > 0 && config.rosters.sinks.every((sink) => typeof sink === 'function'));
});

test('the real config is kept out of the repository', () => {
  const ignored = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignored.includes('tabane.config.mjs'));
});
