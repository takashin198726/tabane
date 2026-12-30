// Starts a headless browser, optionally with an unpacked extension, and drives it over the
// DevTools protocol. Used by test/extension-browser.test.js and tools/readme-images/make.mjs.
//
// The browser must honour --load-extension: Chrome for Testing or Chromium, not branded Chrome.
// It is started unable to resolve any host name, so neither a page nor the browser itself
// reaches a site; answer() lets a caller stand in for one.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs tidy() when the process ends, a signal included; the returned function calls it off.
// tidy() must be synchronous. A script that is interrupted would otherwise leave its browser
// and its temporary directories behind.
const tidying = new Set();
process.on('exit', () => {
  for (const tidy of tidying) {
    try {
      tidy();
    } catch {
      // The other directories still have to go.
    }
  }
});
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.on(signal, () => process.exit(code));
}
export function tidyOnExit(tidy) {
  tidying.add(tidy);
  return () => tidying.delete(tidy);
}

// The id Chrome gives an unpacked extension whose manifest has no "key": the first 16 bytes of
// the SHA-256 of its directory's path, written with the letters a to p.
export function unpackedExtensionId(directory) {
  const hex = createHash('sha256').update(realpathSync(directory)).digest('hex').slice(0, 32);
  return Array.from(hex, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16))).join('');
}

// run({ extensionId, open }) gets the id of the loaded extension (undefined without one) and
// open(url), which resolves with a tab. The browser is closed and its profile removed whatever
// run() does.
export async function withBrowser({ binary, extensionDir, windowSize = [1200, 800] }, run) {
  if (!existsSync(binary)) {
    throw new Error(`no browser at ${binary}`);
  }
  const profile = mkdtempSync(join(tmpdir(), 'tabane-browser-'));
  const chrome = spawn(binary, [
    `--user-data-dir=${profile}`, ...(extensionDir ? [`--load-extension=${extensionDir}`] : []), '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--headless=new', `--window-size=${windowSize.join(',')}`,
    '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking',
  ], { stdio: 'ignore' });
  let failed = null;
  const exited = new Promise((resolve) => {
    chrome.once('exit', resolve);
    chrome.once('error', (error) => {
      failed = error;
      resolve();
    });
  });
  const removeProfile = () => rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  const forget = tidyOnExit(() => {
    chrome.kill('SIGKILL');
    removeProfile();
  });
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    // The browser may be caught between creating the file and writing its two lines.
    const portLines = () => (existsSync(portFile) ? readFileSync(portFile, 'utf8').trim().split('\n') : []);
    for (let i = 0; i < 150 && portLines().length < 2 && !failed; i++) {
      await sleep(100);
    }
    if (failed) {
      throw new Error(`could not start ${binary}: ${failed.message}`);
    }
    const [port, path] = portLines();
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let next = 0;
    const pending = new Map();
    const listeners = [];
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      } else {
        listeners.forEach((listener) => listener(message));
      }
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve) => {
        next += 1;
        pending.set(next, resolve);
        ws.send(JSON.stringify({ id: next, method, params, sessionId }));
      });

    const open = async (url) => {
      const { result: { targetId } } = await send('Target.createTarget', { url });
      const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
      const tab = {
        send: (method, params) => send(method, params, sessionId),
        // Calls back with every protocol event of this tab.
        on: (listener) => listeners.push((message) => message.sessionId === sessionId && listener(message)),
        // The value of an expression in the page; a promise is awaited.
        evaluate: async (expression) => {
          const { result } = await tab.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (result?.exceptionDetails) {
            throw new Error(result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails));
          }
          return result?.result?.value;
        },
        // Answers the tab's requests matching urlPattern itself: respond(url) gives the HTML of
        // a page, or null for "not found".
        answer: async (urlPattern, respond) => {
          tab.on((message) => {
            if (message.method === 'Fetch.requestPaused') {
              const body = respond(message.params.request.url);
              tab.send('Fetch.fulfillRequest', {
                requestId: message.params.requestId,
                responseCode: body === null ? 404 : 200,
                responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }],
                body: Buffer.from(body ?? '').toString('base64'),
              });
            }
          });
          await tab.send('Fetch.enable', { patterns: [{ urlPattern }] });
        },
        // Collects what the page logs and throws, as lines.
        consoleLines: async () => {
          const lines = [];
          tab.on((message) => {
            if (message.method === 'Runtime.consoleAPICalled') {
              lines.push(`${message.params.type}: ${message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')}`);
            } else if (message.method === 'Runtime.exceptionThrown') {
              lines.push(`exception: ${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
            }
          });
          await tab.send('Runtime.enable');
          return lines;
        },
        // Where the middle of an element is, for the mouse.
        centre: (selector) =>
          tab.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`),
        hover: async (selector) => {
          await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(await tab.centre(selector)) });
        },
        // A real click (event.isTrusted), which the content scripts insist on.
        click: async (selector) => {
          const at = await tab.centre(selector);
          for (const type of ['mousePressed', 'mouseReleased']) {
            await tab.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
          }
        },
        key: async (name, code) => {
          for (const type of ['keyDown', 'keyUp']) {
            await tab.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code });
          }
        },
        type: (text) => tab.send('Input.insertText', { text }),
        navigate: (to) => tab.send('Page.navigate', { url: to }),
      };
      return tab;
    };

    let extensionId;
    if (extensionDir) {
      extensionId = unpackedExtensionId(extensionDir);
      // The extension has no service worker to show that it loaded: ask it for its manifest.
      const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
      const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
      let loaded = false;
      for (let i = 0; i < 50 && !loaded; i++) {
        await send('Page.navigate', { url: `chrome-extension://${extensionId}/manifest.json` }, sessionId);
        await sleep(200);
        const { result } = await send('Runtime.evaluate', { expression: 'document.body?.innerText.includes("manifest_version") === true', returnByValue: true }, sessionId);
        loaded = result?.result?.value === true;
      }
      await send('Target.closeTarget', { targetId });
      if (!loaded) {
        throw new Error('the extension did not load');
      }
    }
    // The URLs of the open tabs.
    const pageUrls = async () => {
      const { result: { targetInfos } } = await send('Target.getTargets');
      return targetInfos.filter((target) => target.type === 'page').map((target) => target.url);
    };
    await run({ extensionId, open, pageUrls });
    await Promise.race([send('Browser.close'), sleep(2000)]);
  } finally {
    chrome.kill();
    await Promise.race([exited, sleep(5000)]);
    removeProfile();
    forget();
  }
}
