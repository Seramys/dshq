import { z } from 'zod'

/* ------------------------------------------------------------------ *
 * Graph
 * ------------------------------------------------------------------ */

export const NodeKindSchema = z.enum([
  'plugin',
  'service',
  'tool',
  'event',
  'command',
  'ui',
  'scenario',
])
export type NodeKind = z.infer<typeof NodeKindSchema>

export const EdgeKindSchema = z.enum([
  'dependsOn',
  'provides',
  'registers',
  'subscribes',
  'patches',
])
export type EdgeKind = z.infer<typeof EdgeKindSchema>

export const GraphNodeSchema = z.object({
  id: z.string(),
  kind: NodeKindSchema,
  name: z.string(),
  plugin: z.string().optional(),
  file: z.string().optional(),
  line: z.number().optional(),
  meta: z.record(z.unknown()).optional(),
})
export type GraphNode = z.infer<typeof GraphNodeSchema>

export const GraphEdgeSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  kind: EdgeKindSchema,
  meta: z.record(z.unknown()).optional(),
})
export type GraphEdge = z.infer<typeof GraphEdgeSchema>

export const PluginGraphSchema = z.object({
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
})
export type PluginGraph = z.infer<typeof PluginGraphSchema>

/**
 * DSH 自带的 profile 模板（`dsh --from-default-profile <name>`）。
 *
 * 差别在装哪些官方 bundle，进而决定提供哪些宿主服务：
 *
 * | 模板 | 额外 bundle | 主要服务 |
 * | --- | --- | --- |
 * | `web` | dsh-web-app | webServer / webApp / webStartup + 整套 UI 与 API 控制器 |
 * | `headless` | dsh-headless | headlessStartup |
 * | `acp` | dsh-acp-app | acpAppStartup |
 * | `sdk` | dsh-sdk-app | sdkAppStartup、stdio JSON-RPC |
 * | `sdk-minimal` | dsh-sdk-minimal | 最少依赖 |
 *
 * 插件 inject 的服务不在模板里就会永远 pending。`web` 覆盖最广，默认用它。
 */
export type ProfileTemplate = 'web' | 'headless' | 'acp' | 'sdk' | 'sdk-minimal'

/** 执行环境：自动阶梯 / 指定容器 / 指定 WSL / 尽力隔离 / 明确不隔离。 */
export type IsolationMode =
  | 'auto'
  | 'docker'
  | 'wsl'
  | 'best-effort'
  | 'sandbox'
  | 'none'

/** 插件来源信任级别。T0 本地；T1 远程已审阅；T2 远程未审阅（P0 只区分 local/remote）。 */
export type TrustLevel = 'local' | 'remote'

/* ------------------------------------------------------------------ *
 * Effects
 * ------------------------------------------------------------------ */

export const EffectKindSchema = z.enum([
  'service',
  'tool',
  'event',
  'command',
  'listener',
  'config',
  'ui',
  'plugin',
])
export type EffectKind = z.infer<typeof EffectKindSchema>

export const EffectRecordSchema = z.object({
  id: z.string(),
  pluginId: z.string(),
  kind: EffectKindSchema,
  target: z.string(),
  createdAt: z.number(),
  revertedAt: z.number().optional(),
  leaked: z.boolean().default(false),
  evidenceStrength: z.enum(['observed', 'inferred']).default('observed'),
  /** 静态风险命中的源文件与行号（仅 inferred 记录）。 */
  file: z.string().optional(),
  line: z.number().optional(),
  /** 命中的源码行，供界面展开查看。 */
  snippet: z.string().optional(),
})
export type EffectRecord = z.infer<typeof EffectRecordSchema>

