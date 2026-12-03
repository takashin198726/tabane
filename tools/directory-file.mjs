// Reads, merges and replaces data/usergroups.json as one step, so that runs of
// tools/fetch-usergroups.mjs that overlap (one per workspace) cannot lose each other's result.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { mergeWorkspace, parseDirectory } from '../src/lib/mention-groups.js';

async function readDirectory(file) {
  try {
    return parseDirectory(JSON.parse(await readFile(file, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return parseDirectory(null);
    }
    throw new Error(`${fileURLToPath(file)} is not readable JSON (${error.message}); fix or delete it`);
  }
}

// process.kill(pid, 0) sends nothing; it only reports whether the process exists.
function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function heldLockError(lock) {
  const path = fileURLToPath(lock);
  const content = await readFile(lock, 'utf8').catch(() => '');
  if (!/^[1-9]\d*$/.test(content)) {
    return new Error(`${path} is held by another run; delete it if none is in progress`);
  }
  return isRunning(Number(content))
    ? new Error(`${path} is held by process ${content}, which is still running; run again once it has finished`)
    : new Error(`${path} was left by process ${content}, which is no longer running; delete it and run again`);
}

// The lock is a file created exclusively, holding the pid of the run that made it. It is never
// taken over: a lock left behind by a run that was interrupted fails later runs by name, rather
// than letting two writers in.
async function withLock(lock, { attempts, delayMs }, task) {
  for (let attempt = 1; ; attempt++) {
    try {
      await writeFile(lock, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error;
      }
      if (attempt >= attempts) {
        throw await heldLockError(lock);
      }
      await sleep(delayMs);
    }
  }
  try {
    return await task();
  } finally {
    await rm(lock, { force: true });
  }
}

// Puts one workspace entry into the directory file, keeping the other workspaces in it.
export async function mergeIntoFile(file, teamId, entry, { attempts = 100, delayMs = 50 } = {}) {
  await mkdir(new URL('.', file), { recursive: true });
  await withLock(new URL(`${file.href}.lock`), { attempts, delayMs }, async () => {
    const directory = mergeWorkspace(await readDirectory(file), teamId, entry);
    const temporary = new URL(`${file.href}.tmp`);
    await writeFile(temporary, `${JSON.stringify(directory, null, 2)}\n`);
    await rename(temporary, file);
  });
}
