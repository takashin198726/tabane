import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listChannelIds } from '../tools/channel-list.mjs';

// Answers conversations.list from a list of canned responses and records what was asked.
function api(...responses) {
  const asked = [];
  const call = async (params) => {
    asked.push(params);
    return responses[Math.min(asked.length, responses.length) - 1];
  };
  return { asked, call };
}

const page = (ids, next = '') => ({ ok: true, channels: ids.map((id) => ({ id, name: id.toLowerCase() })), response_metadata: { next_cursor: next } });

test('every page is followed, asking for public and private channels that are not archived', async () => {
  const { asked, call } = api(page(['C0ONE', 'C0TWO'], 'next-1'), page([], 'next-2'), page(['G0PRIV']));
  assert.deepEqual(await listChannelIds(call), { ids: ['C0ONE', 'C0TWO', 'G0PRIV'], includesPrivate: true });
  assert.deepEqual(asked, [
    { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '999' },
    { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '999', cursor: 'next-1' },
    { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '999', cursor: 'next-2' },
  ]);
});

test('a response without paging information ends the list', async () => {
  const { asked, call } = api({ ok: true, channels: [{ id: 'C0ONE' }] });
  assert.deepEqual((await listChannelIds(call)).ids, ['C0ONE']);
  assert.equal(asked.length, 1);
});

test('without the scope for private channels, public channels are listed and the gap is reported', async () => {
  const { asked, call } = api({ ok: false, error: 'missing_scope' }, page(['C0ONE'], 'next-1'), page(['C0TWO']));
  assert.deepEqual(await listChannelIds(call), { ids: ['C0ONE', 'C0TWO'], includesPrivate: false });
  assert.deepEqual(asked.map((params) => params.types), ['public_channel,private_channel', 'public_channel', 'public_channel']);
  assert.equal(asked[2].cursor, 'next-1');
});

test('without the scope for public channels either, the error names the scopes to add', async () => {
  const { call } = api({ ok: false, error: 'missing_scope' });
  await assert.rejects(listChannelIds(call), /conversations\.list: missing_scope \(add channels:read.*groups:read/);
});

test('any other failure is reported by its Slack error code, and nothing is returned', async () => {
  await assert.rejects(listChannelIds(api({ ok: false, error: 'invalid_auth' }).call), /conversations\.list: invalid_auth$/);
  await assert.rejects(listChannelIds(api(page(['C0ONE'], 'next-1'), { ok: false, error: 'ratelimited' }).call), /conversations\.list: ratelimited$/);
  await assert.rejects(listChannelIds(api(undefined).call), /conversations\.list: no response/);
  await assert.rejects(listChannelIds(api({ ok: true }).call), /conversations\.list: no channels/);
});

test('a cursor that never ends stops the run instead of looping forever', async () => {
  const { asked, call } = api(page(['C0ONE'], 'again'));
  await assert.rejects(listChannelIds(call, { maxPages: 5 }), /conversations\.list: more than 5 pages/);
  assert.equal(asked.length, 5);
});
