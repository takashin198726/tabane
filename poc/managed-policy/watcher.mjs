// The loop of watch.mjs, with the browser, the files and the clock handed in so that it can be
// tested (test/poc-watcher.test.js).
//   - logs the managed preference files changing,
//   - logs any open browser's extension seeing a change, with the times timeline.mjs keeps,
//   - SETTLE_MS after the files changed: logs every open browser before and (with reload) after a
//     policy reload, then starts a fresh browser, logs it and keeps it open.
import { createTimeline } from './timeline.mjs';

export const POLL_MS = 2000;
export const SETTLE_MS = 8000;
// The first browser and the newest ones stay; a preference rewritten many times must not pile up browsers.
export const MAX_BROWSERS = 4;
export const FIRST = 'browser started before any change';

// launch(): a browser as cdp.mjs makes it. fileState(): what is in place, as a list of strings.
// log(event, detail). stopped(): true once the watch should end early.
export async function watch({ launch, fileState, sleep, now, log, limitMs, reload, stopped = () => false }) {
  const started = now();
  const timeline = createTimeline();
  const browsers = [];

  async function observe({ name, browser }) {
    const storage = await browser.storage();
    const change = timeline.observe(name, storage, now());
    if (change) {
      log(`${name}: the extension sees a change`, { storage, ...change });
    }
  }

  async function probe() {
    for (const entry of browsers) {
      await observe(entry);
      log(`${entry.name}: before a reload`, await entry.browser.snapshot());
      if (reload) {
        timeline.reloaded(entry.name, now());
        await entry.browser.reloadPolicies();
        await observe(entry);
        log(`${entry.name}: after reloadPolicies`, await entry.browser.snapshot());
      }
    }
    const name = `browser started at t=${Math.round((now() - started) / 1000)}`;
    try {
      const browser = await launch();
      browsers.push({ name, browser });
      log(`${name}: freshly started`, await browser.snapshot());
    } catch (error) {
      log('could not start a fresh browser', { error: String(error) });
    }
    while (browsers.length > MAX_BROWSERS) {
      const [dropped] = browsers.splice(1, 1);
      timeline.forget(dropped.name);
      await dropped.browser.close();
      log(`${dropped.name}: closed to make room`);
    }
  }

  browsers.push({ name: FIRST, browser: await launch() });
  try {
    let seenFiles = JSON.stringify(fileState());
    let changedAt = null;
    log('start', { files: fileState(), [FIRST]: await browsers[0].browser.snapshot() });
    while (!stopped() && now() - started < limitMs) {
      await sleep(POLL_MS);
      const files = fileState();
      if (JSON.stringify(files) !== seenFiles) {
        seenFiles = JSON.stringify(files);
        changedAt = now();
        timeline.filesChanged(changedAt);
        log('managed preference files changed', { files });
      }
      for (const entry of browsers) {
        await observe(entry);
      }
      if (changedAt !== null && now() - changedAt >= SETTLE_MS) {
        changedAt = null;
        await probe();
      }
    }
    const last = {};
    for (const { name, browser } of browsers) {
      last[name] = await browser.snapshot();
    }
    log(stopped() ? 'stopped by a signal' : 'end', { files: fileState(), ...last });
  } finally {
    await Promise.all(browsers.map(({ browser }) => browser.close()));
  }
}
