import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../tools/fetch-usergroups.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixture/fetch-usergroups/', import.meta.url));
const FIND = ['find-generic-password', '-s', 'tabane-slack-usergroups', '-a'];

// Runs the script where it can reach neither Slack nor the real keychain: the preload answers
// every request with an error, and the only `security` on the PATH is the fixture, which
// prints `keychain.out` and exits with `keychain.status`. Returns the process result plus
// what the fixture was called with (null when it was not) and the request that was attempted.
function run({ token, args = [], platform = 'darwin', keychain = { status: 44 }, path = FIXTURE } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tabane-fetch-test-'));
  try {
    const env = {
      PATH: path,
      TABANE_TEST_PLATFORM: platform,
      TABANE_TEST_REQUEST: join(dir, 'request.json'),
      TABANE_TEST_SECURITY_ARGS: join(dir, 'security-args'),
      TABANE_TEST_SECURITY_OUT: keychain.out ?? '',
      TABANE_TEST_SECURITY_STATUS: String(keychain.status ?? 0),
      ...(token === undefined ? {} : { SLACK_USERGROUPS_TOKEN: token }),
    };
    const result = spawnSync(process.execPath, ['--import', join(FIXTURE, 'preload.mjs'), SCRIPT, ...args], { env, encoding: 'utf8' });
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      securityArgs: existsSync(env.TABANE_TEST_SECURITY_ARGS) ? readFileSync(env.TABANE_TEST_SECURITY_ARGS, 'utf8').split('\n').slice(0, -1) : null,
      request: existsSync(env.TABANE_TEST_REQUEST) ? JSON.parse(readFileSync(env.TABANE_TEST_REQUEST, 'utf8')) : null,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('without a token anywhere the script stops and says how to save one', () => {
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.output, /SLACK_USERGROUPS_TOKEN is not set and the keychain holds no token for the account "default"/);
  assert.match(result.output, /node tools\/fetch-usergroups\.mjs --save-token\n/);
  assert.deepEqual(result.securityArgs, [...FIND, 'default', '-w']);
  assert.equal(result.request, null);
  assert.equal(result.output.includes('security:'), false, result.output);
});

test('off macOS there is no keychain to ask', () => {
  for (const platform of ['linux', 'win32']) {
    const result = run({ platform });
    assert.equal(result.status, 1, platform);
    assert.match(result.output, /SLACK_USERGROUPS_TOKEN is not set\n/, platform);
    assert.equal(result.securityArgs, null, platform);
  }
});

test('a token that is not one printable line is refused without being printed', () => {
  for (const token of ['xoxb-FAKE-SECRET\nSECOND-LINE', 'xoxb-FAKE-SECRET with space', 'xoxb-FAKE-SECRET\t', 'xoxb-FAKE-SECRÉT']) {
    const result = run({ token });
    assert.equal(result.status, 1, JSON.stringify(token));
    assert.match(result.output, /SLACK_USERGROUPS_TOKEN is not a single printable line/);
    assert.equal(result.output.includes('FAKE'), false, result.output);
    assert.equal(result.request, null);
  }
});

test('the token in the environment is used as it is, and the keychain is not asked', () => {
  const result = run({ token: 'xoxb-FAKE-FROM-ENV', keychain: { out: 'xoxb-FAKE-FROM-KEYCHAIN\n' } });
  assert.deepEqual(result.request, { url: 'https://slack.com/api/auth.test', authorization: 'Bearer xoxb-FAKE-FROM-ENV' });
  assert.equal(result.securityArgs, null);
  assert.equal(result.status, 1);
  assert.equal(result.output.includes('FAKE'), false, result.output);
});

test('an empty token in the environment counts as none', () => {
  const result = run({ token: '', keychain: { out: 'xoxb-FAKE-FROM-KEYCHAIN\n' } });
  assert.equal(result.request?.authorization, 'Bearer xoxb-FAKE-FROM-KEYCHAIN');
});

test('without one in the environment, the token saved in the keychain is sent, to Slack only', () => {
  const result = run({ keychain: { out: 'xoxb-FAKE-FROM-KEYCHAIN\n' } });
  assert.deepEqual(result.securityArgs, [...FIND, 'default', '-w']);
  assert.deepEqual(result.request, { url: 'https://slack.com/api/auth.test', authorization: 'Bearer xoxb-FAKE-FROM-KEYCHAIN' });
  assert.equal(result.output.includes('FAKE'), false, result.output);
});

test('a keychain entry that is not one printable line is refused without being printed', () => {
  for (const out of ['xoxb-FAKE SECRET\n', 'xoxb-FAKE\nSECOND\n', 'xoxb-FAKE\n\n', '\n', '']) {
    const result = run({ keychain: { out } });
    assert.equal(result.status, 1, JSON.stringify(out));
    assert.match(result.output, /the token in the keychain is not a single printable line/, JSON.stringify(out));
    assert.equal(result.output.includes('FAKE'), false, result.output);
    assert.equal(result.request, null);
  }
});

test('--account picks which saved token to use', () => {
  const found = run({ args: ['--account', 'sandbox'], keychain: { out: 'xoxb-FAKE-SANDBOX\n' } });
  assert.deepEqual(found.securityArgs, [...FIND, 'sandbox', '-w']);
  assert.equal(found.request?.authorization, 'Bearer xoxb-FAKE-SANDBOX');

  const missing = run({ args: ['--account', 'sandbox'] });
  assert.match(missing.output, /no token for the account "sandbox"/);
  assert.match(missing.output, /--save-token --account sandbox\n/);
});

test('an account name that could be read as an option, or an option that does not exist, stops the script', () => {
  for (const args of [['--account', ''], ['--account=-A'], ['--account', 'two words'], ['--account', 'a;b'], ['--acount', 'x'], ['--save-token', '--account=-w'], ['extra']]) {
    const result = run({ args, keychain: { out: 'xoxb-FAKE-FROM-KEYCHAIN\n' } });
    assert.equal(result.status, 1, args.join(' '));
    assert.equal(result.securityArgs, null, args.join(' '));
    assert.equal(result.request, null, args.join(' '));
  }
});

test('--save-token has the keychain ask for the token: it is in no argument and no request', () => {
  const result = run({ args: ['--save-token'], token: 'xoxb-FAKE-FROM-ENV', keychain: { status: 0 } });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.securityArgs.slice(0, 6), ['add-generic-password', '-U', '-s', 'tabane-slack-usergroups', '-a', 'default']);
  assert.equal(result.securityArgs.at(-1), '-w');
  assert.equal(result.securityArgs.join(' ').includes('FAKE'), false);
  assert.equal(result.request, null);
  assert.equal(result.output.includes('FAKE'), false, result.output);

  const other = run({ args: ['--save-token', '--account', 'sandbox'], keychain: { status: 0 } });
  assert.deepEqual(other.securityArgs.slice(4, 6), ['-a', 'sandbox']);
});

test('--save-token reports a save that did not happen, and is refused off macOS', () => {
  const failed = run({ args: ['--save-token'], keychain: { status: 1 } });
  assert.equal(failed.status, 1);
  assert.match(failed.output, /the token was not saved/);

  const elsewhere = run({ args: ['--save-token'], platform: 'linux', keychain: { status: 0 } });
  assert.equal(elsewhere.status, 1);
  assert.match(elsewhere.output, /macOS/);
  assert.equal(elsewhere.securityArgs, null);
});

test('when the security command cannot be run, the script says that, not that a token is missing', () => {
  const nowhere = mkdtempSync(join(tmpdir(), 'tabane-fetch-test-empty-'));
  try {
    for (const args of [[], ['--save-token']]) {
      const result = run({ args, path: nowhere });
      assert.equal(result.status, 1, args.join(' '));
      assert.match(result.output, /could not run the macOS `security` command \(ENOENT\)/, args.join(' '));
      assert.doesNotMatch(result.output, /holds no token|--save-token\n|was not saved/, args.join(' '));
      assert.equal(result.request, null);
    }
  } finally {
    rmSync(nowhere, { recursive: true, force: true });
  }
});
