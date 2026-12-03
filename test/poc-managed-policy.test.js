import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { POLICY_KEY, extensionId, policyFromStore, preferenceDomain, profile, samplePolicy } from '../poc/managed-policy/policy.mjs';
import { MAX_MEMBERS, parseRosters } from '../src/lib/rosters.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../poc/managed-policy/${path}`, import.meta.url), 'utf8'));

test('a sample policy is a roster store the extension would accept whole', () => {
  const policy = samplePolicy(30, MAX_MEMBERS);
  const parsed = parseRosters(policy[POLICY_KEY]);
  assert.deepEqual(parsed, policy[POLICY_KEY]);
  const lists = Object.values(parsed.workspaces).flat();
  assert.equal(lists.length, 30);
  assert.ok(lists.every((roster) => roster.members.length === MAX_MEMBERS));
});

test('the smallest sample is one roster of two people', () => {
  const lists = Object.values(parseRosters(samplePolicy(1, 2)[POLICY_KEY]).workspaces).flat();
  assert.deepEqual(lists.map((roster) => roster.members.length), [2]);
});

test('the PoC extension declares the policy key in its schema', () => {
  assert.deepEqual(Object.keys(read('ext/schema.json').properties), [POLICY_KEY]);
});

test('the extension id follows from the manifest key', () => {
  // The id Chrome for Testing 143 reported for this manifest (chrome.runtime.id).
  assert.equal(extensionId(read('ext/manifest.json').key), 'fjiojnfdhpmoflocngkbedlhpnehnlob');
});

const POC_ID = 'fjiojnfdhpmoflocngkbedlhpnehnlob';

test('the preference domain is the browser prefix, "extensions" and the id', () => {
  assert.equal(preferenceDomain('com.google.ChromeForTesting', POC_ID), `com.google.ChromeForTesting.extensions.${POC_ID}`);
});

test('a prefix or an id that cannot name a preference domain is refused', () => {
  for (const [prefix, id] of [['', POC_ID], ['chrome', POC_ID], ['com.google/Chrome', POC_ID], ['../com.google.Chrome', POC_ID], ['com.google.Chrome', 'abc'], ['com.google.Chrome', POC_ID.toUpperCase()]]) {
    assert.throws(() => preferenceDomain(prefix, id), RangeError, `${prefix} ${id}`);
  }
});

test('a sample needs whole numbers that make usable rosters', () => {
  for (const [rosters, people] of [[0, 2], [-1, 2], [1.5, 2], [Number.NaN, 2], [1, 1], [1, MAX_MEMBERS + 1], [1, 2.5]]) {
    assert.throws(() => samplePolicy(rosters, people), RangeError, `${rosters} x ${people}`);
  }
});

test('a store of the user is wrapped as it is', () => {
  const store = samplePolicy(2, 3)[POLICY_KEY];
  assert.deepEqual(policyFromStore(store), { [POLICY_KEY]: store });
});

test('a store the extension would not take whole, or an empty one, is refused', () => {
  const tooFew = { version: 1, workspaces: { T0POC000001: [{ name: 'solo', members: [{ id: 'U0R00M000', label: '@One' }] }] } };
  const [usable] = samplePolicy(1, 2)[POLICY_KEY].workspaces.T0POC000001;
  const partly = { version: 1, workspaces: { T0POC000001: [usable, tooFew.workspaces.T0POC000001[0]] } };
  for (const store of [tooFew, partly, { version: 1, workspaces: {} }, null, []]) {
    assert.throws(() => policyFromStore(store), RangeError, JSON.stringify(store));
  }
});

test('a profile carries the policy in a payload named after the domain', () => {
  const policy = samplePolicy(1, 2);
  const made = profile('com.example.extensions.abc', policy, ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']);
  assert.equal(made.PayloadType, 'Configuration');
  assert.equal(made.PayloadContent.length, 1);
  const [payload] = made.PayloadContent;
  assert.equal(payload.PayloadType, 'com.example.extensions.abc');
  assert.deepEqual(payload[POLICY_KEY], policy[POLICY_KEY]);
  assert.notEqual(made.PayloadUUID, payload.PayloadUUID);
});

test('regenerating a profile keeps its identifiers, so an MDM replaces it in place', () => {
  const policy = samplePolicy(1, 2);
  const a = profile('com.example.extensions.abc', policy, ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']);
  const b = profile('com.example.extensions.abc', policy, ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444']);
  assert.equal(a.PayloadIdentifier, b.PayloadIdentifier);
  assert.equal(a.PayloadContent[0].PayloadIdentifier, b.PayloadContent[0].PayloadIdentifier);
  assert.notEqual(a.PayloadUUID, b.PayloadUUID);
});

// ---- the command line (plutil: macOS only) ---------------------------------------------------

const CLI = fileURLToPath(new URL('../poc/managed-policy/policy.mjs', import.meta.url));
const onMac = { skip: process.platform === 'darwin' ? false : 'plutil is macOS only' };
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const plistAsJson = (path) => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' }));
function withTempDir(use) {
  const dir = mkdtempSync(join(tmpdir(), 'tabane-poc-test-'));
  try {
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the command writes a preference file and a profile for Chrome for Testing', onMac, () => {
  withTempDir((dir) => {
    const result = run('--out', dir, '--rosters', '2', '--people', '3');
    assert.equal(result.status, 0, result.stderr);
    const domain = `com.google.ChromeForTesting.extensions.${POC_ID}`;
    const report = JSON.parse(result.stdout);
    assert.deepEqual([report.domain, report.rosters, report.people], [domain, 2, 6]);
    assert.deepEqual(readdirSync(dir).sort(), [`${domain}.mobileconfig`, `${domain}.plist`]);
    assert.match(readFileSync(join(dir, `${domain}.plist`), 'utf8'), /^<\?xml/);
    assert.deepEqual(plistAsJson(join(dir, `${domain}.plist`)), samplePolicy(2, 3));
    const made = plistAsJson(join(dir, `${domain}.mobileconfig`));
    assert.equal(made.PayloadScope, 'System');
    assert.equal(made.PayloadContent[0].PayloadType, domain);
    assert.deepEqual(made.PayloadContent[0][POLICY_KEY], samplePolicy(2, 3)[POLICY_KEY]);
  });
});

test('the command takes a store from a file', onMac, () => {
  withTempDir((dir) => {
    const store = samplePolicy(1, 4)[POLICY_KEY];
    writeFileSync(join(dir, 'store.json'), JSON.stringify(store));
    const result = run('--out', join(dir, 'out'), '--from', join(dir, 'store.json'), '--domain-prefix', 'com.google.Chrome');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(plistAsJson(join(dir, 'out', `com.google.Chrome.extensions.${POC_ID}.plist`)), { [POLICY_KEY]: store });
  });
});

test('the command writes nothing when it is given something unusable', onMac, () => {
  withTempDir((dir) => {
    writeFileSync(join(dir, 'solo.json'), JSON.stringify({ version: 1, workspaces: { T0POC000001: [{ name: 'solo', members: [{ id: 'U0R00M000', label: '@One' }] }] } }));
    const out = join(dir, 'out');
    for (const args of [['--from', join(dir, 'solo.json')], ['--rosters', '0'], ['--rosters', 'abc'], ['--people', '1'], ['--people', '101'], ['--domain-prefix', '']]) {
      const result = run('--out', out, ...args);
      assert.notEqual(result.status, 0, args.join(' '));
      assert.ok(!existsSync(out) || readdirSync(out).length === 0, args.join(' '));
    }
  });
});
