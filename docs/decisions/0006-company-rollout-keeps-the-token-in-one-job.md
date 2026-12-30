# ADR-0006: 社内に配るときは、トークンを定期ジョブの 1 か所に置き、対応表だけを配る

- 日付: 2026-12-04
- 状態: 0010 で廃止（[ADR-0010](0010-fewer-features-each-with-a-switch.md)。以下は当時の記録）

## 背景

- 社内の複数人に配ることを想定する（2026-12-04、本人）
- いまの方式（[ADR-0001](0001-usergroup-directory-outside-the-extension.md)、[ADR-0005](0005-fetch-token-from-the-keychain.md)）は、
  使う人それぞれが手元にトークンを持って取得スクリプトを動かす。人数分のトークンが各 PC に散り、1 台の侵害がトークンの漏れになる
- トークンを MDM で各 PC に配るのは運用がつらい（同日、本人）
- 各 PC に必要なのは対応表（グループ名、グループ ID、メンバー ID、チャンネル ID）で、トークンではない
- 会社の Google 管理コンソールから Chrome のユーザーポリシー（拡張ごとの設定）を配れる（同日、本人）

## 選択肢

| 案 | トークンの数と場所 | 1 台の侵害で失うもの | 拡張に増えるもの | 運用 |
|---|---|---|---|---|
| A. 各自がローカルで取得（現状） | 人数分、各 PC | トークン | なし | 各自が保存と実行 |
| **B1. 定期ジョブ + ポリシーで配る**（提案） | 1 つ、ジョブのシークレット | 対応表 | `storage.managed_schema` と読み取り | ジョブ 1 本と失敗通知 |
| B2. 定期ジョブ + 拡張に同梱して社内ストアで配る | 1 つ、ジョブのシークレット | 対応表 | なし | 更新のたびにストアへ再公開 |
| B3. 拡張が社内 URL に取りに行く | 1 つ、サーバー | 対応表 | 配信先への通信権限、認証、失敗時の扱い | サーバーの運用 |
| C. 拡張がトークンを持つ | 人数分、ブラウザ | トークン | Slack API への通信権限 | — |

## 決定（提案）

- 社内に配る構成では、トークンを各 PC に置かない。取得スクリプトを定期ジョブで動かし、トークンはそのジョブのシークレットだけに置く
- 対応表は、名簿と同じ経路で配る（[ADR-0002](0002-rosters-expand-to-individual-mentions.md) の「未決」で決める経路。第一候補は `chrome.storage.managed`）。
  対応表のために別の配り方を作らない
