# tabane（束ね）

Slack のサイドバーのチャンネルを、名前の接頭辞で**多階層のツリーにまとめる** MV3 Chrome 拡張です。
あわせて、ブラウザで Slack を使うときの小さな不便をいくつか直します。

English version: [README.md](README.md)

```text
# general
# proj┬/
#     ├dev┬backend
#     │   └frontend
#     ├ops┬a
#         └b
# random
```

## 画面

| 拡張なし | tabane あり（初期設定） |
|---|---|
| ![拡張なし: チャンネルが平らに並び、トライアル・ヒント・アップグレードのバナーが出ている](docs/images/overview-before.png) | ![tabane あり: チャンネルが接頭辞のツリーになり、バナーが消えている](docs/images/overview-after.png) |

チャンネルが接頭辞のツリーにまとまり、トライアル・アップグレード・ヒントのバナーが消えます。

**折りたたみ** – グループの `┬` をクリックすると 1 行になります。隠れた行に未読があれば太字になり、メンション数のバッジが残ります。

<img src="docs/images/folding.gif" width="270" alt="proj グループの罫線をクリックして折りたたみ、もう一度クリックして開く">

**メッセージのボタン** – ホバーツールバーに「リンクをコピー」、スレッド枠のヘッダに「スレッドのリンクをコピー」が付きます。ほかの機能はオプションページで 1 つずつ ON にできます（[機能](#機能)）。

<details>
<summary>オプションページ</summary>

<img src="docs/images/options.png" width="640" alt="オプションページ: サイドバー、投稿のボタン、表示と移動の 3 つに分かれ、機能ごとに名前と説明とスイッチが並ぶ">

</details>

画像は Slack の実画面ではありません。架空のワークスペース・チャンネル・人・メッセージで作った代用ページ
（[`tools/readme-images/page.html`](tools/readme-images/page.html)）に、この拡張をそのまま読み込んで撮っています。
ツリー・ボタン・オプションページは拡張が描いたもの、マウスカーソルは撮影用に描き足したもの、それ以外は代用ページのものです。
代用ページのバナーは、拡張の判定（バナーらしいクラス名と文言）に合うように作っています。実 Slack で確かめた範囲は下の機能表のとおりです。
代用ページでは再現できないので、ワークスペース切替バーは載せていません。
`node tools/readme-images/make.mjs` で作り直せます。

## なぜ作ったか

[yamadashy/slack-channels-grouping](https://github.com/yamadashy/slack-channels-grouping) は
1 階層の接頭辞グルーピングをしてくれますが、更新が止まっています。多階層（ネスト）対応は
[PR #149](https://github.com/yamadashy/slack-channels-grouping/pull/149) で提案されたまま
Draft で止まっています。本リポジトリはネストを中心機能に据えたゼロからの書き直しです。
ビルド不要・実行時依存なしにして、Slack 側の DOM 変更への追従コストを下げています。

## 機能

| 機能 | 動作する URL | 状態 |
|---|---|---|
| **サイドバーのグルーピング** – `-` / `_` 区切りの接頭辞で最大 3 階層のツリー表示。グループの `┬` をクリックすると折りたたみ、先頭行が `proj ▸ 5` になる（隠した行に未読があれば太字 + メンション数バッジ）。折りたたみ状態はワークスペースごとに記憶 | `app.slack.com` | グルーピング・折りたたみとも**実 Slack で動作確認済み**（2026-09-08） |
| **ブラウザで開く** – デスクトップアプリを待たず「ブラウザで Slack を使う」リンクを踏む | `*.slack.com/archives/*`, `*.slack.com/ssb/redirect*` | [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App) からの移植。**実 Slack で動作確認済み**（2026-09-08、シークレットウィンドウ）。OFF の切り替えは代役ページと、本人の Chrome の実 Slack で確認（2026-12-30） |
| **ワークスペース切替バー** – Slack 自身が持つワークスペース列（ログイン中のワークスペースごとに 1 アイコン）を常時表示。ChromeOS の UA で全ワークスペースを列に載せ、CSS で隠された列を表示。OFF にすると UA の偽装も止まる（次の読み込みから。[ADR-0010](docs/decisions/0010-fewer-features-each-with-a-switch.md)） | `app.slack.com` | 列の表示は**実 Slack で動作確認済み**（2026-09-08、6 ワークスペース）。列の OFF は本人の Chrome の実 Slack でも確認（2026-12-30）。OFF で UA の偽装が止まることは代役ページで確認し、実 Slack では**未確認** |
| **メッセージのボタン** – 1 つずつ ON / OFF する。ホバーツールバー: **リンクをコピー**（メッセージの URL。初期状態で ON）、**新しいタブで開く**。スレッド枠のヘッダ: **スレッドのリンクをコピー**（スレッドの最初のメッセージの URL。初期状態で ON）。新しいタブで開くのは `slack.com` のメッセージのパーマリンクだけ | `app.slack.com` | 実ブラウザと代役ページで確認。本人の Chrome の実 Slack で、リンクのコピーとスレッドのリンクのコピーを確認（2026-12-30、`clipboardWrite` 権限なし）。スレッドの返信からコピーしたリンクの形式と、ボタンの見た目は**未確認** |
| **固定絵文字** – 初期状態は OFF。オプションページで設定する。ホバーツールバーの下に、決めた絵文字（Slack の名前、例 `:tada:`）を 1 段で最大 10 個並べ、押すとそのリアクションが付く。Slack 自身の絵文字ピッカーを操作するのでトークンは要らない。途中で失敗したらピッカーを閉じて何も付けず、ボタンが赤くなって理由が出る。すでに付けたリアクションを押すと、Slack の仕様どおり外れる | `app.slack.com` | 実ブラウザと代役ページ、および同じコードを差し込んだ実 Slack で確認（2026-12-22）。本人の Chrome（日本語 UI、読み込んだ拡張）で段が見えることを確認（2026-12-30、隙間を詰める前の版）。読み込んだ拡張での押下・スレッド欄・カスタム絵文字・キーボード操作は**未確認** |
| **バナーを隠す** – トライアル／アップグレード／ヒントのバナーをヒューリスティック（バナーらしいクラス名 + 文言）で隠す。後から Slack が足す訴求にも効く | `app.slack.com` | **実 Slack で動作確認済み**（Slack のヒントバナーを非表示）。トライアル・通知バナーは fixture で検証 |
| **ブックマーク** – 初期 OFF、1 つずつ ON にする。ホバーツールバーのボタンでメッセージを 1 クリックで Slack の Saved に入れる（拡張が Slack 自身の「その他 → 保存」をメニューを隠したまま押す。保存済みならそのまま、To-do なら Saved に移す）。左レールのボタンで Saved の一覧を開く。失敗したら知らせて何も変えない（[ADR-0008](docs/decisions/0008-bookmarks-by-pressing-slacks-own-controls.md)） | `app.slack.com` | 実ブラウザと代役ページ、sandbox の実画面への注入（英語 UI、2026-12-22）で確認済み。**日本語 UI、レールに Home がある配置、実 Slack での失敗系、拡張として読み込んだ状態は未確認** |
| **リマインダー** – 初期 OFF。ホバーツールバーのボタンで、Slack の「その他 → リマインダーを追加する」の時刻の一覧（30 分後・1 時間後…・カスタム）を開いたままにする。時刻は本人が選ぶ。拡張は時刻を決めず、リマインダーも作らない（[ADR-0009](docs/decisions/0009-reminder-button-opens-slacks-submenu.md)） | `app.slack.com` | 実ブラウザと代役ページ、sandbox の実画面への注入（英語 UI、2026-12-30）で確認済み。本人の Chrome（日本語 UI、読み込んだ拡張）で、時刻の一覧が開いてマウスを動かしても閉じないことも確認済み（2026-12-30）。**キーボード操作、狭いスレッド欄の実物は未確認** |

表の機能はすべて、オプションページ（`chrome://extensions` → tabane → **詳細** → **拡張機能のオプション**）で
1 つずつ ON / OFF できます。グルーピングと折りたたみ、ブックマークの追加とレールのボタンも別々です。
画面では「サイドバー」「投稿のボタン」「表示と移動」の 3 つに分かれ、固定絵文字は「いつもの絵文字」という名前です。

## インストール

1. `chrome://extensions` を開く
2. 右上の **デベロッパーモード** を ON
3. **パッケージ化されていない拡張機能を読み込む** → このディレクトリを選択

Chrome 111 以降が必要です（`"world": "MAIN"` のコンテンツスクリプトを使うため）。

### どこで使うか

審査を受けていない、Slack の DOM を書き換える拡張です。会社のワークスペースに入れると
情シス・監査上の懸念になり得ます。作者は**個人ワークスペースでのみ**使っています。
組織で使うかどうかは各自で判断してください。

## グルーピングの仕組み

- チャンネル名を `-` と `_` で分割します。サイドバー上で前**または**後ろの項目が先頭 *d* 個の
  セグメントを共有していれば、深さ *d* でグルーピングされます。
- 各行は、グルーピングされた階層ごとに `ラベル + 罫線` を並べ、最後に残りの名前を表示します。
  ラベルはグループの先頭行だけ見せ、以降の行は同じ幅のまま不可視にして罫線を揃えます。
- 名前全体が接頭辞と一致するチャンネル（`proj-dev` の隣の `proj`）はグループのルートになり、
  `proj┬/` と表示します。
- DM・グループ DM・セクション見出し・ボタンはグルーピングせず、グループの区切りにもなります。
- ネストの深さ（1〜4）はオプションページの「階層の深さ」で設定します。
- 折りたたみは、グループの他の行を隠し、その下の行を `transform` で上に詰めます（Slack はサイドバーの行を絶対配置しているため）。リストの高さは Slack のままなので、畳んだ分だけ下端に空きができます。Slack が描画している行だけが対象なので、数百チャンネルある長いサイドバーでは、画面外の行がスクロールで現れるまでずれが出ることがあります。
- 位置ベースの処理なので、関連チャンネルが隣り合っている必要があります。サイドバーを
  アルファベット順にしてください。

グルーピングのルールは DOM に触らない純粋関数 [`src/lib/grouping.js`](src/lib/grouping.js) にあり、
[`test/grouping.test.js`](test/grouping.test.js) でテストしています。

## Slack DOM への依存

Slack 拡張の死因はいつも同じで、Slack がマークアップを変え、誰もセレクタを直さないことです。
追従を安くするため、各コンテンツスクリプトはセレクタを冒頭の `SELECTORS` ブロックに集約し、
バナーの判定は [`src/lib/noise.js`](src/lib/noise.js)、ワークスペース列は
[`src/workspace-switcher.css`](src/workspace-switcher.css) の 2 ルールにまとめています。

| キー | セレクタ / 属性 | 用途 |
|---|---|---|
| `list` | `.p-channel_sidebar__static_list` | 監視対象のコンテナ。ワークスペース切替で作り直される |
| `items` | `[role="listitem"], [role="treeitem"]` | サイドバーの 1 行 |
| `channel` + `channelTypeAttr` | `.p-channel_sidebar__channel[data-qa-channel-sidebar-channel-type]` | `channel` / `private` / `im` / `mpim` |
| `name` | `.p-channel_sidebar__name` | チャンネル名のテキストを持つ要素 |
| `nameKeyAttr` | name 要素の `data-qa` | 仮想リストの行が別チャンネルに再利用されると Slack が書き換える。再描画のトリガに使用 |
| `unreadClass` / `badge` | `.p-channel_sidebar__channel--unread`, `.p-channel_sidebar__badge` | 未読とメンション数。折りたたんだ行に集約して表示 |
| （CSS） | `.p-workspace_switcher_prototype` | ワークスペース列のコンテナ。ブラウザでは `display: none` で、ポップオーバーとして開くまで隠れている |
| （CSS） | `.p-client_workspace_wrapper` | クライアント本体。列の横に並ぶよう 60px 右にずらす |
| button `message` / `actionsGroup` | `[data-qa="message_container"]`, `[data-qa="message-actions"]` | メッセージとホバーツールバー。ここにボタンを差し込む |
| button `timestamp` | `a.c-timestamp`（`href`） | メッセージのパーマリンク（`https://<workspace>.slack.com/archives/<C…>/p<数字>`。返信には `?thread_ts=<親>` が付く）。リンク系のボタンがコピーしたり開いたりする |
| button `threadPane` / `threadHeader` | `[data-qa="threads_flexpane"]`, `.p-flexpane_header`, `[data-qa="secondary-header-more"]` | スレッド枠。「その他」の前にスレッドのリンクのボタンを置く |
| banner | `[class*="banner"]`, `[class*="upsell"]`, `[class*="trial"]` など + 文言 | トライアル／訴求／ヒントの判定対象 |
| （URL） | `/client/<T… または E…>` | 折りたたみ状態をワークスペースごとに記憶 |

前提: Slack はチャンネル名を `.p-channel_sidebar__name` にプレーンテキスト（`textContent`）で
書き込む。そのため行が再描画されると当拡張の span は置き換えられ、observer が検知できる。

## 開発

```text
npm test                      # node --test。依存パッケージなし
# 拡張を実ブラウザに読み込んで、オプションページとメッセージのボタンを確かめる（Slack には接続しない）
TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
python3 -m http.server 8765   # http://localhost:8765/test/fixture/ を開く
python3 tools/make-icons.py   # アイコン再生成（Pillow が必要）
# README の画像を作り直す（ImageMagick が必要。Slack には接続しない）
node tools/readme-images/make.mjs --browser "<Chrome for Testing binary>"
```

`test/fixture/index.html` は模擬 Slack サイドバーで、Slack が実行時にやること（行の再利用・
チャンネル追加・ワークスペース切替・未読の太字）をボタンで再現できます。拡張を読み込まずに
DOM 層を確認する用途です。

版を上げるときは、[CHANGELOG.md](CHANGELOG.md) に `## [x.y.z] - YYYY-MM-DD` の見出しを足し、
`manifest.json` と `package.json` の `version` を同じ値にします（ずれると `test/version.test.js` が落ちます）。

## ロードマップ

機能候補と選定理由は [docs/feature-candidates.md](docs/feature-candidates.md) にまとめています。

- Tampermonkey 向け userscript ビルド
- Chrome Web Store への公開

## クレジット

- [yamadashy/slack-channels-grouping](https://github.com/yamadashy/slack-channels-grouping) – 1 階層グルーピングの元祖と DOM セレクタ
- [PR #149](https://github.com/yamadashy/slack-channels-grouping/pull/149) – 多階層グルーピングの提案
- [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App)
- [leoluk/slack-workspace-sidebar](https://github.com/leoluk/slack-workspace-sidebar)、[Nevkontakte「Workspace switcher bar for Slack in browser」](https://m.nevkontakte.com/articles/76e1af3/workspace-switcher-bar-for-slack-in-browser) – ChromeOS への UA 偽装。2026-09 時点では必要だが十分ではない（全ワークスペースを列に載せる効果はあるが、列自体はポップオーバーに隠されたままなので、tabane は CSS でも表示している）

## ライセンス

[MIT](LICENSE)
