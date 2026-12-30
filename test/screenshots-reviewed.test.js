import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { CONFIRM_FLAG, LIST_PATH, addToList, findUnreviewed } from '../tools/image-review.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// A PNG drawn from scratch: a dark strip on the left holding fake workspace icons (plain coloured
// squares that stand for nothing real) and a lighter area to the right.
function fakeScreenshot(iconColours) {
  const w = 120, h = 80;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      let rgb = x < 24 ? [30, 20, 40] : [60, 60, 70];
      const slot = Math.floor((y - 6) / 18);
      if (x >= 4 && x < 20 && y >= 6 && (y - 6) % 18 < 14 && slot < iconColours.length) rgb = iconColours[slot];
      raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const b of buf) r = t[(r ^ b) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'tabane-shots-'));
  mkdirSync(join(dir, 'docs'), { recursive: true });
  return dir;
}

test('every image in the repository was looked at in full size and is on the reviewed list', () => {
  const unreviewed = findUnreviewed(root);
  assert.deepEqual(unreviewed, [], [
    `Not on ${LIST_PATH} (new, or its bytes changed): ${unreviewed.join(', ')}`,
    'A screenshot of Slack can show the workspace column: the icons of other workspaces. This repository is public.',
    '  1. Take sandbox screenshots with the column hidden: run tools/hide-workspace-column.js in the tab with',
    '     the javascript_tool (tools/show-workspace-column.js puts it back), or crop the left strip off the image.',
    '  2. Open each file at its original size and check: no other workspace icon, no company name, no custom emoji.',
    `  3. Then: node tools/image-review.mjs ${CONFIRM_FLAG} <file>...`,
  ].join('\n'));
});

test('the check fails on an image that is not listed, passes once it is added, and fails again when the bytes change', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'docs', 'shot.png'), fakeScreenshot([[200, 40, 40], [40, 200, 40], [40, 40, 200]]));
  const list = join(dir, LIST_PATH);
  const files = ['docs/shot.png'];

  assert.deepEqual(findUnreviewed(dir, list, files), ['docs/shot.png'], 'no list yet: unreviewed');
  assert.equal(addToList(dir, files, list), 1);
  assert.deepEqual(findUnreviewed(dir, list, files), [], 'listed: passes');
  assert.equal(addToList(dir, files, list), 0, 'adding the same bytes twice adds nothing');

  writeFileSync(join(dir, 'docs', 'shot.png'), fakeScreenshot([[200, 40, 40], [40, 200, 40], [40, 40, 200], [200, 200, 40]]));
  assert.deepEqual(findUnreviewed(dir, list, files), ['docs/shot.png'], 'one more icon in the strip: unreviewed again');
});

test('the command line refuses to add images without the confirmation flag', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'docs', 'shot.png'), fakeScreenshot([[200, 40, 40]]));
  const tool = join(root, 'tools', 'image-review.mjs');
  const run = (...args) => { try { return { status: 0, out: execFileSync('node', [tool, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { status: e.status, out: String(e.stderr) }; } };
  const refused = run(join(dir, 'docs', 'shot.png'));
  assert.equal(refused.status, 2);
  assert.match(refused.out, /original size/);
  assert.equal(findUnreviewed(dir, join(dir, LIST_PATH), ['docs/shot.png']).length, 1, 'nothing was added');
});

test('the hide and show scripts for the workspace column are in tools/ and fail loudly', () => {
  const hide = readFileSync(join(root, 'tools', 'hide-workspace-column.js'), 'utf8');
  const show = readFileSync(join(root, 'tools', 'show-workspace-column.js'), 'utf8');
  assert.match(hide, /DO NOT TAKE A SCREENSHOT/);
  assert.match(hide, /throw new Error/);
  assert.match(show, /tabaneShotSaved/);
  // Run the hide script against a page with no column: it must throw, not return.
  assert.throws(() => new Function('document', `return ${hide.replace(/^\/\/.*\n/gm, '')}`)({ querySelector: () => null, querySelectorAll: () => [] }), /DO NOT TAKE A SCREENSHOT/);
});
