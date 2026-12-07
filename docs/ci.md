# GitHub Action 与 CI

> composite action、PR 评论、仓库内 CI 与 DSH 版本矩阵。
>
> 返回 [README](../README.md)。

## 在别的仓库里使用

```yaml
name: dshq
on: [pull_request]

permissions:
  contents: read
  pull-requests: write   # 需要自动评论时

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - uses: Seramys/dshq@main
        with:
          plugin: .
          profile: web
          real: "false"
          dsh-version: "0.2.2-rc.5"
          matrix: "0.2.2-rc.5"
          allow-untested: "true"
          fail-on: error
```

输入：

| 输入 | 默认 | 说明 |
| --- | --- | --- |
| `plugin` | `.` | 插件目录 |
| `profile` | `web` | DSH profile |
| `real` | `false` | 是否启动真实 DSH（需要 Node 24 + 网络） |
| `dsh-version` | 空 | 报告里标注的 DSH 版本 |
| `matrix` | 空 | 逗号分隔的矩阵版本 |
| `scenarios` | 空 | 场景 YAML glob |
| `allow-untested` | `true` | 没跑矩阵也允许 clean |
| `report` | `dshq-report.json` | 报告输出路径 |
| `fail-on` | `error` | `error` / `warning` / `never` |

输出：`score`、`badge`、`errors`、`warnings`。

> `@dshq/cli` 还没发布到 npm 时，action 会自动从 action 仓库源码构建
> （`npm ci` + `build:core` + `build:cli`），所以现在就能用，不依赖 npm 发布。

## 仓库内的工作流

### `.github/workflows/dshq.yml` — CI

- **test**：Ubuntu + Windows，Node 22；`npm ci` → `build` → `typecheck` → `test`；
- **action**：用本地 `uses: ./` 跑一遍 composite action（`examples/clean-plugin`，mock 运行时）；
- **matrix-smoke**：每次 push 用 mock 跑一遍矩阵代码路径（`--matrix 0.2.2-rc.5`），不上真实 DSH；
- **package**：`node scripts/release.mjs` 做 npm pack dry-run，检查包内容与体积。

### `.github/workflows/release.yml` — npm 发布

- 触发方式：推送 `v*` tag，或手动 `workflow_dispatch`（默认 dry-run）；
- 校验 tag 与 `package.json` 版本一致；
- 按 probe → core → cli → registry → dsh-plugin 发布，`--provenance` 绑定 GitHub 仓库；
- 需要 `NPM_TOKEN` secret 和 npm `@dshq` organization。

### `.github/workflows/matrix.yml` — DSH 版本矩阵

手动触发（Actions → DSH matrix → Run workflow），输入：

| 输入 | 说明 |
| --- | --- |
| `plugin_path` | 仓库内的插件目录，例如 `examples/real-plugin` |
| `versions` | 逗号分隔，例如 `0.2.2-rc.5,0.2.3-alpha.4` |
| `real` | 是否真实安装/启动 DSH（默认 true） |
| `publish` | 是否把报告发布到注册表（需要 secrets） |

每个版本一个并行 job：

1. `npm ci` + 构建 core/CLI；
2. 缓存 `~/.dshq/dsh-cache`（按版本）；
3. `doctor --real --matrix <version>`；
4. 报告作为 artifact 上传，并在 Job Summary 里生成表格；
5. `publish=true` 时把所有报告 `registry publish` 到
   `DSHQ_REGISTRY_URL` / `DSHQ_REGISTRY_TOKEN` secrets。

## CI 不覆盖什么

- **DSH 桌面宿主层**：GitHub runner 没有 `webServer` 等桌面服务，依赖它们的插件会被标成
  「环境不满足」，不算插件错误；
- **逐像素视觉回归**：基线是在 Windows Chrome 上生成的，Linux runner 字体不同，
  目前只在本地跑 `node scripts/visual-regression.mjs`。

## 本地等价命令

```bash
npm ci
npm run build
npm run typecheck
npm test
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested
```
