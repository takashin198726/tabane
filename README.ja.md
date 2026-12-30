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

**Markdown でコピー** – ホバーツールバーに足したボタンを押すと、メッセージが Markdown と HTML の両方でクリップボードに入ります。
隣のボタンはメッセージへのリンクをコピーします。ほかのボタンはオプションページで 1 つずつ ON にできます（[機能](#機能)）。

<img src="docs/images/copy-markdown.gif" width="834" alt="メッセージにカーソルを載せ、ツールバーの Markdown ボタンを押すと緑に変わる">

上のクリックで拡張が書き出した Markdown（生成時の実際の出力。ボタンが緑になるのは、クリップボードへの書き込みが成功したとき）:

````markdown
昨日のデプロイ失敗の原因は `config.yml` の **typo** でした。詳細は [障害メモ](https://example.com/notes/42) にあります。

```
retry: 3
timeout: 30
```

- CI に lint を足す
- レビューを必須にする
````

**メンションの差し替え** – 入力欄の個人メンションをクリックすると、その人が入っているユーザーグループ（`@atlas-dev` など）と名簿（`リリース判定`）が出ます。
選ぶと、そのメンションがグループメンションに置き換わるか、名簿の全員の個人メンションに展開されます。

<img src="docs/images/mention-menu.png" width="834" alt="入力欄の @Haru をクリックして出たメニュー: ユーザーグループ 2 つ、名簿 1 つ、「この 3 人を名簿に保存」">

<details>
<summary>オプションページ</summary>

<img src="docs/images/options.png" width="640" alt="オプションページ: サイドバー、メッセージ、ノイズ除去、ワークスペースの各設定と、保存した名簿の一覧">

</details>

画像は Slack の実画面ではありません。架空のワークスペース・チャンネル・人・メッセージで作った代用ページ
（[`tools/readme-images/page.html`](tools/readme-images/page.html)）に、この拡張をそのまま読み込んで撮っています。
ツリー・ボタン・メニュー・オプションページは拡張が描いたもの、マウスカーソルは撮影用に描き足したもの、それ以外は代用ページのものです。
代用ページのバナーは、拡張の判定（バナーらしいクラス名と文言）に合うように作っています。実 Slack で確かめた範囲は下の機能表のとおりです。
代用ページでは再現できないので、ワークスペース切替バーと、メニューを選んだあとの差し替え・展開は載せていません。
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
| **ブラウザで開く** – デスクトップアプリを待たず「ブラウザで Slack を使う」リンクを踏む | `*.slack.com/archives/*`, `*.slack.com/ssb/redirect*` | [yumebayashi/Open-Slack-in-Browser-not-App](https://github.com/yumebayashi/Open-Slack-in-Browser-not-App) からの移植。**実 Slack で動作確認済み**（2026-09-08、シークレットウィンドウ） |
| **ワークスペース切替バー** – Slack 自身が持つワークスペース列（ログイン中のワークスペースごとに 1 アイコン）を常時表示。ChromeOS の UA で全ワークスペースを列に載せ、CSS で隠された列を表示 | `app.slack.com` | **実 Slack で動作確認済み**（2026-09-08、6 ワークスペース） |
| **Markdown でコピー** – ホバーツールバーのボタンで、メッセージを GitHub 風 Markdown（`text/plain`）と HTML（`text/html`）の両方でクリップボードへ。Markdown エディタには Markdown として、Slack に貼り戻すと書式付きで入る。Shift+クリックで引用元行（投稿者・時刻・チャンネル・パーマリンク）付き。転送メッセージは帰属付きの引用になり、スレッド枠ヘッダのボタンでスレッド全体を返信ごとの帰属行付きでコピーできる | `app.slack.com` | 単体・スレッド一括・転送メッセージのコピーとも**実 Slack で動作確認済み**（2026-09-08） |
| **メッセージのボタン** – オプションページで 1 つずつ ON / OFF できる。ホバーツールバー: **リンクをコピー**（メッセージの URL。初期状態で ON）、**Markdown リンクでコピー**（`[投稿者 · 時刻 · チャンネル](URL)`。Slack などに貼るとタイトル付きリンクになる）、**新しいタブで開く**。スレッド枠のヘッダ: **スレッドのリンクをコピー**（スレッドの最初のメッセージの URL。初期状態で ON）。コードブロック: **コードをコピー**。新しいタブで開くのは `slack.com` のメッセージのパーマリンクだけ | `app.slack.com` | 実ブラウザと代役ページで確認（2026-12-04）。実 Slack で確かめたのはチャンネル枠のリンク形式だけで、スレッドの返信・コードブロック・ボタンの見た目は**未確認** |
| **固定絵文字** – 初期状態は OFF。オプションページで設定する。ホバーツールバーの下に、決めた絵文字（Slack の名前、例 `:tada:`）を 1 段で最大 10 個並べ、押すとそのリアクションが付く。Slack 自身の絵文字ピッカーを操作するのでトークンは要らない。途中で失敗したらピッカーを閉じて何も付けず、ボタンが赤くなって理由が出る。すでに付けたリアクションを押すと、Slack の仕様どおり外れる | `app.slack.com` | 実ブラウザと代役ページ、および同じコードを差し込んだ実 Slack で確認（2026-12-22）。本人の Chrome（日本語 UI、読み込んだ拡張）で段が見えることを確認（2026-12-30、隙間を詰める前の版）。読み込んだ拡張での押下・スレッド欄・カスタム絵文字・キーボード操作は**未確認** |
| **ノイズ除去** – トライアル／アップグレード／ヒントのバナーをヒューリスティック（バナーらしいクラス名 + 文言）で隠す。後から Slack が足す訴求にも効く。レールのタブ・ショートカット番号・ツールバーのボタン・未読バナーは項目ごとに ON/OFF | `app.slack.com` | ヒューリスティックは**実 Slack で動作確認済み**（Slack のヒントバナーを非表示）。トライアル・通知バナーは fixture で検証 |
| **ブックマーク** – 初期 OFF、1 つずつ ON にする。ホバーツールバーのボタンでメッセージを 1 クリックで Slack の Saved に入れる（拡張が Slack 自身の「その他 → 保存」をメニューを隠したまま押す。保存済みならそのまま、To-do なら Saved に移す）。左レールのボタンで Saved の一覧を開く。失敗したら知らせて何も変えない（[ADR-0008](docs/decisions/0008-bookmarks-by-pressing-slacks-own-controls.md)） | `app.slack.com` | 実ブラウザと代役ページ、sandbox の実画面への注入（英語 UI、2026-12-22）で確認済み。**日本語 UI、レールに Home がある配置、実 Slack での失敗系、拡張として読み込んだ状態は未確認** |
| **リマインダー** – 初期 OFF。ホバーツールバーのボタンで、Slack の「その他 → リマインダーを追加する」の時刻の一覧（30 分後・1 時間後…・カスタム）を開いたままにする。時刻は本人が選ぶ。拡張は時刻を決めず、リマインダーも作らない（[ADR-0009](docs/decisions/0009-reminder-button-opens-slacks-submenu.md)） | `app.slack.com` | 実ブラウザと代役ページ、sandbox の実画面への注入（英語 UI、2026-12-30）で確認済み。本人の Chrome（日本語 UI、読み込んだ拡張）で、時刻の一覧が開いてマウスを動かしても閉じないことも確認済み（2026-12-30）。**キーボード操作、狭いスレッド欄の実物は未確認** |
| **グループメンションへの差し替え** – 入力欄の個人メンションをクリックすると、その人が所属するユーザーグループがメニューに出る。選ぶとそのメンションだけがグループメンションに置き換わる。所属の対応表は別スクリプトが Slack API から取り、拡張はトークンを持たない（[設定](#グループメンションへの差し替え)） | `app.slack.com`（ユーザーグループのある有料プラン） | Slack Developer Program のサンドボックスの実画面にスクリプトを注入して、メニュー・キーボード操作・差し替えを確認済み（2026-12-02）。**拡張として読み込んだ状態と、差し替えたメンションの通知到達は未確認** |
| **名簿メンション** – ゲストを含む集まりを「名簿」として持ち、名簿に入っている人のメンションをクリックすると全員の個人メンションに展開する。名簿は入力欄に並べたメンションから登録する。トークンも API も使わない（[使い方](#名簿メンション)） | `app.slack.com` | サンドボックスの実画面にスクリプトを注入して、登録・上書き・展開・キーボード操作を確認済み（2026-12-03）。拡張として読み込んだ状態では、Chrome for Testing 143 と代用ページで一覧・削除・メニュー・保存を確認済み（2026-12-03）。**拡張として読み込んだ状態での実 Slack 上の展開と、展開したメンションの通知到達は未確認** |

グルーピング・コピー・ノイズ除去・ワークスペース列・グループメンションへの差し替えはオプションページで ON/OFF できます（`chrome://extensions` →
tabane → **詳細** → **拡張機能のオプション**）。「ブラウザで開く」と ChromeOS 偽装は常時 ON です。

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
- ネストの深さ（1〜4）はオプションページで設定します。
- 折りたたみは、グループの他の行を隠し、その下の行を `transform` で上に詰めます（Slack はサイドバーの行を絶対配置しているため）。リストの高さは Slack のままなので、畳んだ分だけ下端に空きができます。Slack が描画している行だけが対象なので、数百チャンネルある長いサイドバーでは、画面外の行がスクロールで現れるまでずれが出ることがあります。
- 位置ベースの処理なので、関連チャンネルが隣り合っている必要があります。サイドバーを
  アルファベット順にしてください。

グルーピングのルールは DOM に触らない純粋関数 [`src/lib/grouping.js`](src/lib/grouping.js) にあり、
[`test/grouping.test.js`](test/grouping.test.js) でテストしています。

## グループメンションへの差し替え

誰がどのグループに入っているかは Slack の画面から読めないため、対応表を公式 API から取ります。
トークンは取得スクリプトだけが使い、拡張には入れません（理由は
[ADR-0001](docs/decisions/0001-usergroup-directory-outside-the-extension.md)）。

1. [api.slack.com/apps](https://api.slack.com/apps) でアプリを作り、Bot Token Scopes に `usergroups:read` だけを付けてワークスペースにインストールする。
   Enterprise 組織のワークスペースでは `channels:read` も付ける（プライベートチャンネルでも使うなら `groups:read` も付け、そのチャンネルにアプリを追加する）
2. リポジトリのルートで、Bot User OAuth Token を一度だけスクリプトに渡す。macOS がプロンプトで尋ね（貼り付けても表示されない）、
   ログインキーチェーンに保存する。トークンはファイルにも、コマンドの引数にも、シェルの履歴にも残らない

   ```text
   node tools/fetch-usergroups.mjs --save-token
   ```

3. 取得スクリプトを実行する。`data/usergroups.json` ができる（git の管理外）

   ```text
   node tools/fetch-usergroups.mjs
   ```

4. Slack のタブを開き、入力欄に入れた個人メンションをクリックする

- 対応表はグループの増減やメンバーの入れ替えに追従しません。変わったら 3 を実行し直します。メニューの下に取得日が出ます
- 複数のワークスペースで使うときは、ワークスペースごとに名前を付けてトークンを保存し、それぞれ 3 を実行します（`--save-token --account sales`、続けて `--account sales`）。先に取ったワークスペースの分は残ります。
- トークンは環境変数からも渡せます（キーチェーンより優先）。どのシークレット管理でも使え、Linux と Windows ではこちらを使います。
  1Password の例: `SLACK_USERGROUPS_TOKEN="$(op read 'op://<vault>/<item>/credential')" node tools/fetch-usergroups.mjs`
- 保存したトークンは、ログイン中に自分の権限で動くプログラムからプロンプトなしで読めます（`security` コマンドで保存した他の項目と同じ）。消すには
  `security delete-generic-password -s tabane-slack-usergroups -a default`
  （この選択の損得は [ADR-0005](docs/decisions/0005-fetch-token-from-the-keychain.md)）
- Enterprise 組織では、いま開いているチャンネルを持つワークスペースのグループだけが候補になります（他のワークスペースのグループは出ません）。
  取得後に作られたチャンネル、DM、「スレッド」「アクティビティ」の画面では候補が出ません。複数のワークスペースで共有しているチャンネルでは、候補にワークスペース名が付きます
- 取得スクリプトが `data/usergroups.json.lock` を挙げて止まるときは、エラー文に従います。「no longer running」ならそのファイルを消して再実行し、「still running」なら先の実行が終わってから再実行します
- 対応表が無い、またはその人がどのグループにも入っていないときは、グループの候補は出ません
- メニューを開く操作はマウスのクリックだけです。開いた直後は何も選ばれていません。上下キーで選んで Enter か Space で確定します。それ以外のキーを押すとメニューは閉じ、入力欄に戻ります（そのキーは入力されません）
- 差し替えたメンションの直後に別のメンションが空白なしで続いていると、Slack 自身のメンション候補が開きます（Escape で閉じる）
- 同じ人のメンションが空白なしで隣り合っているときは差し替えません（どれを指したか確定できないため）

## 名簿メンション

Slack のユーザーグループにはゲストを入れられず、ゲストはグループをメンションできません。
名簿は拡張が持つ「名前 + メンバー」の一覧で、選ぶと全員の個人メンションに展開されます。個人メンションはゲストも使えます
（判断の経緯は [ADR-0002](docs/decisions/0002-rosters-expand-to-individual-mentions.md)）。

1. 入力欄に、名簿にしたい人のメンションを 2 人以上並べる
2. どれかのメンションをクリックし、「この N 人を名簿に保存」を選んで名前を付ける（Enter か「保存」）。同じ名前で保存すると上書きする
3. 次からは、名簿に入っている誰か 1 人のメンションをクリックして名簿を選ぶ。そのメンションが全員の個人メンションに置き換わる

- 入力欄に既にいる人は重ねません
- 名簿はこのブラウザの `chrome.storage.local` に、ワークスペース（Enterprise では組織）ごとに保存されます。他の端末や他の人には共有されません。削除はオプションページで行います
- 名簿は登録した時点の写しです。表示名の変更や人の入れ替わりには追従しないので、変わったら同じ名前で保存し直します
- 1 つの名簿は 2〜100 人です。表示名に制御文字や不可視の文字を含む人は入りません（保存時に人数を表示します）
- チャンネルにいない人を展開しても、その人には届きません（Slack の個人メンションの仕様どおり）
- 設定の「入力欄のメンションをクリックして…」が OFF のときは、名簿も動きません

## 自社向けに変える

会社ごとに違うものは、上流に無いファイルに置けます。fork しても、上流の更新と重なりにくくなります
（判断の経緯は [ADR-0003](docs/decisions/0003-organization-differences-outside-upstream-files.md)）。

| 変えたいもの | 置き場所 | 上流のファイルへの変更 |
|---|---|---|
| 名簿をどこから作るか、どこへ配るか、会社固有の ID | `tabane.config.mjs`（見本は [`tabane.config.example.mjs`](tabane.config.example.mjs)） | なし |
| 拡張が名簿をどこから読むか | ソースを書いたファイルと、[`src/lib/roster-sources.js`](src/lib/roster-sources.js) の `ROSTER_SOURCES` | import と登録の 2 行 |

名簿を作って配る手順:

1. `tabane.config.example.mjs` を `tabane.config.mjs` に写す。git の管理外なので、fork で管理するなら `git add -f tabane.config.mjs` を使う
2. `source` を、自社の取得元（IdP、Slack など）から名簿を返す関数に書き換える。`sinks` には配り先の関数を並べる。
   関数は別のファイルに書いて import してもよい。トークンはファイルに書かず、関数の中で環境変数から読む
3. `node tools/build-rosters.mjs --check` を実行する。拡張が落とす名簿があれば、場所と名簿名を挙げて止まる。何も配らない
4. `node tools/build-rosters.mjs` を実行する。検査を通った名簿が、`sinks` の順に渡る

- 拡張が読むのは、いまは各自が入力欄から登録した名簿だけです。配った名簿を拡張が読む経路（`chrome.storage.managed` など）は、
  MDM での試験のあとで足します（[ADR-0002](docs/decisions/0002-rosters-expand-to-individual-mentions.md) の「未決」）
- 用意している出力先は `jsonFile`（検査済みの名簿を JSON で書く）だけです
- 名簿が 1 つも無い結果は配りません。取得の失敗で、配布済みの名簿を消さないためです
- 設定ファイルはコードとして実行されます。出どころの分からないファイルを `--config` に渡さないでください

## Slack DOM への依存

Slack 拡張の死因はいつも同じで、Slack がマークアップを変え、誰もセレクタを直さないことです。
追従を安くするため、各コンテンツスクリプトはセレクタを冒頭の `SELECTORS` ブロックに集約し、
ノイズ除去のルールは [`src/lib/noise.js`](src/lib/noise.js) の `NOISE_RULES`、ワークスペース列は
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
| copy `message` / `actionsGroup` | `[data-qa="message_container"]`, `[data-qa="message-actions"]` | メッセージとホバーツールバー。ここにコピーボタンを差し込む |
| copy `richText` | `.p-rich_text_block` と `data-stringify-*` 属性 | 描画済みの本文。属性が太字・斜体・コード・引用・リスト・絵文字・メンションを表す |
| copy `sender` / `timestamp` | `[data-qa="message_sender_name"]`, `a.c-timestamp`（`href`, `data-ts`） | Shift+クリック時の引用元行。`href` はメッセージのパーマリンク（`https://<workspace>.slack.com/archives/<C…>/p<数字>`。返信には `?thread_ts=<親>` が付く）で、リンク系のボタンがコピーしたり開いたりする |
| copy `codeBlock` | `.p-rich_text_block` の中の `pre` | コードブロック。「コードをコピー」のボタンを右上に重ねる（ボタンは `<body>` の直下にあり、メッセージの中には入れない） |
| copy `attachment` / `forwardedCard` | `.c-message_attachment`, `[data-qa="forwarded_message_card"]`（`[class^="byline"]`, `[class^="context"]`） | 転送メッセージ。投稿者・日付・場所付きの引用にする |
| copy `threadPane` / `threadHeader` | `[data-qa="threads_flexpane"]`, `.p-flexpane_header`, `[data-qa="secondary-header-more"]` | スレッド枠。「その他」の前にスレッドコピーとスレッドリンクのボタンを置く |
| noise rules | `[data-qa="tab_rail_*_button"]`, `.p-tab_rail__shortcut_hint`, `.p-message_pane__unread_banner` など | 固定の非表示ルール。`src/lib/noise.js` の `NOISE_RULES` |
| noise heuristic | `[class*="banner"]`, `[class*="upsell"]`, `[class*="trial"]` など + 文言 | トライアル／訴求／ヒントの判定対象 |
| mention `composerMention` | `.ql-editor ts-mention`（`data-id`, `data-label`） | 入力欄のメンション。`data-id` が `U…` / `W…` なら個人、`S…` ならユーザーグループ。`data-label` は `@表示名` で、名簿はこの 2 つを保存する |
| mention `container` | `.ql-container` の `__quill` プロパティ | Slack のエディタ（Quill）のインスタンス。MAIN world からしか読めない。メンションは `slackmention { id, label, mention, unverified }` という書式付きの文字列 |
| （URL） | `/client/<T… または E…>/<C…>` | 表示中のワークスペースとチャンネル。Enterprise 組織では組織 ID（`E…`）になるので、チャンネル ID でワークスペースを絞る |

前提: Slack はチャンネル名を `.p-channel_sidebar__name` にプレーンテキスト（`textContent`）で
書き込む。そのため行が再描画されると当拡張の span は置き換えられ、observer が検知できる。

## 開発

```text
npm test                      # node --test。依存パッケージなし
# 拡張を実ブラウザに読み込んで、オプションページ・メニュー・メッセージのボタンを確かめる（Slack には接続しない）
TABANE_TEST_BROWSER="<Chrome for Testing binary>" node --test test/extension-browser.test.js
python3 -m http.server 8765   # http://localhost:8765/test/fixture/ を開く
python3 tools/make-icons.py   # アイコン再生成（Pillow が必要）
node tools/fetch-usergroups.mjs   # ユーザーグループの対応表を取得（トークンはキーチェーンか SLACK_USERGROUPS_TOKEN から）
node tools/build-rosters.mjs --check   # 配る名簿を作って検査する（tabane.config.mjs が必要）
# README の画像を作り直す（ImageMagick が必要。Slack には接続しない）
node tools/readme-images/make.mjs --browser "<Chrome for Testing binary>"
```

`test/fixture/index.html` は模擬 Slack サイドバーで、Slack が実行時にやること（行の再利用・
チャンネル追加・ワークスペース切替・未読の太字）をボタンで再現できます。拡張を読み込まずに
DOM 層を確認する用途です。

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
