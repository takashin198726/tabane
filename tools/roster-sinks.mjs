// Sinks for the roster pipeline (tools/roster-pipeline.mjs) that every organization can use.
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Writes the store as JSON to a path or a file: URL. The file is written beside its place under
// a name of its own and then moved there, so a reader sees the old file or the new one, never a
// part, even when writes overlap.
export function jsonFile(target) {
  const isUrl = target instanceof URL || (typeof target === 'string' && target.startsWith('file://'));
  const path = isUrl ? fileURLToPath(target) : target;
  if (typeof path !== 'string' || path === '') {
    throw new TypeError('jsonFile needs the path or file: URL to write to');
  }
  return async (store) => {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`);
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    return `wrote ${path}`;
  };
}