export interface EffectLedger {
  records: EffectRecord[]
  loadOrder: string[]
  unloadOrder: string[]
  duplicateRegistrations: string[]
  loadTimeMs: number
  /**
   * loadTimeMs 用了旧口径（探针启动 → active），包含宿主启动时间。
   * 只有老探针没有 loading 快照时才会为 true；这种情况下加载耗时不参与评分。
   */
  loadTimeIncludesHostBoot?: boolean
  unloadTimeMs: number
  activated: string[]
  deactivated: string[]
  errors: string[]
  hmrPassed?: boolean
  /**
   * 热重载没有得出确定结论（例如文件变更后 watcher 未在窗口内触发重载）。
   * 这时既不能说通过，也不能说插件有问题——按“未验证”处理。
   */
  hmrInconclusive?: boolean
  /**
   * 卸载没观测到。用非 sdk 模板时 DSH 是常驻进程，kill 之前拿不到 dispose
   * 快照——这不等于插件没泄漏，只等于没测到。
   */
  unloadUnobservable?: boolean
  /** file = 真实模块文件变更；restart = 同模块 fiber restart 冒烟。 */
  hmrMode?: 'restart' | 'file'
  /** 插件实现了 dshq:state 契约时，热重载前后的业务状态是否一致。 */
  hmrStatePreserved?: boolean
  /** 测试 profile 里注入的宿主服务桩（例如 webServer），报告需要注明。 */
  stubs?: string[]
  /** 插件因缺少宿主服务而未能激活；不算插件错误。 */
  blocked?: boolean
  /** 触发 blocked 的原始错误，用于报告里说明缺哪个服务。 */
  blockedReason?: string
}

/* ------------------------------------------------------------------ *
 * Findings
 * ------------------------------------------------------------------ */

export const SeveritySchema = z.enum(['error', 'warn', 'info'])
export type Severity = z.infer<typeof SeveritySchema>

export const EvidenceStrengthSchema = z.enum(['observed', 'inferred'])
export type EvidenceStrength = z.infer<typeof EvidenceStrengthSchema>

export const FindingSchema = z.object({
  ruleId: z.string(),
  severity: SeveritySchema,
  evidenceStrength: EvidenceStrengthSchema.default('observed'),
  message: z.string(),
  target: z.string().optional(),
  evidence: z.unknown().optional(),
  fix: z.string().optional(),
  file: z.string().optional(),
  line: z.number().optional(),
})
export type Finding = z.infer<typeof FindingSchema>

/* ------------------------------------------------------------------ *
 * Scenarios and traces
 * ------------------------------------------------------------------ */

export const ScenarioStepSchema = z.object({
  type: z.enum(['llm', 'tool', 'event', 'wait', 'assert']).default('llm'),
  name: z.string(),
  args: z.record(z.unknown()).optional(),
  result: z.unknown().optional(),
  durationMs: z.number().optional(),
  tokens: z.number().optional(),
  cost: z.number().optional(),
  error: z.string().optional(),
})
export type ScenarioStep = z.infer<typeof ScenarioStepSchema>

export const ScenarioAssertionSchema = z.object({
  kind: z.enum(['toolCalled', 'toolNotCalled', 'outputContains', 'noError', 'custom']),
  value: z.unknown().optional(),
  message: z.string().optional(),
})
export type ScenarioAssertion = z.infer<typeof ScenarioAssertionSchema>

export const ScenarioSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  profile: z.string().default('web'),
  input: z.string(),
  steps: z.array(ScenarioStepSchema).default([]),
  assertions: z.array(ScenarioAssertionSchema).default([]),
  timeoutMs: z.number().default(30_000),
})
export type Scenario = z.infer<typeof ScenarioSchema>

export const TraceSpanSchema = z.object({
  id: z.string(),
  parentId: z.string().optional(),
  name: z.string(),
  kind: z.enum(['agent', 'llm', 'tool', 'plugin', 'session', 'scenario']),
  start: z.number(),
  end: z.number(),
  durationMs: z.number(),
  status: z.enum(['ok', 'error']),
  attributes: z.record(z.union([z.string(), z.number(), z.boolean()])).default({}),
  error: z.string().optional(),
})
export type TraceSpan = z.infer<typeof TraceSpanSchema>

export const AssertionResultSchema = z.object({
  kind: z.string(),
  passed: z.boolean(),
  message: z.string(),
  expected: z.unknown().optional(),
  actual: z.unknown().optional(),
})
export type AssertionResult = z.infer<typeof AssertionResultSchema>

