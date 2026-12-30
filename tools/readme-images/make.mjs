#!/usr/bin/env node
// Makes the images of the README (docs/images): loads the extension into a headless browser,
// answers the request for a Slack client URL with the stand-in page beside this file, and takes
// pictures of what the extension does to it.
//
//   node tools/readme-images/make.mjs --browser "<Chrome for Testing binary>" [--out docs/images]
//
// --browser defaults to TABANE_TEST_BROWSER. The animations need ImageMagick ("magick") on the
// PATH. Nothing is written unless every image could be made. The browser cannot resolve a host
// name, so Slack is never contacted, and everything shown is made up: the page, the user group
// file and the roster. Slack's editor is not on the page, so the menu is shown but the swap of
// a mention is not.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { sleep, tidyOnExit, withBrowser } from '../extension-browser.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const PAGE = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
const WORKSPACE = 'T0DEMO0001';
const SLACK_URL = `https://app.slack.com/client/${WORKSPACE}/C0DEMO0001`;
const WINDOW = { width: 1180, height: 720 };

const HARU = { id: 'U0DEMOHARU', label: '@Haru' };
const MIO = { id: 'U0DEMOMIO', label: '@Mio' };
const REN = { id: 'U0DEMOREN', label: '@Ren' };
const SORA = { id: 'U0DEMOSORA', label: '@Sora（ゲスト）' };
const DIRECTORY = {
  version: 1,
  workspaces: {
    [WORKSPACE]: {
      name: 'Demo Workspace',
      fetchedAt: new Date().toISOString(),
      groups: [
        { id: 'S0DEMODEV', handle: 'atlas-dev', name: 'Atlas 開発', users: [HARU.id, MIO.id, REN.id] },
        { id: 'S0DEMOONCALL', handle: 'oncall', name: '今週の当番', users: [HARU.id] },
      ],
    },
  },
};
const ROSTERS = { [`roster:${WORKSPACE}:リリース判定`]: { name: 'リリース判定', members: [HARU, MIO, REN, SORA] } };

const CURSOR = `(() => {
  const cursor = document.createElement('div');
  cursor.id = 'readme-cursor';
  cursor.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:22px;height:22px;opacity:0';
  cursor.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2v15l4-3.5 2.8 6 2.4-1.1-2.7-5.8H15z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  document.documentElement.append(cursor);
})()`;

// A temporary directory that goes away with remove(), or when the script is interrupted.
function temporaryDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const erase = () => rmSync(dir, { recursive: true, force: true });
  const forget = tidyOnExit(erase);
  return {
    dir,
    remove: () => {
      erase();
      forget();
    },
  };
}

// The extension with a user group file, which the repository does not carry.
function extensionWithDirectory() {
  const extension = temporaryDir('tabane-readme-ext-');
  for (const path of ['manifest.json', 'src', 'options', 'icons']) {
    cpSync(join(REPO, path), join(extension.dir, path), { recursive: true });
  }
  mkdirSync(join(extension.dir, 'data'));
  writeFileSync(join(extension.dir, 'data/usergroups.json'), JSON.stringify(DIRECTORY));
  return extension;
}

