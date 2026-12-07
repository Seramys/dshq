<div align="center">

<img src="assets/readme/hero.png" alt="dshq — quality gates and certification for DSH plugins: it boots ≠ it unloads cleanly" width="100%" />

# dshq

**Quality gates & certification for DSH plugins** · doctor · test · inspect · profile · certify

[![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-5B8BF0?style=flat-square)](#real-dsh-runtime) [![Report schema](https://img.shields.io/badge/Report%20schema-v1-8B7BFF?style=flat-square)](#rules-and-scoring) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-F27D6B?style=flat-square)](#contributing)

> “It boots” is not “it unloads cleanly.” “It loads” is not “it is production-ready.”

**Quality gates and certification for the DeepSeek Harness (DSH) ecosystem. Every plugin gets a factory inspection before production.**

Plugin authors get a reproducible report and a clean badge in five minutes. Platform teams run a cross-version load/unload matrix in one command and block failing plugins in CI. Enterprises get allowlists, minimum scores, audit logs, and a self-hostable quality registry.

[See it](#see-it) · [Three-step setup](#visual-quickstart) · [Visual console](#visual-console) · [Five views](#views) · [CLI (developers)](#cli-quickstart) · [Command map](#command-map) · [How it works](#how-it-works) · [Full docs](docs/README.md)

**Other languages:** [中文](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

---

## Why dshq

Writing a DSH plugin is fast. Making it **unload cleanly**, **survive a DSH upgrade**, and **pass enterprise review** is slow.

What the DSH ecosystem lacks is not another plugin marketplace — or another "will it load?" checkup panel. It lacks a layer that turns plugin quality into something executable, comparable, and citable:

- **Does it unload cleanly?** Effect leaks, duplicate registrations, lifecycle order, HMR residue.
- **Will it survive upgrades?** A real-process load/unload matrix across DSH versions.
- **Can an enterprise trust it?** Allowlists, minimum scores, clean gates, audit logs, a private registry.
- **Can CI block it?** A reproducible exit code, `report.json`, README badge, and PR comment.

dshq folds all of this into a panel: install it in DSH, open it, and see every plugin's score, graph, effects, and version matrix.

[Three-step setup →](#visual-quickstart)

> **Principle: the external runner is the judge, the DSH plugin is the dashboard, and `@dshq/core` is the law.**
>
> The plugin only observes and triggers. Loading, unloading, matrices, and CI verdicts happen in a separate process. The code that tests “unloading a plugin” cannot live inside the plugin being unloaded — that is the **self-unload paradox**.

---

## It boots ≠ it unloads cleanly

Plenty of DSH tools can tell you whether a plugin loads. dshq asks the next question: **what does it leave behind when it unloads?**

- Were timers and intervals cleared?
- Were event listeners, globals, and service registrations reclaimed?
- Was the lifecycle order correct? Is there HMR residue?
- Does load/unload still hold on another DSH version?

These problems do not show up the moment a plugin "installs." They surface after long runs, repeated upgrades, and enterprise review. dshq turns "unloads cleanly" into executable rules, a comparable score, a citable report, and a CI gate.

---

## What it is / what it is not

<img src="assets/readme/what-is.en.png" alt="What dshq is / is not: an execution layer for plugin quality, reproducible CLI, cross-version matrix, read-only panel, governance and isolation; not a marketplace, UI-only dashboard, single-version tool, core-mutating plugin, APM, or security boundary." width="100%" />

---

## See it

This is what you see after installing it in DSH.

<img src="assets/readme/console-tour.png" alt="dshq console tour: overview, plugin detail, version matrix, enterprise policy" width="100%" />

The plugin detail page shows the full evidence chain behind one health check:

<table>
  <tr>
    <td width="50%"><img src="assets/readme/console-graph.png" alt="Dependency graph" /></td>
    <td width="50%"><img src="assets/readme/console-effects.png" alt="Effect ledger" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Dependency graph: plugin / service / tool / event / command / UI</sub></td>
    <td align="center"><sub>Effect ledger: whether every registration is reclaimed; 0 leaks is clean</sub></td>
  </tr>
</table>

---


---

<a id="visual-quickstart"></a>

## Three-step setup (visual, recommended)

> Most users never need a command. Install the panel, restart DSH, click “Run checkup”.

### 1. Install the DSHQ panel

Install from inside DSH (recommended):

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
```

Or use **Settings → Plugins** in the DSH desktop app and search for `@dshq/dsh-plugin`.

From source (for development):

```bash
npm install
npm run build
node scripts/desktop-panel.mjs install
```


### 2. Restart DeepSeek Harness and open DSHQ

After restarting, open **Settings → DSHQ** or the DSHQ entry in the sidebar. The panel starts the local console at `127.0.0.1:4322` automatically; the first launch may take around 20 seconds.

### 3. Click “Run checkup”

You will see:

- the workspace score, trend, and dimension scores
- a **clean / warning / broken** badge for every plugin
- dependency graph, effect ledger, scenario trace, version matrix, findings and fixes
- one-click “Re-run checkup” and “Run version matrix”

<p align="center"><img src="assets/readme/console-plugin-detail.png" alt="Plugin detail after a checkup: score, graph, effects and findings" width="100%" /></p>
<p align="center"><sub>After a checkup, open any plugin to see the full evidence chain — graph, effects, scenario trace, findings and matrix.</sub></p>

> Panel missing, or need to uninstall? See [DSH panel installation and development](docs/panel.md).
>
> Prefer the command line? Jump to [CLI quick start](#cli-quickstart). Most day-to-day use does not need it.

---


---

<a id="visual-console"></a>

## Visual console

The panel opens this console.

`packages/web` is a Vite + React console. It follows the desktop app's design language: `#f5f6fa` canvas, white surfaces, `#ecedf2` borders, a `#635BFF → #8B7BFF` brand gradient, and Inter / Segoe UI / PingFang SC typography.

<img src="assets/readme/console-pages.en.png" alt="Visual console, seven pages" width="100%" />

Ports:

- `4321` — `npm run dev:web` dev server
- `4322` — `dshq inspect` local console
- `4323` — registry

### Live inspection mode

Without `--report`, `dshq inspect` uses the real DSH runtime by default:

```powershell
node packages/cli/dist/index.js inspect --profile desktop --matrix 0.2.2-rc.5,0.3.0
```

- Scans the profile every 5 seconds; new plugins or version changes are queued automatically, including the matrix.
- Caches results in `~/.dshq/cache/inspect-desktop.json`; refreshing the page does not restart DSH.
- `GET /api/status` reports progress; `POST /api/run` triggers a full check or a specific matrix.
- `--runtime-mode mock` is for quick previews only; the UI labels it “模拟模式（非真实数据）” (simulation, not real data).
- With `--report <file>`, it serves that fixed report only.

### Theme and shortcuts

- Light / dark theme; follows the system or can be set manually.
- Reduced motion (`prefers-reduced-motion` also respected).
- `⌘K` / `Ctrl+K` opens the command palette for pages and plugins.
- When embedded in the DSH panel, navigation switches between top and side layouts based on the host sidebar; narrow iframes prefer the top nav.

---


---

<a id="views"></a>

## Five views, five questions

Open the panel; there is nothing to learn first. Each view answers one question:

<img src="assets/readme/five-views.en.png" alt="Five views, five questions" width="100%" />

> Developers can call the same capabilities from the CLI; see the [command map](#command-map).

---


---


<a id="cli-quickstart"></a>
<a id="real-dsh-runtime"></a>

## CLI quick start (developers / CI)

> If you only use DSH visually, the three steps above are enough. Below is the entry point for developers, CI, and batch checks.

**Requirements**: Node ≥ 20; real DSH requires Node ≥ 24.9; npm ≥ 10; Windows / macOS / Linux.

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

Full step-by-step examples, flags, environment variables, scan / matrix / profile / inspect: **[docs/cli.md](docs/cli.md)**.

---


<a id="cli-demo"></a>

## Developer demo: one command

<img src="assets/readme/terminal.png" alt="Real dshq doctor output: clean 100, leaky 69" width="100%" />

<p align="center"><sub>Real output: <code>clean-plugin</code> scores 100 clean, <code>leaky-plugin</code> scores 69 broken (1 error + 3 warnings). Full output in <a href="docs/cli.md">docs/cli.md</a>.</sub></p>

---

## Command map

| Command | Purpose |
|---|---|
| `dshq scan --list-profiles` | List DSH profiles on this machine |
| `dshq scan --profile <name>` | List third-party plugins in a profile |
| `dshq check --profile <name>` | Scan a profile and run doctor on every plugin |
| `dshq doctor --plugin <dir>` | Graph, effects, lifecycle, rules, score (mock runtime by default) |
| `dshq doctor --plugin <dir> --real` | Load/unload the plugin in a real DSH process |
| `dshq doctor --matrix 0.2.3,0.3.0` | Attach a DSH version matrix |
| `dshq doctor --scenario "scenarios/*.yaml"` | Run scenarios during the check |
| `dshq test --scenario <glob>` | Run scenarios only, print PASS/FAIL |
| `dshq matrix --dsh 0.2.3,0.3.0` | Run the matrix alone |
| `dshq profile --report <json>` | Aggregate trace time, tokens, cost |
| `dshq report --report <json> --out <html>` | Standalone HTML report |
| `dshq badge --report <json> --out <svg>` | SVG badge |
| `dshq inspect` | Local console; `--report` for a fixed report, otherwise live profile |
| `dshq registry publish --report <json>` | Publish to a registry |
| `dshq registry list` | List plugins in a registry |

> Full flags, environment variables, scan / matrix / profile: **[docs/cli.md](docs/cli.md)**.

---

## How it works

<img src="assets/readme/architecture.png" alt="dshq architecture: external runner is the judge, plugin is the dashboard, core is the law" width="100%" />

**The external runner is the judge, the DSH plugin is the dashboard, and `@dshq/core` is the law.** The plugin only observes and triggers; loading, unloading, matrices, and CI verdicts happen in a separate process. The code that tests “unloading a plugin” cannot live inside the plugin being unloaded — that is the self-unload paradox.

Probe, evidence strength, mock runtime, and the plugin contract: **[docs/architecture.md](docs/architecture.md)**.

---

## Rules and scoring

<img src="assets/readme/quality-model.png" alt="dshq quality model: four dimensions, three badges" width="100%" />

- **clean**: no observed error, score ≥ 90, all dimensions tested (or `--allow-untested`)
- **warning**: no error, 70 ≤ score < 90
- **broken**: any error, or score < 70

The 15 rules, scoring formula, evidence strength, and `inferred` strict mode: **[docs/rules.md](docs/rules.md)**.

---

## Reports and badges

<img src="assets/readme/badge-clean.svg" alt="dshq clean badge" />

```bash
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
```

Full report JSON, badge usage, and registry publishing: **[docs/report.md](docs/report.md)**.

---

## Registry and enterprise policy

`packages/registry` is a zero-dependency Node HTTP service: report storage, SVG badges, allowlist, minimum score, clean gate, and audit log, all exposed over an HTTP contract; production can swap in Postgres / D1.

HTTP endpoints, enterprise policy, storage, hard isolation, and RBAC: **[docs/registry.md](docs/registry.md)**.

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

Full action inputs, PR comments, and repo CI: **[docs/ci.md](docs/ci.md)**.

---

## Example plugins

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

Real DSH examples:

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
node packages/cli/dist/index.js doctor --plugin examples/real-leaky --real --allow-untested
```

---

## Repository layout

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

## Development and testing

```bash
npm install
npm run build
npm test
npm run typecheck
```

- `npm test`: 74 passing, 1 real-DSH integration test skipped by default.
- Real DSH: `$env:DSHQ_TEST_REAL="1"; $env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"; npx vitest run packages/core/tests/real-dsh.test.ts`
- Regenerate README screenshots: `node scripts/capture-readme.mjs` (Chrome + `npm run dev:web` required).

Full testing, visual regression, and package notes: **[docs/testing.md](docs/testing.md)**.

---

## Roadmap

<img src="assets/readme/roadmap.en.png" alt="dshq roadmap" width="100%" />

---

## FAQ / troubleshooting

<details>
<summary><b>Why not just install a DSH plugin?</b></summary>

The self-unload paradox: code that tests “unloading a plugin” cannot live inside the plugin being tested. A bad plugin can also take down the process, CI needs an exit code, and a version matrix needs different DSH processes.

</details>

<details>
<summary><b>What does `--real` require?</b></summary>

Node ≥ 24.9, a usable `@deepseek-ai/dsh`, and a built JS entry for the plugin (`main` / `module` pointing to `.js` / `.mjs` / `.cjs`).

</details>

<details>
<summary><b>Why does a clean badge require a version matrix?</b></summary>

Without a matrix, `compatibility` is `untested`; the score can be high but does not prove cross-version support. Run `--matrix`, or explicitly accept `--allow-untested`.

</details>

<details>
<summary><b>Can dshq run untrusted plugins?</b></summary>

Not safely. The MVP is best-effort isolation: temp workspace, temp DSH home, no network by default, timeouts, process-tree kill. It is **not a security boundary**.

</details>

More questions (demo data, Windows env vars, remote registry, OIDC): **[docs/faq.md](docs/faq.md)**.

---

## Security and limits

- **The MVP is best-effort isolation**: temp workspace, temp DSH home, no network by default, resource/time limits, process-tree kill. Reports are marked `isolation: best-effort`.
- **It is not a security boundary**: containers / Firecracker / gVisor belong to the enterprise phase; reports are marked `isolation: sandbox`.
- **Reports are not redacted by default** for usernames in paths. Check before publishing.
- **Do not run `--allow-network` automatically on untrusted PRs.**
- The default runtime is a Cordis-shaped mock; `--real` starts a real DSH process.

---

## Contributing

Three kinds of contributions are welcome:

1. **Rules**: a new rule needs ground truth and at least two example plugins; explain how false positives are excluded in the issue.
2. **Examples**: new clean / leaky / broken plugins, scenario YAML, real-plugin adaptations.
3. **Docs and visuals**: README, translations, console screenshots, brand assets.

Before submitting:

```bash
npm run build
npm test
npm run typecheck
```

> `schema v1` is frozen; new fields are minor, breaking changes are v2. Rule IDs are never reused after release.

---

## License

MIT — use it, change it, build on it. See [LICENSE](LICENSE).

---

<div align="center">

**Many people can write a DSH plugin. Few dare to put one into production.**<br>
dshq makes that number bigger.

<sub>MIT License © dshq contributors</sub>

</div>

---

## 中文

**dshq** 是 DeepSeek Harness（DSH）插件的体检中心：doctor、test、inspect、profile、certify。完整说明见 [中文 README](README.md)。

**其他语言：** [中文](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)
