#!/usr/bin/env node
// Needs no admin rights. Checks that the harness works on this machine, and shows what a value set
// with user rights does: chrome://policy holds it as recommended and the extension gets nothing.
//
//   node poc/managed-policy/user-level.mjs --browser <Chrome for Testing binary>
//
// Writes the user's preference domain for the PoC extension and deletes it again.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { domainFor, launch, sleep } from './cdp.mjs';
import { DEFAULT_PREFIX } from './policy.mjs';

const { values } = parseArgs({ options: { browser: { type: 'string' }, 'domain-prefix': { type: 'string', default: DEFAULT_PREFIX } } });
if (!values.browser) {
  throw new Error('--browser <binary> is required');
}
const domain = domainFor(values['domain-prefix']);
const out = mkdtempSync(join(tmpdir(), 'tabane-poc-policy-'));
let browser = null;
try {
  execFileSync(process.execPath, [fileURLToPath(new URL('policy.mjs', import.meta.url)), '--out', out, '--domain-prefix', values['domain-prefix']], { stdio: 'ignore' });
  browser = await launch(values.browser);
  const step = async (label) => console.log(JSON.stringify({ label, ...(await browser.snapshot()) }));
  await step('1 running, nothing set');
  execFileSync('defaults', ['import', domain, join(out, `${domain}.plist`)]);
  await sleep(5000);
  await step('2 value set with user rights, 5 s later');
  await browser.reloadPolicies();
  await step('3 after reloadPolicies');
  execFileSync('defaults', ['delete', domain]);
  await browser.reloadPolicies();
  await step('4 value deleted, after reloadPolicies');
} finally {
  try { execFileSync('defaults', ['delete', domain], { stdio: 'ignore' }); } catch {}
  rmSync(out, { recursive: true, force: true });
  await browser?.close();
}