export const ScenarioResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  passed: z.boolean(),
  /**
   * 场景没有真正执行：插件在测试 profile 里没进入 active（通常是缺宿主服务）。
   * 这不是“场景失败”，UI 要单独显示，不能计入失败数。
   */
  skipped: z.boolean().optional(),
  /** skipped 的原因，直接展示给用户。 */
  skippedReason: z.string().optional(),
  assertions: z.array(AssertionResultSchema),
  trace: z.array(TraceSpanSchema),
  output: z.string().optional(),
  error: z.string().optional(),
  durationMs: z.number(),
})
export type ScenarioResult = z.infer<typeof ScenarioResultSchema>

/* ------------------------------------------------------------------ *
 * Matrix + report
 * ------------------------------------------------------------------ */

export const MatrixEntrySchema = z.object({
  dshVersion: z.string(),
  node: z.string(),
  os: z.string(),
  loaded: z.boolean(),
  /** 因测试 profile 缺少宿主服务而无法激活；不是插件兼容性缺陷。 */
  blocked: z.boolean().optional(),
  /** 该版本不满足插件声明的 engines.dsh；未尝试加载，不算失败。 */
  incompatible: z.boolean().optional(),
  /** 不兼容时插件声明的引擎范围，便于界面上解释原因。 */
  engineRange: z.string().optional(),
  findings: z.array(FindingSchema).default([]),
  error: z.string().optional(),
  testedAt: z.string().optional(),
})
export type MatrixEntry = z.infer<typeof MatrixEntrySchema>

export const CoverageSchema = z.object({
  correctness: z.literal('tested'),
  compatibility: z.enum(['tested', 'untested']),
  performance: z.enum(['tested', 'untested']),
  security: z.literal('tested'),
})
export type Coverage = z.infer<typeof CoverageSchema>

export const ReportSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  plugin: z.object({
    name: z.string(),
    version: z.string(),
    path: z.string(),
    description: z.string().optional(),
  }),
  environment: z.object({
    dshVersion: z.string(),
    node: z.string(),
    os: z.string(),
    cwd: z.string().optional(),
  }),
  isolation: z.enum(['best-effort', 'sandbox']),
  /**
   * 真实模式下实际生效的后端。`isolation` 只说明“有没有隔离”，
   * 这里说明“用的是哪一层”，避免以为在跑 Docker 实际降级到了 WSL。
   */
  isolationBackend: z.enum(['docker', 'podman', 'wsl', 'bwrap', 'best-effort', 'none']).optional(),
  /** `mock` = Cordis-shaped simulator; `dsh` = a real @deepseek-ai/dsh process. */
  runtime: z.enum(['mock', 'dsh']).default('mock'),
  score: z.number(),
  badge: z.enum(['clean', 'warning', 'broken']),
  /** 只按真实观察到的 findings 计算；静态推断不计入。 */
  observedScore: z.number().optional(),
  observedBadge: z.enum(['clean', 'warning', 'broken']).optional(),
  coverage: CoverageSchema,
  dimensions: z
    .object({
      correctness: z.number(),
      compatibility: z.number(),
      performance: z.number(),
      security: z.number(),
    })
    .optional(),
  graph: PluginGraphSchema,
  effects: z.array(EffectRecordSchema),
  scenarios: z.array(ScenarioResultSchema),
  matrix: z.array(MatrixEntrySchema).optional(),
  findings: z.array(FindingSchema),
  /**
   * 被 dshq.config.json / --accept 显式声明掉的发现。不计分，但保留在报告里，
   * 让“这条告警为什么没出现”有据可查。
   */
  accepted: z.array(FindingSchema).optional(),
  /** 声明来自哪个文件（dshq.config.json 或 package.json#dshq）。 */
  acceptSource: z.string().optional(),
  stats: z
    .object({
      files: z.number(),
      nodes: z.number(),
      edges: z.number(),
      effects: z.number(),
      /** 静态扫描产生的 effect 记录数，不计入真实副作用。 */
      inferredEffects: z.number().optional(),
      /** 真实加载/卸载里观察到的残留。 */
      leaked: z.number(),
      /** 静态扫描推断的风险，不算真实泄漏。 */
      inferredLeaks: z.number().optional(),
      loadTimeMs: z.number(),
      unloadTimeMs: z.number(),
    })
    .optional(),
  generatedAt: z.string(),
})
export type Report = z.infer<typeof ReportSchema>

