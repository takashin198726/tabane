# ADR-0002: ゲストを含む集まりは「名簿」として持ち、個人メンションの列に展開する

- 日付: 2026-12-03
- 状態: 0010 で廃止（[ADR-0010](0010-fewer-features-each-with-a-switch.md)。以下は当時の記録）

## 背景

シングルチャンネルゲストやマルチチャンネルゲストも、グループとしてまとめて呼びたい。Slack 本体ではできない。

- ゲストはユーザーグループに追加できず、ユーザーグループをメンションすることもできない
  （[ゲストの権限表](https://slack.com/intl/ja-jp/help/articles/202518103)、
  [ユーザーグループの記事](https://slack.com/intl/ja-jp/help/articles/212906697)）
- API も拒否する。[usergroups.users.update](https://docs.slack.dev/reference/methods/usergroups.users.update) は
  `invalid_user`、シングルチャンネルゲストは `single_channel_guests_cannot_be_added` を返す
- 個人メンションはゲストも使える（[メンションの記事](https://slack.com/intl/ja-jp/help/articles/205240127)の利用者欄は「メンバーとゲスト全員」）

2026-12-03 に sandbox で次を確かめた（送信はしていない）。

- 個人メンション 3 つを 1 回の `updateContents` で入力欄に入れられる。どれも `ts-mention` として描かれる
- Slack はラベルを書き換えない。渡した文字列がそのまま表示されるので、名簿は ID と表示名の組を持つ必要がある

## 選択肢

| 案 | 内容 | 採らなかった理由 |
|---|---|---|
| 専用チャンネルで `@channel` / `@here` | Slack 標準 | 1 グループ = 1 チャンネルに縛られる。拡張の機能ではないので、使える場面では今も使える |
| ワークフローやアプリが代わりに投稿 | サーバー側で展開 | 投稿者が本人でなくなる。tabane は外部バックエンドを持たない |
| ゲストを正メンバーにする | 本物のグループに入れる | 費用と見える範囲が変わる。運用の判断で、拡張では決められない |
| **名簿を個人メンションに展開**（採用） | 拡張が持つ名簿を、入力欄で個人メンションの列に置き換える | — |

名簿の作り方は 2 つ検討した。

| 軸 | 入力欄から登録（採用） | ファイルで定義 |
|---|---|---|
| 表示名の出どころ | Slack が描いたメンションから取る | `users:read` を足して API から取る |
| トークン | 不要 | 必要 |
| ゲスト自身が使う | 自分で名簿を作れる | 誰かがファイルを渡す |
| 人の入れ替わりへの追従 | しない | スクリプトの再実行で追従する |

## 決定

- 名簿は「名前 + メンバー（ユーザー ID と表示名）」。URL のワークスペース ID（`T…`、Enterprise 組織では `E…`）ごとに持つ
- 入力欄に並べた個人メンションから名簿を登録する。メニューの「この N 人を名簿に保存」で名前を付ける。同じ名前で保存すると上書きする
- 名簿に入っている人のメンションをクリックすると、本物のグループと並んで名簿が候補に出る。
  選ぶと、そのメンションの前後に名簿の他のメンバーの個人メンションが並ぶ。クリックしたメンション自体は変えず、入力欄に既にいる人は重ねない
- 置き換えは ADR-0001 と同じく MAIN world 側が本物のクリックにだけ反応して行う
- 自分で登録した名簿は `chrome.storage.local` に、名簿 1 つにつき 1 項目で置く。保存と削除が他の名簿を書き換えないので、
  複数のタブやオプションページから同時に操作しても互いを消さない。削除はオプションページで行う
- 名簿の名前は前後の空白を除き、Unicode の NFC にそろえる。見た目が同じ名前は同じ名簿になる
- 名簿の受け渡しの形（`{ version, workspaces }`）と検証（`parseRosters`）は出どころに依らず 1 つにする。
  いま実装しているのは自分で登録した名簿だけで、管理者が配る読み取り専用の名簿は下の「未決」で決めてから足す。
  足す場所は `src/lib/roster-sources.js` の一覧（[ADR-0003](0003-organization-differences-outside-upstream-files.md)）

## 理由

- ゲストはトークンを取れない。入力欄からの登録なら、拡張を入れるだけで自分の名簿を作れる
- 表示名が登録の時点で手に入る。スコープの追加もスクリプトの変更も要らない
- 手で登録した名簿は人の入れ替わりに追従しない。人数や名簿が増えると維持できないので、中央で作って配る経路を別に用意する

## 未決: 中央管理（IdP 連携）

手で登録した名簿は古くなる。名簿を自動で作って配る経路を足す。作る側と配る側に分かれる。

作る側は「IdP のグループ → メールアドレス → Slack のユーザー ID と表示名」の変換で、IdP に依らない。
[users.lookupByEmail](https://docs.slack.dev/reference/methods/users.lookupByEmail)（`users:read.email`）で引ける。
出力は `parseRosters` が読む形（`{ version, workspaces }`）にそろえ、拡張側は出どころを問わず同じ検証を通す。
作る側の枠（取得元 → 検査 → 出力先、`tools/build-rosters.mjs`）は ADR-0003 で入れた。取得元の関数はまだ無い。

配る側は、名簿を使う人のブラウザを会社が管理しているかで分かれる。

| 軸 | `chrome.storage.managed`（ポリシー） | 社内で配信する JSON を取りに行く | `data/` のファイル |
|---|---|---|---|
| 届く先 | 会社が管理する Chrome だけ | URL に届いて認証を通れる人 | スクリプトを動かした端末だけ |
| ゲスト本人のブラウザ | 届かない | 認証を用意できれば届く | 届かない |
| 拡張に足すもの | `storage.managed_schema` と読み取り | 配信先の `host_permissions`、URL の設定、取得と失敗時の扱い | ADR-0001 と同じ仕組み |
| 守るもの | ポリシーを書ける管理者権限 | 名簿（氏名と ID）の置き場所とアクセス制御 | 端末のファイル |
| 利用者の操作 | なし | なし（URL の設定は別途配る） | 各自がスクリプトを実行 |

前提（2026-12-03 に本人が補足）: 主な課題は「正社員がゲストをまとめて呼べない」こと。使うのは正社員のブラウザで、MDM で配れる想定でよい。
ゲスト本人のブラウザへ配る必要は主課題に含まれない。

配布経路は、会社の MDM で実際に試してから決める（2026-12-03、本人）。試験の道具は `poc/managed-policy/`、
手順と判定基準は `.claude/skills/managed-policy-trial/SKILL.md` にある。結果はこの節に書き戻す。

確かめたこと:

- `chrome.storage.managed` は読み取り専用で、スキーマを `storage.managed_schema` に宣言する。スキーマが不正だと拡張が読み込まれない
  （[Chrome の文書](https://developer.chrome.com/docs/extensions/reference/manifest/storage)）
- 拡張に届くのは強制（mandatory）のポリシーだけで、推奨（recommended）は届かない
  （Chromium の `chrome/browser/extensions/api/storage/policy_value_store.cc`）。macOS では MDM のプロファイルなどが置く
  管理された設定だけが強制になり、利用者権限の `defaults write` は推奨扱いになる（`components/policy/core/common/policy_loader_mac.mm`）
- PoC（Chrome for Testing 143、スキーマ付きの最小の拡張を `--load-extension` で読み込み）: スキーマ付きで拡張が読み込まれ、
  ポリシーなしでは `chrome.storage.managed.get()` は空。Chrome for Testing が読む設定ドメインは
  `com.google.ChromeForTesting.extensions.<拡張 ID>`（アプリの bundle ID `com.google.chrome.for.testing` ではない。
  `chrome/browser/policy/chrome_browser_policy_connector.cc`）。利用者権限でそこに名簿を入れると、`chrome://policy` には
  「プラットフォーム / 現在のユーザー / 推奨 / OK」と出て、拡張からは空のままだった（上の仕様どおり）
- 起動中のブラウザは、拡張用の設定の変更を自分では拾わない（5 秒待っても変化なし）。`chrome://policy` の再読み込みで拾う。
  Mac のローダーが監視するのは Chrome 本体の設定ファイルだけで、ほかは 15 分ごとの再読み込みに頼る
  （`policy_loader_mac.mm`、`components/policy/core/common/async_policy_loader.cc` の `kReloadInterval`）
- MDM に登録していない Mac でも、`/Library/Managed Preferences/<ユーザー>/` に手で置いた設定は
  `CFPreferencesAppValueIsForced` が真を返す
- 強制として置いた名簿は、その後に起動したブラウザの拡張に届く。`chrome://policy` には
  「プラットフォーム / 現在のユーザー / 必須 / OK」と出て、`chrome.storage.managed.get()` が名簿を返した。
  30 名簿 × 100 人（3000 人、受け取った JSON で 148046 バイト）も欠けずに届いた
- 手で置いた場合、置く前から起動していたブラウザには再読み込みをしても届かなかった（利用者権限の値は再読み込みで拾うのに、
  強制の値は拾わない）。原因は確かめていない。MDM がプロファイルを更新した場合に同じになるかも確かめていない
- パッケージ化していない拡張にも OS のポリシー（macOS では `com.google.Chrome.extensions.<拡張 ID>` の設定）で値を渡せる
  （[Chromium の文書](https://www.chromium.org/administrators/configuring-policy-for-extensions/)）。ポリシーは拡張 ID に紐づくので、
  配布する拡張は ID を固定する（manifest の `key`、または Web Store / 自前配信の CRX）
- Google 管理コンソール経由なら、Chrome Policy API の `chrome.users.apps.ManagedConfiguration`（`managedConfiguration` は文字列）を
  `batchModify` で書ける（[GAM の一覧](https://github.com/GAM-team/GAM/wiki/Chrome-Policies)、
  [スキーマの文書](https://developers.google.com/chrome/policy/guides/policy-schemas)）

確かめていないこと:

- 起動中のブラウザに名簿の更新がいつ届くか。最悪の場合はブラウザの再起動まで届かない前提で設計する。
  起動時から設定がある状態で差し替えた場合と、MDM のプロファイル更新の場合は未確認
- Chrome 本体（`com.google.Chrome.extensions.<拡張 ID>`）での確認。PoC は Chrome for Testing で行った
- MDM 製品ごとの、構成プロファイルを API から更新する手段と反映までの時間
- ゲストの所属の正本がどこにあるか。顧客のゲストは IdP にいないことが多い。Slack のチャンネル参加者とゲスト種別
  （`conversations.members` と `users.list`）から作る方が実態に合う可能性がある

正メンバーだけのグループは名簿にせず、IdP から Slack のユーザーグループへ SCIM で同期する方が筋がよい
（[SCIM の記事](https://slack.com/intl/ja-jp/help/articles/212572638)。ビジネスプラスと Enterprise で利用可）。
名簿が要るのは、ゲストを含む集まりだけである。

## 残る弱点

- 展開した個人メンションで通知が届くかは、送信して確かめていない
- 表示名に制御文字や不可視の書式文字（絵文字の結合文字を含む）がある人は名簿に入らない。保存時に何人入ったかを表示する
- チャンネルにいない人を展開しても、その人には届かない（Slack の個人メンションの仕様どおり）
- 名簿は登録した時点の写しで、表示名の変更や退職に追従しない
- 表示名は入力欄の DOM（`data-label`）から読む。形（`@` で始まり制御文字を含まない）しか検査しないので、
  ページ側のスクリプトが偽の表示名を持つメンションを入力欄に置いていれば、それが名簿に残り、展開のたびに使われる。
  展開されるのは常に個人メンション（`mention: false`）で、`@channel` のような一斉通知にはならない
- 開いたままのメニューは、その後に削除・変更された名簿を反映しない
