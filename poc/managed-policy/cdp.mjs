// Shared by watch.mjs and user-level.mjs: starts a browser with the PoC extension (ext/) and reads
// what the extension gets and how the browser's own chrome://policy page holds the policy.
// Needs a browser that honours --load-extension: Chrome for Testing or Chromium, not branded Chrome.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLICY_KEY, extensionId, preferenceDomain } from './policy.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const id = extensionId(JSON.parse(readFileSync(join(here, 'ext/manifest.json'), 'utf8')).key);
export const domainFor = (prefix) => preferenceDomain(prefix, id);
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Each <policy-row> of chrome://policy carries a "policy" property with level ("mandatory" /
// "recommended"), scope and source, whatever language the page is shown in. "not set" when the
// browser has read no value. The page is built from shadow roots, hence the walk.
const POLICY_ROW = `(() => { const rows = []; const walk = (n) => { if (n.nodeType !== 1 && n.nodeType !== 11) return; if (n.tagName === 'POLICY-ROW') rows.push(n); if (n.shadowRoot) walk(n.shadowRoot); n.childNodes.forEach(walk); }; walk(document.body); const found = rows.map((row) => row.policy).filter((policy) => policy?.name === '${POLICY_KEY}' && policy.isExtension); if (found.length !== 1) { return 'error: ' + found.length + ' rows for the policy among ' + rows.length; } const [{ level, scope, source, error }] = found; return level === undefined ? 'not set' : [level, scope, source, ...(error ? ['error: ' + error] : [])].join(' / '); })()`;

async function connect(chrome, profile) {
  await new Promise((resolve, reject) => { chrome.once('spawn', resolve); chrome.once('error', reject); });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => { const callId = ++next; pending.set(callId, resolve); ws.send(JSON.stringify({ id: callId, method, params, sessionId })); });
  const open = async (url) => {
    const { result: { targetId } } = await send('Target.createTarget', { url });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    await sleep(2000);
    return async (expression) => {
      const answer = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      return answer.result?.result?.value ?? `error: ${JSON.stringify(answer.result?.exceptionDetails?.exception?.description ?? answer.error ?? null)}`;
    };
  };
  return { send, inExtension: await open(`chrome-extension://${id}/page.html`), inPolicyPage: await open('chrome://policy') };
}

// Leaves nothing behind when the browser cannot be started: the process is killed and its
// profile directory removed, as close() does.
export async function launch(binary) {
  const profile = mkdtempSync(join(tmpdir(), 'tabane-poc-'));
  const chrome = spawn(binary, [
    `--user-data-dir=${profile}`, `--load-extension=${join(here, 'ext')}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--headless=new',
  ], { stdio: 'ignore' });
  const discard = () => {
    chrome.kill();
    rmSync(profile, { recursive: true, force: true });
  };
  let page;
  try {
    page = await connect(chrome, profile);
  } catch (error) {
    discard();
    throw error;
  }
  const { send, inExtension, inPolicyPage } = page;
  // What the extension reports (ext/page.js), or the text of the error.
  const storage = async () => { const text = await inExtension('summary().then(JSON.stringify)'); try { return JSON.parse(text); } catch { return String(text); } };
  return {
    storage,
    snapshot: async () => ({ storage: await storage(), policyPage: await inPolicyPage(POLICY_ROW) }),
    // What the "Reload policies" button of chrome://policy does.
    reloadPolicies: async () => { await inPolicyPage(`chrome.send('reloadPolicies'); 'sent'`); await sleep(4000); },
    close: async () => {
      await Promise.race([send('Browser.close'), sleep(2000)]);
      await sleep(300);
      discard();
    },
  };
}
