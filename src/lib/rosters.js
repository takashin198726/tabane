// Rosters: named lists of people that a mention can be expanded into, one individual mention per
// member. Unlike a Slack user group, a roster may contain guests.
//
//   store  = { version: 1, workspaces: { [workspaceId]: [roster] } }
//   roster = { name, members: [{ id, label }] }
//
// A name is kept trimmed and in Unicode NFC, so that names that look the same are the same.
//
// workspaceId is what Slack's URL names: a team id (T…) or, in an Enterprise org, the org id (E…).
// label is the mention as Slack displays it ("@Display Name"); Slack does not correct a label it
// is handed, so it is stored with the id. Everything but the chrome.storage helpers at the end is
// free of DOM, chrome.* and network.

const WORKSPACE_ID = /^[TE][A-Z0-9]{2,}$/;
const USER_ID = /^[UW][A-Z0-9]{2,}$/;
// "@" and a display name, which may contain spaces but no control or invisible format characters.
const LABEL = /^@[^\s\p{C}][^\p{C}]{0,99}$/u;
const NAME = /^[^\p{C}]{1,50}$/u;
export const MAX_MEMBERS = 100;

const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function parseName(raw) {
  const name = typeof raw === 'string' ? raw.normalize('NFC').trim() : '';
  return NAME.test(name) ? name : null;
}

// The valid members of a list, each person once, in order.
function parseMembers(raw) {
  const byId = new Map();
  for (const member of Array.isArray(raw) ? raw : []) {
    if (isPlainObject(member) && matches(USER_ID, member.id) && matches(LABEL, member.label) && !byId.has(member.id)) {
      byId.set(member.id, { id: member.id, label: member.label });
    }
  }
  return Array.from(byId.values());
}

const isUsable = (members) => members.length >= 2 && members.length <= MAX_MEMBERS;

function parseRoster(raw) {
  const name = isPlainObject(raw) ? parseName(raw.name) : null;
  const members = name === null ? [] : parseMembers(raw.members);
  return name !== null && isUsable(members) ? { name, members } : null;
}

// Storage is read as untrusted input: anything malformed is dropped, so a bad entry can never
// become a mention. Of two rosters with the same name the first is kept. Always returns a fresh
// store.
export function parseRosters(raw) {
  const workspaces = {};
  if (isPlainObject(raw) && isPlainObject(raw.workspaces)) {
    for (const [workspaceId, list] of Object.entries(raw.workspaces)) {
      const byName = new Map();
      for (const roster of WORKSPACE_ID.test(workspaceId) && Array.isArray(list) ? list.map(parseRoster) : []) {
        if (roster && !byName.has(roster.name)) {
          byName.set(roster.name, roster);
        }
      }
      if (byName.size > 0) {
        workspaces[workspaceId] = Array.from(byName.values());
      }
    }
  }
  return { version: 1, workspaces };
}

// The people among a composer's mentions ({ id, label } per <ts-mention>), as roster members.
export function membersFromMentions(mentions) {
  return parseMembers(mentions.map(({ id, label }) => ({ id, label })));
}

// Adds a roster, or replaces the one of the same name in place. Returns { store, saved, replaced },
// or { store, error } with the store unchanged and error naming what was unusable: 'workspace',
// 'name' or 'members' (fewer than two people, or more than MAX_MEMBERS).
export function saveRoster(store, workspaceId, rawName, rawMembers) {
  const current = parseRosters(store);
  const name = parseName(rawName);
  const members = parseMembers(rawMembers);
  const error = !matches(WORKSPACE_ID, workspaceId) ? 'workspace' : name === null ? 'name' : !isUsable(members) ? 'members' : null;
  if (error) {
    return { store: current, error };
  }
  const saved = { name, members };
  const list = current.workspaces[workspaceId] ?? [];
  const replaced = list.some((roster) => roster.name === name);
  current.workspaces[workspaceId] = replaced ? list.map((roster) => (roster.name === name ? saved : roster)) : [...list, saved];
  return { store: current, saved, replaced };
}

// The rosters of a workspace that contain the user, sorted by name.
export function rostersForUser(store, workspaceId, userId) {
  return (parseRosters(store).workspaces[workspaceId] ?? [])
    .filter((roster) => roster.members.some((member) => member.id === userId))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// What the menu item for a roster tells src/mention-groups-main.js, as data-* attributes.
export function expandRequest(roster, userId) {
  return { members: JSON.stringify(roster.members), from: userId };
}

// ---- chrome.storage ----------------------------------------------------------------------

// One item per roster in chrome.storage.local, so that saving or deleting a roster never rewrites
// another one, whichever tab or page does it.
const KEY_PREFIX = 'roster:';
const WORKSPACE_IN_KEY = /^roster:([TE][A-Z0-9]{2,}):/;
const storageKey = (workspaceId, name) => `${KEY_PREFIX}${workspaceId}:${name}`;

export async function loadRosters() {
  const workspaces = {};
  const items = Object.entries(await chrome.storage.local.get(null)).sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [key, value] of items) {
    const [, workspaceId] = WORKSPACE_IN_KEY.exec(key) ?? [];
    if (workspaceId) {
      (workspaces[workspaceId] ??= []).push(value);
    }
  }
  return parseRosters({ workspaces });
}

// Stores a roster as saveRoster returned it, replacing the one of the same name.
export async function putRoster(workspaceId, roster) {
  const valid = parseRoster(roster);
  if (!matches(WORKSPACE_ID, workspaceId) || !valid) {
    throw new Error('not a roster that can be stored');
  }
  await chrome.storage.local.set({ [storageKey(workspaceId, valid.name)]: valid });
}

export async function deleteRoster(workspaceId, name) {
  await chrome.storage.local.remove(storageKey(workspaceId, name));
}

// Calls back whenever a roster is stored or deleted.
export function watchRosters(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(KEY_PREFIX))) {
      callback();
    }
  });
}
