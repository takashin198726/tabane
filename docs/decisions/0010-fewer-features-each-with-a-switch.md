# ADR-0010: 使わない機能は消し、残す機能には必ず切り替えを付ける

- 日付: 2026-12-30
- 状態: 採用（2026-12-30 に本人が普段使いの Chrome と実 Slack で確認: 12 スイッチの設定画面の表示、設定の引き継ぎ、切り替えの反映、リンクのコピー、スレッドのリンクのコピー、ワークスペース列の OFF、「リンクをブラウザで開く」の OFF。未確認: 画面読み上げソフト、ハイコントラスト表示、狭いスレッド欄での絵文字の段、カスタム絵文字）

## 背景

tabane の方向性は「Slack の画面を読んで表示を少し変える薄いラッパー」で、拡張はトークンを持たない。
18 機能を棚卸しし、使わないものは排除して、残すものはすべて ON / OFF できるようにすると本人が決めた（2026-12-30）。

## 消したもの

| 機能 | 一緒に消したもの |
|---|---|
| Markdown でコピー | `src/lib/markdown.js`、`clipboardWrite` 権限 |
| Markdown リンクでコピー / コードをコピー | なし |
| 表示を個別に隠す（9 項目） | `NOISE_RULES` と対応する CSS・設定 |
| グループメンションへの差し替え / 名簿メンション | コンテンツスクリプト、service worker、対応表と名簿の取得・配布の道具、MDM の PoC |

これで ADR-0001・0002・0003・0005・0006 は廃止。ADR-0004 は、消した 2 つのボタンに触れる部分だけが廃止。
「拡張はトークンを持たない」は引き続き守る。

## 決まり

- 機能 1 つにつき、設定の真偽値 1 つとオプションページのスイッチ 1 つ。`test/features.test.js` の表に無い機能やスイッチは、テストで落ちる
- OFF の機能は、ページに要素もスタイルも足さない（`test/switches-browser.test.js`）
- 既定値は変えない。バナーの 2 つのスイッチ（`noise.enabled` / `noise.heuristic`）は 1 つにまとめ、どちらかを OFF で保存していた人は OFF のまま

## ワークスペース列の OFF で偽装も止める

偽装（`src/workspace-switcher.js`）は MAIN world で Slack のスクリプトより先に同期で判断する必要があり、そこでは `chrome.storage` を読めない。
isolated world の `src/workspace-column.js` が設定を `app.slack.com` の `localStorage`（`tabane.workspaceColumn`）に写し、MAIN world 側はそれを読む。
キーが無い・読めないときは ON。

| 案 | 採らなかった理由 |
|---|---|
| `chrome.scripting.registerContentScripts` で OFF のとき登録を外す | service worker と `scripting`・ホストの権限が要る |
| `declarativeNetRequest` などで切り替える | 権限が増え、`navigator` は変えられない |

代わりに次の 2 つを受け入れる。オプションページにも書いている。

- 偽装の切り替えは、Slack の次の読み込みから効く。列の表示はすぐ切り替わる
- Slack のタブを開かずに切り替えたとき、更新直後、`localStorage` が消されたあとは、写しが古いので 2 回目の読み込みから効く

## 利用者の手元に残るもの

拡張や道具は消さないので、使っていた人は必要に応じて自分で消す。

- 保存した名簿（`chrome.storage.local`）と古い設定キー: 読まれないだけで残る。拡張を削除すれば消える
- `data/usergroups.json` と `tabane.config.mjs`: 中身が組織の情報なので、`.gitignore` の行は残した
- キーチェーンに保存した取得用トークン: `security delete-generic-password -s tabane-slack-usergroups -a default`（別の名前で保存した分はその名前で）。Slack アプリが不要ならアプリごと削除する
