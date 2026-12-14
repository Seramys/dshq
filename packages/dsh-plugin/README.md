<!-- 由 scripts/sync-plugin-readme.mjs 从仓库根 README.md 生成，请改根 README，不要直接改这个文件。 -->

<div align="center">

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/hero.png" alt="dshq — DSH 插件的质量门禁与认证：能启动 ≠ 能卸载" width="100%" />

# dshq

**DSH 插件的质量门禁与认证** · doctor · test · inspect · profile · certify

[![CI](https://github.com/Seramys/dshq/actions/workflows/dshq.yml/badge.svg?branch=main)](https://github.com/Seramys/dshq/actions/workflows/dshq.yml) [![DSH matrix](https://github.com/Seramys/dshq/actions/workflows/matrix.yml/badge.svg?branch=main)](https://github.com/Seramys/dshq/actions/workflows/matrix.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-635BFF?style=flat-square)](https://github.com/Seramys/dshq/blob/main/LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-3ECFBE?style=flat-square)](https://github.com/Seramys/dshq/blob/main/package.json) [![DSH](https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-5B8BF0?style=flat-square)](https://github.com/Seramys/dshq#real-dsh) [![Report schema](https://img.shields.io/badge/Report%20schema-v1-8B7BFF?style=flat-square)](https://github.com/Seramys/dshq#规则与评分) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-F27D6B?style=flat-square)](https://github.com/Seramys/dshq#贡献)

> 「能启动 ≠ 能卸载；能加载 ≠ 能上生产。」

**为 DeepSeek Harness（DSH）插件生态打造的质量门禁与认证平台。每个插件，都该先过质检，再上生产。**

插件作者 5 分钟拿到可复现的质量报告和 clean 徽章；平台团队一条命令跑跨版本加载/卸载矩阵，并在 CI 里卡住不合格插件；企业拿到白名单、最低分、审计和可私有化的质量 registry。

[看效果](https://github.com/Seramys/dshq#看效果) · [三步上手](https://github.com/Seramys/dshq#visual-quickstart) · [可视化控制台](https://github.com/Seramys/dshq#visual-console) · [五个视图](https://github.com/Seramys/dshq#views) · [CLI（开发者）](https://github.com/Seramys/dshq#cli-quickstart) · [命令地图](https://github.com/Seramys/dshq#命令地图) · [工作原理](https://github.com/Seramys/dshq#工作原理) · [完整文档](https://github.com/Seramys/dshq/blob/main/docs/README.md)

**其他语言 / Other Languages:** [English](https://github.com/Seramys/dshq/blob/main/README.en.md) · [日本語](https://github.com/Seramys/dshq/blob/main/README.ja.md) · [한국어](https://github.com/Seramys/dshq/blob/main/README.ko.md) · [Español](https://github.com/Seramys/dshq/blob/main/README.es.md)

</div>

---

## 为什么是 dshq

写一个 DSH 插件很快。让它**安全地卸载**、在 **DSH 升级后继续工作**、通过**企业采购评审**，很慢。

DSH 生态缺的不是又一个插件市场，也不是又一个「能不能加载」的体检面板，而是一层把「插件质量」变成可执行、可比较、可引用的基础设施：

- **卸载干不干净**：effect 泄漏、重复注册、生命周期顺序、HMR 残留。
- **升级会不会崩**：跨 DSH 版本的加载 / 卸载矩阵，真实进程验证。
- **企业敢不敢用**：白名单、最低分、健康门槛、审计日志、私有 registry。
- **CI 能不能拦**：可复现的 exit code、report.json、README badge、PR 评论。

dshq 把这些问题收进一个面板：装进 DSH，打开就能看到每个插件的分数、依赖图、副作用和版本矩阵。

[三步上手 →](https://github.com/Seramys/dshq#visual-quickstart)

> **关键原则：外部 runner 是法官，DSH 插件是仪表盘，`@dshq/core` 是法典。**
>
> 插件只做观察和触发；加载 / 卸载、矩阵、CI 判定都在独立进程里完成。测「卸载插件」的代码，不能住在被测插件里——这是**自卸载悖论**。

---

## 能启动 ≠ 能卸载

DSH 生态里已经有不少工具能回答「插件装上了没有」。dshq 多问一步：**卸载之后，它留下了什么？**

- timer / interval 有没有清掉？
- event listener、global、service 注册有没有回收？
- 生命周期顺序对不对？HMR 之后有没有残留？
- 换一个 DSH 版本，加载和卸载还成立吗？

这些问题不会在「装上了」那一刻暴露，却会在长时间运行、反复升级、企业评审时集中爆发。dshq 把「卸载干净」变成可执行的规则、可比较的分数、可引用的报告和 CI 门槛。

---

## 是什么 / 不是什么

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/what-is.zh.png" alt="dshq 是什么 / 不是什么：左侧是插件质量执行层、可复现 CLI、跨版本矩阵、只读面板、企业治理与隔离；右侧不是插件市场、不是纯 UI、不是绑定单版本、不修改 DSH 核心、不是通用 APM、不是安全边界。" width="100%" />

---

### npm 包一览

<table>
  <thead>
    <tr>
      <th align="left">包</th>
      <th align="left">作用</th>
      <th align="center">版本</th>
      <th align="center">安装</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>@dshq/dsh-plugin</code></td>
      <td><b>DSH 面板</b> · 侧边栏体检、图表与一键重跑（用户装这个）</td>
      <td align="center"><img src="https://img.shields.io/npm/v/@dshq/dsh-plugin?color=635BFF&label=" alt="version" /></td>
      <td align="center"><code>npm i @dshq/dsh-plugin</code></td>
    </tr>
    <tr>
      <td><code>@dshq/cli</code></td>
      <td>命令行 <code>dshq</code> · doctor / test / matrix / inspect</td>
      <td align="center"><img src="https://img.shields.io/npm/v/@dshq/cli?color=635BFF&label=" alt="version" /></td>
      <td align="center"><code>npm i -g @dshq/cli</code></td>
    </tr>
    <tr>
      <td><code>@dshq/core</code></td>
      <td>分析、规则、评分与报告 schema</td>
      <td align="center"><img src="https://img.shields.io/npm/v/@dshq/core?color=635BFF&label=" alt="version" /></td>
      <td align="center"><code>npm i @dshq/core</code></td>
    </tr>
    <tr>
      <td><code>@dshq/registry</code></td>
      <td>质量注册表 · 报告、徽章、企业策略、审计</td>
      <td align="center"><img src="https://img.shields.io/npm/v/@dshq/registry?color=635BFF&label=" alt="version" /></td>
      <td align="center"><code>npm i @dshq/registry</code></td>
    </tr>
    <tr>
      <td><code>@dshq/probe</code></td>
      <td>注入临时 DSH profile 的探针</td>
      <td align="center"><img src="https://img.shields.io/npm/v/@dshq/probe?color=635BFF&label=" alt="version" /></td>
      <td align="center"><code>npm i @dshq/probe</code></td>
    </tr>
  </tbody>
</table>

> 安装面板只需要 `@dshq/dsh-plugin`，其余包会作为依赖自动装上。

## 看效果

装进 DSH 后，你看到的就是这些页面。

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/console-tour.png" alt="dshq 控制台巡览：概览、插件详情、版本矩阵、企业策略" width="100%" />

插件详情里可以看到一次体检的完整证据链：

<table>
  <tr>
    <td width="50%"><img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/console-graph.png" alt="依赖图" /></td>
    <td width="50%"><img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/console-effects.png" alt="副作用清单" /></td>
  </tr>
  <tr>
    <td align="center"><sub>依赖图：插件 / 服务 / 工具 / 事件 / 命令 / UI</sub></td>
    <td align="center"><sub>副作用清单：每一项是否被回收，0 残留才是 clean</sub></td>
  </tr>
</table>

---


---

<a id="visual-quickstart"></a>

## 三步上手（推荐：在 DSH 里可视化使用）

> 大多数用户不需要记命令。装上面板，重启 DSH，点「运行体检」，拿到可复现的质量报告和 clean / broken 判定。

### 1. 安装 DSHQ 面板

在 DSH 桌面版里点 **插件 → 添加插件**，输入包名安装：

```text
@dshq/dsh-plugin
```

> `@dshq/dsh-plugin` 自带 `dsh.bundle` 清单；用「添加插件」或 `dsh plugin add` 安装后会自动挂载，不需要再手改 `cordis.patch.yml`。

或者用命令行：

```bash
dsh plugin --profile desktop add @dshq/dsh-plugin
```

> 插件市场里搜 `DSHQ` 也能找到（收录后）。装完重启 DSH 即可。

**从源码开发**（改代码时用）：

```bash
npm install
npm run build
node scripts/desktop-panel.mjs install
```

### 2. 重启 DeepSeek Harness，打开 DSHQ

重启后，在「设置 → DSHQ」或侧边栏打开面板。面板会自动拉起本地控制台（`127.0.0.1:4322`），不需要手动开终端；第一次打开可能需要约 20 秒。

### 3. 点「运行体检」

你会看到：

- workspace 总分、趋势和维度得分
- 每个插件的 **clean / warning / broken** 徽章
- 依赖图、副作用清单、场景 trace、版本矩阵、问题与修复建议
- 一键「重新体检」和「运行版本矩阵」

<p align="center"><img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/console-plugin-detail.png" alt="运行体检后的插件详情：分数、依赖图、副作用与问题" width="100%" /></p>
<p align="center"><sub>运行体检后，点进任意插件，就能看到完整证据链——依赖图、副作用、场景 trace、问题与矩阵。</sub></p>

> 面板没出现或需要卸载？见 [DSH 面板安装与开发](https://github.com/Seramys/dshq/blob/main/docs/panel.md)。
>
> 更习惯命令行？直接跳到 [CLI 快速开始](https://github.com/Seramys/dshq#cli-quickstart)。日常使用不需要它。

---


---

<a id="visual-console"></a>

## 可视化控制台

面板里打开的就是这个控制台。

`packages/web` 是 Vite + React 的控制台，设计语言与桌面端保持一致：`#f5f6fa` 画布、白色 surface、`#ecedf2` 边框、`#635BFF → #8B7BFF` 品牌渐变、Inter / Segoe UI / PingFang SC 字体。

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/console-pages.zh.png" alt="可视化控制台，七个页面" width="100%" />

端口约定：

- `4321` — `npm run dev:web` 开发服务器
- `4322` — `dshq inspect` 本地控制台
- `4323` — registry

### 实时体检模式

`dshq inspect` 不带 `--report` 时默认走真实 DSH：

```powershell
node packages/cli/dist/index.js inspect --profile desktop --matrix 0.2.2-rc.5,0.3.0
```

- 每 5 秒扫描一次 profile；发现新插件或版本变化就自动排队体检，并把版本矩阵一起跑完。
- 结果缓存在 `~/.dshq/cache/inspect-desktop.json`；刷新页面不会重复启动 DSH。
- `GET /api/status` 给出进度；`POST /api/run` 触发全量体检或指定版本的矩阵。
- `--runtime-mode mock` 只用于快速预览，页面上会明确标注「模拟模式（非真实数据）」。
- 传了 `--report <file>` 则退化为只读那一份固定报告。

### 主题与快捷键

- 浅色 / 深色主题，跟随或手动切换。
- 减少动画（`prefers-reduced-motion` 也会生效）。
- `⌘K` / `Ctrl+K` 打开命令面板，直接跳页面或插件。
- 嵌入 DSH 面板时，会根据宿主侧栏状态自动切换顶部 / 侧边导航；窄 iframe 优先顶部。

---


---

<a id="views"></a>

## 五个视图，回答五个问题

打开面板，不用先学概念；五个视图对应五个问题：

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/five-views.zh.png" alt="五个视图，回答五个问题" width="100%" />

> 开发者可以在 CLI 里调用同一套能力，命令见 [命令地图](https://github.com/Seramys/dshq#命令地图)。

---


---



<a id="cli-quickstart"></a>
<a id="real-dsh"></a>

## CLI 快速开始（开发者 / CI）

> 只想在 DSH 里可视化使用，上面的三步就够了。下面是开发者、CI 和批量体检的入口。

**环境**：Node ≥ 20；真实 DSH 需要 Node ≥ 24.9；npm ≥ 10；Windows / macOS / Linux。

```bash
git clone https://github.com/Seramys/dshq.git
cd dshq
npm install
npm run build
```

```bash
# 干净插件：100 / clean
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested

# 泄漏插件：69 / broken（1 error + 3 warn）
node packages/cli/dist/index.js doctor --plugin examples/leaky-plugin --allow-untested
```

```bash
# 报告 + HTML + 徽章
node packages/cli/dist/index.js doctor --plugin examples/clean-plugin --allow-untested --out dshq-report.json
node packages/cli/dist/index.js report --report dshq-report.json --out report.html
node packages/cli/dist/index.js badge --report dshq-report.json --out badge.svg
```

```powershell
# 真实 DSH（Windows PowerShell）
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested

# 扫描已装插件
node packages/cli/dist/index.js check --profile desktop --real --allow-untested
```

完整逐步示例、flag、环境变量、scan / matrix / profile / inspect 见 **[docs/cli.md](https://github.com/Seramys/dshq/blob/main/docs/cli.md)**。

---


<a id="cli-demo"></a>

## 开发者：一条命令跑完

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/terminal.png" alt="dshq doctor 真实输出：clean 100，leaky 69" width="100%" />

<p align="center"><sub>真实输出：<code>clean-plugin</code> 100 分 clean，<code>leaky-plugin</code> 69 分 broken（1 error + 3 warn）。完整输出见 <a href="https://github.com/Seramys/dshq/blob/main/docs/cli.md">docs/cli.md</a>。</sub></p>

---

## 命令地图

| 命令 | 作用 |
|---|---|
| `dshq scan --list-profiles` | 列出本机 DSH profiles |
| `dshq scan --profile <name>` | 列出 profile 里装了哪些第三方插件 |
| `dshq check --profile <name>` | 扫描 profile，并对每个插件跑 doctor |
| `dshq init <dir>` | 生成能通过 doctor 与契约测试的插件骨架 |
| `dshq dev --plugin <dir>` | 监听插件目录，保存即重跑体检 |
| `dshq test:contract --plugin <dir>` | 最小插件契约测试（manifest/apply/卸载/重复注册） |
| `dshq publish:check --plugin <dir>` | 发布前一条命令判断能不能发 |
| `dshq doctor --plugin <dir>` | 图谱、effect、生命周期、规则、评分（默认 mock runtime） |
| `dshq doctor --plugin <dir> --real` | 在真实 DSH 进程里加载 / 卸载插件 |
| `dshq doctor --matrix 0.2.3,0.3.0` | 附带 DSH 版本矩阵 |
| `dshq doctor --scenario "scenarios/*.yaml"` | 体检时跑场景 |
| `dshq test --scenario <glob>` | 只跑场景，输出 PASS/FAIL |
| `dshq matrix --dsh 0.2.3,0.3.0` | 单独跑矩阵 |
| `dshq compose <dirs...> --dry-run` | 静态对比一组插件的声明面冲突（毫秒级） |
| `dshq compose <dirs...>` | 共享 mock 上下文里真跑 apply()，找跨插件注册冲突 |
| `dshq compose <dirs...> --mode real` | 真实 DSH 进程里加载整组插件 |
| `dshq compose --from-profile <name>` | 直接组合测试本机 profile 里已装的第三方插件 |
| `dshq compose npm:pkg@ver gh:owner/repo` | 组合远程插件：下载到临时沙箱，不碰本机 profile |
| `dshq inspect` → 组合页签 | 在控制台里选插件、模式和 DSH 版本，可视化下发组合测试 |
| `dshq compose ... --check` | CI 门禁：非 pass 退出 1，输出 Markdown 摘要 |
| `dshq compose-diff <old> <new>` | 对比两次组合报告，标出回归与修复 |
| `dshq trust add <spec>` | 审阅远程来源（绑定内容摘要），T1 仍需沙箱 |
| `dshq compose ... --policy <file>` | 企业策略：通过率、禁止能力、强制隔离、fake 服务 |
| `dshq compose ... --publish <registry>` | 发布组合报告，得到分享页与托管徽章 |
| `dshq compose-recommend --plugins a,b` | 在 registry 里找包含这些插件的已验证组合 |
| `dshq cache clear` | 清理组合结果缓存（key 含内容摘要/版本/隔离） |
| `dshq compose ... --concurrency <n>` | 并行跑多个已缓存版本 |
| `dshq compose ... --policy-preset strict` | 执行前能力拦截（strict/balanced/permissive） |
| `dshq policy show` / `policy validate` | 查看生效策略与来源、校验策略文件 |
| `dshq compose --reproduce <report>` | 按报告里记录的输入原样重跑 |
| `dshq verify-report <report>` | 校验报告哈希并比较环境指纹 |
| `dshq compose ... --chunk <n>` | 大组合分批执行，合并冲突并给出保留/去掉建议 |
| 服务补齐四层 | 底座已有 → 单包 → 最轻 bundle → fake，逐项写进报告 |
| `dshq compose --profile-scan` | 扫本机 profile 全部第三方插件做组合 |
| 控制台组合页 | 冲突图 + 一键按建议保留 |
| DSH 面板 | 「组合」页签 + `dshq_compose` 工具（交给控制台队列执行） |
| `node scripts/smoke-compose.mjs` | 组合测试端到端自检（8 项，无需 Docker） |
| `node scripts/real-corpus.mjs` | 真实插件语料库回归（真跑 DSH；每周 CI 定时跑） |
| 控制台右上角 / 设置-关于 | 有新版本时出现「更新」；设置里可手动检查并下载 |
| GitHub Action `mode: compose` | PR 里跑组合矩阵、评论、基线回归与徽章发布 |
| `dshq profile --report <json>` | 聚合 trace 的耗时、token、成本 |
| `dshq report --report <json> --out <html>` | 生成独立 HTML 报告 |
| `dshq badge --report <json> --out <svg>` | 生成 SVG 徽章 |
| `dshq inspect` | 启动本地控制台；`--report` 读固定报告，否则扫描真实 profile |
| `dshq registry publish --report <json>` | 发布到 registry |
| `dshq registry list` | 列出 registry 里的插件 |

> 完整 flag、环境变量、scan / matrix / profile 见 **[docs/cli.md](https://github.com/Seramys/dshq/blob/main/docs/cli.md)**。

---

## 工作原理

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/architecture.png" alt="dshq 架构：外部 runner 是法官，插件是仪表盘，core 是法典" width="100%" />

**外部 runner 是法官，DSH 插件是仪表盘，`@dshq/core` 是法典。** 插件只做观察和触发；加载 / 卸载、矩阵、CI 判定都在独立进程里完成——测「卸载插件」的代码不能住在被测插件里，这是自卸载悖论。

探针、证据强度、mock runtime、插件契约见 **[docs/architecture.md](https://github.com/Seramys/dshq/blob/main/docs/architecture.md)**。

---

## 规则与评分

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/quality-model.png" alt="dshq 评分模型：四个维度、三档徽章" width="100%" />

- **clean**：无 observed error、score ≥ 90、所有维度 tested（或 `--allow-untested`）
- **warning**：无 error、70 ≤ score < 90
- **broken**：有 error，或 score < 70

完整规则清单、评分公式、证据强度、`inferred` 的严格模式见 **[docs/rules.md](https://github.com/Seramys/dshq/blob/main/docs/rules.md)**。

---

## 报告与徽章

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/badge-clean.svg" alt="dshq clean badge" />

```bash
node packages/cli/dist/index.js registry publish --report dshq-report.json --url http://127.0.0.1:4323
```

完整 report JSON、badge 用法、registry 发布见 **[docs/report.md](https://github.com/Seramys/dshq/blob/main/docs/report.md)**。

---

## Registry 与企业策略

`packages/registry` 是零依赖的 Node HTTP 服务：报告存储、SVG 徽章、allowlist、最低分、clean 门槛、审计日志，全部通过 HTTP 契约暴露；生产可替换为 Postgres / D1。

HTTP 端点、企业策略、存储、硬隔离、RBAC 见 **[docs/registry.md](https://github.com/Seramys/dshq/blob/main/docs/registry.md)**。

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
      - uses: Seramys/dshq@v2
        with:
          plugin: .
          profile: web
          matrix: "0.2.3,0.3.0"
          fail-on: error
```

完整 action 输入、PR 评论、仓库内 CI 见 **[docs/ci.md](https://github.com/Seramys/dshq/blob/main/docs/ci.md)**。

---

## 示例插件

```text
examples/
  clean-plugin/     # mock 正常插件：tool + service + event + effect + command
  leaky-plugin/     # mock：缺服务、setInterval、globalThis、addEventListener
  broken-plugin/    # mock：自环、缺服务、dispose 抛错、exec
  real-plugin/      # 真实 DSH 正常插件（已构建 JS 入口）
  real-leaky/       # 真实 DSH 泄漏插件（timer + global）
  real-child/       # 父插件 + 动态挂载子插件（用于验证子插件事件）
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

真实 DSH 示例：

```powershell
$env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"
node packages/cli/dist/index.js doctor --plugin examples/real-plugin --real --allow-untested
node packages/cli/dist/index.js doctor --plugin examples/real-leaky --real --allow-untested
```

---

## 仓库结构

```text
dshq/
├── packages/
│   ├── core/          # 类型、分析、mock runtime、真实 DSH adapter、规则、评分、报告
│   ├── probe/         # 注入真实 DSH profile 的探针，记录生命周期与 effect 标签
│   ├── cli/           # doctor / test / matrix / profile / report / badge / inspect / registry
│   ├── web/           # Vite + React 控制台
│   ├── registry/      # 零依赖 registry + 企业策略 + 审计
│   └── dsh-plugin/    # DSH server + client 两半
├── examples/          # clean / leaky / broken / real 插件与场景
├── brand/             # 品牌资产与 README 视觉源文件
├── docs/              # 设计文档、GitHub 仓库元信息
├── assets/readme/     # README 使用的 PNG / SVG
├── action.yml         # GitHub composite action
└── .github/workflows/ # 本仓库 CI
```

---

## 开发与测试

```bash
npm install
npm run build
npm test
npm run typecheck
```

- `npm test`：74 个测试通过，1 个真实 DSH 集成测试默认跳过。
- 真实 DSH：`$env:DSHQ_TEST_REAL="1"; $env:DSHQ_DSH_CACHE="D:/dshq/.dshq/cache"; npx vitest run packages/core/tests/real-dsh.test.ts`
- 重新生成 README 截图：`node scripts/capture-readme.mjs`（需要 Chrome + `npm run dev:web`）。

完整测试、视觉回归、包说明见 **[docs/testing.md](https://github.com/Seramys/dshq/blob/main/docs/testing.md)**。

---

## 路线图

<img src="https://cdn.jsdelivr.net/gh/Seramys/dshq@main/assets/readme/roadmap.zh.png" alt="dshq 路线图" width="100%" />

---

## FAQ / 故障排查

<details>
<summary><b>为什么不能只装一个 DSH 插件？</b></summary>

自卸载悖论：测「卸载插件」的代码不能住在被测插件里。坏插件还会拖垮进程，CI 需要 exit code，版本矩阵必须启动不同 DSH 进程。

</details>

<details>
<summary><b>`--real` 需要什么？</b></summary>

Node ≥ 24.9、可用的 `@deepseek-ai/dsh`、以及插件的已构建 JS 入口（`main` / `module` 指向 `.js` / `.mjs` / `.cjs`）。

</details>

<details>
<summary><b>为什么 clean 徽章要求版本矩阵？</b></summary>

没有矩阵时 `compatibility` 是 `untested`，分数可能很高但不代表跨版本可用。要么跑 `--matrix`，要么显式接受 `--allow-untested`。

</details>

<details>
<summary><b>dshq 能跑不可信插件吗？</b></summary>

不建议。MVP 是 best-effort 隔离：临时 workspace、临时 DSH home、默认禁网、超时、kill 进程树；它**不是安全边界**。

</details>

更多问题（控制台演示数据、Windows 环境变量、远程 registry、OIDC）见 **[docs/faq.md](https://github.com/Seramys/dshq/blob/main/docs/faq.md)**。

---

## 安全与限制

- **真实运行默认自动选择执行环境**（`--isolation auto`）：Docker → WSL2 → best-effort 依次探测，用的是哪一层写进 `isolationBackend`。都没有时才退回 best-effort：临时 workspace、临时 DSH home、默认禁网、资源 / 时间限制、kill 进程树，并写一条降级警告。
- **显式指定后端**：`--isolation docker`、`--isolation wsl` 或 `--isolation best-effort`。显式选择的环境不可用时直接报错，不会静默降级；控制台在每次运行前弹窗确认并当场探测。`--sandbox` 保留为 `--isolation auto` 的别名。
- **三层阶梯**（与 Codex / Dev Containers 同思路）：

  | 层 | 条件 | 隔离手段 | 报告 |
  | --- | --- | --- | --- |
  | 1 | Docker / Podman daemon 可用 | 容器：只读挂载、`--cap-drop ALL`、断网、CPU/内存/进程限额 | `isolation: sandbox` |
  | 2 | WSL2 + bubblewrap | VM + 命名空间：只读根、独立 PID/NET | `isolation: sandbox` |
  | 2b | WSL2，bwrap 装不上 | 退回 util-linux `unshare`（Ubuntu 自带） | `isolation: sandbox` |
  | 3 | 都没有 | 退回 best-effort，并写一条 `runtime/sandbox` 警告 | `isolation: best-effort` |

- 用 `dshq sandbox doctor` 查看当前机器命中哪一层、以及为什么降级。
- **沙箱内会装一份 Linux 版 DSH**：宿主的 `dsh.cmd` 在容器 / WSL 里无法执行；Docker 用命名卷缓存（避免 Windows bind mount 的 `rename` EACCES），WSL 用发行版内的缓存目录。
- **仍然不是 Firecracker 级边界**：同一内核的容器逃逸风险存在；对"跑第三方插件"够用，对"跑恶意代码"需要更强的 microVM。
- **报告默认不脱敏**路径中的用户名；发布前请检查。
- **不要在 CI 里对不受信任的 PR 自动执行 `--allow-network`**。
- 默认 runtime 是 Cordis 形状的 mock；`--real` 会启动真实 DSH 进程。

---

## 贡献

欢迎三类贡献：

1. **规则**：新增规则需要 ground truth 和至少两个示例插件；在 issue 里说清楚「误报怎么排除」。
2. **示例**：新的 clean / leaky / broken 插件、场景 YAML、真实插件适配。
3. **文档与视觉**：README、翻译、控制台截图、品牌资产。

提交前请跑：

```bash
npm run build
npm test
npm run typecheck
```

> `schema v1` 已冻结；新增字段走 minor，breaking 走 v2。规则 ID 一旦发布不复用。

---

## License

MIT — 随便用，随便改，随便造。见 [LICENSE](https://github.com/Seramys/dshq/blob/main/LICENSE)。

---

<div align="center">

**会写 DSH 插件的人很多，敢让插件上生产的人很少。**<br>
dshq 让后者变多。

<sub>MIT License © dshq contributors</sub>

</div>

---

## English

**dshq** is the health-check center for DeepSeek Harness (DSH) plugins: doctor, test, inspect, profile, certify. Read the full [English README](https://github.com/Seramys/dshq/blob/main/README.en.md).

**Other languages:** [中文](https://github.com/Seramys/dshq/blob/main/README.md) · [日本語](https://github.com/Seramys/dshq/blob/main/README.ja.md) · [한국어](https://github.com/Seramys/dshq/blob/main/README.ko.md) · [Español](https://github.com/Seramys/dshq/blob/main/README.es.md)
