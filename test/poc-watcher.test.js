import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST, MAX_BROWSERS, watch } from '../poc/managed-policy/watcher.mjs';

const S = 1000;
const EMPTY = { bytes: 2, rosters: 0, people: 0, first: null, changes: 0 };
const holding = (version) => (version === null ? EMPTY : { bytes: 100 + version, rosters: 1, people: 2, first: `v${version}`, changes: 0 });

// A world on a virtual clock. files: [[atSeconds, state]] in order. behaviour(index) says how the
// index-th browser started comes to hold a new version of the files:
//   'reload' on a policy reload, 'never', or a number of seconds after it started (by itself).
// A browser holds the version that was in place when it started.
function world({ files, behaviour = () => 'never', failLaunchAt = [] }) {
  let t = 0;
  const events = [];
  const made = [];
  const version = () => { const past = files.filter(([at]) => at * S <= t); return past.length === 0 ? null : past.length; };
  const launch = async () => {
    if (failLaunchAt.includes(made.length + failures)) {
      failures += 1;
      throw new Error('no browser');
    }
    const index = made.length;
    const how = behaviour(index);
    const startedAt = t;
    let held = version();
    const browser = {
      closed: false,
      reloads: 0,
      storage: async () => {
        if (typeof how === 'number' && t - startedAt >= how * S) {
          held = version();
        }
        return holding(held);
      },
      snapshot: async () => ({ storage: await browser.storage(), policyPage: held === null ? 'not set' : 'mandatory / machine / platform' }),
      reloadPolicies: async () => {
        browser.reloads += 1;
        t += 4 * S;
        if (how === 'reload') {
          held = version();
        }
      },
      close: async () => { browser.closed = true; },
    };
    made.push(browser);
    return browser;
  };
  let failures = 0;
  return {
    events,
    made,
    deps: {
      launch,
      fileState: () => { const past = files.filter(([at]) => at * S <= t); return past.length === 0 ? [] : past.at(-1)[1]; },
      sleep: async (ms) => { t += ms; },
      now: () => t,
      log: (event, detail = {}) => events.push({ t: Math.round(t / S), event, ...detail }),
    },
  };
}
const named = (events, pattern) => events.filter(({ event }) => pattern.test(event));
const changes = (events) => named(events, /the extension sees a change$/);

test('nothing changing gives a start and an end, and the browser is closed', async () => {
  const { events, made, deps } = world({ files: [] });
  await watch({ ...deps, limitMs: 10 * S, reload: true });
  assert.deepEqual(events.map(({ event }) => event), ['start', 'end']);
  assert.deepEqual(made.map((browser) => browser.closed), [true]);
});

test('a change of the files is logged, then every browser is probed and a fresh one started', async () => {
  const { events, made, deps } = world({ files: [[3, ['a']]] });
  await watch({ ...deps, limitMs: 30 * S, reload: true });
  const order = events.map(({ event }) => event);
  assert.deepEqual(order.slice(0, 4), ['start', 'managed preference files changed', `${FIRST}: before a reload`, `${FIRST}: after reloadPolicies`]);
  assert.match(order[4], /^browser started at t=\d+: freshly started$/);
  assert.equal(made.length, 2);
  assert.deepEqual(events[4].storage, holding(1));
  assert.ok(made.every((browser) => browser.closed));
});

test('a browser that notices by itself long after a reload is not credited to the reload', async () => {
  const { events, deps } = world({ files: [[3, ['a']]], behaviour: (index) => (index === 0 ? 25 : 'never') });
  await watch({ ...deps, limitMs: 40 * S, reload: true });
  const [change] = changes(events);
  assert.equal(change.event, `${FIRST}: the extension sees a change`);
  assert.ok(change.secondsAfterReload > 10, JSON.stringify(change));
  assert.ok(change.secondsAfterFilesChanged >= 20, JSON.stringify(change));
});

test('a change a reload brought is tied to that reload, also when the files change again right after', async () => {
  const { events, deps } = world({ files: [[3, ['a']], [16, ['b']]], behaviour: (index) => (index === 0 ? 'reload' : 'never') });
  await watch({ ...deps, limitMs: 40 * S, reload: true });
  const first = changes(events).filter(({ event }) => event.startsWith(FIRST));
  assert.ok(first.length >= 1);
  assert.ok(first.every((change) => change.secondsAfterReload !== null && change.secondsAfterReload <= 10), JSON.stringify(first));
});

test('a browser started later is watched too', async () => {
  const { events, deps } = world({ files: [[3, ['a']], [20, ['b']]], behaviour: (index) => (index === 1 ? 25 : 'never') });
  await watch({ ...deps, limitMs: 80 * S, reload: false });
  const later = changes(events).filter(({ event }) => event.startsWith('browser started at t='));
  assert.equal(later.length, 1, JSON.stringify(events.map(({ event }) => event)));
  assert.equal(later[0].secondsAfterReload, null);
  assert.deepEqual(later[0].storage, holding(2));
});

test('without reload no browser is asked to reload its policies', async () => {
  const { events, made, deps } = world({ files: [[3, ['a']]] });
  await watch({ ...deps, limitMs: 30 * S, reload: false });
  assert.deepEqual(made.map((browser) => browser.reloads), [0, 0]);
  assert.equal(named(events, /after reloadPolicies$/).length, 0);
  assert.equal(named(events, /before a reload$/).length, 1);
});

test('the first browser and the newest stay open; older ones in between are closed', async () => {
  const files = Array.from({ length: 6 }, (_, i) => [3 + i * 40, [`v${i}`]]);
  const { events, made, deps } = world({ files });
  let open = 0;
  const countingLog = (event, detail) => { deps.log(event, detail); open = Math.max(open, made.filter((browser) => !browser.closed).length); };
  await watch({ ...deps, log: countingLog, limitMs: 300 * S, reload: false });
  assert.equal(made.length, 7);
  assert.ok(open <= MAX_BROWSERS + 1, `open at once: ${open}`);
  assert.equal(named(events, /closed to make room$/).length, 7 - MAX_BROWSERS);
  assert.ok(named(events, /closed to make room$/).every(({ event }) => !event.startsWith(FIRST)));
  assert.ok(made.every((browser) => browser.closed));
});

test('a fresh browser that cannot start is logged and the watch goes on', async () => {
  const { events, made, deps } = world({ files: [[3, ['a']], [30, ['b']]], failLaunchAt: [1] });
  await watch({ ...deps, limitMs: 60 * S, reload: false });
  assert.equal(named(events, /^could not start a fresh browser$/).length, 1);
  assert.equal(named(events, /freshly started$/).length, 1);
  assert.equal(events.at(-1).event, 'end');
  assert.ok(made.every((browser) => browser.closed));
});

test('a stop request ends the watch early and closes the browsers', async () => {
  const { events, made, deps } = world({ files: [] });
  await watch({ ...deps, limitMs: 600 * S, reload: true, stopped: () => deps.now() >= 6 * S });
  assert.equal(events.at(-1).event, 'stopped by a signal');
  assert.ok(events.at(-1).t < 20);
  assert.ok(made.every((browser) => browser.closed));
});

test('the last line shows every browser still open', async () => {
  const { events, deps } = world({ files: [[3, ['a']]] });
  await watch({ ...deps, limitMs: 30 * S, reload: false });
  const last = events.at(-1);
  assert.deepEqual(last[FIRST].storage, EMPTY);
  assert.equal(Object.keys(last).filter((key) => key.startsWith('browser started')).length, 2);
});
