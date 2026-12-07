# dshq：DSH 插件质量平台 — 设计文档

- 日期：2026-12-06
- 状态：Draft，待批准
- 产品代号：`dshq`（DSH Quality）
- 一句话：**DSH 插件的体检中心**——doctor、test、inspect、profile、certify。

---

## 1. 意图与为什么

DSH（DeepSeek Harness）已经是 29 万 star、GitHub `dsh-plugin` topic 下约 3.7 万个仓库的生态。但生态缺一层“插件质量与治理”：

- 插件作者不知道自己的插件卸载干不干净、依赖全不全、升级 DSH 后还能不能用。
- 平台团队没有兼容性矩阵、没有质量分、没有白名单。
- 企业不敢把 DSH 放进生产：没有审计、没有沙箱、没有私有 registry。

`dshq` 不做插件市场（那已经拥挤），做**插件质量的执行层、数据层和标准层**：

1. **执行**：一条命令跑完依赖图、effect 泄漏、生命周期、HMR、版本矩阵。
2. **数据**：跨插件的质量数据，形成行业基准。
3. **标准**：一套公开的 report schema 和 badge，成为 README、registry、采购清单里的默认字段。

## 2. 目标 / 非目标 / 反目标

### 目标

- 插件作者 5 分钟内知道“我的插件干不干净”。
- 平台团队一键得到一组插件的兼容性矩阵和质量分。
- 企业能私有化部署：白名单、RBAC、审计、沙箱、成本。
- 报告和徽章可被 CI、registry、采购流程引用。
- 核心开源，形成社区规则生态。

### 非目标

- 不做 agent 任务评测（那是另一个产品 `dsh-eval`）。
- 不做插件目录/市场（已有多个）。
- 不做模型推理/调度。
- 不做通用 APM。
- 不修改 DSH 核心；只做插件、CLI 和外部 runner。

### 反目标（即使技术可行也不做）

- 不做“安装后自动上传插件代码/数据到云端”。
- 不做“静默执行任意插件代码”的工具；必须显式同意 + 沙箱。
- 不做“只有 UI、没有可复现 CLI”的产品；CI 是第一位。
- 不做“绑定某个 DSH 版本”的工具；跨版本是核心价值。

## 3. 用户与场景

### 3.1 插件作者

- 场景：写完 `dsh-weather`，想知道卸载后有没有残留、DSH 升级后还能不能用。
- 入口：`npx dshq doctor`、GitHub Action、README 徽章。
- 成功：5 分钟拿到报告，按 fix 建议改完，徽章变绿。

### 3.2 平台工程师

- 场景：公司要用 30 个插件，想知道哪些能上、哪些有风险。
- 入口：私有 registry + 批量 `dshq matrix` + 质量分。
- 成功：一份可审批的插件清单，升级 DSH 前能预演。

### 3.3 企业架构师

- 场景：银行/政府要把 DSH 放进内网，需要审计、白名单、沙箱。
- 入口：企业控制面（私有化）。
- 成功：通过安全评审，插件变更可追溯。

### 3.4 DSH 维护者

- 场景：生态 PR 太多，质量参差。
- 入口：GitHub Action / 质量门禁。
- 成功：低质量插件在 CI 阶段被拦。

## 4. 产品形态

**一个 core，四个入口：**

| 入口 | 形态 | 谁用 | 作用 |
|---|---|---|---|
| `dshq` CLI | 开源 npm 包 | 插件作者、CI | 权威执行与判定 |
| `dsh-plugin-dshq` | DSH Web UI 面板 | 日常开发者 | 观察、触发、轻量检查 |
| GitHub Action | composite action | 仓库维护者 | PR 门禁、评论、徽章 |
| Registry / 企业控制面 | 可选 SaaS / 私有化 | 平台团队、企业 | 存储、评分、白名单、审计 |

**关键原则：**

> **外部 runner 是法官，DSH 插件是仪表盘，`@dshq/core` 是法典。**

- 外部 runner 控制进程生命周期，能做加载/卸载、HMR、版本矩阵。
- 插件只做观察、展示、手动触发；它不能判定“自己卸载干不干净”（自卸载悖论）。
- 两边共用同一套规则引擎和 report schema，保证结果一致。

## 5. 架构

