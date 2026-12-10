# Changelog

## 2.0.0 — 组合测试

这一版把 dshq 从「单插件体检」扩到「一组插件能不能一起活」。

### 新增

**组合测试**

- `dshq compose`：static / mock / real 三层阶梯，跨插件注册冲突、最小失败集、贪心可用子集。
- 远程源：`npm:pkg@ver`、`gh:owner/repo#ref`、`.tgz`，下载到临时沙箱，不碰本机 profile。
- `--from-profile` / `--profile-scan`：直接组合本机 profile 已装的第三方插件。
- `--chunk <n>`：大组合分批执行，跨批合并冲突并给出保留/去掉建议。

**版本矩阵**

- `--dsh-version` / `--dsh latest,alpha` / semver 范围；tag 先解析成精确版本再下载执行。
- 每个版本按自己的 `engines.node` 选 Node；声明不兼容标 `incompatible`，不启动。
- `--concurrency <n>`：并行跑已缓存版本。

**服务闭包**

- 扫描 DSH 安装生成「服务 → 提供者包」索引，按插件 `inject` 补齐单包 provider。
- probe 在真实进程里逐服务确认就绪，报告写明 `real / fake / missing`。

**安全**

- 远程源 mock/real 无沙箱后端时失败关闭（exit 3），不再静默降级到宿主。
- 沙箱：断网、插件只读、假 HOME、环境白名单、不挂 `~/.ssh` / `~/.dsh`。
- WSL 只接受 bubblewrap 冒烟通过；`unshare` 兜底已下线。

**治理**

- `dshq trust add/list/remove`：信任绑定内容摘要，摘要变化自动降级。
- `dshq policy show/validate` + `strict/balanced/permissive` 预设；预设 → 用户级 → 项目级合并。
- 执行前能力拦截：策略禁止的能力在启动前被检出即拒绝（exit 3）。
- 审计：每次组合追加到 `~/.dshq/audit/compose.jsonl`。
- `--sign`：Ed25519 签名报告。

**可复现**

- 报告带 `reproduce` 清单（来源摘要、版本、环境指纹、策略快照、命令）与内容哈希。
- `dshq compose --reproduce <report>` 原样重跑；`dshq verify-report` 校验哈希与环境。

**作者工作台**

- `dshq init`：生成无需构建、开箱通过 doctor 与契约测试的插件骨架。
- `dshq dev`：保存即重跑体检。
- `dshq test:contract`：最小插件契约测试。
- `dshq publish:check`：发布前一条命令判断能不能发。

**分发与可视化**

- registry：组合报告存储、分享页、托管徽章、`/api/compose/verify` 嵌入查询。
- `dshq compose-recommend`：在 registry 里找包含指定插件的已验证组合。
- 控制台「组合」页：来源/模式/版本选择、SSE 实时进度、冲突图、一键按建议保留。
- DSH 面板：`dshq_compose` 工具，交给控制台队列执行。
- GitHub Action `mode: compose`：PR 评论、基线回归、徽章发布。

### 性能

| 场景 | 冷跑 | 热缓存 |
|---|---|---|
| 真机矩阵（单版本） | 22.9s | 0.9s |
| 真机矩阵（两版本，串行） | 39.8s | 0.9s |
| 真机矩阵（两版本，并行） | 27.7s | 0.9s |
| mock（单插件） | 0.95s | 0.87s |

### 修复

- `badge.yml` 调 action 时漏传 `fail-on`，action 按默认 `error` 提前退出，调用方的 `fail-on` 设置（如 `broken`）根本不生效；现在 gate 步骤固定 `fail-on: never`，统一由后面的退出码步骤判定。
- mock 运行时的 `ctx.inject(deps, cb)` 回调没有收到 scoped context，标准写法 `ctx.inject(deps, (scoped) => scoped.effect(...))` 会在 mock 里崩成 `undefined.effect`，把正常插件误判成 broken；现在回调收到和真实 Cordis 一样的子 context，生成器写法的 `yield` disposer 也会被正确收集。
- `ComposeRunner.get/list` 异步化后服务端漏 `await`，导致 `/api/compose` 返回 `{}`。
- 报告哈希在 CLI 补充 `trustGrade`/`policy` 之后失效；改为输出前最后计算。
- 分批模式的报告缺少 `reproduce`，导致无法 `--reproduce` / `--publish`。
- 真实模式在 `web` 模板下会因 webserver 固定端口 3080 被占用而整树启动失败；闭包底座改为 `sdk` + `initialize` 握手。
- 真实体检的 profile 里，workspace 内依赖（`@dshq/core` 等）尚未发布时 `pnpm` 无法解析，误报 "pnpm failed"；改为按路径打包成 tgz 安装。
- `plugin add` 冷装在 Windows bind mount 上要 10 分钟以上，5 分钟预算必然误判失败；预算改为 15 分钟，超时明确报 `timed out` 并删除容器（此前只杀 docker 客户端，容器会残留）。
- 真实快照的 effect 标签（`tools.register()`）不含注册参数，注册两个不同工具会被误报成「重复注册」；真实模式不再做标签级重复判定，同名冲突由 DSH 自身的 `already registered` 错误覆盖。
- pnpm store 改放命名卷跨运行复用，重复体检不再每次在 bind mount 上重新解包 700MB 依赖。
