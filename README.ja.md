<div align="center">

<img src="assets/readme/hero.png" alt="dshq — DSH plugin の品質ゲートと認証：起動できる ≠ きれいにアンロードできる" width="100%" />

# dshq

**DSH plugin の品質ゲートと認証** · doctor · test · inspect · profile · certify

[![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-5B8BF0?style=flat-square)](#real-dsh-runtime) [![Report schema](https://img.shields.io/badge/Report%20schema-v1-8B7BFF?style=flat-square)](#rules-and-scoring) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-F27D6B?style=flat-square)](#contributing)

> 「起動できる ≠ きれいにアンロードできる。ロードできる ≠ 本番に出せる。」

**DeepSeek Harness（DSH）エコシステムのための plugin 品質ゲートと認証。すべての plugin が、本番前に出荷検査を受ける。**

plugin 作者は 5 分で再現可能なレポートと clean バッジを取得できます。プラットフォームチームは 1 つのコマンドでクロスバージョンのロード/アンロードマトリクスを実行し、CI で不合格 plugin を止められます。企業は許可リスト、最低スコア、監査ログ、セルフホスト可能な registry を利用できます。

[実際に見てみる](#see-it) · [3 ステップのセットアップ](#visual-quickstart) · [ビジュアルコンソール](#visual-console) · [5 つのビュー](#views) · [CLI（開発者向け）](#cli-quickstart) · [コマンドマップ](#command-map) · [仕組み](#how-it-works) · [ドキュメント全文](docs/README.md)

**言語 / Languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

---

## なぜ dshq なのか

DSH plugin を書くのはすぐにできます。しかし、**きれいにアンロードされ**、**DSH のアップグレードを乗り越え**、**企業のレビューを通過する**ようにするには時間がかかります。

DSH エコシステムに足りないのは、もう 1 つの plugin マーケットプレイスではありません。足りないのは、plugin の品質を「実行でき、比較でき、引用できる」ものに変えるレイヤーです。

- **きれいにアンロードされるか？** effect のリーク、重複登録、ライフサイクルの順序、HMR の残留物。
- **アップグレードを乗り越えられるか？** DSH の各バージョンにわたる、実プロセスでのロード / アンロードマトリクス。
- **企業は信頼できるか？** 許可リスト、最低スコア、clean ゲート、監査ログ、プライベート registry。
- **CI で止められるか？** 再現可能な終了コード、`report.json`、README badge、PR コメント。

dshq はこれらすべてを 1 つのパネルにまとめます。DSH にインストールして開くだけで、すべての plugin のスコア、グラフ、effect、バージョンマトリクスを確認できます。

[3 ステップのセットアップ →](#visual-quickstart)

> **原則：外部 runner が裁判官、DSH plugin がダッシュボード、そして法となるのは `@dshq/core`。**
>
> plugin は観測とトリガーだけを行います。ロード、アンロード、マトリクス、CI の判定は、すべて別プロセスで行われます。「plugin のアンロード」をテストするコードを、アンロードされる plugin の中に置くことはできません。これが **self-unload paradox（自己アンロードのパラドックス）** です。

---

## dshq であるもの / そうでないもの

<img src="assets/readme/what-is.ja.png" alt="dshq であるもの / でないもの：plugin 品質の実行レイヤー、再現可能な CLI、バージョン横断マトリクス、読み取り専用パネル、ガバナンスと分離。マーケットプレイス、UI だけのダッシュボード、単一バージョン向けツール、core を書き換える plugin、APM、セキュリティ境界ではありません。" width="100%" />

---

<a id="see-it"></a>

## 実際に見てみる

DSH にインストールすると、この画面が表示されます。

<img src="assets/readme/console-tour.png" alt="dshq コンソールツアー：概要、plugin の詳細、バージョンマトリクス、エンタープライズポリシー" width="100%" />

plugin の詳細ページでは、1 回の健康診断の背後にあるエビデンスの連鎖を、すべて確認できます。

<table>
  <tr>
    <td width="50%"><img src="assets/readme/console-graph.png" alt="依存グラフ" /></td>
    <td width="50%"><img src="assets/readme/console-effects.png" alt="effect 台帳" /></td>
  </tr>
  <tr>
    <td align="center"><sub>依存グラフ：plugin / service / tool / event / command / UI</sub></td>
    <td align="center"><sub>effect 台帳：すべての登録が回収されているか。リーク 0 なら clean</sub></td>
  </tr>
</table>

---


---

<a id="visual-quickstart"></a>

## 3 ステップのセットアップ（ビジュアル、推奨）

> ほとんどのユーザーはコマンドを必要としません。パネルをインストールし、DSH を再起動し、「Run checkup」をクリックするだけです。

### 1. DSHQ パネルをインストールする

DSH の中でインストールするのがおすすめです：

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
```

または DSH デスクトップの **設定 → プラグイン** で `@dshq/dsh-plugin` を検索してください。

ソースから（開発用）：

```bash
npm install
npm run build
node scripts/desktop-panel.mjs install
```

### 2. DeepSeek Harness を再起動して DSHQ を開く

再起動したら、**Settings → DSHQ**、またはサイドバーの DSHQ エントリを開きます。パネルがローカルコンソールを `127.0.0.1:4322` で自動的に起動します。初回起動には 20 秒ほどかかることがあります。

### 3. 「Run checkup」をクリックする

次の項目が表示されます。

- ワークスペースのスコア、トレンド、ディメンション別スコア
- すべての plugin の **clean / warning / broken** badge
- 依存グラフ、effect 台帳、シナリオトレース、バージョンマトリクス、指摘事項と修正案
- ワンクリックの「Re-run checkup」と「Run version matrix」

<p align="center"><img src="assets/readme/console-plugin-detail.png" alt="健康診断後の plugin 詳細：スコア、グラフ、effect、指摘事項" width="100%" /></p>
<p align="center"><sub>健康診断の後、任意の plugin を開くと、グラフ、effect、シナリオトレース、指摘事項、マトリクスというエビデンスの連鎖を、すべて確認できます。</sub></p>

> パネルが見つからない場合や、アンインストールが必要な場合は、[DSH パネルのインストールと開発](docs/panel.md)を参照してください。
>
> コマンドラインのほうがよい場合は、[CLI クイックスタート](#cli-quickstart)へ。日常的な利用のほとんどでは必要ありません。

---


---

<a id="visual-console"></a>

## ビジュアルコンソール

パネルはこのコンソールを開きます。

`packages/web` は Vite + React 製のコンソールです。デスクトップアプリのデザイン言語に従っています。`#f5f6fa` のキャンバス、白いサーフェス、`#ecedf2` のボーダー、`#635BFF → #8B7BFF` のブランドグラデーション、Inter / Segoe UI / PingFang SC のタイポグラフィです。

<img src="assets/readme/console-pages.ja.png" alt="ビジュアルコンソール、7 つのページ" width="100%" />

ポート：

- `4321` — `npm run dev:web` の開発サーバー
- `4322` — `dshq inspect` のローカルコンソール
- `4323` — registry

### ライブインスペクションモード

`--report` を指定しない場合、`dshq inspect` はデフォルトで実際の DSH ランタイムを使用します。

```powershell
node packages/cli/dist/index.js inspect --profile desktop --matrix 0.2.2-rc.5,0.3.0
```

- 5 秒ごとに profile をスキャンします。新しい plugin やバージョンの変更は、マトリクスを含めて自動的にキューに入ります。
- 結果は `~/.dshq/cache/inspect-desktop.json` にキャッシュされます。ページを更新しても DSH は再起動しません。
- `GET /api/status` が進捗を報告し、`POST /api/run` が全体チェックまたは特定のマトリクスをトリガーします。
- `--runtime-mode mock` は素早いプレビュー専用です。UI では「模拟模式（非真实数据）」（シミュレーションであり、実データではありません）と表示されます。
- `--report <file>` を指定すると、その固定された report だけを配信します。

### テーマとショートカット

- ライト / ダークテーマ。システムに追従するほか、手動で設定できます。
- モーションの低減（`prefers-reduced-motion` にも対応）。
- `⌘K` / `Ctrl+K` で、ページと plugin のコマンドパレットを開けます。
- DSH パネルに埋め込まれた場合、ホストのサイドバーに応じてナビゲーションがトップレイアウトとサイドレイアウトを切り替えます。幅の狭い iframe ではトップナビゲーションが優先されます。

---


---

<a id="views"></a>

## 5 つのビュー、5 つの問い

パネルを開くだけです。事前に覚えることはありません。各ビューが 1 つの問いに答えます。

<img src="assets/readme/five-views.ja.png" alt="5 つのビュー、5 つの問い" width="100%" />

> 開発者は同じ機能を CLI から呼び出せます。[コマンドマップ](#command-map)を参照してください。

---


---

<a id="cli-quickstart"></a>
<a id="real-dsh-runtime"></a>

## CLI クイックスタート（開発者 / CI 向け）

> DSH をビジュアルに使うだけなら、上記の 3 ステップで十分です。ここから先は、開発者、CI、バッチチェックのための入口です。

**要件**：Node ≥ 20。実際の DSH には Node ≥ 24.9 が必要です。npm ≥ 10。Windows / macOS / Linux。

```bash
git clone https://github.com/Seramys/dshq.git
cd dshq
npm install
npm run build
```

```bash
# Clean plugin: 100 / clean
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested

# Leaky plugin: 69 / broken (1 error + 3 warnings)
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin --allow-untested
```

```bash
# Report + HTML + badge
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested --out dshq-report.json
node packages/cli/dist/index.js report --report dshq-report.json --out report.html
node packages/cli/dist/index.js badge --report dshq-report.json --out badge.svg
```


```powershell
# Real DSH (Windows PowerShell)
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested

# Scan installed plugins
node packages/cli/dist/index.js check --profile desktop --real --allow-untested
```

ステップごとの完全な例、フラグ、環境変数、scan / matrix / profile / inspect については、**[docs/cli.md](docs/cli.md)** を参照してください。

---


<a id="cli-demo"></a>

## 開発者向けデモ：コマンド 1 つ

<img src="assets/readme/terminal.png" alt="実際の dshq doctor 出力：clean 100、leaky 69" width="100%" />

<p align="center"><sub>実際の出力：<code>clean-plugin</code> はスコア 100 の clean、<code>leaky-plugin</code> はスコア 69 の broken（エラー 1 件 + 警告 3 件）。全文は <a href="docs/cli.md">docs/cli.md</a> にあります。</sub></p>

---

<a id="command-map"></a>

## コマンドマップ

| コマンド | 目的 |
|---|---|
| `dshq scan --list-profiles` | このマシン上の DSH profile を一覧表示する |
| `dshq scan --profile <name>` | profile 内のサードパーティ plugin を一覧表示する |
| `dshq check --profile <name>` | profile をスキャンし、すべての plugin に doctor を実行する |
| `dshq doctor --plugin <dir>` | グラフ、effect、ライフサイクル、ルール、スコア（デフォルトは mock ランタイム） |
| `dshq doctor --plugin <dir> --real` | 実際の DSH プロセスで plugin をロード / アンロードする |
| `dshq doctor --matrix 0.2.3,0.3.0` | DSH バージョンマトリクスを付加する |
| `dshq doctor --scenario "scenarios/*.yaml"` | チェック中にシナリオを実行する |
| `dshq test --scenario <glob>` | シナリオだけを実行し、PASS/FAIL を出力する |
| `dshq matrix --dsh 0.2.3,0.3.0` | マトリクスだけを実行する |
| `dshq profile --report <json>` | トレース時間、トークン、コストを集計する |
| `dshq report --report <json> --out <html>` | スタンドアロン HTML report |
| `dshq badge --report <json> --out <svg>` | SVG badge |
| `dshq inspect` | ローカルコンソール。`--report` で固定 report、指定しなければライブ profile |
| `dshq registry publish --report <json>` | registry に公開する |
| `dshq registry list` | registry 内の plugin を一覧表示する |

> すべてのフラグ、環境変数、scan / matrix / profile については、**[docs/cli.md](docs/cli.md)** を参照してください。

---

<a id="how-it-works"></a>

## 仕組み

<img src="assets/readme/architecture.png" alt="dshq のアーキテクチャ：外部 runner が裁判官、plugin がダッシュボード、core が法" width="100%" />

**外部 runner が裁判官、DSH plugin がダッシュボード、そして法となるのは `@dshq/core`。** plugin は観測とトリガーだけを行います。ロード、アンロード、マトリクス、CI の判定は、別プロセスで行われます。「plugin のアンロード」をテストするコードは、アンロードされる plugin の中には置けません。これが self-unload paradox です。

probe、エビデンスの強さ、mock ランタイム、plugin コントラクトについては、**[docs/architecture.md](docs/architecture.md)** を参照してください。

---

<a id="rules-and-scoring"></a>

## ルールとスコアリング

<img src="assets/readme/quality-model.png" alt="dshq の品質モデル：4 つのディメンション、3 つの badge" width="100%" />

- **clean**：観測されたエラーがなく、スコア ≥ 90、すべてのディメンションがテスト済み（または `--allow-untested`）
- **warning**：エラーはなく、70 ≤ スコア < 90
- **broken**：エラーが 1 件でもある、またはスコア < 70

15 個のルール、スコアリング式、エビデンスの強さ、`inferred` 厳格モードについては、**[docs/rules.md](docs/rules.md)** を参照してください。

---

## report と badge

<img src="assets/readme/badge-clean.svg" alt="dshq clean badge" />

```bash
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
```

report JSON の全仕様、badge の使い方、registry への公開については、**[docs/report.md](docs/report.md)** を参照してください。

---

## Registry とエンタープライズポリシー

`packages/registry` は依存ゼロの Node HTTP サービスです。report の保存、SVG badge、許可リスト、最低スコア、clean ゲート、監査ログを備え、これらはすべて HTTP コントラクトを通じて公開されます。本番環境では Postgres / D1 に差し替えられます。

HTTP エンドポイント、エンタープライズポリシー、ストレージ、ハード分離、RBAC については、**[docs/registry.md](docs/registry.md)** を参照してください。

---

## GitHub Action

```yaml
name: dshq
on: [pull_request]
jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: Seramys/dshq@v1
        with:
          plugin: .
          profile: web
          matrix: "0.2.3,0.3.0"
          fail-on: error
```

action の全入力、PR コメント、リポジトリの CI については、**[docs/ci.md](docs/ci.md)** を参照してください。

---

## サンプル plugin

```text
examples/
  clean-plugin/     # mock clean plugin: tool + service + event + effect + command
  leaky-plugin/     # mock: missing service, setInterval, globalThis, addEventListener
  broken-plugin/    # mock: self-cycle, missing service, dispose throws, exec
  real-plugin/      # real DSH clean plugin (built JS entry)
  real-leaky/       # real DSH leaky plugin (timer + global)
  scenarios/
    clean.yaml
    leaky.yaml
    broken.yaml
    real-echo.yaml
  reports/
    clean.json / leaky.json / broken.json / real.json
    leaky.html / real.html
    leaky.svg / real.svg
```

```bash
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin
node packages/cli/dist/index.js doctor --plugin examples/broken-plugin
```

実際の DSH での例：

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
node packages/cli/dist/index.js doctor --plugin examples/real-leaky --real --allow-untested
```

---

## リポジトリ構成

```text
dshq/
├── packages/
│   ├── core/          # types, analysis, mock runtime, real DSH adapter, rules, score, report
│   ├── probe/         # injected probe for real DSH: lifecycle and effect labels
│   ├── cli/           # doctor / test / matrix / profile / report / badge / inspect / registry
│   ├── web/           # Vite + React console
│   ├── registry/      # zero-dependency registry + enterprise policy + audit
│   └── dsh-plugin/    # DSH server + client halves
├── examples/          # clean / leaky / broken / real plugins and scenarios
├── brand/             # brand assets and README visual sources
├── docs/              # design docs and GitHub repository metadata
├── assets/readme/     # README PNG / SVG
├── action.yml         # GitHub composite action
└── .github/workflows/ # repo CI
```

---

## 開発とテスト

```bash
npm install
npm run build
npm test
npm run typecheck
```

- `npm test`：74 件成功、real-DSH の統合テスト 1 件はデフォルトでスキップされます。
- 実際の DSH：`$env:DSHQ_TEST_REAL="1"; $env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"; npx vitest run packages/core/tests/real-dsh.test.ts`
- README のスクリーンショットを再生成：`node scripts/capture-readme.mjs`（Chrome と `npm run dev:web` が必要です）。

テスト全般、ビジュアルリグレッション、パッケージに関する注意事項については、**[docs/testing.md](docs/testing.md)** を参照してください。

---

## ロードマップ

<img src="assets/readme/roadmap.ja.png" alt="dshq のロードマップ" width="100%" />

---

## FAQ / トラブルシューティング

<details>
<summary><b>DSH plugin を入れるだけではだめなのか？</b></summary>

self-unload paradox です。「plugin のアンロード」をテストするコードは、テスト対象の plugin の中には置けません。不良 plugin はプロセスごと落とすこともあり、CI には終了コードが必要で、バージョンマトリクスには異なる DSH プロセスが必要です。

</details>

<details>
<summary><b>`--real` には何が必要？</b></summary>

Node ≥ 24.9、使用可能な `@deepseek-ai/dsh`、plugin のビルド済み JS エントリ（`main` / `module` が `.js` / `.mjs` / `.cjs` を指していること）が必要です。

</details>

<details>
<summary><b>clean badge にバージョンマトリクスが必要なのはなぜ？</b></summary>

マトリクスがない場合、`compatibility` は `untested` になります。スコアは高くても、バージョン横断のサポートを証明したことにはなりません。`--matrix` を実行するか、`--allow-untested` を明示的に受け入れてください。

</details>

<details>
<summary><b>dshq は信頼できない plugin を実行できる？</b></summary>

安全には実行できません。MVP の分離はベストエフォートです。一時ワークスペース、一時 DSH ホーム、デフォルトでネットワークなし、タイムアウト、プロセスツリーの kill。これは **セキュリティ境界ではありません**。

</details>

その他の質問（デモデータ、Windows の環境変数、リモート registry、OIDC）については、**[docs/faq.md](docs/faq.md)** を参照してください。

---

## セキュリティと制約

- **MVP の分離はベストエフォート**：一時ワークスペース、一時 DSH ホーム、デフォルトでネットワークなし、リソース / 時間制限、プロセスツリーの kill。report には `isolation: best-effort` と記録されます。
- **セキュリティ境界ではありません**：コンテナ / Firecracker / gVisor はエンタープライズフェーズで扱います。report には `isolation: sandbox` と記録されます。
- **report はデフォルトで伏せ字にされません**（パスに含まれるユーザー名など）。公開前に確認してください。
- **信頼できない PR で `--allow-network` を自動実行しないでください。**
- デフォルトのランタイムは Cordis 形式の mock です。`--real` を指定すると実際の DSH プロセスが起動します。

---

<a id="contributing"></a>

## コントリビューション

次の 3 種類のコントリビューションを歓迎します。

1. **ルール**：新しいルールには ground truth（正解データ）と、少なくとも 2 つのサンプル plugin が必要です。誤検知をどう排除するかを issue で説明してください。
2. **サンプル**：新しい clean / leaky / broken plugin、シナリオ YAML、real-plugin の適応例。
3. **ドキュメントとビジュアル**：README、翻訳、コンソールのスクリーンショット、ブランドアセット。

提出前に：

```bash
npm run build
npm test
npm run typecheck
```

> `schema v1` は凍結されています。新しいフィールドはマイナー変更、破壊的変更は v2 です。ルール ID はリリース後に再利用されません。

---

## ライセンス

MIT — 使っても、変更しても、その上に何かを作ってもかまいません。詳しくは [LICENSE](LICENSE) を参照してください。

---

<div align="center">

**DSH plugin を書ける人は多い。本番に送り出せる人は少ない。**<br>
dshq は、その人数を増やします。

<sub>MIT License © dshq contributors</sub>

</div>

---

## English

**dshq** is the health-check center for DeepSeek Harness (DSH) plugins, turning plugin quality into something executable, comparable, and citable through the `doctor`, `test`, `inspect`, `profile`, and `certify` commands. Most users get started visually: install the panel in DSH, restart, and click “Run checkup” — no command line needed. Its principle is simple: the external runner is the judge, the DSH plugin is the dashboard, and `@dshq/core` is the law. For the complete English guide, see [README.en.md](README.en.md).

**言語 / Languages:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)
