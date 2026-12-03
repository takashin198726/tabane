// Lists the channel ids of one workspace through conversations.list. "call" sends one request
// with the given parameters and resolves with Slack's JSON answer.
const slackError = (code, hint = '') => Object.assign(new Error(`conversations.list: ${code}${hint}`), { code });

async function collect(call, types, maxPages) {
  const ids = [];
  let cursor = '';
  for (let page = 1; page <= maxPages; page++) {
    const answer = await call({ types, exclude_archived: 'true', limit: '999', ...(cursor && { cursor }) });
    if (!answer?.ok) {
      throw slackError(answer?.error ?? 'no response');
    }
    if (!Array.isArray(answer.channels)) {
      throw slackError('no channels');
    }
    ids.push(...answer.channels.map((channel) => channel?.id));
    cursor = answer.response_metadata?.next_cursor ?? '';
    if (!cursor) {
      return ids;
    }
  }
  throw slackError(`more than ${maxPages} pages`);
}

// { ids, includesPrivate }. A token without groups:read still gets the public channels;
// includesPrivate then says that private channels are missing from the list.
export async function listChannelIds(call, { maxPages = 1000 } = {}) {
  try {
    return { ids: await collect(call, 'public_channel,private_channel', maxPages), includesPrivate: true };
  } catch (error) {
    if (error.code !== 'missing_scope') {
      throw error;
    }
  }
  try {
    return { ids: await collect(call, 'public_channel', maxPages), includesPrivate: false };
  } catch (error) {
    throw error.code === 'missing_scope' ? slackError('missing_scope', ' (add channels:read, and groups:read to cover private channels)') : error;
  }
}