// What taking pictures of a tab needs. Sizes are CSS pixels; a picture has twice as many.
// The drawn cursor shows from the first point() on.
async function camera(tab, { width, height } = WINDOW) {
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
  let at = { x: width - 60, y: height - 60 };
  const shot = async (clip, scale = 1) => {
    const { result } = await tab.send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale } }) });
    return Buffer.from(result.data, 'base64');
  };
  const rect = async (selector) => {
    const found = await tab.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null; })()`);
    if (!found) {
      throw new Error(`nothing on the page matches ${selector}`);
    }
    return found;
  };
  const centre = async (selector) => {
    const { x, y, width, height } = await rect(selector);
    return { x: x + width / 2, y: y + height / 2 };
  };
  const point = async (to) => {
    at = to;
    await tab.evaluate(`document.getElementById('readme-cursor').style.cssText += ';opacity:1;transform:translate(${to.x - 3}px, ${to.y - 2}px)'`);
    await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...to });
  };
  const press = async () => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await tab.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    }
  };
  // An animation of one region: [{ png, seconds }], each frame shown for its seconds.
  const film = (clip) => {
    const frames = [];
    const frame = async (seconds) => frames.push({ png: await shot(clip, 0.75), seconds });
    const glide = async (to, steps = 7) => {
      const from = at;
      for (let step = 1; step <= steps; step++) {
        const eased = 1 - (1 - step / steps) ** 2;
        await point({ x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased });
        await frame(0.04);
      }
    };
    return { frames, frame, glide };
  };
  await tab.evaluate(CURSOR);
  return { shot, rect, point, press, film, centre };
}

// The frames of film() as one GIF.
function gif(frames) {
  const { dir, remove } = temporaryDir('tabane-readme-frames-');
  try {
    const args = frames.flatMap(({ png, seconds }, index) => {
      const file = join(dir, `${String(index).padStart(3, '0')}.png`);
      writeFileSync(file, png);
      return ['-delay', String(Math.round(seconds * 100)), file];
    });
    const made = join(dir, 'made.gif');
    execFileSync('magick', ['-dither', 'None', ...args, '-loop', '0', '-layers', 'Optimize', made]);
    return readFileSync(made);
  } finally {
    remove();
  }
}

async function openStandIn(open) {
  const page = await open('about:blank');
  await page.answer('https://app.slack.com/*', (url) => (url === SLACK_URL ? PAGE : null));
  await page.navigate(SLACK_URL);
  await sleep(2500);
  return page;
}

async function main() {
  const { values } = parseArgs({
    options: {
      browser: { type: 'string', default: process.env.TABANE_TEST_BROWSER },
      out: { type: 'string', default: join(REPO, 'docs/images') },
    },
  });
  if (!values.browser) {
    throw new Error('name a Chrome for Testing binary with --browser or TABANE_TEST_BROWSER');
  }
  try {
    execFileSync('magick', ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('ImageMagick ("magick") is not on the PATH');
  }
  const out = resolve(values.out);
  // Written at the end, so a run that fails leaves the images of the last one whole.
  const images = new Map();
  const save = (name, bytes) => images.set(name, bytes);
  const windowSize = [WINDOW.width, WINDOW.height];
  let copied = null;

  await withBrowser({ binary: values.browser, windowSize }, async ({ open }) => {
    const { shot } = await camera(await openStandIn(open));
    save('overview-before.png', await shot());
  });

  const extension = extensionWithDirectory();
  try {
    await withBrowser({ binary: values.browser, extensionDir: extension.dir, windowSize }, async ({ extensionId, open }) => {
      const options = await open(`chrome-extension://${extensionId}/options/options.html`);
      await sleep(1500);
      await options.evaluate(`chrome.storage.local.set(${JSON.stringify(ROSTERS)}).then(() => 'stored')`);

      const page = await openStandIn(open);
      const { shot, rect, point, press, film, centre } = await camera(page);
      save('overview-after.png', await shot());

      // Folding: the glyph of the first group's first row.
      const sidebar = await rect('.sidebar');
      const folding = film({ ...sidebar, height: 520 });
      await point({ x: sidebar.x + sidebar.width - 30, y: 400 });
      await folding.frame(1.2);
      await folding.glide(await centre('.tabane-glyph--fold[data-tabane-key="proj"]'));
      await folding.frame(0.5);
      await press();
      await sleep(500);
      await folding.frame(2.2);
      await press();
      await sleep(500);
      await folding.frame(1.4);
      save('folding.gif', gif(folding.frames));

      // Copy as Markdown: the button the extension adds to the hover toolbar.
      page.on((message) => {
        if (message.method === 'Runtime.bindingCalled' && message.params.name === 'readmeCopied') {
          copied = JSON.parse(message.params.payload);
        }
      });
      await page.send('Runtime.addBinding', { name: 'readmeCopied' });
      await page.evaluate(`document.addEventListener('tabane:copied', (event) => window.readmeCopied(JSON.stringify({ markdown: event.detail?.markdown, written: event.detail?.written })))`);
      const pane = await rect('.messages');
      const first = await rect('[data-qa="message_container"]');
      const copying = film({ x: pane.x, y: pane.y, width: pane.width, height: first.y - pane.y + first.height + 14 });
      await point({ x: pane.x + pane.width - 40, y: first.y + first.height + 90 });
      await copying.frame(0.8);
      await copying.glide({ x: first.x + first.width / 2, y: first.y + first.height / 2 });
      await copying.frame(0.5);
      const button = await centre('[data-tabane-button="markdown"] button');
      await copying.glide(button);
      await copying.frame(0.6);
      await press();
      await sleep(200);
      if (copied?.written !== true || !copied.markdown) {
        throw new Error(`the copy button did not write to the clipboard: ${JSON.stringify(copied)}`);
      }
      await copying.glide({ x: button.x + 8, y: button.y + 40 }, 2);
      await copying.frame(2);
      save('copy-markdown.gif', gif(copying.frames));

      // The mention menu: user groups and rosters the clicked person is in.
      const composer = await rect('.composer');
      await point(await centre(`ts-mention[data-id="${HARU.id}"]`));
      await press();
      await sleep(700);
      const roster = await rect('.tabane-mention-menu__item:nth-of-type(3)');
      await point({ x: roster.x + roster.width - 36, y: roster.y + roster.height / 2 });
      await sleep(200);
      const menu = await rect('.tabane-mention-menu');
      const top = Math.min(menu.y, composer.y) - 24;
      save('mention-menu.png', await shot({ x: pane.x, y: top, width: pane.width, height: WINDOW.height - top }));

      const optionsCamera = await camera(options, { width: 760, height: 900 });
      const height = await options.evaluate('document.documentElement.scrollHeight');
      await options.send('Emulation.setDeviceMetricsOverride', { width: 760, height, deviceScaleFactor: 2, mobile: false });
      save('options.png', await optionsCamera.shot());
    });
  } finally {
    extension.remove();
  }
  mkdirSync(out, { recursive: true });
  for (const [name, bytes] of images) {
    writeFileSync(join(out, name), bytes);
  }
  console.log(`wrote the README images to ${out}`);
  console.log(`the copy button wrote this Markdown:\n${copied.markdown}`);
}

main().catch((error) => {
  console.error(`readme-images: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
