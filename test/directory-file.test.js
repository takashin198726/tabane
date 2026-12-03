import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mergeIntoFile } from '../tools/directory-file.mjs';

const entry = (name) => ({ name, fetchedAt: '2026-12-02T00:00:00.000Z', groups: [{ id: 'S0SUP', handle: 'support-team', name: 'Support', users: ['U0ROS'] }] });

async function withFile(run) {
  const dir = await mkdtemp(join(tmpdir(), 'tabane-directory-'));
  try {
    await run(pathToFileURL(join(dir, 'data', 'usergroups.json')), dir);
  } finally {
    await rm(dir, { recursive: true });
  }
}

test('merging creates the file, keeps other workspaces and replaces the same one', async () => {
  await withFile(async (file) => {
    await mergeIntoFile(file, 'T0AAA', entry('alpha'));
    await mergeIntoFile(file, 'T0BBB', entry('beta'));
    await mergeIntoFile(file, 'T0AAA', entry('alpha again'));
    const written = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(Object.keys(written.workspaces).sort(), ['T0AAA', 'T0BBB']);
    assert.equal(written.workspaces.T0AAA.name, 'alpha again');
  });
});

test('runs that overlap all end up in the file, and leave nothing else behind', async () => {
  await withFile(async (file, dir) => {
    const teams = Array.from({ length: 12 }, (_, i) => `T0TEAM${i}`);
    await Promise.all(teams.map((teamId) => mergeIntoFile(file, teamId, entry(teamId))));
    const written = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(Object.keys(written.workspaces).sort(), teams.toSorted());
    assert.deepEqual(await readdir(join(dir, 'data')), ['usergroups.json']);
  });
});

test('a file that is not JSON stops the merge and is left as it was', async () => {
  await withFile(async (file, dir) => {
    await mergeIntoFile(file, 'T0AAA', entry('alpha'));
    await writeFile(file, '{"version": 1, "workspaces": {');
    await assert.rejects(mergeIntoFile(file, 'T0BBB', entry('beta')), /is not readable JSON/);
    assert.deepEqual(await readdir(join(dir, 'data')), ['usergroups.json']);
    assert.equal(await readFile(file, 'utf8'), '{"version": 1, "workspaces": {');
  });
});

const exitedPid = () => spawnSync(process.execPath, ['-e', '']).pid;

async function heldLock(content, check) {
  await withFile(async (file) => {
    await mergeIntoFile(file, 'T0AAA', entry('alpha'));
    const lock = new URL(`${file.href}.lock`);
    await writeFile(lock, content);
    await check(assert.rejects.bind(null, mergeIntoFile(file, 'T0BBB', entry('beta'), { attempts: 3, delayMs: 5 })));
    const written = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(Object.keys(written.workspaces), ['T0AAA']);
    assert.equal(await readFile(lock, 'utf8'), content);
  });
}

test('a lock left by a run that has ended fails the merge and says to delete it', async () => {
  const pid = exitedPid();
  await heldLock(String(pid), (rejects) =>
    rejects((error) => {
      assert.match(error.message, /usergroups\.json\.lock/);
      assert.match(error.message, new RegExp(`process ${pid}\\b.*no longer running.*delete it`));
      return true;
    }),
  );
});

test('a lock held by a run that is still going says to wait, not to delete', async () => {
  await heldLock(String(process.pid), (rejects) =>
    rejects((error) => {
      assert.match(error.message, new RegExp(`process ${process.pid}\\b.*still running`));
      assert.doesNotMatch(error.message, /delete/);
      return true;
    }),
  );
});

test('a lock that names no process is reported as it is', async () => {
  for (const content of ['', 'not a pid', '-1', '0', '12.5']) {
    await heldLock(content, (rejects) => rejects(/usergroups\.json\.lock is held by another run/));
  }
});

test('a lock that cannot be created for another reason fails with that reason', async () => {
  await withFile(async (file, dir) => {
    await mergeIntoFile(file, 'T0AAA', entry('alpha'));
    await chmod(join(dir, 'data'), 0o555);
    try {
      await assert.rejects(mergeIntoFile(file, 'T0BBB', entry('beta'), { attempts: 3, delayMs: 5 }), { code: 'EACCES' });
    } finally {
      await chmod(join(dir, 'data'), 0o755);
    }
  });
});
