#!/usr/bin/env node
// Keeps screenshots of Slack from reaching the repository unseen.
//
// Why: a screenshot of a real Slack window shows the workspace column on the left edge, with the
// icons of every workspace the person is in. This repository is public. Looking at pixels cannot
// tell such an icon from a legitimate one reliably, so instead every image in the repository has to
// be on a list (docs/reviewed-images.txt) of SHA-256 hashes of images that a person or an agent
// looked at in full size. An image that is not on the list, or whose bytes changed, fails
// `node --test` (test/screenshots-reviewed.test.js).
//
// To add an image after looking at it at its original size:
//   node tools/image-review.mjs --confirm-no-other-workspace-icons-no-company-names-no-custom-emoji <file>...
// To take sandbox screenshots without the workspace column in them at all, run
// tools/hide-workspace-column.js in the tab (and tools/show-workspace-column.js afterwards).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const IMAGE_PATTERN = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
export const LIST_PATH = 'docs/reviewed-images.txt';
export const CONFIRM_FLAG = '--confirm-no-other-workspace-icons-no-company-names-no-custom-emoji';

export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

export function readList(path) {
  if (!existsSync(path)) return new Set();
  return new Set(readFileSync(path, 'utf8').split('\n')
    .map((line) => line.trim().split(/\s+/)[0])
    .filter((word) => /^[0-9a-f]{64}$/.test(word)));
}

// Images that are in git, or not yet in git but not ignored. Falls back to walking the folder
// when there is no git (a zip of the source).
export function listImages(root) {
  let names;
  try {
    names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').filter(Boolean);
  } catch {
    names = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        if (['.git', 'node_modules', '.claude', 'data'].includes(name)) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full); else names.push(relative(root, full).split(sep).join('/'));
      }
    };
    walk(root);
  }
  return names.filter((name) => IMAGE_PATTERN.test(name) && existsSync(join(root, name))).sort();
}

export function findUnreviewed(root, listPath = join(root, LIST_PATH), files = listImages(root)) {
  const reviewed = readList(listPath);
  return files.filter((name) => !reviewed.has(sha256(join(root, name))));
}

export function addToList(root, names, listPath = join(root, LIST_PATH)) {
  const reviewed = readList(listPath);
  const lines = [];
  for (const name of names) {
    const hash = sha256(join(root, name));
    if (!reviewed.has(hash)) { lines.push(`${hash}  ${name}`); reviewed.add(hash); }
  }
  if (lines.length) appendFileSync(listPath, `${lines.join('\n')}\n`);
  return lines.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  if (!args.includes(CONFIRM_FLAG) || files.length === 0) {
    console.error(`usage: node tools/image-review.mjs ${CONFIRM_FLAG} <image>...\n`
      + 'Open each image at its original size first. Pass the flag only if none of them shows\n'
      + 'another workspace\'s icon, a company name, or a custom emoji.');
    process.exit(2);
  }
  const names = files.map((f) => relative(root, resolve(f)).split(sep).join('/'));
  const missing = names.filter((n) => !existsSync(join(root, n)));
  if (missing.length) { console.error(`not found: ${missing.join(', ')}`); process.exit(2); }
  console.log(`added ${addToList(root, names)} of ${names.length} image(s) to ${LIST_PATH}`);
}