/* ------------------------------------------------------------------ *
 * Manifest + analysis
 * ------------------------------------------------------------------ */

export interface DshManifest {
  profile?: string
  bundle?: string
  client?: string
  description?: string
  [key: string]: unknown
}

export interface PluginManifest {
  name: string
  version: string
  description?: string
  path: string
  main?: string
  module?: string
  exports?: unknown
  dsh?: DshManifest
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  engines?: Record<string, string>
}

export interface SpawnSite {
  file: string
  line: number
  snippet: string
}

export interface LeakRisk {
  file: string
  line: number
  snippet: string
  kind: 'timer' | 'global' | 'listener' | 'worker' | 'process'
}

export interface PluginAnalysis {
  manifest: PluginManifest
  graph: PluginGraph
  files: string[]
  imports: string[]
  injections: string[]
  provided: string[]
  registrations: {
    tools: string[]
    commands: string[]
    events: string[]
    services: string[]
    ui: string[]
  }
  spawns: SpawnSite[]
  leakRisks: LeakRisk[]
  /** 静态扫描到的 process.env 读取（只记录键名）。 */
  envReads?: string[]
  usedServices: string[]
  /** The plugin's own `export const name = '…'`, which is what Cordis uses as the fiber name. */
  pluginName?: string
  entry?: string
  warnings: string[]
}

export interface DoctorOptions {
  pluginDir: string
  profile?: string
  /**
   * 真实模式用哪个 DSH profile 模板建测试 profile。
   *
   * DSH 自带 5 个模板，提供的宿主服务差别很大：`sdk` 只有 stdio JSON-RPC，
   * 没有 `webServer`；插件只要 inject 了 `webServer` 就会永远停在 pending，
   * 场景也跟着跑不了。默认用 `web`（最全），必要时可以退到 `sdk`。
   */
  profileTemplate?: ProfileTemplate
  strict?: boolean
  allowNetwork?: boolean
  skipRuntime?: boolean
  dshVersion?: string
  scenarios?: Scenario[]
  matrixVersions?: string[]
  /**
   * 隔离方式。`auto` 按 Docker/Podman → WSL2 → 尽力隔离的阶梯自动选择；
   * `docker` / `wsl` 是用户显式选择，缺后端时直接报错，不静默降级；
   * `best-effort` 不启用沙箱。`sandbox` 是旧名，等价于 `auto`。
   */
  isolation?: IsolationMode
  /** 要求必须有隔离后端；不可用时抛 IsolationRefusedError（远程源用）。 */
  requireIsolation?: boolean
  /** 按插件 inject 自动求服务闭包并追加 provider 行。 */
  resolveServices?: boolean
  /** 直接指定闭包结果（已算好时传入，避免重复扫描）。 */
  serviceClosure?: import('./service-index.js').ServiceClosure
  allowUntested?: boolean
  /** mock (default) or a real DSH process. `auto` uses a real DSH if one is already available. */
  runtime?: 'auto' | 'mock' | 'dsh'
  /** Absolute path to the DSH lib/bin.js; implies a real DSH runtime. */
  dshBin?: string
  /** A `dsh` executable (e.g. the desktop app's dsh.cmd) to use instead of node + bin.js. */
  dshCommand?: string
  /** Directory for cached @deepseek-ai/dsh installs. */
  dshCacheDir?: string
  keepTemp?: boolean
  timeoutMs?: number
  /** 真实 DSH 模式下是否在 active 后做一次 fiber.restart() 热重载冒烟（默认开启）。 */
  hmr?: boolean
  /** 版本矩阵每开始测一个版本时回调，用于 UI 显示真实进度；返回 false 可取消剩余版本。 */
  onMatrixVersion?: (info: {
    dshVersion: string
    index: number
    total: number
    /**
     * 这一格现在在做什么。矩阵里最久的两步是首次安装 DSH 运行时（约 790MB）
     * 和在容器里装测试 profile（pnpm 装 700+ 个包，Windows bind mount 上
     * 实测 3–10 分钟）。以前界面只显示「矩阵运行中」，用户会以为卡死。
     */
    stage?: 'prepare' | 'install-runtime' | 'install-profile' | 'boot' | 'probe' | 'done'
    detail?: string
    /** 这一格从开始到现在已经过了多少秒（UI 显示「已 3 分 20 秒」）。 */
    elapsedSeconds?: number
  }) => boolean | void
  /** 命令行临时豁免，形如 `rule:target`；与 dshq.config.json 的 accept 同一套匹配。 */
  accept?: string[]
  /** 真实模式实际使用的隔离后端；未使用真实模式时为空。 */
  isolationBackend?: 'docker' | 'podman' | 'wsl' | 'bwrap' | 'best-effort' | 'none'
}

