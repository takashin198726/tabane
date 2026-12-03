#!/usr/bin/env node
// Makes the policy the PoC extension (ext/) reads from chrome.storage.managed, in the two forms a
// Mac takes it in: a preference file (<domain>.plist) and a configuration profile
// (<domain>.mobileconfig) for an MDM.
//
//   node poc/managed-policy/policy.mjs --out <dir> [--rosters 30 --people 100] [--from store.json]
//                                      [--domain-prefix com.google.ChromeForTesting]
//
// --from takes a roster store ({ version, workspaces }) instead of generated people; it is refused
// if the extension would drop any of it. macOS only: the files are written with plutil.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { MAX_MEMBERS, parseRosters } from '../../src/lib/rosters.js';

// The top-level property of ext/schema.json.
export const POLICY_KEY = 'rosters';
// Chrome for Testing: the browser watch.mjs can drive (branded Chrome ignores --load-extension).
export const DEFAULT_PREFIX = 'com.google.ChromeForTesting';
const SAMPLE_WORKSPACE = 'T0POC000001';
const PREFIX = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const EXTENSION_ID = /^[a-p]{32}$/;
const PROFILE_IDENTIFIER = 'tabane.poc.managed-policy';

const pad = (n, width) => String(n).padStart(width, '0');

// { rosters: store } with made-up people, in the shape src/lib/rosters.js accepts.
export function samplePolicy(rosters, people) {
  if (!Number.isInteger(rosters) || rosters < 1 || rosters > 100 || !Number.isInteger(people) || people < 2 || people > MAX_MEMBERS) {
    throw new RangeError(`need 1 to 100 rosters of 2 to ${MAX_MEMBERS} people, got ${rosters} x ${people}`);
  }
  const lists = Array.from({ length: rosters }, (_, r) => ({
    name: `roster ${pad(r, 2)}`,
    members: Array.from({ length: people }, (_, m) => ({ id: `U0R${pad(r, 2)}M${pad(m, 3)}`, label: `@Member Name ${pad(r, 2)}-${pad(m, 3)}` })),
  }));
  return { [POLICY_KEY]: { version: 1, workspaces: { [SAMPLE_WORKSPACE]: lists } } };
}

// { rosters: store } for a store of the user's own. Refused if the extension would drop or change
// any of it, or if it holds no roster: an empty policy looks the same as one that never arrived.
export function policyFromStore(store) {
  const parsed = parseRosters(store);
  if (!isDeepStrictEqual(parsed, store) || Object.keys(parsed.workspaces).length === 0) {
    throw new RangeError('not a roster store the extension would take whole, or it holds no roster');
  }
  return { [POLICY_KEY]: store };
}

// The id Chrome gives an extension whose manifest has this "key": the first 16 bytes of the
// SHA-256 of the public key, written with the letters a to p.
export function extensionId(manifestKey) {
  const hex = createHash('sha256').update(Buffer.from(manifestKey, 'base64')).digest('hex').slice(0, 32);
  return Array.from(hex, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16))).join('');
}

// Where a browser looks for an extension's policy on macOS. prefix is the browser's own policy
// domain: com.google.Chrome, or com.google.ChromeForTesting for Chrome for Testing.
export function preferenceDomain(prefix, id) {
  if (!PREFIX.test(prefix) || !EXTENSION_ID.test(id)) {
    throw new RangeError(`not a browser policy domain and an extension id: "${prefix}", "${id}"`);
  }
  return `${prefix}.extensions.${id}`;
}

// A configuration profile with one payload for the domain. The identifiers depend only on the
// domain, so installing a regenerated profile replaces the earlier one.
export function profile(domain, policy, [profileUuid, payloadUuid]) {
  return {
    PayloadType: 'Configuration',
    PayloadVersion: 1,
    PayloadIdentifier: PROFILE_IDENTIFIER,
    PayloadUUID: profileUuid,
    PayloadDisplayName: 'tabane managed roster PoC',
    PayloadScope: 'System',
    PayloadContent: [
      {
        PayloadType: domain,
        PayloadVersion: 1,
        PayloadIdentifier: `${PROFILE_IDENTIFIER}.${domain}`,
        PayloadUUID: payloadUuid,
        PayloadEnabled: true,
        ...policy,
      },
    ],
  };
}

function writePlist(path, value) {
  writeFileSync(path, JSON.stringify(value));
  execFileSync('plutil', ['-convert', 'xml1', path]);
}

function main() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      from: { type: 'string' },
      rosters: { type: 'string', default: '1' },
      people: { type: 'string', default: '2' },
      'domain-prefix': { type: 'string', default: DEFAULT_PREFIX },
    },
  });
  if (!values.out) {
    throw new Error('--out <dir> is required');
  }
  const policy = values.from
    ? policyFromStore(JSON.parse(readFileSync(values.from, 'utf8')))
    : samplePolicy(Number(values.rosters), Number(values.people));
  const manifest = JSON.parse(readFileSync(new URL('ext/manifest.json', import.meta.url), 'utf8'));
  const domain = preferenceDomain(values['domain-prefix'], extensionId(manifest.key));
  mkdirSync(values.out, { recursive: true });
  const plist = join(values.out, `${domain}.plist`);
  const mobileconfig = join(values.out, `${domain}.mobileconfig`);
  writePlist(plist, policy);
  writePlist(mobileconfig, profile(domain, policy, [randomUUID(), randomUUID()]));
  const lists = Object.values(policy[POLICY_KEY].workspaces).flat();
  console.log(JSON.stringify({ domain, rosters: lists.length, people: lists.reduce((n, roster) => n + roster.members.length, 0), plist, mobileconfig }, null, 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
