// User group directory: which user is in which user group, per workspace.
//
// tools/fetch-usergroups.mjs writes the directory to data/usergroups.json; the extension only
// reads it. Nothing here touches the DOM, chrome.* or the network.
//
//   directory = { version: 1, workspaces: { [teamId]: workspace } }
//   workspace = { name, enterpriseId?, fetchedAt, groups: [{ id, handle, name, users: [userId] }],
//                 channels?: [channelId] }
//
// channels lists the workspace's channels. It is what tells the workspaces of an Enterprise org
// apart, because Slack's URL names only the org there; see matchingWorkspaces.

const TEAM_ID = /^T[A-Z0-9]{2,}$/;
const ENTERPRISE_ID = /^E[A-Z0-9]{2,}$/;
const GROUP_ID = /^S[A-Z0-9]{2,}$/;
const USER_ID = /^[UW][A-Z0-9]{2,}$/;
const CHANNEL_ID = /^[CG][A-Z0-9]{2,}$/;
// A handle becomes the mention label "@handle": no whitespace, no "@", no control or invisible
// format characters.
const HANDLE = /^[^\s@\p{C}]{1,100}$/u;

// RegExp.test() stringifies its argument, so ["S0ABC"] would pass as "S0ABC".
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));

function parseGroup(raw) {
  if (!isPlainObject(raw) || !matches(GROUP_ID, raw.id) || !matches(HANDLE, raw.handle)) {
    return null;
  }
  const users = Array.isArray(raw.users) ? raw.users.filter((id) => matches(USER_ID, id)) : [];
  return {
    id: raw.id,
    handle: raw.handle,
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : raw.handle,
    users: Array.from(new Set(users)),
  };
}

function parseWorkspace(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  return {
    name: typeof raw.name === 'string' ? raw.name : '',
    ...(matches(ENTERPRISE_ID, raw.enterpriseId) && { enterpriseId: raw.enterpriseId }),
    fetchedAt: isIsoDate(raw.fetchedAt) ? raw.fetchedAt : null,
    groups: (Array.isArray(raw.groups) ? raw.groups : []).map(parseGroup).filter(Boolean),
    ...(Array.isArray(raw.channels) && { channels: Array.from(new Set(raw.channels.filter((id) => matches(CHANNEL_ID, id)))) }),
  };
}

// The file is written by a script but read as untrusted input: anything malformed is dropped,
// so a bad entry can never become a mention. Always returns a fresh directory.
export function parseDirectory(raw) {
  const workspaces = {};
  if (isPlainObject(raw) && isPlainObject(raw.workspaces)) {
    for (const [teamId, rawWorkspace] of Object.entries(raw.workspaces)) {
      const workspace = TEAM_ID.test(teamId) ? parseWorkspace(rawWorkspace) : null;
      if (workspace) {
        workspaces[teamId] = workspace;
      }
    }
  }
  return { version: 1, workspaces };
}

// Turns the responses of auth.test and usergroups.list (include_users=true), and the channel ids
// from conversations.list, into one workspace of the directory. Throws with Slack's error code
// when a call failed. A workspace in an Enterprise org must come with its channels.
export function toWorkspaceEntry({ auth, usergroups, channels, fetchedAt }) {
  if (!auth?.ok) {
    throw new Error(`auth.test: ${auth?.error ?? 'no response'}`);
  }
  if (!matches(TEAM_ID, auth.team_id)) {
    throw new Error('auth.test: no team_id');
  }
  if (!usergroups?.ok) {
    throw new Error(`usergroups.list: ${usergroups?.error ?? 'no response'}`);
  }
  if (!Array.isArray(usergroups.usergroups)) {
    throw new Error('usergroups.list: no usergroups');
  }
  if (matches(ENTERPRISE_ID, auth.enterprise_id) && !Array.isArray(channels)) {
    throw new Error('conversations.list: no channels');
  }
  const alive = usergroups.usergroups.filter((group) => !(group?.date_delete > 0));
  const entry = parseWorkspace({ name: auth.team, enterpriseId: auth.enterprise_id, fetchedAt, groups: alive, channels });
  return { teamId: auth.team_id, entry };
}

export function mergeWorkspace(directory, teamId, entry) {
  return { version: 1, workspaces: { ...parseDirectory(directory).workspaces, [teamId]: entry } };
}

// Where the composer is, as far as the URL of the Slack client says: the team id (T…) or, in an
// Enterprise org, the org id (E…), and the id of the conversation on screen when there is one.
const PLACE_IN_PATH = /^\/client\/([TE][A-Z0-9]+)(?:\/([A-Z][A-Z0-9]+))?(?:\/|$)/;

