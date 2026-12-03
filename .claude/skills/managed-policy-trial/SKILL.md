---
name: managed-policy-trial
description: 名簿を chrome.storage.managed（MDM が配るポリシー）で拡張に届けられるかを、実際の MDM で試して記録する手順。「MDM で名簿の配布を試す」「managed policy の PoC をやる」「ポリシーが拡張に届くか確かめたい」「ADR-0002 の未決を埋める」と言われたときに使用。
---

# MDM で名簿のポリシー配布を試す

`docs/decisions/0002-rosters-expand-to-individual-mentions.md` の「未決: 中央管理」を決めるための試験。
tabane 本体は触らない。`poc/managed-policy/` の最小の拡張と見張りスクリプトだけを使う。
始める前に ADR-0002 の「確かめたこと」「確かめていないこと」を読み、既に埋まった問いは飛ばす。

## この試験で答える問い

| # | 問い | 答えの出どころ |
|---|---|---|
| Q1 | MDM が配った設定は、その後に起動したブラウザの拡張に届くか | `…: freshly started` 行の `storage` と `policyPage` |
| Q2 | 設定がある状態で起動していたブラウザに、更新は届くか。再読み込みが要るか | 2 回目以降の変更での `browser started at t=…: after reloadPolicies` 行 |
| Q3 | 何もしない場合、起動中のブラウザは何秒後に気づくか | `--no-reload` での `…: the extension sees a change` 行 |
| Q4 | 30 名簿 × 100 人が欠けずに届くか | `storage` が `rosters: 30, people: 3000` |
| Q5 | MDM は設定を API から更新できるか。操作してから端末に届くまで何分か | MDM の文書と、操作時刻から `managed preference files changed` 行の `at` までの差 |
| Q6 | 普段の Chrome（Chrome for Testing ではない）でも同じか | 手順 6 |

## 分かっていること（2026-12-03、MDM なしの Mac、Chrome for Testing 143）

- 手で `/Library/Managed Preferences/<ユーザー>/` に置いた設定は、その後に起動したブラウザの拡張に届く。
  `chrome://policy` は必須。30 名簿 × 100 人も届いた
- 置く前から起動していたブラウザには、再読み込みをしても届かなかった。原因は未確認
- 利用者権限（`defaults`）で入れた値は推奨になり、拡張には届かない。起動中のブラウザは再読み込みでこれを拾う
- 起動中のブラウザが自分で読み直すのは 15 分ごと（Chromium の `async_policy_loader.cc` の `kReloadInterval`）。
  実測はしていない

## 道具（`poc/managed-policy/`）

| ファイル | 役割 | 権限 |
|---|---|---|
| `ext/` | `chrome.storage.managed` の中身を表示するだけの拡張。ID は manifest の `key` で固定 | — |
| `policy.mjs` | 配る設定を `<ドメイン>.plist` と `<ドメイン>.mobileconfig` で書き出す | 不要 |
| `user-level.mjs` | 見張りの仕組みがこの端末で動くかの確認 | 不要 |
| `watch.mjs` | ブラウザを起動したまま、設定の変化と拡張から見える値を 1 行 1 JSON で記録する | 不要 |
| `place.sh` | MDM の代役。設定を手で置き、差し替え、消す | sudo（本人が実行） |

`watch.mjs` の判定は `watcher.mjs` と `timeline.mjs` にあり、`test/poc-watcher.test.js` と `test/poc-timeline.test.js` が
偽のブラウザで縛っている。ログの意味を変えるときはテストから直す。

ドメインは `<ブラウザの接頭辞>.extensions.<拡張 ID>`。接頭辞は Chrome for Testing が `com.google.ChromeForTesting`、
普段の Chrome が `com.google.Chrome`。アプリの bundle ID（`com.google.chrome.for.testing`）ではない。

## 手順

以下 `$B` は Chrome for Testing の実行ファイル、`$OUT` は作業用の一時ディレクトリ（リポジトリの外）。

