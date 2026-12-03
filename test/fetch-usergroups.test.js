import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../tools/fetch-usergroups.mjs', import.meta.url));

// Both cases stop before any request is made, so nothing here touches the network or the file.
function run(token) {
  const env = { ...process.env };
  delete env.SLACK_USERGROUPS_TOKEN;
  return spawnSync(process.execPath, [SCRIPT], { env: token === undefined ? env : { ...env, SLACK_USERGROUPS_TOKEN: token }, encoding: 'utf8' });
}

test('without a token the script stops and says so', () => {
  const result = run(undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SLACK_USERGROUPS_TOKEN is not set/);
});

test('a token that is not one printable line is refused without being printed', () => {
  for (const token of ['xoxb-FAKE-SECRET\nSECOND-LINE', 'xoxb-FAKE-SECRET with space', 'xoxb-FAKE-SECRET\t', 'xoxb-FAKE-SECRÉT']) {
    const result = run(token);
    assert.equal(result.status, 1, JSON.stringify(token));
    assert.match(result.stderr, /SLACK_USERGROUPS_TOKEN is not a single printable line/);
    assert.equal((result.stdout + result.stderr).includes('FAKE'), false, result.stderr);
  }
});
