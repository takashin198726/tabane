#!/usr/bin/env node
// Fetches the user groups of one Slack workspace and merges them into data/usergroups.json,
// the directory the extension reads. The extension itself never sees the token.
//
//   node tools/fetch-usergroups.mjs --save-token     once: macOS asks for the token and keeps
//                                                    it in the login keychain
//   node tools/fetch-usergroups.mjs                  fetch, with the saved token
//
// The token is taken from SLACK_USERGROUPS_TOKEN when that is set (any secret manager can fill
// it, e.g. SLACK_USERGROUPS_TOKEN="$(op read 'op://<vault>/<item>/credential')"), otherwise
// from the keychain. --account <name> keeps one token per workspace (default: "default").
//
// The token needs the usergroups:read scope. For a workspace in an Enterprise org it also needs
// channels:read, and groups:read to cover private channels: the channel list is what tells the
// org's workspaces apart. Run it once per workspace; workspaces fetched earlier stay in the
// file. Exits non-zero, leaving the file untouched, when a call fails.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { toWorkspaceEntry } from '../src/lib/mention-groups.js';
import { listChannelIds } from './channel-list.mjs';
import { mergeIntoFile } from './directory-file.mjs';

const API = 'https://slack.com/api';
const TOKEN_ENV = 'SLACK_USERGROUPS_TOKEN';
const OUTPUT = new URL('../data/usergroups.json', import.meta.url);
const KEYCHAIN_SERVICE = 'tabane-slack-usergroups';
const DEFAULT_ACCOUNT = 'default';
// An account is passed to `security` as an argument: it must not look like an option.
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// fetch() quotes a header value it rejects in its error message, which would print the token.
const ONE_PRINTABLE_LINE = /^[\x21-\x7e]+$/;

async function call(method, token, params = {}) {
  const response = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`${method}: HTTP ${response.status}`);
  }
  return response.json();
}

// Runs macOS's `security`. Throws when the command itself cannot be run, which is not the
// same as the keychain holding nothing.
function security(args, stdio) {
  const result = spawnSync('security', args, { encoding: 'utf8', stdio });
  if (result.error) {
    throw new Error(`could not run the macOS \`security\` command (${result.error.code ?? result.error.message})`);
  }
  return result;
}

const accountFlag = (account) => (account === DEFAULT_ACCOUNT ? '' : ` --account ${account}`);

// The token from the environment, else from the macOS keychain. Throws, without quoting it,
// when there is none or it is not one printable line.
function readToken(account) {
  const fromEnv = process.env[TOKEN_ENV];
  if (fromEnv) {
    if (!ONE_PRINTABLE_LINE.test(fromEnv)) {
      throw new Error(`${TOKEN_ENV} is not a single printable line`);
    }
    return fromEnv;
  }
  if (process.platform !== 'darwin') {
    throw new Error(`${TOKEN_ENV} is not set`);
  }
  const found = security(['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', account, '-w'], ['ignore', 'pipe', 'ignore']);
  if (found.status !== 0) {
    throw new Error(
      `${TOKEN_ENV} is not set and the keychain holds no token for the account "${account}". Save one with:\n  node tools/fetch-usergroups.mjs --save-token${accountFlag(account)}`,
    );
  }
  const token = found.stdout.replace(/\n$/, '');
  if (!ONE_PRINTABLE_LINE.test(token)) {
    throw new Error(`the token in the keychain is not a single printable line. Save it again with:\n  node tools/fetch-usergroups.mjs --save-token${accountFlag(account)}`);
  }
  return token;
}

// Has macOS ask for the token and store it. `-w` comes last so that `security` prompts for
// the secret: it is never an argument, in the shell history or in this process.
function saveToken(account) {
  if (process.platform !== 'darwin') {
    throw new Error(`--save-token keeps the token in the macOS keychain; on other systems set ${TOKEN_ENV}`);
  }
  console.log(`Paste the Slack token at the prompt (it is not shown). It goes to the login keychain as "${KEYCHAIN_SERVICE}", account "${account}".`);
  const saved = security(
    ['add-generic-password', '-U', '-s', KEYCHAIN_SERVICE, '-a', account, '-j', 'Slack token read by tabane tools/fetch-usergroups.mjs', '-w'],
    'inherit',
  );
  if (saved.status !== 0) {
    throw new Error('the token was not saved');
  }
  console.log(`Saved. Fetch with: node tools/fetch-usergroups.mjs${accountFlag(account)}`);
}

async function main() {
  const { values } = parseArgs({ options: { 'save-token': { type: 'boolean', default: false }, account: { type: 'string', default: DEFAULT_ACCOUNT } } });
  if (!ACCOUNT.test(values.account)) {
    throw new Error('--account takes a name made of letters, digits, ".", "_" and "-"');
  }
  if (values['save-token']) {
    saveToken(values.account);
    return;
  }
  const token = readToken(values.account);
  const auth = await call('auth.test', token);
  const [usergroups, channels] = await Promise.all([
    call('usergroups.list', token, { include_users: 'true' }),
    auth?.enterprise_id ? listChannelIds((params) => call('conversations.list', token, params)) : undefined,
  ]);
  const { teamId, entry } = toWorkspaceEntry({ auth, usergroups, channels: channels?.ids, fetchedAt: new Date().toISOString() });
  await mergeIntoFile(OUTPUT, teamId, entry);

  const members = new Set(entry.groups.flatMap((group) => group.users)).size;
  const counts = [`${entry.groups.length} groups`, `${members} members`, ...(entry.channels ? [`${entry.channels.length} channels`] : [])];
  console.log(`${entry.name || teamId} (${teamId}): ${counts.join(', ')} -> ${fileURLToPath(OUTPUT)}`);
  if (channels && !channels.includesPrivate) {
    console.log('Private channels are not listed, so no groups are offered in them: add the groups:read scope to cover them.');
  }
}

main().catch((error) => {
  console.error(`fetch-usergroups: ${error.message}`);
  process.exitCode = 1;
});
