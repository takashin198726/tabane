#!/usr/bin/env node
// Fetches the user groups of one Slack workspace and merges them into data/usergroups.json,
// the directory the extension reads. The extension itself never sees the token.
//
//   SLACK_USERGROUPS_TOKEN="$(op read 'op://<vault>/<item>/credential')" node tools/fetch-usergroups.mjs
//
// The token needs the usergroups:read scope. For a workspace in an Enterprise org it also needs
// channels:read, and groups:read to cover private channels: the channel list is what tells the
// org's workspaces apart. Run it once per workspace; workspaces fetched earlier stay in the
// file. Exits non-zero, leaving the file untouched, when a call fails.
import { fileURLToPath } from 'node:url';
import { toWorkspaceEntry } from '../src/lib/mention-groups.js';
import { listChannelIds } from './channel-list.mjs';
import { mergeIntoFile } from './directory-file.mjs';

const API = 'https://slack.com/api';
const TOKEN_ENV = 'SLACK_USERGROUPS_TOKEN';
const OUTPUT = new URL('../data/usergroups.json', import.meta.url);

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

async function main() {
  const token = process.env[TOKEN_ENV];
  if (!token) {
    throw new Error(`${TOKEN_ENV} is not set`);
  }
  // fetch() quotes a header value it rejects in its error message, which would print the token.
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new Error(`${TOKEN_ENV} is not a single printable line`);
  }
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
