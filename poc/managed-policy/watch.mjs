#!/usr/bin/env node
// Keeps browsers with the PoC extension running and logs one JSON line per event while someone
// else (an MDM, or place.sh) changes the managed preference. What it logs and when is in
// watcher.mjs; this file wires it to a real browser, the real files and the clock.
//
//   node poc/managed-policy/watch.mjs --browser <Chrome for Testing binary> [--minutes 30]
//                                     [--no-reload] [--domain-prefix com.google.ChromeForTesting]
//
// With --no-reload the browsers are left alone, which shows when they notice by themselves.
// Every line has "at" (wall clock) and "t" (seconds since start). Stops on Ctrl+C or SIGTERM,
// closing its browsers.
import { statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { parseArgs } from 'node:util';
import { domainFor, launch, sleep } from './cdp.mjs';
import { DEFAULT_PREFIX } from './policy.mjs';
import { watch } from './watcher.mjs';

const { values } = parseArgs({
  options: {
    browser: { type: 'string' },
    minutes: { type: 'string', default: '30' },
    'no-reload': { type: 'boolean', default: false },
    'domain-prefix': { type: 'string', default: DEFAULT_PREFIX },
  },
});
const limitMs = Number(values.minutes) * 60_000;
if (!values.browser || !(limitMs > 0)) {
  throw new Error('--browser <binary> is required, and --minutes must be a positive number');
}
const domain = domainFor(values['domain-prefix']);
// A profile for the user lands in the first, one for the device in the second.
const FILES = [`/Library/Managed Preferences/${userInfo().username}/${domain}.plist`, `/Library/Managed Preferences/${domain}.plist`];

function fileState() {
  return FILES.flatMap((path) => {
    try {
      const stat = statSync(path);
      return [`${path}: ${stat.size} bytes, modified ${stat.mtime.toISOString()}`];
    } catch (error) {
      // A directory this user may not read would otherwise look like "no file".
      return error.code === 'ENOENT' ? [] : [`${path}: unreadable (${error.code})`];
    }
  });
}

let stop = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => { stop = true; });
}

const started = Date.now();
await watch({
  launch: () => launch(values.browser),
  fileState,
  sleep,
  now: Date.now,
  log: (event, detail = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), t: Math.round((Date.now() - started) / 1000), event, domain, ...detail })),
  limitMs,
  reload: !values['no-reload'],
  stopped: () => stop,
});
