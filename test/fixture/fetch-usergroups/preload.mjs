// Loaded ahead of tools/fetch-usergroups.mjs by its test: no request leaves the process (the
// first one is written to TABANE_TEST_REQUEST instead), and TABANE_TEST_PLATFORM stands in for
// the platform.
import { writeFileSync } from 'node:fs';

if (process.env.TABANE_TEST_PLATFORM) {
  Object.defineProperty(process, 'platform', { value: process.env.TABANE_TEST_PLATFORM });
}

globalThis.fetch = async (url, init) => {
  writeFileSync(process.env.TABANE_TEST_REQUEST, JSON.stringify({ url: String(url), authorization: init?.headers?.authorization ?? null }));
  throw new Error('no network in tests');
};
