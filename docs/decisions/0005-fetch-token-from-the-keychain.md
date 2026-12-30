# ADR-0005: 取得スクリプトのトークンは環境変数か macOS のキーチェーンから読む

- 日付: 2026-12-04
- 状態: 0010 で廃止（[ADR-0010](0010-fewer-features-each-with-a-switch.md)。以下は当時の記録）
- 範囲: 自分 1 人で使う場合と開発用。社内に配る構成は [ADR-0006](0006-company-rollout-keeps-the-token-in-one-job.md)

## 背景

[ADR-0001](0001-usergroup-directory-outside-the-extension.md) で、トークンは拡張の外の取得スクリプトだけが使うと決めた。
スクリプトは環境変数 `SLACK_USERGROUPS_TOKEN` だけを読み、README は 1Password CLI で埋める例を載せていた。
このため「1Password が無いと使えない」ように見え、ほかの渡し方を自分で考えると平文のファイルや `export` に流れやすい。

## 選択肢

| 案 | 保存場所 | 手間 | 弱いところ |
|---|---|---|---|
| A. 環境変数だけ（従来） | 利用者が選ぶ | 毎回コマンドを組み立てる | シークレット管理が無い人は平文や履歴に流れる |
| B. 平文ファイル（権限 600） | ディスクに平文 | 少ない | バックアップ・同期・誤コミットで漏れる |
| C. 毎回プロンプトで入力 | 保存しない | 毎回貼り付ける | 貼り付けのためにどこかに控えを持つことになる |
| D. 任意のコマンドを設定で指定 | 利用者が選ぶ | 設定が要る | 設定ファイルに書かれたコマンドを実行する口が増える |
| **E. macOS のキーチェーン + 環境変数**（採用） | ログインキーチェーン（暗号化） | 初回の保存だけ | 下記 |

## 決定

- トークンは環境変数にあればそれを使い、無ければ macOS のキーチェーン（サービス名 `tabane-slack-usergroups`）から読む
- 保存は `node tools/fetch-usergroups.mjs --save-token`。`security add-generic-password … -w` を末尾 `-w` で呼び、
  トークンは `security` 自身のプロンプトに入力する。スクリプトのプロセス・引数・シェルの履歴を通らない
- `--account <名前>` でワークスペースごとに別のトークンを持てる。名前は英数字と `. _ -` に限る（`security` の引数になるため）
- macOS 以外は環境変数だけ。Linux の Secret Service や Windows の資格情報マネージャには対応しない（使う人が出てから）
- どの経路でも、トークンは 1 行の表示可能文字でなければ拒否し、エラー文に出さない。拡張には入れない（ADR-0001 のまま）

## 理由

- OS に標準で入っている仕組みで、追加の導入が要らない。保存後は引数なしで実行できる
- 環境変数を優先に残すので、1Password などを使っている人の手順は変わらない

## 弱いところ（受け入れたもの）

- `security` コマンドで保存した項目は、ログイン中に同じ利用者の権限で動くプログラムからプロンプトなしで読める
  （`man security`: 「By default, the application which creates an item is trusted to access its data without warning」）。
  1Password CLI のような読み出しごとの承認は無い。そのぶんトークンのスコープを `usergroups:read`（Enterprise では `channels:read` も）に絞っておく
- 読み出しのたびに確認を求めたい人は、環境変数の経路（1Password など）を使う

## 確かめたこと・確かめていないこと

- テストは偽の `security` を PATH に置き、通信を止めて実行する（`test/fetch-usergroups.test.js`）。実物のキーチェーンと Slack には触れない
- 未確認: 実物の `security` での保存プロンプトと読み出し（この作業環境ではキーチェーン操作が許可されていない）。`man security` の記述に基づく
