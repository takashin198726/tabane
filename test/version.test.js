import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('manifest.json, package.json and CHANGELOG.md state the same version', () => {
  const manifest = JSON.parse(read('manifest.json')).version;
  const pkg = JSON.parse(read('package.json')).version;
  // The newest release is the first "## [x.y.z]" heading; "## [Unreleased]" is skipped.
  const changelog = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1];
  const fix =
    `manifest.json=${manifest}, package.json=${pkg}, CHANGELOG.md=${changelog}. ` +
    'Set "version" in manifest.json and package.json to the version of the top release heading in CHANGELOG.md ' +
    '("## [x.y.z] - YYYY-MM-DD"), and add that heading first when you bump the version.';
  assert.equal(manifest, changelog, fix);
  assert.equal(pkg, changelog, fix);
});
