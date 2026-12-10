# 在 CI 里用 dshq

> 三种接入方式，按“徽章能不能自己变”排序。
>
> 返回 [README](../README.md)。

## 先选一种

| 方式 | 徽章会自己变吗 | 需要什么 |
| --- | --- | --- |
| [可复用工作流（推荐）](#方式一可复用工作流推荐) | 会，每次 CI 推到 `gh-pages` | 仓库写权限 |
| [配置了 registry](#方式二registry-托管徽章) | 会，每次发布报告后更新 | 一个 registry 实例 |
| [只用 composite action](#方式三只用-composite-action) | 不会 | 无 |

**不要把生成好的 SVG 提交进仓库。** 提交进去的徽章只会停在生成那一刻的数字，之后 CI 红十次它还是原样——这比没有徽章更误导人。

## 方式一：可复用工作流（推荐）

三行接入：

```yaml
name: dshq
on: [push, pull_request]
permissions:
  contents: write

jobs:
  quality:
    uses: Seramys/dshq/.github/workflows/badge.yml@v2
```

它在默认分支上跑完检查后，把徽章推到 `gh-pages`。README 引用那一份：

```markdown
[![dshq](https://raw.githubusercontent.com/OWNER/REPO/gh-pages/dshq.svg)](https://github.com/OWNER/REPO/actions/workflows/dshq.yml)
```

可用输入：

| 输入 | 默认 | 说明 |
| --- | --- | --- |
| `plugin` | `.` | 插件目录 |
| `fail-on` | `broken` | `error` / `warning` / `broken` / `never` |
| `accept` | 空 | 逗号分隔的一次性豁免，见 [accept.md](accept.md) |
| `publish-branch` | `gh-pages` | 徽章发布到哪个分支 |

输出：`score`、`badge`。

> PR 上只跑检查、不写分支；`gh-pages` 只在默认分支更新。

## 方式二：registry 托管徽章

如果团队有 registry（自建或内部），报告发布后徽章地址自动更新：

```bash
dshq badge --report dshq-report.json --registry https://dshq.example.com
```

输出：

```
badge → https://dshq.example.com/badge/<plugin>.svg
  [![dshq 99 clean]](https://dshq.example.com/badge/<plugin>.svg)
```

也可以设环境变量 `DSHQ_REGISTRY_URL`，`dshq badge` 会优先用它，不再落盘 SVG。

## 方式三：只用 composite action

不需要徽章时，直接用 action：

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
      - uses: Seramys/dshq@v2
        with:
          plugin: .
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
| `accept` | 空 | 逗号分隔的一次性豁免 |
| `report` | `dshq-report.json` | 报告输出路径 |
| `fail-on` | `error` | `error` / `warning` / `broken` / `never` |

输出：`score`、`badge`、`errors`、`warnings`、`accepted`。

## 扫描器怎么钉

action 运行时下载 `@dshq/cli`，版本和 tarball 的 sha512 都写在 `action.yml` 里：

```yaml
DSHQ_CLI_VERSION: 0.1.8
DSHQ_CLI_SHA512: 5bcafa84…
```

`uses: Seramys/dshq@<commit-sha>` 钉住了 action 文件，所以这两个值也跟着钉住。下载后先校验摘要，再安装，换一个字节就在执行前失败。

安装用 `npm pack` 拿 tarball，不手拼下载地址——scoped 包的裸路径在 GitHub runner 上会 404。

要升级，改 `action.yml` 里的这两行；`node scripts/pin-action.mjs <version>` 会从 npm 读出摘要并改写。发版工作流也会自动跑它。

## 只读分析，不执行插件

`--no-runtime` 只做静态分析，不启动 DSH、不跑插件代码。CI 里默认用它，确定性最强。

真实模式（`--real --sandbox`）会在 Docker 容器里跑一个真实 DSH 进程，能查加载/卸载、effect 泄漏和跨版本矩阵，但需要 Docker，而且慢得多。它适合定期跑，不适合每个 PR。

真实模式降级时会明确写进报告：

```json
{
  "isolation": "sandbox",
  "isolationBackend": "wsl"
}
```

同时产出一条 `runtime/sandbox-fallback` 警告。不同后端的结果不能互相替代，看到降级要当回事。

## 仓库内的工作流

### `.github/workflows/dshq.yml` — CI

- **test**：Ubuntu + Windows，Node 22；`npm ci` → `build` → `typecheck` → `test`
- **action**：用本地 `uses: ./` 跑一遍 composite action（`examples/clean-plugin`，mock 运行时）
- **matrix-smoke**：每次 push 用 mock 跑一遍矩阵代码路径
- **package**：`node scripts/release.mjs` 做 npm pack dry-run，检查包内容与体积

### `.github/workflows/release.yml` — npm 发布

- 触发：推送 `v*` tag，或手动 `workflow_dispatch`（默认 dry-run）
- 校验 tag 与 `package.json` 版本一致
- 按 probe → core → cli → registry → dsh-plugin 发布，`--provenance` 绑定仓库
- 发布后校验 npm 上的 tarball 真的包含 `cordis.patch.yml`
- 跑 `scripts/pin-action.mjs`，把新版本的摘要写回 `action.yml`

### `.github/workflows/badge.yml` — 给别的仓库用的可复用工作流

见上文「方式一」。

### `.github/workflows/matrix.yml` — DSH 版本矩阵

手动触发，输入：

| 输入 | 说明 |
| --- | --- |
| `plugin_path` | 仓库内的插件目录，例如 `examples/real-plugin` |
| `versions` | 逗号分隔，例如 `0.2.2-rc.5,0.2.3-alpha.4` |
| `real` | 是否真实安装/启动 DSH（默认 true） |
| `publish` | 是否把报告发布到 registry（需要 secrets） |


## 组合测试（compose 模式）

同一个 action 支持 `mode: compose`：对一组插件跑组合测试，输出 PR 评论、分享页与徽章。

```yaml
name: dshq compose
on: [pull_request]

jobs:
  compose:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - uses: Seramys/dshq@v2
        with:
          mode: compose
          sources: |
            ./plugins/a
            npm:dsh-cost@0.1.0
          dsh-versions: latest,alpha
          compose-mode: real
          policy: dshq.policy.json
          registry: http://127.0.0.1:4323
          registry-token: ${{ secrets.DSHQ_REGISTRY_TOKEN }}
          baseline: baseline/compose.json   # 可选：上一次的组合报告
```

行为：

- 逐版本下载对应 DSH 并执行；远程插件无沙箱后端会直接拒绝（exit 3）。
- PR 评论包含版本矩阵、冲突、最小失败集、策略违规与分享/徽章链接。
- `baseline` 存在时自动跑 `compose-diff`，**只有引入回归才让 action 失败**。
- 报告目录（每个版本一份 + `compose.json`）作为 `dshq-compose` artifact 上传。