export function placeFromPath(pathname) {
  const [, workspaceId, channelId] = PLACE_IN_PATH.exec(pathname) ?? [];
  return { workspaceId, channelId };
}

// The workspaces whose groups can be mentioned at a place. A team id names its workspace. An org
// id names none: there, only the workspaces that list the channel count, so a group of one
// workspace is never offered in a channel of another.
function matchingWorkspaces(directory, place) {
  const { workspaceId, channelId } = place ?? {};
  const covers = (teamId, workspace) =>
    teamId === workspaceId ||
    (workspace.enterpriseId !== undefined && workspace.enterpriseId === workspaceId && (workspace.channels ?? []).includes(channelId));
  return Object.entries(directory?.workspaces ?? {})
    .filter(([teamId, workspace]) => covers(teamId, workspace))
    .map(([teamId, workspace]) => ({ ...workspace, label: workspace.name || teamId }));
}

// Groups the user belongs to at the given place, sorted by handle: [{ id, handle, name }].
// When the channel is shared by several workspaces of an org, each group also says which one it
// is from ("workspace"), since the same handle can exist in more than one.
export function groupsForUser(directory, place, userId) {
  const workspaces = matchingWorkspaces(directory, place);
  const byId = new Map();
  for (const workspace of workspaces) {
    for (const { id, handle, name, users } of workspace.groups) {
      if (users.includes(userId) && !byId.has(id)) {
        byId.set(id, { id, handle, name, ...(workspaces.length > 1 && { workspace: workspace.label }) });
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : a.id < b.id ? -1 : 1));
}

// { groupCount, fetchedAt } for the place, or null when the directory does not cover it.
// fetchedAt is the oldest fetch among the matching workspaces (null when one has no date).
export function directoryInfo(directory, place) {
  const workspaces = matchingWorkspaces(directory, place);
  if (workspaces.length === 0) {
    return null;
  }
  const dates = workspaces.map((workspace) => workspace.fetchedAt);
  return {
    groupCount: new Set(workspaces.flatMap((workspace) => workspace.groups.map((group) => group.id))).size,
    fetchedAt: dates.includes(null) ? null : dates.sort()[0],
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Whole days between an ISO timestamp and now; null when the timestamp is missing or invalid.
export function daysSince(iso, now = new Date()) {
  if (!isIsoDate(iso)) {
    return null;
  }
  return Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS));
}

// What the menu item for a group tells src/mention-groups-main.js, as data-* attributes.
export function swapRequest(group, userId) {
  return { groupId: group.id, label: `@${group.handle}`, from: userId };
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

// What a key pressed in the menu does. "current" is the index of the focused item, -1 while none
// is selected; "count" is the number of items.
//   focus: move onto item "index" · pick: choose the focused item · swallow: do nothing, and keep
//   the key from Slack · close: close the menu and return to the composer · pass: not ours
// Only the arrow keys select, so that keys meant for the composer never choose a group.
export function menuKeyAction(key, current, count) {
  if (key === 'ArrowDown') {
    return { type: 'focus', index: (current + 1) % count };
  }
  if (key === 'ArrowUp') {
    return { type: 'focus', index: (Math.max(current, 0) - 1 + count) % count };
  }
  if (key === 'Enter' || key === ' ') {
    return { type: current >= 0 ? 'pick' : 'swallow' };
  }
  return { type: MODIFIER_KEYS.has(key) ? 'pass' : 'close' };
}

// What a key pressed in the menu's name field does: 'save', 'cancel', or 'type' for a key the
// field keeps. Keys that belong to an input method composing text are always typed.
export function nameKeyAction(key, composing) {
  if (composing) {
    return 'type';
  }
  return key === 'Enter' ? 'save' : key === 'Escape' ? 'cancel' : 'type';
}

// The message src/background.js answers with the directory file's contents.
export const DIRECTORY_REQUEST = Object.freeze({ type: 'tabane:usergroups' });

// Returns a function that resolves to the parsed directory, calling load() again once the last
// answer is older than maxAgeMs. A load that fails is reported to onError and retried on the
// next call; until one succeeds again, the last good directory stands in.
export function createDirectoryCache(load, { maxAgeMs, now = Date.now, onError = () => {} }) {
  let good = parseDirectory(null);
  let pending = null;
  let loadedAt = -Infinity;
  return function currentDirectory() {
    if (pending) {
      return pending;
    }
    if (now() - loadedAt <= maxAgeMs) {
      return Promise.resolve(good);
    }
    pending = Promise.resolve()
      .then(load)
      .then(
        (raw) => {
          good = parseDirectory(raw);
          loadedAt = now();
        },
        (error) => onError(error),
      )
      .then(() => {
        pending = null;
        return good;
      });
    return pending;
  };
}