```
┌─────────────────────────────────────────────────────┐
│ 外部 runner：dshq CLI / GitHub Action                │
│  - 启动干净 DSH profile                             │
│  - 加载/卸载被测插件                                 │
│  - 注入/移除服务，测 coeffects                       │
│  - 改 patch/HMR，测组合                              │
│  - 版本矩阵、沙箱、超时、资源限制                     │
│  - 产出 Report / exit code / badge                   │
└──────────────────────┬──────────────────────────────┘
                       │ 读写同一份模型
┌──────────────────────▼──────────────────────────────┐
│ @dshq/core：共享模型 + 规则引擎                       │
│ PluginGraph / EffectLedger / Scenario / Trace / Report│
└──────────────────────┬──────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────┐
│ DSH 内部插件：dsh-plugin-dshq（Inspector 面板）       │
│  - 订阅 Cordis 事件，实时图/时间线/trace             │
│  - 手动“体检当前 profile”                            │
│  - 只读观察，不作为权威判定                           │
└─────────────────────────────────────────────────────┘
```

### 5.1 组件

| 包 | 职责 |
|---|---|
| `@dshq/core` | 类型、规则引擎、图构建、报告生成、评分 |
| `@dshq/probe` | 注入被测 profile 的小插件；订阅 Cordis 事件，写 JSONL |
| `@dshq/cli` | `doctor` / `test` / `inspect` / `profile` / `matrix` / `report` / `badge` |
| `@dshq/web` | 报告查看器：图、时间线、diff、问题列表 |
| `@dshq/action` | GitHub Action 包装 CLI |
| `@dshq/registry` | 可选：存储报告、算分、发徽章、私有 registry |
| `dsh-plugin-dshq` | DSH 插件；依赖 core/cli；提供面板和触发按钮 |

### 5.2 探针（probe）如何工作

1. runner 用一个临时 DSH home + 测试 profile 启动 DSH。
2. profile 通过 patch 注入 `@dshq/probe`，它订阅：
   - 插件加载/卸载；
   - 服务注册/注销；
   - 工具/命令/事件注册；
   - effect 创建/撤销；
   - 配置变更/HMR。
3. probe 把结构化事件写到 `DSHQ_EVENT_LOG`（JSONL），同时暴露一个本地只读 HTTP 端点（可选）。
4. runner 加载被测插件 → 跑场景 → 卸载 → 读事件 → 断言 → 生成报告。
5. 进程结束，临时目录清理。

> **证据强度**：事件日志能直接证明的发现标为 `observed`；事件不足时用 context 快照 diff 推断的标为 `inferred`。`inferred` 只产生 `info`/`warn`，默认不参与 error 判定和徽章；`--strict` 才把它们升级为 error。

### 5.3 为什么探针不能替代 runner

- 自卸载悖论：测“卸载插件”的代码不能在同一个插件里。
- 崩溃隔离：坏插件会拖垮进程；runner 能保留报告和退出码。
- CI 需要 exit code；插件是长驻应用的一部分。
- 版本矩阵必须启动不同 DSH 进程。

## 6. 数据模型

所有类型用 Zod 定义，`schemaVersion` 显式版本化。

```ts
type PluginGraph = {
  nodes: Array<
    | { id: string; kind: 'plugin'; name: string; version: string }
    | { id: string; kind: 'service'; name: string }
    | { id: string; kind: 'tool'; name: string }
    | { id: string; kind: 'event'; name: string }
    | { id: string; kind: 'command'; name: string }
    | { id: string; kind: 'ui'; name: string }
  >
  edges: Array<{
    from: string
    to: string
    kind: 'dependsOn' | 'provides' | 'registers' | 'subscribes' | 'patches'
  }>
}

type EffectRecord = {
  id: string
  pluginId: string
  kind: 'service' | 'tool' | 'event' | 'command' | 'listener' | 'config'
  target: string
  createdAt: number
  revertedAt?: number
  leaked: boolean
}

type Scenario = {
  id: string
  profile: string
  input: string
  mocks?: Record<string, unknown>
  assertions: Array<{
    kind: 'toolCalled' | 'toolNotCalled' | 'outputContains' | 'noError' | 'custom'
    value?: unknown
  }>
  timeoutMs?: number
}

type TraceSpan = {
  id: string
  parentId?: string
  name: string
  kind: 'agent' | 'llm' | 'tool' | 'plugin' | 'session'
  start: number
  end: number
  status: 'ok' | 'error'
  attributes: Record<string, string | number | boolean>
}

type Finding = {
  ruleId: string
  severity: 'error' | 'warn' | 'info'
  evidenceStrength: 'observed' | 'inferred'
  message: string
  evidence?: unknown
  fix?: string
}

type Report = {
  schemaVersion: 1
  plugin: { name: string; version: string; path: string }
  environment: { dshVersion: string; node: string; os: string }
  isolation: 'best-effort' | 'sandbox'
  score: number
  badge: 'clean' | 'warning' | 'broken'
  coverage: {
    correctness: 'tested'
    compatibility: 'tested' | 'untested'
    performance: 'tested' | 'untested'
    security: 'tested'
  }
  matrix?: Array<{
    dshVersion: string
    node: string
    os: string
    loaded: boolean
    findings: Finding[]
  }>
  graph: PluginGraph
  effects: EffectRecord[]
  scenarios: Array<{ id: string; passed: boolean; trace?: TraceSpan[] }>
  findings: Finding[]
  generatedAt: string
}
```

