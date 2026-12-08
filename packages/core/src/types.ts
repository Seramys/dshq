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
  isolationBackend: z.enum(['docker', 'podman', 'wsl', 'bwrap', 'best-effort']).optional(),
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
  usedServices: string[]
  /** The plugin's own `export const name = '…'`, which is what Cordis uses as the fiber name. */
  pluginName?: string
  entry?: string
  warnings: string[]
}

export interface DoctorOptions {
  pluginDir: string
  profile?: string
  strict?: boolean
  allowNetwork?: boolean
  skipRuntime?: boolean
  dshVersion?: string
  scenarios?: Scenario[]
  matrixVersions?: string[]
  isolation?: 'best-effort' | 'sandbox'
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
  onMatrixVersion?: (info: { dshVersion: string; index: number; total: number }) => boolean | void
  /** 命令行临时豁免，形如 `rule:target`；与 dshq.config.json 的 accept 同一套匹配。 */
  accept?: string[]
  /** 真实模式实际使用的隔离后端；未使用真实模式时为空。 */
  isolationBackend?: 'docker' | 'podman' | 'wsl' | 'bwrap' | 'best-effort'
}

export interface DoctorResult {
  analysis: PluginAnalysis
  ledger: EffectLedger
  findings: Finding[]
  /** 被 dshq.config.json / --accept 声明掉的发现，不计分但保留在报告里。 */
  accepted: Finding[]
  report: Report
}
