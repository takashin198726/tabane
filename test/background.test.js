import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { DIRECTORY_REQUEST } from '../src/lib/mention-groups.js';

const SOURCE = await readFile(new URL('../src/background.js', import.meta.url), 'utf8');
const MANIFEST = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));

// Runs the real service worker with a fake chrome.runtime and fetch. "ask" resolves with what
// the worker sends back, or with undefined when it declines the message.
function setup(fetch) {
  const listeners = [];
  const chrome = {
    runtime: {
      getURL: (path) => `chrome-extension://tabane/${path}`,
      onMessage: { addListener: (listener) => listeners.push(listener) },
    },
  };
  vm.runInContext(SOURCE, vm.createContext({ chrome, fetch }));
  const ask = (message) =>
    new Promise((resolve) => {
      const pending = listeners.map((listener) => listener(message, {}, resolve));
      if (!pending.includes(true)) {
        resolve(undefined);
      }
    });
  return { ask };
}

test('the worker answers the content script\'s directory request with the file, read fresh each time', async () => {
  const calls = [];
  const { ask } = setup(async (url, options) => {
    calls.push({ url, options });
    return { json: async () => ({ version: 1, read: calls.length }) };
  });
  assert.equal((await ask(DIRECTORY_REQUEST)).read, 1);
  assert.equal((await ask(DIRECTORY_REQUEST)).read, 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'chrome-extension://tabane/data/usergroups.json');
  assert.equal(calls[0].options.cache, 'no-store');
});

test('a missing or broken file is answered with null', async () => {
  const missing = setup(async () => {
    throw new TypeError('Failed to fetch');
  });
  assert.equal(await missing.ask({ type: 'tabane:usergroups' }), null);
  const broken = setup(async () => ({
    json: async () => {
      throw new SyntaxError('Unexpected token');
    },
  }));
  assert.equal(await broken.ask({ type: 'tabane:usergroups' }), null);
});

test('other messages are left to other listeners', async () => {
  let fetched = 0;
  const { ask } = setup(async () => {
    fetched += 1;
    return { json: async () => ({}) };
  });
  for (const message of [undefined, null, 'tabane:usergroups', {}, { type: 'other' }, { type: 'tabane:' }, { type: 'tabane:usergroups2' }, { type: ['tabane:usergroups'] }]) {
    assert.equal(await ask(message), undefined);
  }
  assert.equal(fetched, 0);
});

test('the manifest wires the worker in and keeps the directory away from pages', () => {
  assert.equal(MANIFEST.background.service_worker, 'src/background.js');
  for (const entry of MANIFEST.web_accessible_resources) {
    assert.deepEqual(entry.resources, ['src/lib/*.js']);
    assert.deepEqual(entry.matches, ['https://app.slack.com/*']);
  }
  assert.equal('externally_connectable' in MANIFEST, false);
});

test('the manifest runs the swapping script in the page\'s world and the menu script outside it', () => {
  const scriptsWith = (file) => MANIFEST.content_scripts.filter((entry) => entry.js?.includes(file));
  assert.deepEqual(scriptsWith('src/mention-groups-main.js').map((entry) => entry.world), ['MAIN']);
  assert.deepEqual(scriptsWith('src/mention-groups.js').map((entry) => entry.world), [undefined]);
});