- ポリシーの届け方には、端末の MDM のほかに Google 管理コンソール（Chrome Policy API の `chrome.users.apps.ManagedConfiguration`）を候補に入れる。
  Chrome はポリシーを OS からだけでなく、サインインした利用者には Google Apps からも読む
  （[Chrome の文書](https://developer.chrome.com/docs/extensions/reference/manifest/storage)）
- 拡張自体は社内限定の Chrome ウェブストアで配る想定にする（[Chrome Web Store for enterprise](https://developer.chrome.com/docs/webstore/cws-enterprise)）。
  ポリシーは拡張 ID に紐づくので、ID が固定される
- B3 は採らない。拡張に通信権限と認証が増え、「拡張は外部バックエンドを使わない」に反する。C は ADR-0001 のとおり採らない
- ローカルのキーチェーンと環境変数（ADR-0005）は、個人で使う場合と開発用に残す
- ジョブ、シークレットの置き場所、拡張 ID、ワークスペース ID は会社ごとの違いなので、上流には入れない（[ADR-0003](0003-organization-differences-outside-upstream-files.md)）。
  このリポジトリは公開なので、会社のシークレットをこのリポジトリの CI に置かない

## ポリシーへの書き込みを誰がやるか

B1 を自動で回すと、ジョブは Slack のトークンに加えて、ポリシーを書く Google の権限を持つ。こちらのほうが強い。

- Chrome Policy API で書くスコープは `https://www.googleapis.com/auth/chrome.management.policy`。利用者としても、サービスアカウントとしても認証できる
  （[Chrome Policy API の準備](https://developers.google.com/chrome/policy/guides/setup)）
- `chrome.users.apps.*` に要る管理者権限は「Chrome 管理 > 設定 > ユーザー設定の管理 > アプリケーション設定の管理」
  （[スキーマの文書](https://developers.google.com/chrome/policy/guides/policy-schemas)）
- 同じ名前空間に `chrome.users.apps.InstallType`（`FORCED` で強制インストール）がある
  （[GAM の一覧](https://github.com/GAM-team/GAM/wiki/Chrome-Policies)）。
  対応表を書ける権限は、その組織部門の利用者に拡張を強制インストールできる権限でもある

| 案 | Slack のトークン | Google 側の権限 | 更新のたびの手作業 | いまの道具（Node）を使えるか |
|---|---|---|---|---|
| 手で貼る | 管理者の Mac のキーチェーン（ADR-0005） | 管理者本人のログインだけ。自動で使える認証情報は無い | 取得して管理コンソールに貼る | そのまま |
| Apps Script の時間トリガー | スクリプトのプロパティ | トリガーを作った人として動く。鍵ファイルは無い | なし | 書き直すか、まとめ直す |
| 非公開リポジトリの CI | CI のシークレット | サービスアカウント（鍵か、鍵なしの連携） | なし | そのまま |
| Google Cloud のジョブ（Cloud Run + Scheduler） | Secret Manager | ジョブに付けたサービスアカウント。鍵ファイルは無い | なし | そのまま |

提案: 最初の配布は手で貼る。新しい認証情報を 1 つも作らずに、下の「確かめていないこと」（大きさの上限、届くまでの時間）を潰せる。
自動化は、所属の変わる頻度と手作業の重さが分かってから選ぶ。自動化するときは、ポリシーを書く権限を専用の管理者ロールに絞り、
対象の組織部門を限る（アプリ ID 単位で絞れるかは未確認）。

B2（拡張に同梱してストアで更新）は、更新のたびに版を上げて審査を通す
（[Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api)）。ジョブが持つのは拡張を公開できる権限になる。
所属が変わるたびに拡張を出し直すことになるので採らない。

拡張が Google ドライブの共有ファイルを読む案（`chrome.identity`）も採らない。ジョブの権限は 1 ファイルへの書き込みで済むが、
拡張が通信権限と Google のトークンを持つことになる。

## 理由

- 守る場所が 1 つになる。漏れたときに失効させるトークンも 1 つで済む
- Slack のトークンローテーション（12 時間で失効し、リフレッシュトークンを持ち続ける。
  [Using token rotation](https://docs.slack.dev/authentication/using-token-rotation)）は、置き場所が 1 つなら運用できる
- 拡張の権限が増えない。対応表がポリシーで届けば、拡張はネットワークに出ないまま
- 名簿の配布（ADR-0002、ADR-0003 の `tools/build-rosters.mjs`）と同じ枠に載るので、回すジョブが増えない

## 先に見直すもの

- 「用途は個人ワークスペース。未審査の拡張を業務 Slack に入れない」（ADR-0001、`docs/feature-candidates.md`）。社内に配るのはこの方針の変更で、
  会社での拡張とアプリの審査は本人の判断と手続きになる

## 弱いところ

- リスクは消えずに移る。ジョブの実行環境が侵害されればトークンは漏れる。スコープを読み取りだけに保つ
- 自動で回すジョブは、ポリシーを書ける Google の権限も持つ（上の「ポリシーへの書き込みを誰がやるか」）
- 1 台の侵害で対応表は読まれる。また侵害された PC ではブラウザの Slack セッション自体が取られる。この決定が防ぐのはトークン経由の広がりだけ
- 回すものが増える。ジョブが失敗したら通知し、失敗時に配布済みの対応表を消さない（ADR-0003 の名簿と同じ扱い）

## 実装で要るもの（未着手）

- 拡張: 対応表を `data/usergroups.json` に加えて `chrome.storage.managed` からも読む
- 作る側: 対応表を名簿と同じパイプライン（取得元 → 検査 → 出力先）に載せる
- 出力先: 決まった経路（Chrome Policy API か MDM の API）への書き込み
- ジョブ: 定期実行、失敗通知、トークンのローテーション

## 確かめていないこと

- 管理コンソールの「拡張機能のポリシー」欄に貼れる JSON の大きさの上限と、Chrome Policy API の `managedConfiguration` の上限
- Apps Script から Chrome Policy API を呼べるか（スコープの宣言と、API を有効にした Google Cloud プロジェクトの紐づけ）
- ポリシーを書く管理者ロールを、アプリ ID 単位に絞れるか
- ポリシーに載せられる対応表の大きさの上限。名簿では 148046 バイトが届いた（ADR-0002 の PoC）
- 更新が起動中のブラウザに届くまでの時間（ADR-0002 の「確かめていないこと」と同じ）
- 社内限定ストアの公開と更新にかかる審査時間