export interface DoctorResult {
  analysis: PluginAnalysis
  ledger: EffectLedger
  findings: Finding[]
  /** 被 dshq.config.json / --accept 声明掉的发现，不计分但保留在报告里。 */
  accepted: Finding[]
  report: Report
}

/* ------------------------------------------------------------------ *
 * Composition (dshq compose)
 * ------------------------------------------------------------------ */

export const CompositionVerdictSchema = z.enum(['pass', 'conflict', 'broken', 'degraded'])
export type CompositionVerdict = z.infer<typeof CompositionVerdictSchema>

export const CompositionConflictKindSchema = z.enum([
  'tool',
  'service',
  'command',
  'ui',
  'event',
  'package',
])
export type CompositionConflictKind = z.infer<typeof CompositionConflictKindSchema>

export const CompositionConflictSchema = z.object({
  kind: CompositionConflictKindSchema,
  target: z.string(),
  /** 声明/注册了同一个 target 的插件（按 manifest name）。 */
  plugins: z.array(z.string()),
  evidenceStrength: z.enum(['observed', 'inferred']).default('observed'),
})
export type CompositionConflict = z.infer<typeof CompositionConflictSchema>

export const CapabilityKindSchema = z.enum(['fs', 'net', 'process', 'env'])
export type CapabilityKindName = z.infer<typeof CapabilityKindSchema>

export const CapabilitySchema = z.object({
  kind: CapabilityKindSchema,
  target: z.string(),
  count: z.number().default(1),
})
export type CapabilityInfo = z.infer<typeof CapabilitySchema>

export const CompositionPluginSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
  dir: z.string(),
  /** 是否成功执行 apply()；static 模式恒为 true（只做声明分析）。 */
  applied: z.boolean().default(true),
  /** 测试 profile 缺宿主服务 / 提前结束导致的未验证：不是失败。 */
  blocked: z.boolean().default(false),
  blockedReason: z.string().optional(),
  error: z.string().optional(),
  loadTimeMs: z.number().default(0),
  records: z.number().default(0),
  leaked: z.number().default(0),
  /** 能力台账：static 为 inferred（声明面），mock 为 observed；real 暂不观测。 */
  capabilities: z.array(CapabilitySchema).default([]),
})
export type CompositionPlugin = z.infer<typeof CompositionPluginSchema>

/** 单个 DSH 版本上的组合测试结果。 */
export const CompositionVersionResultSchema = z.object({
  /** 用户原始输入（tag / range / exact）。 */
  requested: z.string(),
  /** 解析后的精确版本。 */
  dshVersion: z.string(),
  source: z.enum(['exact', 'tag', 'range', 'current']),
  verdict: CompositionVerdictSchema,
  /** 该版本上插件的声明兼容性；不满足 engines 时整格为 incompatible。 */
  incompatible: z.boolean().default(false),
  engineRange: z.string().optional(),
  node: z.string().optional(),
  nodeSource: z.string().optional(),
  dshEnginesNode: z.string().optional(),
  durationMs: z.number().default(0),
  conflicts: z.array(CompositionConflictSchema).default([]),
  failures: z.array(z.object({ plugin: z.string(), message: z.string() })).default([]),
  plugins: z.array(CompositionPluginSchema).default([]),
  /** 该版本运行时的说明（服务闭包、blocked、降级等）。 */
  notes: z.array(z.string()).default([]),
  /** 该版本结果来自缓存。 */
  reused: z.boolean().optional(),
})
export type CompositionVersionResult = z.infer<typeof CompositionVersionResultSchema>