### 6.1 六个能力都是这张模型的视图

| 能力 | 查询 |
|---|---|
| `dsh-doctor` | Graph + EffectLedger：环、缺失服务、泄漏 |
| `dsh-test` | Scenario 执行 + Trace |
| Effect Inspector | Graph + EffectLedger + Trace 可视化 |
| 依赖可视化 | Graph 子图 + 影响分析 |
| Profiler | Trace 聚合：每插件耗时/token/成本 |
| CI / 徽章 | Report 生成、存储、对比 |

## 7. 规则与评分

### 7.1 规则（MVP）

| ruleId | 级别 | 检查 |
|---|---|---|
| `graph/no-cycles` | error | 依赖图无环 |
| `graph/missing-service` | error | 声明的服务存在 |
| `graph/unused-dependency` | warn | 声明但未使用 |
| `effects/no-leak-on-unload` | error | 卸载后无残留注册 |
| `effects/no-duplicate-registration` | error | 重复加载不重复注册 |
| `lifecycle/order` | error | 加载/卸载顺序符合 Cordis |
| `coeffects/activate-on-provide` | error | 服务出现时插件激活 |
| `coeffects/deactivate-on-remove` | warn | 服务消失时插件停用 |
| `hmr/preserve-state` | warn | 热替换后状态符合预期 |
| `compat/dsh-version` | error | 目标 DSH 版本可加载 |
| `perf/load-time-budget` | warn | 加载时间超预算 |
| `perf/effect-count-budget` | warn | effect 数量异常 |
| `security/no-unsafe-spawn` | warn | 插件启动外部进程需声明 |

### 7.2 评分（v1 冻结）

每个维度从 100 分开始扣：

- `error`：-10
- `warn`：-3
- `info`：0
- 同一 `ruleId + target` 只扣一次；维度最低 0 分。
- 只有 `observed` 的 finding 参与扣分；`inferred` 默认只展示，`--strict` 才参与。

总分：

```
score = correctness×0.5 + compatibility×0.2 + performance×0.15 + security×0.15
```

**compatibility** 由版本矩阵计算：

```
100 × 成功加载的版本数 / 测试的版本总数
```

任一版本加载失败 → 该版本记 error；矩阵未跑 → `coverage.compatibility = 'untested'`，总分按已测维度重新归一，且徽章不能为 `clean`（除非 `--allow-untested`）。

徽章：

- `clean`：无 error，score ≥ 90，所有维度 tested
- `warning`：无 error，score 70–89
- `broken`：有 error 或 score < 70

评分规则和阈值写入 `schemaVersion: 1`；后续变更必须升版本并提供迁移。

## 8. 关键流程

### 8.1 安装与首次运行

```
用户：dsh plugin add dsh-plugin-dshq
  → npm 安装插件 + @dshq/core + @dshq/cli
  → DSH 侧边栏出现 Quality 面板
  → 首次点击“体检当前 profile”时请求同意
  → 插件 spawn：dshq doctor --profile web --json --out report.json
  → 面板读 report.json 渲染
```

不自动运行、不静默上传、不使用 `postinstall` 下载二进制。

**安装契约**：`--plugin ./my-plugin` 走本地路径安装（`dsh plugin add ./my-plugin`）到临时 home，确保走真实安装路径；声明依赖来自 `package.json` 的 `dsh` 字段 + 可选的 `dshq` manifest；单插件扫描使用 `base` profile + 插件声明的服务集，`--profile` 使用该 profile 的完整服务集。

