# 规则与评分

> 18 条规则、评分公式、证据强度与徽章判定。
>
> 返回 [README](../README.md)。

## 规则与评分

<img src="../assets/readme/quality-model.png" alt="dshq 评分模型：四个维度、三档徽章" width="100%" />

### 规则（schema v1）

| ruleId | 级别 | 检查 |
|---|---|---|
| `graph/no-cycles` | error | 依赖图无环 |
| `graph/missing-service` | error | 声明的服务存在 |
| `graph/unused-dependency` | warn | 声明但未使用 |
| `effects/no-leak-on-unload` | error / warn | 卸载后无残留 / 静态泄漏风险 |
| `effects/no-duplicate-registration` | error | 重复注册（mock 按注册名；真实快照只有标签，同名注册撞车由 DSH 自己报 `already registered`） |
| `lifecycle/order` | warn | 卸载顺序是加载的逆序 |
| `coeffects/activate-on-provide` | info | 依赖出现时激活 |
| `coeffects/deactivate-on-remove` | info | 依赖消失时停用 |
| `hmr/preserve-state` | info / warn | HMR 场景 |
| `compat/dsh-version` | error / info | error 仅限真实加载失败；`engines.dsh` 范围外的版本记 info（声明不兼容，未尝试加载） |
| `perf/load-time-budget` | warn | 加载时间预算 |
| `perf/effect-count-budget` | warn | effect 数量预算 |
| `security/no-unsafe-spawn` | warn | 外部进程 / worker（含 execSync / spawnSync） |
| `security/env-access` | warn | 读取环境变量（静态推断） |
| `security/observed-spawn` | warn | mock 运行时观测到启动外部进程 |
| `security/observed-network` | warn | mock 运行时观测到网络访问 |
| `lifecycle/missing-name-export` | warn | 入口没有导出 `name`：Cordis 把 fiber 命名为 `root`，按名字观察它的工具（含 dshq、依赖图、HMR）都找不到它 |
| `manifest/dsh-field` | warn | 缺少 dsh 元数据 |
| `manifest/entry` | error | 缺少入口 |

### 评分

每个维度 100 分起扣：

- `error`：−10
- `warn`：−3
- `info`：0
- 同一 `ruleId + target` 只扣一次；维度最低 0 分。
- 只有 `observed` 的 finding 参与扣分；`inferred` 默认只展示，`--strict` 才参与。

总分：

```text
score = correctness × 0.5 + compatibility × 0.2 + performance × 0.15 + security × 0.15
compatibility = 100 × 成功加载版本数 / 测试版本数
```

徽章：

| 徽章 | 条件 |
|---|---|
| `clean` | 无 observed error、score ≥ 90、所有维度 tested（或 `--allow-untested`） |
| `warning` | 无 error、70 ≤ score < 90 |
| `broken` | 有 error 或 score < 70 |

矩阵未跑时 `coverage.compatibility = 'untested'`，总分按已测维度重新归一，且不能为 `clean`（除非 `--allow-untested`）。

> 评分规则和阈值写入 `schemaVersion: 1`；后续变更必须升版本并提供迁移。

---

