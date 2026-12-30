# tabane

A minimal MV3 Chrome extension that **bundles Slack sidebar channels into a multi-level tree**
by their name prefix, plus a few quality-of-life fixes for using Slack in the browser.

*tabane* (束ね) is Japanese for "a bundle".

日本語版は [README.ja.md](README.ja.md) にあります。

```text
# general
# proj┬/
#     ├dev┬backend
#     │   └frontend
#     ├ops┬a
#         └b
# random
```

## What it looks like

| Without the extension | With tabane (default settings) |
|---|---|
| ![Without the extension: channels in a flat list, with trial, hint and upgrade banners](docs/images/overview-before.png) | ![With tabane: channels as a prefix tree, banners gone](docs/images/overview-after.png) |

Channels are bundled into a tree by prefix, and the trial, upgrade and hint banners are gone.
The extension's own texts are in Japanese.

**Folding** – click a group's `┬` to fold it into one row. If a hidden row is unread, the row turns
bold and keeps a badge with the number of mentions.

<img src="docs/images/folding.gif" width="270" alt="Clicking the glyph of the proj group folds it; clicking again opens it">

**Message buttons** – "copy link" in the hover toolbar and "copy thread link" in the thread pane header. Everything else can be switched on one by one in the options page (see [Features](#features)).

<details>
<summary>Options page</summary>

<img src="docs/images/options.png" width="640" alt="The options page: three groups (sidebar, message buttons, view and navigation), each feature with its name, a line of description and a switch">

</details>

These are not screenshots of Slack. They are taken from a stand-in page
([`tools/readme-images/page.html`](tools/readme-images/page.html)) with a made-up workspace, channels,
people and messages, with this extension loaded as it is. The tree, the buttons and the
options page are drawn by the extension, the mouse cursor is drawn in for the recording, and everything
else belongs to the stand-in page. The banners of the stand-in page are made to match the extension's
heuristic (a banner-like class name plus wording); what was checked on live Slack is in the table below. The workspace
switcher column cannot be reproduced on the stand-in page, so it is not shown. `node tools/readme-images/make.mjs` makes the images again.

## Why this exists

[yamadashy/slack-channels-grouping](https://github.com/yamadashy/slack-channels-grouping) does
one level of prefix grouping and is no longer actively updated. Multi-level (nested) grouping was
proposed in its [PR #149](https://github.com/yamadashy/slack-channels-grouping/pull/149) but has
been a draft for a long time. This is a from-scratch rewrite with nesting as the core feature,
no build step and no runtime dependencies, so that keeping up with Slack's DOM changes stays cheap.

## Features

| Feature | Where it runs | Status |
|---|---|---|
| **Sidebar grouping** – nested tree by `-` / `_` prefixes, up to 3 levels. Click a group's `┬` to fold it: the first row stays as `proj ▸ 5`, bold with a mention badge when the hidden rows have unreads; folds are remembered per workspace | `app.slack.com` | Grouping and folding **verified on live Slack** (2026-09-08) |
| **Open in browser** – follows the "use Slack in your browser" link instead of waiting for the desktop app | `*.slack.com/archives/*`, `*.slack.com/ssb/redirect*` | Ported from [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App); **verified on live Slack** (2026-09-08, incognito profile). Switching it off was checked on a stand-in page and by the user on live Slack (2026-12-30) |
| **Workspace switcher** – keeps Slack's own workspace column (one icon per signed-in workspace) always visible: a ChromeOS user agent makes Slack list every workspace, and CSS un-hides the column. Switching it off also stops the user agent change, from the next load ([ADR-0010](docs/decisions/0010-fewer-features-each-with-a-switch.md), in Japanese) | `app.slack.com` | The column is **verified on live Slack** (2026-09-08, 6 workspaces). Switching the column off was also checked by the user on live Slack (2026-12-30). That this stops the user agent change was checked on a stand-in page, **not yet on live Slack** |
| **Message buttons** – each switched on or off on its own. In the hover toolbar: **copy link** (the message URL, on by default) and **open in a new tab**. In the thread pane header: **copy thread link** (the URL of the thread's first message, on by default). The new tab opens only for a message permalink on `slack.com` | `app.slack.com` | Checked in a real browser against a stand-in page. Copy link and copy thread link were checked by the user on live Slack (2026-12-30, without the `clipboardWrite` permission); the format of a link copied from a reply in a thread and the look of the buttons are **not yet verified** there |
| **Fixed emoji** – off by default; set in the options page. Up to ten emoji (by Slack name, e.g. `:tada:`) in one row under the hover toolbar; pressing one adds that reaction by driving Slack's own emoji picker, so no token is needed. If a step fails the picker is closed, nothing is added and the button turns red with the reason. Pressing a reaction you already added removes it, as Slack does | `app.slack.com` | Checked in a real browser against a stand-in page and, by injecting the same code, on live Slack (2026-12-22). **Not yet verified:** as a loaded extension, in the thread pane, custom emoji, keyboard use |
| **Banner hiding** – hides trial / upgrade / hint banners by heuristic (banner-like class name + wording, so promotions Slack adds later are caught too) | `app.slack.com` | **Verified on live Slack** (hides Slack's hint banner); trial and notification banners verified against the fixture |
| **Bookmarks** – off by default, each switched on its own. A hover-toolbar button adds the message to Slack's Saved in one click (the extension presses Slack's own "More actions → Add to saved" with the menu hidden; an already-saved message is left as it is, a to-do moves to Saved), and a left-rail button opens the Saved list. Failures show a notice and change nothing ([ADR-0008](docs/decisions/0008-bookmarks-by-pressing-slacks-own-controls.md)) | `app.slack.com` | Checked in a real browser against a stand-in page, and by injecting the scripts into a live sandbox (English UI, 2026-12-22). **Not yet verified: the Japanese UI, a rail with a Home tab, failures on live Slack, and as a loaded extension** |

Every feature in the table is switched on or off on its own in the options page
(`chrome://extensions` → tabane → **Details** → **Extension options**); grouping and folding, and the two
bookmark buttons, have separate switches.
The page is in Japanese, in three groups: サイドバー (sidebar), 投稿のボタン (message buttons) and 表示と移動
(view and navigation); the fixed emoji row is called いつもの絵文字 there.

## Install

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. **Load unpacked** → select this directory

Requires Chrome 111 or later (`"world": "MAIN"` content scripts).

### Where to use it

This is an unreviewed extension that rewrites Slack's DOM. Loading it into a company workspace
may be a concern for your IT / audit team. The author uses it **only in personal workspaces**;
please make that call for your own organisation.

## How grouping works

- Channel names are split on `-` and `_`. A channel is grouped at depth *d* when the previous
  **or** next sidebar entry shares its first *d* segments.
- Rows render one `label + glyph` pair per grouped level, then the remaining name. The label is
  shown only on the first row of a group and kept invisible (but same width) on the rest, so the
  glyphs line up.
- A channel whose whole name is a prefix (`proj` next to `proj-dev`) becomes the root of the
  group and is shown as `proj┬/`.
- Direct messages, group DMs, section headers and buttons are never grouped, and they also
  break a group (an entry with no name separates the channels above and below it).
- Nesting depth (1–4) is set in the options page.
- Folding hides the group's other rows and shifts the rows below up with a `transform`,
  because Slack positions sidebar rows absolutely. The list keeps Slack's total height, so a
  folded sidebar has some empty space at the bottom. Folding works on the rows Slack has
  rendered; on a very long sidebar (hundreds of channels) rows far off-screen are not in the
  DOM and the shift may be off until they scroll into view.
- Grouping is positional: it only works when related channels sit next to each other, i.e.
  with the sidebar sorted alphabetically.

The grouping rules live in [`src/lib/grouping.js`](src/lib/grouping.js) as a pure function with no DOM
access, and are covered by [`test/grouping.test.js`](test/grouping.test.js).

## Slack DOM dependencies

Every Slack extension dies the same way: Slack changes its markup and nobody updates the
selectors. To keep that cheap, each content script keeps its selectors in one `SELECTORS`
block at the top of the file, the banner heuristic lives in
[`src/lib/noise.js`](src/lib/noise.js), and the workspace column is two rules in
[`src/workspace-switcher.css`](src/workspace-switcher.css).

| Key | Selector / attribute | Used for |
|---|---|---|
| `list` | `.p-channel_sidebar__static_list` | Container to observe; re-created on workspace switch |
| `items` | `[role="listitem"], [role="treeitem"]` | One entry per sidebar row |
| `channel` + `channelTypeAttr` | `.p-channel_sidebar__channel[data-qa-channel-sidebar-channel-type]` | `channel` / `private` / `im` / `mpim` |
| `name` | `.p-channel_sidebar__name` | Element whose text is the channel name |
| `nameKeyAttr` | `data-qa` on the name element | Rewritten by Slack when a virtual-list row is reused; used as a re-render trigger |
| `unreadClass` / `badge` | `.p-channel_sidebar__channel--unread`, `.p-channel_sidebar__badge` | Unread state and mention count, aggregated onto a folded row |
| (CSS) | `.p-workspace_switcher_prototype` | Container of the workspace column; `display: none` in the browser until opened as a popover |
| (CSS) | `.p-client_workspace_wrapper` | The rest of the client; shifted 60px right to sit beside the column |
| button `message` / `actionsGroup` | `[data-qa="message_container"]`, `[data-qa="message-actions"]` | A message and its hover toolbar, where the buttons are inserted |
| button `timestamp` | `a.c-timestamp` (`href`) | The message permalink (`https://<workspace>.slack.com/archives/<C…>/p<digits>`, with `?thread_ts=<root>` on a reply): what the link buttons copy and open |
| button `threadPane` / `threadHeader` | `[data-qa="threads_flexpane"]`, `.p-flexpane_header`, `[data-qa="secondary-header-more"]` | Thread pane; the thread link button goes before "more" |
| banner | `[class*="banner"]`, `[class*="upsell"]`, `[class*="trial"]`, … + wording | Candidates for the trial / upsell / hint detection |
| (URL) | `/client/<T… or E…>` | Folds are remembered per workspace |

Assumption: Slack writes the channel name into `.p-channel_sidebar__name` as plain text
(`textContent`), so when it re-renders a row our spans are replaced and the observer sees it.

## Development

```text
npm test                      # node --test, no dependencies
# load the extension into a real browser and check the options page and the message buttons (never contacts Slack)
TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
python3 -m http.server 8765   # then open http://localhost:8765/test/fixture/
python3 tools/make-icons.py   # regenerate icons (needs Pillow)
# make the README images again (needs ImageMagick; never contacts Slack)
node tools/readme-images/make.mjs --browser "<Chrome for Testing binary>"
```

`test/fixture/index.html` is a fake Slack sidebar with buttons that simulate what Slack does
at runtime (row reuse, appending a channel, workspace switch, unread bold), for checking the DOM
layer without loading the extension.

To release a version, add a `## [x.y.z] - YYYY-MM-DD` heading to [CHANGELOG.md](CHANGELOG.md) and set the same
`version` in `manifest.json` and `package.json` (`test/version.test.js` fails when they differ).

## Roadmap

Candidate features and the reasoning behind them are in
[docs/feature-candidates.md](docs/feature-candidates.md) (Japanese).

- Userscript build for Tampermonkey
- Chrome Web Store listing

## Credits

- [yamadashy/slack-channels-grouping](https://github.com/yamadashy/slack-channels-grouping) – the original one-level grouping and its DOM selectors
- [PR #149](https://github.com/yamadashy/slack-channels-grouping/pull/149) – the multi-level grouping proposal
- [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App)
- [leoluk/slack-workspace-sidebar](https://github.com/leoluk/slack-workspace-sidebar) and [Nevkontakte, "Workspace switcher bar for Slack in browser"](https://m.nevkontakte.com/articles/76e1af3/workspace-switcher-bar-for-slack-in-browser) – the ChromeOS user-agent trick. As of 2026-09 it is necessary but no longer sufficient: it makes Slack list every workspace, but the column stays hidden behind a popover, so tabane also unhides it with CSS

## License

[MIT](LICENSE)