1. **前提をそろえる。** macOS と Node 22 以上を確かめる。Chrome for Testing を探す
   （`ls ~/.cache/puppeteer/chrome/*/chrome-mac-*/*.app/Contents/MacOS/`）。無ければ本人に入れてもらう
   （`npx -y @puppeteer/browsers install chrome@stable`。このコマンドは未検証）。MDM の製品名を本人に聞く。
2. **見張りの仕組みを確かめる。** `node poc/managed-policy/user-level.mjs --browser "$B"` を実行する。
   段階 3 の `policyPage` が `recommended / user / platform`、ほかの段階が `not set`、4 段階とも `storage.rosters` が 0 なら正常。
   段階 3 も `not set` なら、ドメインの接頭辞が違う（`--domain-prefix` を見直す）。
3. **配る設定を作る。** 小と大の 2 つを別のディレクトリに書き出す。

   ```bash
   node poc/managed-policy/policy.mjs --out "$OUT/small"
   node poc/managed-policy/policy.mjs --out "$OUT/big" --rosters 30 --people 100
   ```

4. **見張りを始めてから、MDM で配る。**
   `node poc/managed-policy/watch.mjs --browser "$B" --minutes 60` を Bash の `run_in_background` で起動する。
   その後、本人に次の順で操作してもらい、各操作の時刻を聞いて控える。
   1. 小の設定を対象の端末に配る
   2. 同じ設定を大の内容に更新する
   3. 設定を外す

   MDM への載せ方は製品による。「ドメインと plist を登録する」型なら `.plist`、
   「構成プロファイルをアップロードする」型なら `.mobileconfig` を使う。
   `.mobileconfig` は `plutil -lint` を通しただけで、端末に入れて確かめてはいない。
   MDM なしで流れだけ確かめるときは、本人に次を実行してもらう（同じく小 → 大 → 削除の順）。

   ```bash
   sudo sh poc/managed-policy/place.sh "$OUT/small/<ドメイン>.plist" "$OUT/big/<ドメイン>.plist"
   ```

5. **自動で気づくまでの時間を測る（Q3）。** 設定が入った状態で
   `watch.mjs --browser "$B" --minutes 40 --no-reload` を起動し、本人に設定を 1 回更新してもらう。
   `the extension sees a change` 行の `secondsAfterFilesChanged` が答え。40 分で出なければ「再起動まで届かない」と記録する。
6. **普段の Chrome で確かめる（Q6）。** 普段の Chrome は `--load-extension` を受け付けないので見張りは使えない。
   `policy.mjs` に `--domain-prefix com.google.Chrome` を付けて設定を作り、MDM で配る。本人に `chrome://extensions` の
   デベロッパーモードで `poc/managed-policy/ext` を読み込んでもらい、拡張のアイコンを押して出るページの表示を読み上げてもらう。
   会社のポリシーでデベロッパーモードが禁止なら、この問いは「試せない」と記録する。
7. **片付ける。** 見張りを止める（最後の行が `end` か `stopped by a signal` なら、ブラウザは閉じている）。
   MDM から設定を外し、次の 4 つを確かめる。
   - `ls "/Library/Managed Preferences/" "/Library/Managed Preferences/$USER/"` に PoC のドメインが無い
   - `defaults read <ドメイン>` が `does not exist` を返す
   - `pgrep -fl tabane-poc-` が何も返さない
   - `ls "$TMPDIR" | grep tabane-poc` が何も返さない
8. **記録する。** ADR-0002 の「確かめたこと」「確かめていないこと」を、下の表の形で書き換える。
   ログの該当行をそのまま根拠として引く。推測は「未確認」と書く。

   ```markdown
   | 問い | 結果 | 根拠（watch.mjs の行の at と event） |
   |---|---|---|
   | Q1 | 届いた / 届かない | … |
   ```

## ログの読み方

どの行にも `at`（実時刻）と `t`（開始からの秒）がある。

- `policyPage`: ブラウザがその設定をどう持っているか。`mandatory / …` なら拡張に渡る。`recommended / …` は渡らない。
  `not set` はブラウザが値を読んでいない。`error: …` は読み取りの失敗で、届いたかどうかの判断に使わない
