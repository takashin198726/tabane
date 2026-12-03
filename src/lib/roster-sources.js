// Where rosters come from. The menu and the options page read rosters only through this list.
//
//   source = { id, label, load(), watch(onChange), remove?(workspaceId, name) }
//
//   label   shown next to the source's rosters; '' for the ones the user saved
//   load    resolves with a store in any state: it is parsed here, so every source passes the
//           same checks (parseRosters)
//   watch   calls onChange() whenever load() may answer differently
//   remove  only on a source whose rosters the user may delete
//
// A new source is a file that exports one, imported here and listed in ROSTER_SOURCES.
import { deleteRoster, loadRosters, parseRosters, rostersForUser, watchRosters } from './rosters.js';

const personal = Object.freeze({ id: 'personal', label: '', load: loadRosters, watch: watchRosters, remove: deleteRoster });

export const ROSTER_SOURCES = Object.freeze([personal]);

const LOAD_TIMEOUT_MS = 5000;

// Rejects once the source has taken longer than timeoutMs to answer.
function loadInTime(source, timeoutMs) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the roster source "${source.id}" did not answer within ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(() => source.load()), late]).finally(() => clearTimeout(timer));
}

// [{ source, store }] in the order of the sources. A source that cannot be read, or does not
// answer in time, stands for no rosters and carries the error, so that it never hides the others.
export function loadRosterSources(sources = ROSTER_SOURCES, { timeoutMs = LOAD_TIMEOUT_MS } = {}) {
  return Promise.all(
    sources.map(async (source) => {
      try {
        return { source, store: parseRosters(await loadInTime(source, timeoutMs)) };
      } catch (error) {
        return { source, store: parseRosters(null), error };
      }
    }),
  );
}

// Calls back with what loadRosterSources answers whenever a source changes, and returns a
// function that loads the same way on demand. Of loads that overlap, only the one started last
// is heard. A source that cannot be watched is reported and the others are still watched.
export function watchRosterSources(callback, sources = ROSTER_SOURCES, options = {}) {
  let latest = 0;
  const refresh = async () => {
    latest += 1;
    const mine = latest;
    const loaded = await loadRosterSources(sources, options);
    if (mine === latest) {
      callback(loaded);
    }
  };
  for (const source of sources) {
    try {
      source.watch(refresh);
    } catch (error) {
      console.warn(`[tabane] could not watch the rosters (${source.id}):`, error);
    }
  }
  return refresh;
}

// The rosters of a workspace that contain the user, from every source, each with its source:
// sorted by name, and for one name in the order of the sources.
export function offeredRosters(loaded, workspaceId, userId) {
  return loaded
    .flatMap(({ source, store }) => rostersForUser(store, workspaceId, userId).map((roster) => ({ ...roster, source })))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