### 8.2 `dshq doctor`

```
dshq doctor --profile web --json
dshq doctor --plugin ./my-plugin --json
```

步骤：把用户 profile 的配置（plugins + patches）**快照到临时 home** → 启动测试 profile → 加载插件 → 快照 → 卸载 → 快照 → diff → 规则 → 报告。

**不读写真实 home**；面板的“体检当前 profile”走同一条快照路径，保证 CLI 和面板结果一致、可复现、不污染用户环境。

### 8.3 `dshq test`

```
dshq test --scenario ./scenarios/*.yaml --profile web
```

步骤：为每个场景启动干净 session → 注入 mock → 跑 agent → 断言 → 收集 trace。

### 8.4 Inspector 面板

- Graph 标签：插件/服务/工具/事件图，点节点看详情。
- Effects 标签：实时 effect ledger，泄漏红色高亮。
- Timeline 标签：加载/卸载/HMR 时间线。
- Report 标签：最近一次报告、评分、徽章、fix 建议。
- 按钮：Run health check / Open full report / Run tests。

### 8.5 CI

```yaml
- uses: dshq/action@v1
  with:
    plugin: .
    profile: web
    dsh-version: "0.3.x"
    fail-on: error
```

输出：PR 评论（评分表 + 问题）、artifact（report.json/html）、badge 更新。

### 8.6 企业控制面

- 私有 registry（npm 镜像 + 报告存储）。
- 白名单：只有 `clean` 的插件版本可安装。
- RBAC、SSO、审计日志。
- 沙箱：Firecracker/gVisor 或 DSH sandbox。
- 成本：每插件/每团队的 CI 与运行时成本。

## 9. 技术选型

| 层 | 选择 | 理由 |
|---|---|---|
| 语言 | TypeScript + Node 20/22 | DSH 是 Node/TS；插件生态一致 |
| 包管理 | pnpm workspace | monorepo、快 |
| 构建 | tsup | 简单、快、输出 ESM/CJS |
| 测试 | vitest | 与 DSH 生态一致 |
| CLI | citty 或 commander | 轻量 |
| 进程 | execa | 跨平台、超时、kill tree |
| Schema | zod | 运行时校验 + 类型 |
| Web | React + Vite | 生态熟悉 |
| 图 | React Flow 或 Cytoscape | 交互图 |
| Action | composite action | 无需 Docker，跑得快 |
| Registry | Cloudflare Workers + D1/KV（可选）或 Postgres | 低成本、可自部署 |

### 9.1 测试执行模式

- **默认：replay + mock**。用 DSH 的 session snapshot/replay 机制回放录制的模型输出，工具调用用 fixture/mock；可离线、确定性、零 API 成本。
- **`--live`：真实模型**。显式开启，需要 API key；用于录制新 fixture 或 Profiler 实测。
- **Profiler**：优先读 live trace；没有 live trace 时读 recorded trace，并标注 `source: 'replay'`。
- 默认禁网；`--allow-network` 才允许插件访问外部服务。

**假设**（需在实现前验证）：

- DSH/Cordis 暴露足够的生命周期/注册事件；若没有，probe 通过 context 快照 diff 兜底。
- `dsh --profile ...` 可以在临时 home 中无头启动。
- 插件包可通过 npm 安装，且 `package.json` 的 `dsh` 字段可被读取。
- 典型插件的体检在 2 分钟内完成。

## 10. 安全与权限

- **MVP 是 best-effort 隔离**：临时 workspace、临时 DSH home、默认禁网、资源/时间限制、kill 进程树；报告里标 `isolation: 'best-effort'`。它**不是安全边界**，不能用来跑真正恶意的代码。
- **硬隔离**（容器 / Firecracker / gVisor）放在企业阶段；企业控制面默认启用，报告标 `isolation: 'sandbox'`。
- 运行前显式同意，展示将执行的命令。
- 报告默认脱敏：环境变量、token、路径中的用户名。
- 报告可签名；registry 可校验来源。
- 插件面板只读；任何写操作（安装/卸载/改配置）必须走 DSH 自身的审批/沙箱。
- 供应链：CLI 不发 `postinstall` 网络请求；依赖锁定；发布 provenance。

## 11. MVP 范围与里程碑