export const CompositionReportSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  createdAt: z.string(),
  mode: z.enum(['static', 'mock', 'real']),
  verdict: CompositionVerdictSchema,
  /** 用户请求的 DSH 版本（原话）。 */
  requested: z.array(z.string()).optional(),
  /** 矩阵模式：每个版本一格。单版本时为空，结果在顶层。 */
  versions: z.array(CompositionVersionResultSchema).optional(),
  /** 结果来自缓存（插件内容、DSH 版本与隔离后端均未变化）。 */
  reused: z.boolean().optional(),
  /** 服务补齐的逐项决策：L1 底座 / L2 单包 / L3 bundle / L4 fake。 */
  serviceLayers: z
    .array(
      z.object({
        service: z.string(),
        layer: z.enum(['L1-base', 'L2-package', 'L3-bundle', 'L4-fake', 'missing']),
        chosen: z.string().optional(),
        reason: z.string(),
        alternatives: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  /** 冲突图建议：保留集 / 去掉集 / 成对约束。 */
  advice: z
    .object({
      keep: z.array(z.string()),
      drop: z.array(z.string()),
      edges: z.array(
        z.object({
          a: z.string(),
          b: z.string(),
          kind: z.string(),
          target: z.string(),
        }),
      ),
      components: z.array(z.array(z.string())),
    })
    .optional(),
  /** 可复现清单：输入、环境、策略快照。 */
  reproduce: z
    .object({
      dshqVersion: z.string(),
      sources: z.array(
        z.object({
          spec: z.string(),
          kind: z.enum(['dir', 'npm', 'git', 'tarball']),
          digest: z.string(),
          trust: z.string().optional(),
        }),
      ),
      dshVersions: z.array(z.string()),
      mode: z.string(),
      isolation: z.string().optional(),
      allowNetwork: z.boolean().optional(),
      policy: z.record(z.unknown()).optional(),
      environment: z.object({
        os: z.string(),
        arch: z.string(),
        node: z.string(),
        dshq: z.string(),
        dshVersions: z.array(z.string()),
        isolation: z.string().optional(),
        imageDigest: z.string().optional(),
      }),
      command: z.string(),
    })
    .optional(),
  /** 报告内容哈希（sha256），用于第三方校验未被篡改。 */
  hash: z.string().optional(),
  /** 矩阵聚合结论。 */
  aggregate: z
    .object({
      tested: z.number(),
      passed: z.number(),
      failed: z.number(),
      incompatible: z.number(),
      firstBadVersion: z.string().optional(),
      skipped: z.array(z.string()).optional(),
    })
    .optional(),
  /** 输入来源的信任级别；remote 时 mock/real 默认必须沙箱。 */
  trust: z.enum(['local', 'remote']).optional(),
  /** 信任分级：T0 本地 / T1 已审阅 / T2 未审阅。 */
  trustGrade: z.enum(['T0', 'T1', 'T2']).optional(),
  /** 企业策略评估结果（--policy）。 */
  policy: z
    .object({
      passed: z.boolean(),
      passRate: z.number(),
      violations: z.array(
        z.object({
          rule: z.string(),
          message: z.string(),
          severity: z.enum(['error', 'warn']),
        }),
      ),
    })
    .optional(),
  /** 实际隔离保证（供 CI 拒绝宿主执行）。 */
  assurance: z
    .object({
      isolation: z.enum(['sandboxed', 'host', 'in-process', 'none']),
      trustBoundary: z.enum(['container', 'vm', 'namespace', 'none']).optional(),
    })
    .optional(),
  /** 隔离降级记录；远程源只允许 refuse 或用户显式 override。 */
  fallback: z
    .object({
      occurred: z.boolean(),
      policy: z.enum(['refuse', 'user-override', 'backend-fallback']),
      reason: z.string().optional(),
      confirmed: z.boolean().default(false),
    })
    .optional(),
  plugins: z.array(CompositionPluginSchema).default([]),
  conflicts: z.array(CompositionConflictSchema).default([]),
  failures: z
    .array(z.object({ plugin: z.string(), message: z.string() }))
    .default([]),
  /** 实际执行环境（real 模式）：用了哪个 DSH 版本、什么隔离方式。 */
  target: z
    .object({
      dshVersion: z.string(),
      isolation: z.string(),
      sandbox: z.string().optional(),
      sandboxFallback: z.string().optional(),
      node: z.string().optional(),
      nodeSource: z.string().optional(),
      dshEnginesNode: z.string().optional(),
    })
    .optional(),
  /** 最小失败组合（只有当整组失败且开启 minimize 时才有）。 */
  minimalFailing: z.array(z.string()).optional(),
  /** 按输入顺序贪心得到的可用子集（开启 grow 时才有）。 */
  passingSubset: z.array(z.string()).optional(),
  notes: z.array(z.string()).default([]),
  durationMs: z.number().default(0),
})
export type CompositionReport = z.infer<typeof CompositionReportSchema>

export interface ComposeOptions {
  mode?: 'static' | 'mock' | 'real'
  /** 输入来源信任级别；remote 时 mock/real 默认必须沙箱（P0）。 */
  trust?: TrustLevel
  /** 显式允许远程源在宿主执行（用户已确认风险）。 */
  allowDegraded?: boolean
  /**
   * 要测试的 DSH 版本（用户显式选择）。tag / range 会先解析成精确版本。
   * 给了多个就是矩阵；不给则用 dsh.dshVersion（兼容旧用法）。
   */
  dshVersions?: string[]
  /** 每个版本结束时回调，用于 CLI 显示进度。 */
  onVersion?: (info: {
    index: number
    total: number
    requested: string
    dshVersion: string
  }) => void
  /** 对失败组合做删减收敛，得到不可再减的失败子集。mock 默认开启，real 需显式开启。 */
  minimize?: boolean
  /** 贪心求一个通过组合（最小可用集）。默认关闭。 */
  grow?: boolean
  /** 单次组合测试的超时（real 模式）。 */
  timeoutMs?: number
  /** 传给真实 DSH 的运行参数（与 doctor 共用）。 */
  dsh?: Pick<
    DoctorOptions,
    | 'profile'
    | 'allowNetwork'
    | 'dshBin'
    | 'dshCommand'
    | 'dshCacheDir'
    | 'keepTemp'
    | 'isolation'
    | 'dshVersion'
  >
  /** 报告来源快照（spec + 内容摘要），由 CLI 在解析来源后传入。 */
  sourceSnapshots?: Array<{
    spec: string
    kind: 'dir' | 'npm' | 'git' | 'tarball'
    digest: string
    trust?: string
  }>
  /** 生成报告时的命令行（不含 token）。 */
  commandLine?: string
  /** 执行前能力预检用的策略；命中禁止能力直接拒绝启动。 */
  preflightPolicy?: {
    forbidCapabilities?: Array<'fs' | 'net' | 'process' | 'env'>
  }
  /** 大组合分批：每批最多 N 个插件，各批独立执行后合并冲突。 */
  chunk?: number
  /** 矩阵模式并行版本数（默认 1；只对已安装的版本并行）。 */
  concurrency?: number
  /** 结果缓存：命中的组合直接复用上次报告（默认开启）。 */
  cache?: boolean
  /** 缓存目录；默认 ~/.dshq/cache/compose。 */
  cacheDir?: string
  /** 进度回调，用于 CLI 显示。 */
  onStep?: (info: { phase: string; detail: string; index?: number; total?: number }) => void
}

export interface CompositionResult {
  report: CompositionReport
  ledgers: Record<string, EffectLedger>
}
