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

**Copy as Markdown** – the button added to the hover toolbar puts the message on the clipboard as
both Markdown and HTML. The button next to it copies the link to the message; more buttons can be
switched on one by one in the options page (see [Features](#features)).

<img src="docs/images/copy-markdown.gif" width="834" alt="Hovering a message and pressing the Markdown button in the toolbar, which turns green">

The Markdown the extension produced on that click (the actual output when the images were made; the button turns green when the write to the clipboard succeeded):

````markdown
昨日のデプロイ失敗の原因は `config.yml` の **typo** でした。詳細は [障害メモ](https://example.com/notes/42) にあります。

```
retry: 3
timeout: 30
```

- CI に lint を足す
- レビューを必須にする
````

**Swapping a mention** – click a person's mention in the composer to see the user groups
(`@atlas-dev`) and the rosters (`リリース判定`) that person is in. Choosing one replaces the mention
with the group mention, or expands it into a mention of every person on the roster.

<img src="docs/images/mention-menu.png" width="834" alt="The menu after clicking @Haru in the composer: two user groups, one roster, and an action to save the three mentioned people as a roster">

<details>
<summary>Options page</summary>

<img src="docs/images/options.png" width="640" alt="The options page: sidebar, messages, noise removal and workspace settings, and the saved rosters">

</details>

These are not screenshots of Slack. They are taken from a stand-in page
([`tools/readme-images/page.html`](tools/readme-images/page.html)) with a made-up workspace, channels,
people and messages, with this extension loaded as it is. The tree, the buttons, the menu and the
options page are drawn by the extension, the mouse cursor is drawn in for the recording, and everything
else belongs to the stand-in page. The banners of the stand-in page are made to match the extension's
heuristic (a banner-like class name plus wording); what was checked on live Slack is in the table below. The workspace
switcher column and what happens after choosing a menu item cannot be reproduced on the stand-in
page, so they are not shown. `node tools/readme-images/make.mjs` makes the images again.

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
| **Open in browser** – follows the "use Slack in your browser" link instead of waiting for the desktop app | `*.slack.com/archives/*`, `*.slack.com/ssb/redirect*` | Ported from [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App); **verified on live Slack** (2026-09-08, incognito profile) |
| **Workspace switcher** – keeps Slack's own workspace column (one icon per signed-in workspace) always visible: a ChromeOS user agent makes Slack list every workspace, and CSS un-hides the column | `app.slack.com` | **Verified on live Slack** (2026-09-08, 6 workspaces) |
| **Copy as Markdown** – a button in the message hover toolbar copies the message as GitHub-flavoured Markdown (`text/plain`) and as HTML (`text/html`) at the same time, so it pastes into Markdown editors as Markdown and back into Slack with its formatting. Shift+click adds a quoted source line (sender, time, channel, permalink). Forwarded messages copy as an attributed quote, and a button in the thread pane header copies the whole thread with one attribution line per reply | `app.slack.com` | Message, thread and forwarded-message copy **verified on live Slack** (2026-09-08) |
| **Message buttons** – each switched on or off on its own in the options page. In the hover toolbar: **copy link** (the message URL, on by default), **copy as Markdown link** (`[sender · time · channel](URL)`; pastes as a titled link into Slack and other rich editors) and **open in a new tab**. In the thread pane header: **copy thread link** (the URL of the thread's first message, on by default). On a code block: **copy code**. The new tab opens only for a message permalink on `slack.com` | `app.slack.com` | Checked in a real browser against a stand-in page (2026-12-04). On live Slack only the link format in the channel pane was read; replies in a thread, code blocks and the look of the buttons are **not yet verified** there |
| **Fixed emoji** – off by default; set in the options page. Up to ten emoji (by Slack name, e.g. `:tada:`) in one row under the hover toolbar; pressing one adds that reaction by driving Slack's own emoji picker, so no token is needed. If a step fails the picker is closed, nothing is added and the button turns red with the reason. Pressing a reaction you already added removes it, as Slack does | `app.slack.com` | Checked in a real browser against a stand-in page and, by injecting the same code, on live Slack (2026-12-22). **Not yet verified:** as a loaded extension, in the thread pane, custom emoji, keyboard use |
| **Noise removal** – hides trial / upgrade / hint banners by heuristic (banner-like class name + wording, so promotions Slack adds later are caught too), plus per-item toggles for rail tabs, shortcut hints, toolbar buttons and the unread banner | `app.slack.com` | Heuristic **verified on live Slack** (hides Slack's hint banner); trial and notification banners verified against the fixture |
| **Bookmarks** – off by default, each switched on its own. A hover-toolbar button adds the message to Slack's Saved in one click (the extension presses Slack's own "More actions → Add to saved" with the menu hidden; an already-saved message is left as it is, a to-do moves to Saved), and a left-rail button opens the Saved list. Failures show a notice and change nothing ([ADR-0008](docs/decisions/0008-bookmarks-by-pressing-slacks-own-controls.md)) | `app.slack.com` | Checked in a real browser against a stand-in page, and by injecting the scripts into a live sandbox (English UI, 2026-12-22). **Not yet verified: the Japanese UI, a rail with a Home tab, failures on live Slack, and as a loaded extension** |
| **Swap a mention for a group mention** – click a user mention in the composer to get a menu of the user groups that person belongs to; picking one replaces just that mention with the group mention. Who is in which group comes from a separate script that calls the Slack API; the extension holds no token ([setup](#swapping-a-mention-for-a-group-mention)) | `app.slack.com` (paid plans, which have user groups) | Menu, keyboard handling and the swap verified by injecting the scripts into a live Slack Developer Program sandbox (2026-12-02). **Not yet verified as a loaded extension, nor that the swapped mention notifies the group** |
| **Roster mentions** – keep a gathering that includes guests as a "roster"; clicking the mention of anyone on it expands that mention into individual mentions of everyone. Rosters are saved from the mentions typed into the composer. No token, no API ([usage](#roster-mentions)) | `app.slack.com` | Saving, overwriting, expanding and keyboard handling verified by injecting the scripts into a live sandbox (2026-12-03). As a loaded extension, listing, deleting, the menu and saving verified in Chrome for Testing 143 on a stand-in page (2026-12-03). **Not yet verified: expanding on live Slack as a loaded extension, and that the expanded mentions notify** |

Grouping, copy, noise removal, the workspace column and the group-mention swap are switched in the options page
(`chrome://extensions` → tabane → **Details** → **Extension options**). Open-in-browser and the
ChromeOS user agent are always on.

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

## Swapping a mention for a group mention

Slack's page does not reliably show who is in which user group, so that directory comes from the
official API. Only the fetch script uses the token; the extension never sees it (see
[ADR-0001](docs/decisions/0001-usergroup-directory-outside-the-extension.md), in Japanese).

1. Create an app at [api.slack.com/apps](https://api.slack.com/apps), give it the single Bot Token Scope `usergroups:read`, and install it to the workspace.
   For a workspace in an Enterprise org, add `channels:read` as well (and, to use it in private channels, `groups:read`, then add the app to those channels)
2. Hand the Bot User OAuth Token to the script once, from the repository root. macOS asks for it at a prompt (nothing is shown as you paste)
   and keeps it in your login keychain; it is never in a file, an argument or your shell history

   ```text
   node tools/fetch-usergroups.mjs --save-token
   ```

3. Run the fetch script. It writes `data/usergroups.json` (git-ignored)

   ```text
   node tools/fetch-usergroups.mjs
   ```

4. Open the Slack tab and click a user mention you have typed into the composer

- The directory does not follow changes to groups or their members; run step 3 again when they change. The menu shows when the directory was fetched
- For several workspaces, save one token per workspace under a name of your choice and run step 3 once for each: `--save-token --account sales`, then `--account sales`. Workspaces fetched earlier stay in the file.
- The token can also come from the environment, which wins over the keychain: any secret manager works, and this is the way on Linux and Windows.
  With 1Password: `SLACK_USERGROUPS_TOKEN="$(op read 'op://<vault>/<item>/credential')" node tools/fetch-usergroups.mjs`
- A saved token can be read without a prompt by programs running as you while you are logged in, like the other items `security` stores. To remove it:
  `security delete-generic-password -s tabane-slack-usergroups -a default`
  (see [ADR-0005](docs/decisions/0005-fetch-token-from-the-keychain.md), in Japanese, for the trade-off)
- In an Enterprise org, only the groups of the workspace that owns the channel on screen are offered (groups of other workspaces are not).
  Channels created after the fetch, DMs, and the Threads and Activity views offer nothing. In a channel shared by several workspaces, each group is labelled with its workspace
- If the fetch script stops naming `data/usergroups.json.lock`, follow its message: for "no longer running", delete that file and run again; for "still running", run again once the earlier run has finished
- Without a directory, or for a person in no group, no groups are offered
- Only a mouse click opens the menu. Nothing is selected when it opens: the up and down arrow keys select a group, and Enter or Space picks it. Any other key closes the menu and returns to the composer (that key is not typed)
- If another mention follows the swapped one with no space in between, Slack's own mention autocomplete opens (Escape closes it)
- Mentions of the same person placed next to each other with no space are not swapped (which one was meant cannot be told apart)

## Roster mentions

Slack user groups cannot contain guests, and guests cannot mention a group. A roster is a name plus a list of
people kept by the extension; picking it expands into an individual mention of each person, which guests can use too
(reasoning in [ADR-0002](docs/decisions/0002-rosters-expand-to-individual-mentions.md), in Japanese).

1. Type mentions of two or more people into the composer
2. Click any of them, choose "この N 人を名簿に保存" (save these N people as a roster) and name it (Enter or "保存"). Saving under an existing name overwrites it
3. From then on, click the mention of anyone on the roster and pick the roster: that mention is replaced by individual mentions of everyone

- People already mentioned in the composer are not repeated
- Rosters live in this browser's `chrome.storage.local`, per workspace (per org in Enterprise). They are not shared with other devices or people. Delete them in the options page
- A roster is a copy taken when it was saved. It does not follow display-name changes or people coming and going; save again under the same name
- A roster holds 2 to 100 people. People whose display name contains control or invisible characters are left out (the count is shown on saving)
- Expanding someone who is not in the channel does not reach them (as with any individual mention in Slack)
- With the "swap a mention" setting off, rosters are off too

## Adapting it to your organization

What differs from one organization to the next can live in files upstream does not have, so a fork rarely
collides with upstream changes (reasoning in
[ADR-0003](docs/decisions/0003-organization-differences-outside-upstream-files.md), in Japanese).

| What you want to change | Where it goes | Change to upstream files |
|---|---|---|
| Where rosters are built from, where they are delivered, your organization's ids | `tabane.config.mjs` (start from [`tabane.config.example.mjs`](tabane.config.example.mjs)) | none |
| Where the extension reads rosters from | a file with your source, plus `ROSTER_SOURCES` in [`src/lib/roster-sources.js`](src/lib/roster-sources.js) | two lines: the import and the entry |

Building and delivering rosters:

1. Copy `tabane.config.example.mjs` to `tabane.config.mjs`. It is git-ignored; to track it in a fork, use `git add -f tabane.config.mjs`
2. Make `source` a function that returns the rosters from your own directory (an identity provider, Slack, …), and list the functions
   that deliver them in `sinks`. They may be imported from files of your own. Keep tokens out of the file: read them from the environment inside the function
3. Run `node tools/build-rosters.mjs --check`. If the extension would drop any roster, it stops and names the place and the roster. Nothing is delivered
4. Run `node tools/build-rosters.mjs`. The checked rosters are handed to each sink in order

- For now the extension reads only the rosters each person saved from the composer. The path by which it reads delivered rosters
  (`chrome.storage.managed`, for example) is added after a trial with an MDM (the open question in
  [ADR-0002](docs/decisions/0002-rosters-expand-to-individual-mentions.md))
- The only sink provided is `jsonFile`, which writes the checked rosters as JSON
- A result without a single roster is not delivered, so that a failed lookup cannot erase the rosters handed out before
- The config is run as code. Do not pass a file you do not trust to `--config`

## Slack DOM dependencies

Every Slack extension dies the same way: Slack changes its markup and nobody updates the
selectors. To keep that cheap, each content script keeps its selectors in one `SELECTORS`
block at the top of the file, the noise rules live in `NOISE_RULES` in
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
| copy `message` / `actionsGroup` | `[data-qa="message_container"]`, `[data-qa="message-actions"]` | A message and its hover toolbar, where the copy button is inserted |
| copy `richText` | `.p-rich_text_block` with `data-stringify-*` attributes | Rendered message body; the attributes name bold/italic/code/pre/quote/list/emoji/mention |
| copy `sender` / `timestamp` | `[data-qa="message_sender_name"]`, `a.c-timestamp` (`href`, `data-ts`) | Source line for Shift+click. `href` is the message permalink (`https://<workspace>.slack.com/archives/<C…>/p<digits>`, with `?thread_ts=<root>` on a reply): what the link buttons copy and open |
| copy `codeBlock` | `pre` inside `.p-rich_text_block` | A code block; the copy-code button is laid over its top-right corner (it lives in `<body>`, not in the message) |
| copy `attachment` / `forwardedCard` | `.c-message_attachment`, `[data-qa="forwarded_message_card"]` (`[class^="byline"]`, `[class^="context"]`) | Forwarded messages: quoted with author, date and context |
| copy `threadPane` / `threadHeader` | `[data-qa="threads_flexpane"]`, `.p-flexpane_header`, `[data-qa="secondary-header-more"]` | Thread pane; the copy-thread and thread-link buttons go before "more" |
| noise rules | `[data-qa="tab_rail_*_button"]`, `.p-tab_rail__shortcut_hint`, `.p-message_pane__unread_banner`, … | Fixed hide rules, see `NOISE_RULES` in `src/lib/noise.js` |
| noise heuristic | `[class*="banner"]`, `[class*="upsell"]`, `[class*="trial"]`, … + wording | Candidates for the trial / upsell / hint detection |
| mention `composerMention` | `.ql-editor ts-mention` (`data-id`, `data-label`) | A mention in the composer. `data-id` is `U…` / `W…` for a person, `S…` for a user group. `data-label` is `@Display Name`; a roster stores the two |
| mention `container` | the `__quill` property of `.ql-container` | Slack's editor (Quill) instance, reachable from the MAIN world only. A mention is text carrying the format `slackmention { id, label, mention, unverified }` |
| (URL) | `/client/<T… or E…>/<C…>` | The workspace and channel on screen; in an Enterprise org this is the org id (`E…`), so the channel id narrows it down to a workspace |

Assumption: Slack writes the channel name into `.p-channel_sidebar__name` as plain text
(`textContent`), so when it re-renders a row our spans are replaced and the observer sees it.

## Development

```text
npm test                      # node --test, no dependencies
# load the extension into a real browser and check the options page, the menu and the message buttons (never contacts Slack)
TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
python3 -m http.server 8765   # then open http://localhost:8765/test/fixture/
python3 tools/make-icons.py   # regenerate icons (needs Pillow)
node tools/fetch-usergroups.mjs   # fetch the user group directory (token from the keychain or SLACK_USERGROUPS_TOKEN)
node tools/build-rosters.mjs --check   # build and check the rosters to hand out (needs tabane.config.mjs)
# make the README images again (needs ImageMagick; never contacts Slack)
node tools/readme-images/make.mjs --browser "<Chrome for Testing binary>"
```

`test/fixture/index.html` is a fake Slack sidebar with buttons that simulate what Slack does
at runtime (row reuse, appending a channel, workspace switch, unread bold), for checking the DOM
layer without loading the extension.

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
