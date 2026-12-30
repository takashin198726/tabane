// The two switches that cannot go through src/lib/settings.js, run against fakes: opening links
// in the browser (not on app.slack.com) and the workspace column (whose other half runs in the
// MAIN world, see test/workspace-switcher.test.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const settled = () => new Promise((resolve) => setImmediate(resolve));
const APP_LINK = 'https://app.slack.com/client/T0AAA/C0AAA';

// Where open-in-browser.js takes a page holding the "use Slack in your browser" link.
async function openedBy(get) {
  const replaced = [];
  const context = vm.createContext({
    chrome: { storage: { sync: { get } } },
    document: { querySelector: () => ({ href: APP_LINK }) },
    window: { location: { replace: (to) => replaced.push(to) }, setTimeout: () => {} },
  });
  vm.runInContext(source('open-in-browser.js'), context);
  await settled();
  return replaced;
}

test('links open in the browser by default, and when the settings cannot be read', async () => {
  assert.deepEqual(await openedBy(async () => ({})), [APP_LINK]);
  assert.deepEqual(await openedBy(async () => ({ openInBrowser: { enabled: true } })), [APP_LINK]);
  assert.deepEqual(await openedBy(async () => {
    throw new Error('Extension context invalidated.');
  }), [APP_LINK]);
});

test('with open-in-browser switched off, the page is left where it is', async () => {
  assert.deepEqual(await openedBy(async () => ({ openInBrowser: { enabled: false } })), []);
});

// Runs workspace-column.js with the stored settings and what localStorage already holds.
async function column({ stored = {}, mirror = null } = {}) {
  const classes = new Set();
  const local = new Map(mirror === null ? [] : [['tabane.workspaceColumn', mirror]]);
  let changed;
  const state = { stored };
  const context = vm.createContext({
    chrome: { storage: { sync: { get: async () => state.stored }, onChanged: { addListener: (listener) => (changed = listener) } } },
    document: { documentElement: { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } } },
    window: { localStorage: { getItem: (key) => local.get(key) ?? null, setItem: (key, value) => local.set(key, value) } },
  });
  vm.runInContext(source('workspace-column.js'), context);
  const before = [...classes];
  await settled();
  return {
    before,
    hidden: () => classes.has('tabane-no-workspace-column'),
    mirror: () => local.get('tabane.workspaceColumn'),
    change: async (next) => {
      state.stored = next;
      changed({ workspaceSwitcher: {} }, 'sync');
      await settled();
    },
  };
}

test('the column switch is copied into localStorage for the MAIN world script, and follows changes', async () => {
  const page = await column();
  assert.equal(page.hidden(), false);
  assert.equal(page.mirror(), 'on');
  await page.change({ workspaceSwitcher: { column: false } });
  assert.equal(page.hidden(), true);
  assert.equal(page.mirror(), 'off');
  await page.change({ workspaceSwitcher: { column: true } });
  assert.equal(page.hidden(), false);
  assert.equal(page.mirror(), 'on');
});

test('a column switched off on the last load is hidden before storage answers', async () => {
  const page = await column({ stored: { workspaceSwitcher: { column: false } }, mirror: 'off' });
  assert.deepEqual(page.before, ['tabane-no-workspace-column']);
  assert.equal(page.hidden(), true);
});
