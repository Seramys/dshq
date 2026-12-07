# 工作原理

> 三层架构、探针、证据强度、mock runtime 与插件契约。
>
> 返回 [README](../README.md)。

## 工作原理

<img src="../assets/readme/architecture.png" alt="dshq 架构：外部 runner 是法官，插件是仪表盘，core 是法典" width="100%" />

### 三个层，各司其职

| 层 | 角色 | 职责 |
|---|---|---|
| **外部 runner**（CLI / GitHub Action） | 法官 | 启动干净 profile、加载 / 卸载、注入 / 移除服务、HMR、版本矩阵、超时、kill 进程树、产出 exit code / report / badge |
| **`@dshq/core`** | 法典 | `PluginGraph` / `EffectLedger` / `Scenario` / `Trace` / `Report`，规则引擎、评分、证据强度、schema v1 |
| **DSH Inspector 面板** | 仪表盘 | 订阅 Cordis 事件，实时图 / 时间线 / trace，手动触发体检；只读观察，不做权威判定 |

### 为什么探针不能替代 runner

- **自卸载悖论**：测「卸载插件」的代码不能在同一个插件里。
- **崩溃隔离**：坏插件会拖垮进程；runner 能保留报告和退出码。
- **CI 需要 exit code**：插件是长驻应用的一部分，不能自己判自己。
- **版本矩阵必须启动不同 DSH 进程**：同一进程里换版本不算数。

### 证据强度

- 事件日志能直接证明的发现标为 **`observed`**。
- 事件不足时用 context 快照 diff 推断的标为 **`inferred`**。
- `inferred` 默认只展示，不参与 error 判定和徽章；`--strict` 才升级为 error。

### 运行时模拟（mock）

`@dshq/core/mock-cordis` 提供一个 Cordis 形状的 `MockContext`：

- `ctx.effect` / `ctx.on` / `ctx.set` / `ctx.tools.register` / `ctx.command` / `ctx.slots`。
- `load → dispose` 后对比注册表，检测泄漏、重复注册、卸载错误。
- 用 `jiti` 加载 TS / ESM 插件；`import type` 会被擦除，所以示例插件不需要安装 DSH。
- 真实插件如果依赖 `@deepseek-ai/cordis` 运行时，会捕获加载错误并在报告里给出 `runtime/load` 警告。

### 插件契约（实现假设）

- 入口：`main` / `module` / `src/index.ts` / `index.ts`。
- 导出：`apply(ctx, config)`，或 default 对象 / 函数。
- 依赖声明：`export const inject = [...]`。
- 注册：`ctx.tools.register`、`ctx.command`、`ctx.on`、`ctx.set/provide`、`ctx.slots.register`。
- `--plugin` 走本地路径安装到临时 home；依赖声明来自 `package.json` 的 `dsh` 字段 + 可选 `dshq` manifest。

---

