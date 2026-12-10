# dshq v2.0.0

这一版把 dshq 从「单插件体检」扩成「一组插件能不能一起活」。

`dshq doctor` 回答的是：**这个插件**卸载干净吗？
`dshq compose` 回答的是：**这一组插件**一起装，还能不能活。

单插件干净 ≠ 组合干净。两个插件各自都能优雅卸载，不代表它们不会抢同一个
`tool` / `service` / `command` / `ui` 名字。2.0.0 把组合问题变成可执行、可复现、
可进 CI 的判定：三层阶梯（static / mock / real）、跨插件注册冲突、最小失败集、
版本矩阵、服务闭包、策略门禁、审计与签名，以及控制台、DSH 面板和 GitHub Action
里的完整体验。

## 快速上手

```bash
# 一组本地插件
dshq compose ./plugins/a ./plugins/b ./plugins/c

# 直接组合 npm / GitHub 上的插件，不用先装进本机 DSH
dshq compose npm:dsh-cost@0.1.0 npm:dsh-ocr@2.1.0
dshq compose gh:someone/dsh-plugins#main

# 直接测本机 profile 里已装的全部第三方插件
dshq compose --from-profile web
```

远程源（npm / GitHub / tarball）会被下载到独立的临时沙箱目录，测完即删，用户
的 profile 和 home 完全不被触碰。远程源默认走 `static`（不执行陌生代码），要跑
mock / real 必须显式指定，且必须有可用的沙箱后端。

## 三层阶梯

| 模式 | 命令 | 执行什么 | 单次成本 | 证据等级 | 适合 |
|---|---|---|---|---|---|
| **static** | `--dry-run` | 只读每个插件的声明面，找跨插件重名 | 毫秒级 | inferred | CI、保存钩子、快速预检 |
| **mock**（默认） | `--mode mock` | 在共享的模拟 Cordis 上下文里逐个执行 `apply()`，观测真实注册面 | 秒级/插件 | observed | 本地开发、PR 门禁、二分收敛 |
| **real** | `--mode real` | 真实 DSH 进程里安装并加载整组插件 | 分钟级 | observed | 发布前最终确认、平台验收 |

三层递进：static 先过滤明显的名字撞车；mock 真跑代码，能发现动态注册；real 只做
最终权威验证。先 mock 收敛，再 real 确认最小集，不要把 real 用在全组合扫描上。

典型输出：

```
dshq compose  mock · 3 plugins · 2.0s
verdict conflict

  ok  demo-a@1.0.0  effects 1  leaked 0
  ok  demo-b@1.0.0  effects 1  leaked 0
  ok  demo-c@1.0.0  effects 1  leaked 0

conflicts
  tool fs.read  ← demo-a, demo-b

minimal failing set: demo-a, demo-b
```

- `minimal failing set`：对失败组合做删减收敛，得到「去掉任何一个都不再失败」的子集。
- `passing subset`（`--grow`）：按输入顺序贪心加入，得到一个能通过的子集。
- verdict：`pass`（0）、`conflict` / `broken` / `degraded`（1）、策略或隔离拒绝（3）。

## 这一版新增了什么

### 组合测试

- `dshq compose`：static / mock / real 三层阶梯；跨插件注册冲突、最小失败集、贪心可用子集。
- 远程源：`npm:pkg@ver`、`gh:owner/repo#ref`、`.tgz`，下载到临时沙箱，不碰本机 profile。
- `--from-profile` / `--profile-scan`：直接组合本机 profile 已装的第三方插件。
- `--chunk <n>`：大组合分批执行，跨批合并冲突并给出保留/去掉建议。
- `--concurrency <n>`：并行跑已缓存的 DSH 版本。

### 版本矩阵

- `--dsh-version` / `--dsh latest,alpha` / semver 范围；tag 先解析成精确版本再下载执行。
- 每个版本按自己的 `engines.node` 选 Node；声明不兼容标 `incompatible`，不启动。

### 服务闭包

- 扫描 DSH 安装生成「服务 → 提供者包」索引，按插件 `inject` 补齐单包 provider。
- 服务补齐按四层阶梯进行：底座已有 → 单包 → 最轻 bundle → fake，逐项写进报告。
- probe 在真实进程里逐服务确认就绪，报告写明 `real / fake / missing`。

### 安全与隔离

- 真实运行默认 `--isolation auto`：Docker → WSL2 → best-effort 依次探测，用了哪层写进 `isolationBackend`。
- 显式 `--isolation docker|wsl|best-effort` 不可用时直接报错，不再静默降级；`--sandbox` 保留为 `--isolation auto` 的别名。
- 远程源 mock / real 没有沙箱后端时失败关闭（exit 3），不再悄悄跑在宿主上。
- 沙箱：断网、插件只读、假 HOME、环境白名单、不挂 `~/.ssh` / `~/.dsh`。
- WSL 只接受 bubblewrap 冒烟通过；`unshare` 兜底已下线。
- 能力台账：`fs` / `process` / `network` 等越权行为在 mock 里可见并写进报告。

### 治理

- `dshq trust add/list/remove`：信任绑定内容摘要，摘要变化自动降级。
- `dshq policy show/validate` + `strict` / `balanced` / `permissive` 预设；预设 → 用户级 → 项目级合并。
- 执行前能力拦截：策略禁止的能力在启动前被检出即拒绝（exit 3）。
- 审计：每次组合追加到 `~/.dshq/audit/compose.jsonl`。
- `--sign`：Ed25519 签名报告。