MVP = Phase 0–5，约 8 周；Phase 6 之后再做。版本矩阵是核心差异化，必须在 MVP 里。

| 阶段 | 时间 | 交付 | 退出标准 |
|---|---|---|---|
| 0 | 第 1 周 | monorepo、core 类型、probe、`dshq doctor` 图/依赖 | 能对 3 个示例插件出图 |
| 1 | 第 2–3 周 | 加载/卸载泄漏、生命周期、`dshq test` | 能稳定检出 3 类泄漏 |
| 2 | 第 4 周 | Report schema、HTML 报告、badge | schema 冻结 v1 |
| 3 | 第 5 周 | GitHub Action、PR 评论、3 个示例插件 | 在一个真实插件仓库跑通 |
| 4 | 第 6 周 | DSH 插件面板（图 + 触发） | 安装后能一键体检 |
| 5 | 第 7–8 周 | Profiler、HMR、版本矩阵 | 2 个 DSH 版本矩阵通过 |
| 后续 | — | Registry、企业控制面 | 3 个企业试点 |

**MVP 不做**：完整 Inspector 动画、Registry、企业 RBAC、硬隔离、非 Node 插件、云端托管。

## 12. 指标

- 8 周内 50 个插件安装徽章。
- 10 个外部贡献者（规则/修复）。
- 3 个企业试点。
- 典型插件 CI < 2 分钟。
- 规则误报率 < 5%：在 20 个有 ground truth 的插件上，`observed` 且标为 `error` 但实际不成立的 finding 数 ÷ 总 `observed` error finding 数；`inferred` 不计入分母。
- 报告 schema 在 MVP 后 3 个月不 breaking。

## 13. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| DSH developer preview 频繁 breaking | 工具失效 | adapter 层、版本矩阵、契约测试、锁版本 |
| DSH 官方自带 doctor | 被替代 | 跑得更快；做跨版本/企业/registry；与官方合作 |
| 插件作者不付费 | 收入低 | 本地免费；CI/企业收费 |
| 在 CI 跑不可信代码 | 安全事件 | 沙箱、禁网、资源限制、同意 |
| Report schema 频繁变 | 生态不认 | v1 冻结、版本化、迁移工具 |
| 生态插件质量太差 | 误报/噪音 | 渐进规则、`warn` 优先、社区校准 |

## 14. 已拍板与仍需拍板

### 14.1 本轮已拍板（builder check 后）

1. MVP = Phase 0–5（8 周），版本矩阵包含在 MVP。
2. 测试默认 replay + mock，`--live` 才调真实模型。
3. 插件走本地路径安装；依赖声明来自 `package.json` 的 `dsh` 字段 + 可选 `dshq` manifest；单插件扫描用 base profile。
4. 用户 profile 快照到临时 home，不读写真实 home。
5. MVP 沙箱是 best-effort，明确不是安全边界；硬隔离放企业阶段。
6. 评分公式、证据强度、矩阵计分写入 schema v1。
7. `inferred` finding 默认不参与 error 和徽章。

### 14.2 仍需你拍板

1. **第一个用户是谁**：插件作者（bottom-up）还是企业平台团队（top-down）？决定前 8 周做 CLI/徽章/面板，还是把 matrix/白名单/私有 registry 前置。

## 附录 A：CLI 命令

```bash
dshq doctor --profile web --json
dshq doctor --plugin ./my-plugin --json --out report.json
dshq test --scenario ./scenarios/*.yaml --profile web
dshq inspect --profile web --open
dshq profile --session <session-id>
dshq matrix --dsh 0.2.3,0.3.0 --node 22,24
dshq report --out report.html
dshq badge --report report.json --out badge.svg
dshq registry publish --report report.json
```

## 附录 B：Report 示例

```json
{
  "schemaVersion": 1,
  "plugin": { "name": "dsh-weather", "version": "1.2.0", "path": "." },
  "environment": { "dshVersion": "0.3.0", "node": "22.14.0", "os": "win32" },
  "score": 92,
  "badge": "clean",
  "findings": [
    {
      "ruleId": "effects/no-leak-on-unload",
      "severity": "info",
      "message": "卸载后无残留注册"
    }
  ],
  "generatedAt": "2026-12-06T12:00:00Z"
}
```

## 附录 C：GitHub Action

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
      - uses: dshq/action@v1
        with:
          plugin: .
          profile: web
          dsh-version: "0.3.x"
          fail-on: error
```
