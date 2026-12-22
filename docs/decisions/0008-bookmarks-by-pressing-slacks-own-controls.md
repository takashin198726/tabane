# ADR-0008: ブックマークは Slack 自身のメニューとサイドバーを拡張が押して実現する

- 日付: 2026-12-22
- 状態: 採用（日本語 UI・レールに Home がある配置・失敗系の実 Slack での動きは未確認）

## 背景

Slack の「後で保存」は To-do と Saved（ブックマーク）に分かれた。ブックマークへの追加はホバーツールバーから消え、
「その他（More actions）」メニューの奥に移った。一覧を開くにも、Home のサイドバーの「Saved」行まで行く必要がある。
よく使う 2 つの操作を 1 クリックにしたい。

ADR-0004 では「Slack の操作を代行するボタンは作らない（DOM への依存が増える）」とした。今回はその例外を作る。

## 選択肢

| 案 | 内容 | 採らなかった理由 |
|---|---|---|
| Slack の API（`stars.add` / saved 系）を呼ぶ | トークンで直接保存する | 拡張はトークンを持たない方針（ADR-0001）。Saved の公開 API は未確認 |
| キーボードショートカット（Ctrl+Shift+S）を送る | メッセージにフォーカスを当ててキーを送る | 合成キーが Slack に効くかは未確認。どのメッセージに効いたかを確かめにくい |
| **Slack 自身のメニュー項目とサイドバー行を押す**（採用） | `more_message_actions` → `later`、Home → `#Pbookmarks` を拡張がクリックする | — |

## 決定

- ホバーの「ブックマークに追加」は「その他」を開き、`[data-qa="later"]` を押す。メニューは押している間だけ
  `html.tabane-bookmarks-hide-menu` で不透明度 0 にし、終わったら Escape で閉じる
- `later` の状態で振る舞いを分ける（sandbox で 3 状態を確認、2026-12-22）
  - 未保存（アイコン `bookmark`、文言 "Add to saved"）: 押す
  - To-do に入っている（アイコン `bookmark`、文言 "Move to Saved"）: 押す。Slack のショートカット Ctrl+Shift+S と同じ結果で、To-do から外れて Saved に入る
  - 保存済み（アイコン `bookmark-filled`、クラス `p-saved_item__action--saved`、文言 "Remove from Saved"）: 押さない。「既にブックマーク済み」と知らせる。押すと保存が外れてしまうため
  - どれとも読めない: 押さない（`unknown-item`）
- 状態は文言ではなくアイコンの `data-qa` とクラスで読む。日本語 UI でも英語 UI でも同じ判定にするため
- 押した後、メッセージに `c-message_kit__background--labels--later` が付くのを待って成功とする。付かなければ `unconfirmed` と知らせる
- 左レールの「ブックマーク」は Home を開いて（レールの Home タブ、無ければ「More」メニューの Home をメニューを隠したまま押す）`#Pbookmarks` 内の `channel_sidebar_pbookmarks` を押す。
  URL は変わらないので、選択中の表示は `#Pbookmarks` の `--selected` クラスから読む
- 2 つのボタンは初期 OFF。オプションページで 1 つずつ ON にする
- 失敗したとき: メニューを閉じ、何も変えず、トーストで知らせる。別の項目は押さない。実行中のクリックは `busy` として無視する（二重に押さない）

## 頼っている Slack の DOM

| 何 | セレクタ | 壊れたときの症状 |
|---|---|---|
| 「その他」ボタン | `[data-qa="more_message_actions"]` | `no-menu`（「メニューが開きませんでした」） |
| メニュー | `[data-qa="menu_items"]`（`.ReactModal__Content` の中） | `no-menu`。隠す CSS が効かずメニューが見える |
| Saved の項目 | `[data-qa="later"]`、アイコン `svg[data-qa="bookmark"]` / `bookmark-filled`、クラス `--saved` | `no-item` / `unknown-item` |
| 保存済みの印 | `.c-message_kit__background--labels--later` | `unconfirmed`（保存はされている可能性あり） |
| レール | `[data-qa="tab_rail_desktop"]`、`[data-qa="tabs_full_width_class"]`、`[data-qa="tab_rail_browse_button"]` | レールのボタンが出ない |
| Home | `svg[data-qa^="home"]`（レールのタブ）、`svg[data-qa="home"]`（More メニュー） | `no-home` |
| Saved 行 | `#Pbookmarks`、`[data-qa="channel_sidebar_pbookmarks"]`、`p-channel_sidebar__static_list__item--selected` | `no-saved`、選択中の表示が出ない |

## 壊れたことに気づく方法

- 利用者: 失敗はすべてトーストで出る（黙って何もしないことはない）。ボタンも赤く点滅する
- 開発: `tabane:bookmark` イベントに結果（`saved` / `already` / `no-menu` …）が出る。
  `test/bookmarks-browser.test.js` が代役ページで全結果を確かめる。ただし代役ページは 2026-12-22 の Slack を写したもので、Slack が変わっても落ちない。実 Slack での確認は手で行う

## 確かめたこと・確かめていないこと

- sandbox（英語 UI、2026-12-22）にスクリプトを注入して確認: 未保存 → 保存、保存済み → 何も押さず知らせる、To-do → Saved に移る、
  メニューが見えないこと、レールのボタンから #general と DM 画面の両方で Saved が開き選択中になること
- 未確認: 日本語 UI、レールに Home タブがある配置、サイドバーが長く Saved 行が仮想リストから外れている場合、
  失敗系（メニューが開かない等）の実 Slack での表示、拡張として読み込んだ状態での動作