### 可复现

- 报告带 `reproduce` 清单（来源摘要、版本、环境指纹、策略快照、命令）与内容哈希。
- `dshq compose --reproduce <report>` 原样重跑；`dshq verify-report` 校验哈希与环境。

### 作者工作台

- `dshq init`：生成无需构建、开箱通过 doctor 与契约测试的插件骨架。
- `dshq dev`：保存即重跑体检。
- `dshq test:contract`：最小插件契约测试（manifest / apply / 卸载 / 重复注册）。
- `dshq publish:check`：发布前一条命令判断能不能发。

### 分发与可视化

- registry：组合报告存储、分享页、托管徽章、`/api/compose/verify` 嵌入查询。
- `dshq compose-recommend`：在 registry 里找包含指定插件的已验证组合。
- 控制台「组合」页：来源 / 模式 / 版本选择、SSE 实时进度、冲突图、一键按建议保留。
- DSH 面板：`dshq_compose` 工具，交给控制台队列执行。
- GitHub Action `mode: compose`：PR 评论、基线回归、徽章发布。
- 控制台右上角 / 设置 → 关于：有新版本时出现「更新」，也可手动检查并下载。

## 在 GitHub Action 里用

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
          baseline: baseline/compose.json   # 可选：上一次的组合报告
```

- 逐版本下载对应 DSH 并执行；远程插件无沙箱后端会直接拒绝（exit 3）。
- PR 评论包含版本矩阵、冲突、最小失败集、策略违规与分享 / 徽章链接。
- `baseline` 存在时自动跑 `compose-diff`，只有引入回归才让 action 失败。
- 报告目录（每个版本一份 + `compose.json`）作为 `dshq-compose` artifact 上传。

## 性能

| 场景 | 冷跑 | 热缓存 |
|---|---|---|
| 真机矩阵（单版本） | 22.9s | 0.9s |
| 真机矩阵（两版本，串行） | 39.8s | 0.9s |
| 真机矩阵（两版本，并行） | 27.7s | 0.9s |
| mock（单插件） | 0.95s | 0.87s |

## 从 0.1.x 升级

- npm 包统一升到 `2.0.0`：`npm i -g @dshq/cli@latest`，DSH 面板升级到 `@dshq/dsh-plugin@2.0.0`。
- GitHub Action 主版本号进入 v2：新配置用 `Seramys/dshq@v2` / `badge.yml@v2`；`@v1` 留在 1.x 线，不会失效。
- `--sandbox` 现在是 `--isolation auto` 的别名；要固定后端请显式传 `--isolation docker|wsl|best-effort`，不可用时直接失败而不是降级。
- 远程源在 mock / real 下必须有沙箱后端，否则 exit 3；只做静态检查请用 `--dry-run`。
- 报告结构仍是 `schemaVersion: 1`，doctor 报告与 1.x 兼容；compose 报告是新增的 `CompositionReport`。

## 修复

- `badge.yml` 调 action 时漏传 `fail-on`，action 按默认 `error` 提前退出，调用方的 `fail-on` 设置（如 `broken`）根本不生效；现在 gate 步骤固定 `fail-on: never`，统一由后面的退出码步骤判定。
- mock 运行时的 `ctx.inject(deps, cb)` 回调没有收到 scoped context，标准写法 `ctx.inject(deps, (scoped) => scoped.effect(...))` 会在 mock 里崩成 `undefined.effect`，把正常插件误判成 broken；现在回调收到和真实 Cordis 一样的子 context，生成器写法的 `yield` disposer 也会被正确收集。
- `ComposeRunner.get/list` 异步化后服务端漏 `await`，导致 `/api/compose` 返回 `{}`。
- 报告哈希在 CLI 补充 `trustGrade` / `policy` 之后失效；改为输出前最后计算。
- 分批模式的报告缺少 `reproduce`，导致无法 `--reproduce` / `--publish`。
- 真实模式在 `web` 模板下会因 webserver 固定端口 3080 被占用而整树启动失败；闭包底座改为 `sdk` + `initialize` 握手。
- 真实体检的 profile 里，workspace 内依赖（`@dshq/core` 等）尚未发布时 `pnpm` 无法解析，误报 "pnpm failed"；改为按路径打包成 tgz 安装。
- `plugin add` 冷装在 Windows bind mount 上要 10 分钟以上，5 分钟预算必然误判失败；预算改为 15 分钟，超时明确报 `timed out` 并删除容器（此前只杀 docker 客户端，容器会残留）。
- 真实快照的 effect 标签（`tools.register()`）不含注册参数，注册两个不同工具会被误报成「重复注册」；真实模式不再做标签级重复判定，同名冲突由 DSH 自身的 `already registered` 错误覆盖。
- pnpm store 改放命名卷跨运行复用，重复体检不再每次在 bind mount 上重新解包 700MB 依赖。

## 验证

- CI：Ubuntu + Windows，`npm ci` → `npm run build` → `npm run typecheck` → `npm test`。
- composite action 自测、matrix smoke（mock）、package dry-run 均在 CI 中执行。
- 文档：[组合测试](https://github.com/Seramys/dshq/blob/main/docs/compose.md) ·
  [插件作者工作台](https://github.com/Seramys/dshq/blob/main/docs/authoring.md) ·
  [命令行参考](https://github.com/Seramys/dshq/blob/main/docs/cli.md) ·
  [变更记录](https://github.com/Seramys/dshq/blob/main/CHANGELOG.md)
