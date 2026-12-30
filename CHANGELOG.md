# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). While the version is 0.x, breaking changes bump the minor number.

Versions 0.2.0 to 0.4.0 were marked out afterwards: the manifest still said 0.1.0 at the time.
No version has a git tag, so the links below compare commits. Dates are the day a version reached `main`.

## [0.5.0] - 2026-12-30

### Added

- Every one of the twelve features has its own switch in the options page, including a new one for
  "open links in the browser".

### Changed

- **Breaking:** the two banner-hiding switches are now one. If either of them was off, hiding stays off.
- The options page was rebuilt: three groups, one row per feature with a short description and a switch,
  longer notes under 「詳しく」, dependent settings dimmed while their parent is off, a dark theme,
  and a message on the row when a change cannot be saved.
- Switching the workspace column off now also stops the ChromeOS user agent disguise, from the next load of Slack.

### Removed

- **Breaking:** swapping a mention for a user group or a roster, together with the tools that built and
  distributed the directory and the service worker.
- **Breaking:** copying messages and whole threads as Markdown (including Shift+click quoting), the
  Markdown link button and the code copy button. Copy link and copy thread link stay.
- **Breaking:** the nine switches that hid individual parts of Slack's interface.
- The `clipboardWrite` permission.

Settings of removed features are no longer read. See
[ADR-0010](docs/decisions/0010-fewer-features-each-with-a-switch.md) for what you may want to clean up by hand.

## [0.4.0] - 2026-12-30

### Added

- A row of up to ten fixed emoji under the message hover toolbar; one press adds the reaction (off by default).
  The options page says so when a list is typed in while the feature is off.
- A hover-toolbar button that bookmarks a message in one click, and a left-rail button that opens the Saved
  list (both off by default).
- A hover-toolbar button that opens Slack's "Add a reminder" list of times (off by default).
- A switch that hides the "Add to-do" button in the hover toolbar (off by default).

### Fixed

- The lines of the sidebar tree line up in any font, including the Japanese UI and bold or muted rows.

## [0.3.0] - 2026-12-30

### Added

- Message buttons, each switched on or off on its own: copy link and copy thread link (on by default),
  copy as a Markdown link, open in a new tab and copy code (off by default).
- The script that fetches the user group directory can keep its token in the macOS keychain
  (`--save-token`, `--account`). The environment variable still wins.

## [0.2.0] - 2026-12-04

### Added

- Clicking a person's mention in the composer offers to swap it for one of their user groups, or to expand it
  into a roster of individual mentions, which also works for guests. The extension holds no Slack token: a
  script outside it writes the directory.
- Rosters can be saved from the mentions typed into the composer, or built for an organization from a
  config file kept out of the repository.

## [0.1.0] - 2026-09-08

### Added

- Sidebar channels grouped into a tree by their name prefixes, up to three levels, with groups that fold and
  carry the unread and mention state of the rows they hide.
- The workspace switcher column kept visible, with an option to turn it off.
- "Open this link in your browser" followed automatically instead of waiting for the desktop app.
- Copying a message, a forwarded message or a whole thread as Markdown.
- Hiding upsell banners and other parts of the interface.
- An options page.

[0.5.0]: https://github.com/takashin198726/tabane/compare/d615cc4...300c03e
[0.4.0]: https://github.com/takashin198726/tabane/compare/13c56ab...d615cc4
[0.3.0]: https://github.com/takashin198726/tabane/compare/218d9cd...13c56ab
[0.2.0]: https://github.com/takashin198726/tabane/compare/0345c07...218d9cd
[0.1.0]: https://github.com/takashin198726/tabane/commits/0345c07