- `storage`: 拡張から見えた値。`rosters` と `people` が配った数と一致すれば欠けていない。`bytes: 2` は何も届いていない
- `browser started before any change`: 見張りの開始時に起動したブラウザ
- `browser started at t=…`: その秒数の時点で起動し、開いたままのブラウザ。次の変更でこれに届けば Q2 は「届く」
- `…: the extension sees a change`: そのブラウザの拡張から見える値が変わった。原因は 2 つの秒数で読む
  - `secondsAfterReload` が 10 以下: 再読み込みで届いた
  - `secondsAfterReload` が `null` か 10 より大きい: ブラウザが自分で気づいた。`secondsAfterFilesChanged` がその所要時間
- `files` に `unreadable` とある: そのディレクトリを読めず、変化を検知できていない。本人に `ls -la` の結果を聞く
- MDM は配ったと言うのに `managed preference files changed` が出ない: 見張りを起動し直す。
  起動し直した直後の `start` 行が「いま起動したブラウザ」から見える値になる
- `policyPage` が `mandatory` なのに `storage` が空: スキーマ（`ext/schema.json`）と配った値の形の不一致を疑う

## 判定

- Q1 が「届く」で、Q2 か Q3 のどちらかが「届く」: ポリシー配布を採用できる
- Q1 が「届く」が Q2・Q3 とも「届かない」: 更新はブラウザの再起動まで届かない。名簿が 1 日遅れても困らないかを本人に聞いてから採否を決める
- Q1 が「届かない」: `policyPage` の値で止まった段を特定し、ADR に書く。採用しない

## 採用が決まったら（tabane 本体への反映）

判定が「採用できる」になったら、`docs/decisions/0003-organization-differences-outside-upstream-files.md` の拡張点に沿って足す。
ここから下はまだ実装していない。テストを先に書く。

1. **拡張のソース。** `src/lib/roster-source-managed.js` に `{ id: 'managed', label: '配布', load, watch }` を書く。
   `load` は `chrome.storage.managed` の `rosters`、`watch` は `chrome.storage.onChanged` の `area === 'managed'`。
   読み取り専用なので `remove` は付けない。`src/lib/roster-sources.js` で import し、`ROSTER_SOURCES` に足す。
   `test/roster-sources.test.js` の「一覧は `personal` だけ」のテストを先に直し、
   `TABANE_TEST_BROWSER="$B" node --test test/extension-browser.test.js` で拡張として動くことを確かめる
2. **スキーマ。** `poc/managed-policy/ext/schema.json` を本体に写し、`manifest.json` に `storage.managed_schema` を足す。
   スキーマが不正だと拡張ごと読み込まれないので、Chrome for Testing に読み込んで確かめる
3. **拡張 ID を固定する。** ポリシーは拡張 ID に紐づく。配り方（manifest の `key`、Web Store、自前の CRX）を本人と決める
4. **出力先。** `policy.mjs` の `policyFromStore`・`preferenceDomain`・`profile` を組み、名簿から `.plist` と `.mobileconfig` を作る関数を
   `tools/roster-sinks.mjs` に足す。拡張 ID とドメインの接頭辞は引数にし、値は `tabane.config.mjs` に書く。
   MDM へのアップロードは会社ごとの関数にして、同じ `sinks` に並べる
5. **確かめる。** 手順 4 を、PoC の拡張ではなく tabane 本体で繰り返す。本物の名簿を配るのはこの段階から。
   結果で ADR-0002 の「未決」を「決定」に書き換える

「採用しない」になったら、ADR-0002 の表の残りの経路（社内で配信する JSON、`data/` のファイル）を同じ拡張点で検討する。

## 守ること

- sudo、MDM の管理画面の操作、プロファイルの承認、ファイルのダウンロードは本人が行う。Claude は実行しない
- 見張りのコマンドに sudo や提出系のコマンドを混ぜない
- 設定はテスト対象の端末だけに配る。全社のグループに配らない
- 配るのは `policy.mjs` が作る架空の名簿だけにする。実在の人の ID や氏名を MDM に載せない
- `place.sh` は同じドメインの設定が既にあると何もせずに止まる。MDM が配った設定を消さないための動作なので、回避しない
- 結果を確かめずに「届いた」と書かない。ログに無いことは「未確認」
