// One run of the roster pipeline: a source hands over a store, the store is checked the way the
// extension will read it (src/lib/rosters.js), and each sink is given the checked store.
//
//   config = { source: () => store, sinks: [(store) => report] }
//
// Both may be async. A sink's report is a line for the person running the command, or nothing.
// Sources and sinks are plain functions, so the ones of an organization can live in files of its
// own and be named in its config (tabane.config.example.mjs).
import { MAX_MEMBERS, parseRosters, saveRoster } from '../src/lib/rosters.js';

const MAX_PROBLEMS_SHOWN = 20;
const REASONS = {
  name: 'no usable name (1 to 50 characters, none of them a control character)',
  members: `not 2 to ${MAX_MEMBERS} people once what is not a person, or is listed twice, is left out`,
};
const NOT_A_PERSON = 'a person is an id starting with U or W and a label starting with @';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// A key is printed as it is written in JSON, so that it cannot break the line it is on.
const printable = (key) => JSON.stringify(key).slice(1, -1);

// What the extension would drop from a store, one line per place: [] when it takes the store
// whole. A name that only needs trimming is not a problem. The lines name workspaces, positions
// and roster names, never the people.
export function storeProblems(raw) {
  if (!isPlainObject(raw) || !isPlainObject(raw.workspaces)) {
    return ['not a roster store: expected { version: 1, workspaces: { "<workspace id>": [{ name, members: [{ id, label }] }] } }'];
  }
  const problems = [];
  for (const [workspaceId, list] of Object.entries(raw.workspaces)) {
    const workspace = printable(workspaceId);
    if (!Array.isArray(list)) {
      problems.push(`${workspace}: not a list of rosters`);
      continue;
    }
    const names = new Set();
    for (const [index, entry] of list.entries()) {
      const at = `${workspace}[${index}]`;
      if (!isPlainObject(entry)) {
        problems.push(`${at}: not a roster ({ name, members })`);
        continue;
      }
      const { error, saved } = saveRoster(null, workspaceId, entry.name, entry.members);
      if (error === 'workspace') {
        problems.push(`${workspace}: not a workspace id (T…, or E… for an Enterprise org)`);
        break;
      }
      if (error) {
        problems.push(`${at}: ${REASONS[error]}`);
        continue;
      }
      if (names.has(saved.name)) {
        problems.push(`${at}: a second roster named "${saved.name}"`);
        continue;
      }
      names.add(saved.name);
      const given = entry.members.length;
      if (saved.members.length < given) {
        problems.push(`${at} "${saved.name}": ${given - saved.members.length} of ${given} members would be dropped (${NOT_A_PERSON}; each person once)`);
      }
    }
  }
  return problems;
}

function checkedStore(raw) {
  const problems = storeProblems(raw);
  if (problems.length > 0) {
    const shown = problems.slice(0, MAX_PROBLEMS_SHOWN);
    const more = problems.length - shown.length;
    throw new Error(['the rosters of the source would not reach the extension whole:', ...shown.map((line) => `  ${line}`), ...(more > 0 ? [`  … and ${more} more`] : [])].join('\n'));
  }
  const store = parseRosters(raw);
  // A source that comes back empty is taken for a failed lookup: delivering it would erase
  // every roster that was delivered before.
  if (Object.keys(store.workspaces).length === 0) {
    throw new Error('the source has no roster: nothing is delivered');
  }
  return store;
}

const isFunction = (value) => typeof value === 'function';

// Resolves with { rosters, members, reports }; members counts every roster's members, so a
// person on two rosters counts twice. Sinks run in order, each on a copy of its own, and a sink
// that fails ends the run: the sinks before it have delivered, the ones after it have not.
// With deliver false the source is checked and no sink runs; the config is checked either way.
export async function runPipeline(config, { deliver = true } = {}) {
  const { source, sinks } = config ?? {};
  if (!isFunction(source)) {
    throw new TypeError('the config needs rosters.source: a function that returns a roster store');
  }
  if (!(Array.isArray(sinks) && sinks.length > 0 && sinks.every(isFunction))) {
    throw new TypeError('the config needs rosters.sinks: a list of at least one function that takes a roster store');
  }
  const store = checkedStore(await source());
  const lists = Object.values(store.workspaces).flat();
  const reports = [];
  for (const sink of deliver ? sinks : []) {
    const report = await sink(structuredClone(store));
    if (report !== undefined) {
      reports.push(String(report));
    }
  }
  return { rosters: lists.length, members: lists.reduce((n, roster) => n + roster.members.length, 0), reports };
}
