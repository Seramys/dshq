import semver from 'semver'
import { analyzePlugin } from './analyze.js'
import {
  composeCacheKey,
  defaultComposeCacheDir,
  digestPluginDir,
  readComposeCache,
  writeComposeCache,
} from './compose-cache.js'
import { fetchDshVersionCatalog, resolveDshVersionSpecs } from './dsh-versions.js'
import { IsolationRefusedError, PolicyRefusedError } from './errors.js'
import {
  buildConflictGraph,
  mergeBatchConflicts,
  recommendKeep,
} from './conflict-graph.js'
import { attachHash, environmentFingerprint, readDshqVersion } from './reproduce.js'
import { emptyLedger, simulatePlugins } from './mock-cordis.js'
import { runRealDsh } from './dsh-adapter.js'
import type {
  CapabilityInfo,
  ComposeOptions,
  CompositionConflict,
  CompositionConflictKind,
  CompositionPlugin,
  CompositionReport,
  CompositionResult,
  CompositionVerdict,
  CompositionVersionResult,
  EffectLedger,
  PluginAnalysis,
} from './types.js'

/** 只有这些注册面跨插件重复才是冲突；event 允许多个 handler，只记为重叠。 */
const CONFLICT_KINDS: ReadonlySet<CompositionConflictKind> = new Set([
  'tool',
  'service',
  'command',
  'ui',
])

const REGISTRATION_FIELDS: Array<{
  field: keyof PluginAnalysis['registrations']
  kind: CompositionConflictKind
}> = [
  { field: 'tools', kind: 'tool' },
  { field: 'commands', kind: 'command' },
  { field: 'services', kind: 'service' },
  { field: 'ui', kind: 'ui' },
  { field: 'events', kind: 'event' },
]

export function pluginNames(analyses: PluginAnalysis[]): string[] {
  return analyses.map((analysis) => analysis.manifest.name)
}

/** 同一个包名出现两次：真实安装会互相覆盖，任何模式都必须判冲突。 */
export function packageConflicts(analyses: PluginAnalysis[]): CompositionConflict[] {
  const counts = new Map<string, number>()
  for (const analysis of analyses) {
    const name = analysis.manifest.name
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => ({
      kind: 'package' as const,
      target: name,
      plugins: [name],
      evidenceStrength: 'inferred' as const,
    }))
}

/**
 * 真实层：把「重复注册」导致的激活失败还原成交叉插件冲突。
 *
 * 真实 DSH 里后加载的插件注册同名工具会被 Cordis 拒绝，错误消息里带着
 * 被占用的名字（`tool "x" is already registered`）。名字本身就是运行时证据，
 * 归属用静态声明面交叉验证：谁声明了这个名字、谁在报错，谁就是冲突双方。
 * 动态生成的名字静态扫不到，退一步用 ledger 推断：如果整组里恰好只有一个
 * 其他插件出现过 `tools.register()` 效果，就是它占了先。
 */
export function duplicateRegistrationConflicts(
  failures: Array<{ plugin: string; message: string }>,
  analyses: PluginAnalysis[],
  ledgers: Record<string, EffectLedger> = {},
): {
  conflicts: CompositionConflict[]
  /** 被还原成冲突的失败：仍要标在插件卡片上，但不计入 verdict。 */
  explained: Map<string, string>
  remaining: Array<{ plugin: string; message: string }>
} {
  const kindByWord: Record<string, CompositionConflictKind> = {
    tool: 'tool',
    command: 'command',
    service: 'service',
  }
  const owners = new Map<string, { kind: CompositionConflictKind; plugins: Set<string> }>()
  const explained = new Map<string, string>()
  const remaining: Array<{ plugin: string; message: string }> = []

  const hasRegisterEffect = (plugin: string, kind: CompositionConflictKind): boolean => {
    const ledger = ledgers[plugin]
    if (!ledger) return false
    return ledger.records.some((record) => record.kind === kind && !record.leaked)
  }

  for (const failure of failures) {
    const matches = [
      ...failure.message.matchAll(
        /(?:^|[^\w])(tool|command|service) "([^"]+)" is already registered/g,
      ),
    ]
    let explainedThis = false
    for (const match of matches) {
      const kind = kindByWord[match[1]]
      const target = match[2]
      if (!kind || !target) continue
      const field = REGISTRATION_FIELDS.find((item) => item.kind === kind)?.field
      if (!field) continue
      const declarers = analyses
        .filter(
          (analysis) =>
            analysis.manifest.name !== failure.plugin &&
            (analysis.registrations[field] ?? []).includes(target),
        )
        .map((analysis) => analysis.manifest.name)
      let others = declarers
      if (others.length === 0) {
        // 动态名字：整组里只有一个其他插件真的注册过同类东西，只能是它。
        const candidates = analyses
          .map((analysis) => analysis.manifest.name)
          .filter((name) => name !== failure.plugin && hasRegisterEffect(name, kind))
        if (candidates.length === 1) others = candidates
      }
      if (others.length === 0) continue
      const key = `${kind}:${target}`
      const entry = owners.get(key) ?? { kind, plugins: new Set<string>() }
      entry.plugins.add(failure.plugin)
      for (const other of others) entry.plugins.add(other)
      owners.set(key, entry)
      explainedThis = true
    }
    if (explainedThis) {
      explained.set(failure.plugin, failure.message)
    } else {
      remaining.push(failure)
    }
  }

  const conflicts: CompositionConflict[] = []
  for (const [key, entry] of owners) {
    if (entry.plugins.size < 2) continue
    conflicts.push({
      kind: entry.kind,
      target: key.slice(key.indexOf(':') + 1),
      plugins: [...entry.plugins].sort(),
      evidenceStrength: 'observed',
    })
  }
  return {
    conflicts: conflicts.sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.target.localeCompare(b.target),
    ),
    explained,
    remaining,
  }
}

/**
 * 静态层：只读每个插件的声明面（analyze 的 registrations），找跨插件重名。
 * 不执行任何插件代码，毫秒级，适合放进 CI 和编辑器保存钩子。
 */
export function staticConflicts(analyses: PluginAnalysis[]): CompositionConflict[] {
  const owners = new Map<string, { kind: CompositionConflictKind; plugins: Set<string> }>()

  for (const analysis of analyses) {
    const plugin = analysis.manifest.name
    for (const { field, kind } of REGISTRATION_FIELDS) {
      for (const target of analysis.registrations[field] ?? []) {
        const key = `${kind}:${target}`
        const entry = owners.get(key) ?? { kind, plugins: new Set<string>() }
        entry.plugins.add(plugin)
        owners.set(key, entry)
      }
    }
  }

  const conflicts: CompositionConflict[] = []
  for (const [key, entry] of owners) {
    if (!CONFLICT_KINDS.has(entry.kind)) continue
    if (entry.plugins.size < 2) continue
    conflicts.push({
      kind: entry.kind,
      target: key.slice(key.indexOf(':') + 1),
      plugins: [...entry.plugins].sort(),
      evidenceStrength: 'inferred',
    })
  }
  conflicts.push(...packageConflicts(analyses))
  return conflicts.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.target.localeCompare(b.target),
  )
}

/**
 * 运行时层：从多个插件合并后的 effect 台账里找跨插件注册冲突。
 * 同一个插件自己重复注册（pluginId 相同）不算组合冲突。
 */
export function ledgerConflicts(ledgers: Record<string, EffectLedger>): CompositionConflict[] {
  const owners = new Map<
    string,
    { kind: CompositionConflictKind; plugins: Set<string> }
  >()

  for (const [plugin, ledger] of Object.entries(ledgers)) {
    for (const record of ledger.records) {
      if (!CONFLICT_KINDS.has(record.kind as CompositionConflictKind)) continue
      const key = `${record.kind}:${record.target}`
      const entry = owners.get(key) ?? {
        kind: record.kind as CompositionConflictKind,
        plugins: new Set<string>(),
      }
      entry.plugins.add(plugin)
      owners.set(key, entry)
    }
  }

  const conflicts: CompositionConflict[] = []
  for (const [key, entry] of owners) {
    if (entry.plugins.size < 2) continue
    conflicts.push({
      kind: entry.kind,
      target: key.slice(key.indexOf(':') + 1),
      plugins: [...entry.plugins].sort(),
      evidenceStrength: 'observed',
    })
  }
  return conflicts.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.target.localeCompare(b.target),
  )
}

function verdictFor(
  conflicts: CompositionConflict[],
  failures: Array<{ plugin: string; message: string }>,
  leaked: number,
  runtimeErrors: number,
): CompositionVerdict {
  if (failures.length) return 'broken'
  if (
    conflicts.some(
      (conflict) => CONFLICT_KINDS.has(conflict.kind) || conflict.kind === 'package',
    )
  ) {
    return 'conflict'
  }
  if (leaked > 0 || runtimeErrors > 0) return 'degraded'
  return 'pass'
}

interface SubsetOutcome {
  passed: boolean
  verdict: CompositionVerdict
  conflicts: CompositionConflict[]
  failures: Array<{ plugin: string; message: string }>
  ledgers: Record<string, EffectLedger>
  plugins: CompositionPlugin[]
  runtimeErrors: number
  /** real 模式实际跑的环境（版本 + 隔离），用来让报告可核实。 */
  observed?: {
    dshVersion: string
    isolation: string
    sandbox?: string
    sandboxFallback?: string
    node?: string
    nodeSource?: string
    dshEnginesNode?: string
    serviceClosure?: {
      packages: string[]
      resolved: Array<{ service: string; provider: string }>
      missing: string[]
      alreadyProvided: string[]
      notes: string[]
    }
    serviceClosureNote?: string
    workspaceDeps?: string[]
    serviceStates?: Array<{ name: string; available: boolean }>
    serviceLayers?: {
      decisions: Array<{
        service: string
        layer: 'L1-base' | 'L2-package' | 'L3-bundle' | 'L4-fake' | 'missing'
        chosen?: string
        reason: string
        alternatives?: string[]
      }>
      packages: string[]
      bundles: string[]
      fake: string[]
      missing: string[]
      notes: string[]
    }
  }
}

function summarizePlugins(
  analyses: PluginAnalysis[],
  options: {
    applied?: Map<string, { applied: boolean; error?: string; loadTimeMs: number }>
    ledgers?: Record<string, EffectLedger>
    capabilities?: Record<string, CapabilityInfo[]>
  } = {},
): CompositionPlugin[] {
  return analyses.map((analysis) => {
    const name = analysis.manifest.name
    const applied = options.applied?.get(name)
    const ledger = options.ledgers?.[name]
    const records = ledger?.records ?? []
    return {
      name,
      version: analysis.manifest.version,
      dir: analysis.manifest.path,
      applied: applied?.applied ?? true,
      blocked: false,
      ...(applied?.error ? { error: applied.error } : {}),
      loadTimeMs: applied?.loadTimeMs ?? 0,
      records: records.length,
      leaked: records.filter((record) => record.leaked).length,
      capabilities: options.capabilities?.[name] ?? [],
    }
  })
}

/** 静态能力台账：声明面能看到的 env 读取与子进程启动。 */
function staticCapabilities(
  analyses: PluginAnalysis[],
): Record<string, CapabilityInfo[]> {
  const out: Record<string, CapabilityInfo[]> = {}
  for (const analysis of analyses) {
    const caps: CapabilityInfo[] = []
    for (const key of analysis.envReads ?? []) {
      caps.push({ kind: 'env', target: key, count: 1 })
    }
    for (const spawn of analysis.spawns) {
      caps.push({ kind: 'process', target: `${spawn.file}:${spawn.line}`, count: 1 })
    }
    out[analysis.manifest.name] = caps
  }
  return out
}

const MAX_RUNS = { mock: 200, real: 8, static: 0 } as const

/**
 * 对失败组合做删减收敛：反复尝试移除单个插件，如果仍然失败就永久移除。
 * 结果是 1-minimal 的失败子集（去掉任何一个都不再失败）。
 */
async function minimizeFailing(
  analyses: PluginAnalysis[],
  run: (subset: PluginAnalysis[]) => Promise<SubsetOutcome>,
  budget: { left: number },
  onStep?: ComposeOptions['onStep'],
): Promise<string[]> {
  let current = [...analyses]
  let changed = true
  while (changed && current.length > 1) {
    changed = false
    for (const candidate of [...current]) {
      if (budget.left <= 0) break
      const next = current.filter((item) => item !== candidate)
      if (!next.length) continue
      budget.left -= 1
      onStep?.({
        phase: 'minimize',
        detail: `尝试移除 ${candidate.manifest.name}`,
        index: analyses.length - next.length,
        total: analyses.length,
      })
      const outcome = await run(next)
      if (!outcome.passed) {
        current = next
        changed = true
        break
      }
    }
  }
  return pluginNames(current)
}

/** 贪心求一个通过组合：按输入顺序逐个加入，能通过就保留。 */
async function growPassing(
  analyses: PluginAnalysis[],
  run: (subset: PluginAnalysis[]) => Promise<SubsetOutcome>,
  budget: { left: number },
  onStep?: ComposeOptions['onStep'],
): Promise<string[]> {
  const passing: PluginAnalysis[] = []
  for (const [index, candidate] of analyses.entries()) {
    if (budget.left <= 0) break
    const next = [...passing, candidate]
    budget.left -= 1
    onStep?.({
      phase: 'grow',
      detail: `尝试加入 ${candidate.manifest.name}`,
      index,
      total: analyses.length,
    })
    const outcome = await run(next)
    if (outcome.passed) passing.push(candidate)
  }
  return pluginNames(passing)
}

async function composeOnVersion(
  pluginDirs: string[],
  options: ComposeOptions,
  version: string | undefined,
): Promise<CompositionResult> {
  if (!pluginDirs.length) throw new Error('compose needs at least one plugin directory')
  const mode = options.mode ?? 'mock'
  const trust = options.trust ?? 'local'
  const startedAt = Date.now()

  // 远程不可信代码默认不能在本机执行：
  //  - mock 会在 dshq 进程内跑 apply()，P0 直接拒绝（后续用容器化 mock 替代）；
  //  - real 由 runRealDsh 的 requireIsolation 强制沙箱。
  if (trust === 'remote' && mode !== 'static' && !options.allowDegraded) {
    if (mode === 'mock') {
      throw new IsolationRefusedError(
        '远程插件不能在 dshq 宿主进程内执行 mock（拥有你的用户权限）。' +
          '请改用 --mode static 做静态检查，或 --mode real --sandbox 在隔离环境里真实测试。',
      )
    }
  }

  const analyses: PluginAnalysis[] = []
  for (const dir of pluginDirs) {
    analyses.push(await analyzePlugin(dir))
  }

  // 执行前能力预检：策略禁止的能力一旦在声明面命中，直接拒绝启动。
  // 这比「先跑再判」省时间，也避免真的执行可疑代码。
  if (options.preflightPolicy && mode !== 'static') {
    const forbidden = new Set(options.preflightPolicy.forbidCapabilities ?? [])
    if (forbidden.size) {
      const caps = staticCapabilities(analyses)
      const hits = Object.entries(caps).flatMap(([plugin, list]) =>
        list
          .filter((capability) => forbidden.has(capability.kind))
          .map((capability) => `${plugin}: ${capability.kind}（${capability.target}）`),
      )
      if (hits.length) {
        throw new PolicyRefusedError(
          `策略禁止的能力在执行前被检出：${hits.slice(0, 5).join('；')}` +
            `${hits.length > 5 ? ` 等 ${hits.length} 项` : ''}。未启动执行。`,
        )
      }
    }
  }

  // 结果缓存：key = 插件内容摘要 × 模式 × DSH 版本 × 隔离后端。
  // 命中时直接复用整份报告，结论与首次运行完全一致。
  const cacheDir = options.cacheDir ?? defaultComposeCacheDir()
  const cacheEnabled = options.cache !== false && mode !== 'static'
  let cacheKey: string | undefined
  if (cacheEnabled) {
    const digests = await Promise.all(pluginDirs.map((dir) => digestPluginDir(dir)))
    cacheKey = composeCacheKey({
      digest: digests.sort().join(','),
      mode,
      dshVersion: version,
      isolation: options.dsh?.isolation ?? 'auto',
    })
    const hit = await readComposeCache(cacheDir, cacheKey)
    if (hit?.report) {
      const cached = hit.report
      return {
        report: {
          ...cached,
          createdAt: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
          notes: [
            ...cached.notes,
            '缓存命中：插件内容、DSH 版本与隔离后端均未变化，复用上次结论。',
          ],
          reused: true,
        },
        ledgers: {},
      }
    }
  }

  const notes: string[] = []
  if (mode === 'static') {
    notes.push('static 模式只读声明面，不执行插件代码；冲突证据等级为 inferred。')
  }
  if (mode === 'mock') {
    notes.push('mock 模式在共享的模拟 Cordis 上下文里执行 apply()，只覆盖注册面，不代表真实生命周期。')
  }
  if (mode === 'real') {
    notes.push('real 模式在真实 DSH 进程里加载整组插件，证据等级为 observed；耗时随插件数增长。')
  }
  notes.push('event 允许同一个事件多个 handler，事件重叠不计为冲突。')
  if (trust === 'remote' && options.allowDegraded && mode !== 'static') {
    notes.push('用户显式允许远程源在宿主执行（--allow-degraded）；结果不能作为隔离证据。')
  }

  if (mode === 'static') {
    const conflicts = staticConflicts(analyses)
    const failures: Array<{ plugin: string; message: string }> = []
    const verdict = verdictFor(conflicts, failures, 0, 0)
    const report: CompositionReport = {
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      mode,
      verdict,
      trust,
      assurance: { isolation: 'none' },
      plugins: summarizePlugins(analyses, { capabilities: staticCapabilities(analyses) }),
      conflicts,
      failures,
      notes,
      durationMs: Date.now() - startedAt,
      reproduce: {
        dshqVersion: readDshqVersion(),
        sources: options.sourceSnapshots ?? [],
        dshVersions: version ? [version] : [],
        mode,
        ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
        ...(options.dsh?.allowNetwork !== undefined
          ? { allowNetwork: options.dsh.allowNetwork }
          : {}),
        ...(options.preflightPolicy ? { policy: options.preflightPolicy } : {}),
        environment: environmentFingerprint({
          dshVersions: version ? [version] : [],
          ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
        }),
        command: options.commandLine ?? 'dshq compose',
      },
    }
    return { report: attachHash(report), ledgers: {} }
  }

  const ledgerMap: Record<string, EffectLedger> = {}
  const blockedNotes = new Set<string>()

  const runSubset = async (subset: PluginAnalysis[]): Promise<SubsetOutcome> => {
    if (mode === 'mock') {
      const simulation = await simulatePlugins(subset)
      const perPluginLedgers: Record<string, EffectLedger> = {}
      for (const analysis of subset) {
        const name = analysis.manifest.name
        const info = simulation.perPlugin.find((item) => item.name === name)
        const records = simulation.ledger.records.filter((record) => record.pluginId === name)
        const ledger = emptyLedger()
        ledger.records = records
        ledger.loadOrder = records.map((record) => `${record.kind}:${record.target}`)
        ledger.unloadOrder = [...ledger.loadOrder].reverse()
        ledger.duplicateRegistrations = simulation.ledger.duplicateRegistrations
        ledger.loadTimeMs = info?.loadTimeMs ?? 0
        ledger.activated = info?.applied ? [name] : []
        ledger.deactivated = info?.applied ? [name] : []
        perPluginLedgers[name] = ledger
      }
      const failures = simulation.perPlugin
        .filter((item) => !item.applied)
        .map((item) => ({
          plugin: item.name,
          message: item.error ?? 'apply() failed',
        }))
      const conflicts = [...ledgerConflicts(perPluginLedgers), ...packageConflicts(subset)]
      const leaked = Object.values(perPluginLedgers).reduce(
        (total, ledger) => total + ledger.records.filter((record) => record.leaked).length,
        0,
      )
      const verdict = verdictFor(conflicts, failures, leaked, simulation.ledger.errors.length)
      return {
        passed: verdict === 'pass',
        verdict,
        conflicts,
        failures,
        ledgers: perPluginLedgers,
        plugins: summarizePlugins(subset, {
          applied: new Map(
            subset.map((analysis) => {
              const name = analysis.manifest.name
              const info = simulation.perPlugin.find((item) => item.name === name)
              return [
                name,
                {
                  applied: info?.applied ?? false,
                  ...(info?.error ? { error: info.error } : {}),
                  loadTimeMs: info?.loadTimeMs ?? 0,
                },
              ]
            }),
          ),
          ledgers: perPluginLedgers,
          capabilities: simulation.capabilities,
        }),
        runtimeErrors: simulation.ledger.errors.length,
      }
    }

    // real
    const [first, ...rest] = subset
    if (!first) {
      return {
        passed: true,
        verdict: 'pass',
        conflicts: [],
        failures: [],
        ledgers: {},
        plugins: [],
        runtimeErrors: 0,
      }
    }
    const dsh = options.dsh ?? {}
    const result = await runRealDsh(
      first,
      {
        pluginDir: first.manifest.path,
        runtime: 'dsh',
        profile: dsh.profile,
        allowNetwork: dsh.allowNetwork,
        dshBin: dsh.dshBin,
        dshCommand: dsh.dshCommand,
        dshCacheDir: dsh.dshCacheDir,
        keepTemp: dsh.keepTemp,
        isolation: dsh.isolation,
        dshVersion: version ?? dsh.dshVersion,
        requireIsolation: trust === 'remote' && !options.allowDegraded,
        resolveServices: true,
        timeoutMs: options.timeoutMs,
        hmr: false,
      },
      rest,
    )
    const perPluginLedgers: Record<string, EffectLedger> = result.bundleLedgers ?? {
      [first.manifest.name]: result.ledger,
    }
    const rawFailures = result.bundleFailures ?? result.ledger.errors.map((message) => ({
      plugin: first.manifest.name,
      message,
    }))
    // 同一个插件可能同时有「activate failed」和 stderr 尾部两条记录，合并成一条。
    const failureMap = new Map<string, string[]>()
    const blockedByPlugin = new Map<string, string>()
    for (const item of rawFailures) {
      // 测试 profile 缺宿主服务、或提前结束时没观测到加载结果：不是组合问题，
      // 标成 blocked（未验证），不计失败。
      if (/waiting for service|未计入失败|not observed before early exit/i.test(item.message)) {
        blockedNotes.add(`${item.plugin}: ${item.message}`)
        blockedByPlugin.set(item.plugin, item.message)
        continue
      }
      const messages = failureMap.get(item.plugin) ?? []
      if (!messages.includes(item.message)) messages.push(item.message)
      failureMap.set(item.plugin, messages)
    }
    const failures = [...failureMap].map(([plugin, messages]) => ({
      plugin,
      message: messages.join('\n'),
    }))
    // 真实 DSH 的 effect 标签不带注册名（`tools.register()`），冲突从
    // 「重复注册」的激活错误里还原：错误消息点名的名字就是运行时证据，
    // 归属再用静态声明面交叉。还原出来的算冲突，不算 broken。
    const duplicate = duplicateRegistrationConflicts(failures, subset, perPluginLedgers)
    const conflicts = [...duplicate.conflicts, ...packageConflicts(subset)]
    const effectiveFailures = duplicate.remaining
    const leaked = Object.values(perPluginLedgers).reduce(
      (total, ledger) => total + ledger.records.filter((record) => record.leaked).length,
      0,
    )
    const runtimeErrors = Object.values(perPluginLedgers).reduce(
      (total, ledger) =>
        total +
        ledger.errors.filter(
          (message) =>
            !/waiting for service|未计入失败|not observed before early exit/i.test(message),
        ).length,
      0,
    )
    const verdict = verdictFor(conflicts, effectiveFailures, leaked, runtimeErrors)
    // 被还原成冲突的插件仍标失败（它确实没激活），只是不计入 broken。
    const failedPlugins = new Map([
      ...effectiveFailures.map((failure) => [failure.plugin, failure.message] as const),
      ...duplicate.explained,
    ])
    return {
      passed: verdict === 'pass',
      verdict,
      conflicts,
      failures: effectiveFailures,
      ledgers: perPluginLedgers,
      plugins: summarizePlugins(subset, { ledgers: perPluginLedgers }).map((plugin) => {
        if (failedPlugins.has(plugin.name)) {
          return { ...plugin, applied: false, error: failedPlugins.get(plugin.name) }
        }
        if (blockedByPlugin.has(plugin.name)) {
          return {
            ...plugin,
            applied: false,
            blocked: true,
            blockedReason: blockedByPlugin.get(plugin.name),
          }
        }
        return plugin
      }),
      runtimeErrors,
      observed: {
        dshVersion: result.dshVersion,
        isolation: result.isolationBackend ?? 'best-effort',
        ...(result.sandboxDescription ? { sandbox: result.sandboxDescription } : {}),
        ...(result.sandboxFallback ? { sandboxFallback: result.sandboxFallback } : {}),
        ...(result.nodeVersion ? { node: result.nodeVersion } : {}),
        ...(result.nodeSource ? { nodeSource: result.nodeSource } : {}),
        ...(result.dshEnginesNode ? { dshEnginesNode: result.dshEnginesNode } : {}),
        ...(result.serviceClosure ? { serviceClosure: result.serviceClosure } : {}),
        ...(result.serviceClosureNote ? { serviceClosureNote: result.serviceClosureNote } : {}),
        ...(result.workspaceDeps ? { workspaceDeps: result.workspaceDeps } : {}),
        ...(result.serviceStates ? { serviceStates: result.serviceStates } : {}),
        ...(result.serviceLayers ? { serviceLayers: result.serviceLayers } : {}),
      },
    }
  }

  options.onStep?.({ phase: mode, detail: `测试整组 ${analyses.length} 个插件` })
  const full = await runSubset(analyses)
  Object.assign(ledgerMap, full.ledgers)
  notes.push(
    ...[...blockedNotes].map((entry) => `缺少宿主服务（未计入失败）：${entry}`),
  )
  if (full.observed?.serviceClosure) {
    const closure = full.observed.serviceClosure
    if (closure.packages.length) {
      notes.push(`服务闭包：额外加载 ${closure.packages.join('、')}`)
    }
    if (closure.resolved.length) {
      notes.push(
        `服务闭包：${closure.resolved
          .map((item) => `${item.service}←${item.provider}`)
          .join('、')}`,
      )
    }
    if (closure.missing.length) {
      notes.push(`服务闭包：没有 host provider 的服务：${closure.missing.join('、')}`)
    }
  }
  if (full.observed?.serviceLayers) {
    const layers = full.observed.serviceLayers
    const l2 = layers.decisions.filter((decision) => decision.layer === 'L2-package')
    const l3 = layers.decisions.filter((decision) => decision.layer === 'L3-bundle')
    const l4 = layers.decisions.filter((decision) => decision.layer === 'L4-fake')
    if (l2.length) {
      notes.push(
        `服务补齐（单包）：${l2.map((d) => `${d.service}←${(d.chosen ?? '').replace('@deepseek-ai/', '')}`).join('、')}`,
      )
    }
    if (l3.length) {
      notes.push(
        `服务补齐（bundle）：${l3.map((d) => `${d.service}←${(d.chosen ?? '').replace('@deepseek-ai/', '')}`).join('、')}`,
      )
    }
    if (l4.length) {
      notes.push(`服务补齐（fake）：${l4.map((d) => d.service).join('、')}（只能证明能激活）`)
    }
  }
  if (full.observed?.serviceClosureNote) {
    notes.push(`服务闭包失败：${full.observed.serviceClosureNote}`)
  }
  if (full.observed?.workspaceDeps?.length) {
    notes.push(
      `依赖来自本地 workspace 构建：${full.observed.workspaceDeps.join('、')}（版本未发布，用 pnpm overrides 指向本地 tarball）`,
    )
  }
  if (full.observed?.serviceStates?.length) {
    const unavailable = full.observed.serviceStates.filter((item) => !item.available)
    notes.push(
      unavailable.length
        ? `服务就绪：${unavailable.map((item) => `${item.name}=不可用`).join('、')}`
        : `服务就绪：${full.observed.serviceStates.map((item) => item.name).join('、')} 全部可用`,
    )
  }
  if (mode === 'mock') {
    for (const plugin of full.plugins) {
      const kinds = new Set(plugin.capabilities.map((capability) => capability.kind))
      if (kinds.has('process')) {
        notes.push(`能力观测：${plugin.name} 在 mock 中启动了外部进程（建议用 real --sandbox 复核）`)
      }
      if (kinds.has('net')) {
        notes.push(`能力观测：${plugin.name} 在 mock 中发起了网络访问（建议用 real --sandbox 复核）`)
      }
    }
  }

  const budget = { left: Math.max(0, MAX_RUNS[mode] - 1) }
  const minimize = options.minimize ?? mode === 'mock'
  let minimalFailing: string[] | undefined
  let passingSubset: string[] | undefined

  if (!full.passed && minimize && analyses.length > 1) {
    minimalFailing = await minimizeFailing(analyses, runSubset, budget, options.onStep)
  }
  if (options.grow && analyses.length > 1) {
    passingSubset = await growPassing(analyses, runSubset, budget, options.onStep)
  }

  const isolation = full.observed?.isolation
  const sandboxed = Boolean(
    isolation && isolation !== 'best-effort' && isolation !== 'none',
  )
  const trustBoundary =
    isolation === 'docker' || isolation === 'podman'
      ? ('container' as const)
      : isolation === 'wsl'
        ? ('vm' as const)
        : isolation === 'bwrap'
          ? ('namespace' as const)
          : ('none' as const)
  const assurance =
    mode === 'mock'
      ? { isolation: 'in-process' as const }
      : {
          isolation: sandboxed ? ('sandboxed' as const) : ('host' as const),
          ...(sandboxed ? { trustBoundary } : { trustBoundary: 'none' as const }),
        }
  const fallback =
    trust === 'remote' && options.allowDegraded
      ? {
          occurred: true,
          policy: 'user-override' as const,
          reason: '远程源在宿主执行（用户显式允许）',
          confirmed: true,
        }
      : full.observed?.sandboxFallback
        ? {
            occurred: true,
            policy: 'backend-fallback' as const,
            reason: full.observed.sandboxFallback,
            confirmed: false,
          }
        : undefined
  if (fallback) {
    notes.push(`隔离降级：${fallback.reason ?? fallback.policy}（policy=${fallback.policy}）`)
  }

  const report: CompositionReport = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    mode,
    verdict: full.verdict,
    trust,
    assurance,
    ...(fallback ? { fallback } : {}),
    plugins: full.plugins,
    conflicts: full.conflicts,
    failures: full.failures,
    ...(full.observed ? { target: full.observed } : {}),
    ...(full.observed?.serviceLayers
      ? { serviceLayers: full.observed.serviceLayers.decisions }
      : {}),
    ...(minimalFailing && minimalFailing.length < analyses.length ? { minimalFailing } : {}),
    ...(passingSubset ? { passingSubset } : {}),
    notes,
    durationMs: Date.now() - startedAt,
  }

  if (cacheEnabled && cacheKey && full.verdict === 'pass') {
    // 只缓存通过的组合：失败结果每次重跑，避免把偶发环境问题固化。
    await writeComposeCache(cacheDir, {
      key: cacheKey,
      plugin: analyses.map((analysis) => analysis.manifest.name).join(','),
      createdAt: new Date().toISOString(),
      result: {
        applied: true,
        blocked: false,
        records: 0,
        leaked: 0,
        capabilities: [],
      },
      context: {
        mode,
        ...(version ? { dshVersion: version } : {}),
        isolation: options.dsh?.isolation,
      },
      report,
    })
  }
  const advice = recommendKeep(
    buildConflictGraph(
      analyses.map((analysis) => analysis.manifest.name),
      report.conflicts ?? [],
    ),
  )
  const finalReport = attachHash({
    ...report,
    advice: {
      keep: advice.keep,
      drop: advice.drop,
      edges: advice.graph.edges,
      components: advice.graph.components,
    },
    reproduce: {
      dshqVersion: readDshqVersion(),
      sources: options.sourceSnapshots ?? [],
      dshVersions: version ? [version] : [],
      mode,
      ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
      ...(options.dsh?.allowNetwork !== undefined ? { allowNetwork: options.dsh.allowNetwork } : {}),
      ...(options.preflightPolicy ? { policy: options.preflightPolicy } : {}),
      environment: environmentFingerprint({
        dshVersions: version ? [version] : [],
        ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
      }),
      command: options.commandLine ?? 'dshq compose',
    },
  })
  return { report: finalReport, ledgers: ledgerMap }
}

/**
 * 版本不满足插件声明的 finding，不算插件坏。
 *
 * 检查三类声明（DSH 生态实际都在用）：
 *  1. `engines.dsh`
 *  2. `peerDependencies['@deepseek-ai/dsh']`
 *  3. 其他 `peerDependencies['@deepseek-ai/dsh-*']`——官方子包与 DSH 同版本发布，
 *     例如 dsh-cost 写 `^0.1.0-rc.6`，在 0.2.x 上安装必然 ERESOLVE。
 *
 * 预发布一律 `includePrerelease`，否则 `>=0.2.2-rc.5` 匹配不到 0.2.3-alpha.4。
 */
function engineMismatch(
  analysis: PluginAnalysis,
  version: string,
): { range: string; field: string } | undefined {
  const checks: Array<{ range: string | undefined; field: string }> = [
    { range: analysis.manifest.engines?.dsh, field: 'engines.dsh' },
    {
      range: analysis.manifest.peerDependencies?.['@deepseek-ai/dsh'] as string | undefined,
      field: 'peer:@deepseek-ai/dsh',
    },
  ]
  for (const [name, range] of Object.entries(analysis.manifest.peerDependencies ?? {})) {
    if (name === '@deepseek-ai/dsh') continue
    if (!name.startsWith('@deepseek-ai/dsh-')) continue
    checks.push({ range: range as string, field: `peer:${name}` })
  }
  for (const check of checks) {
    if (!check.range) continue
    try {
      if (semver.satisfies(version, check.range, { includePrerelease: true })) continue
      return { range: check.range, field: check.field }
    } catch {
      continue
    }
  }
  return undefined
}

const VERDICT_RANK: Record<CompositionVerdict, number> = {
  pass: 0,
  degraded: 1,
  conflict: 2,
  broken: 3,
}

function worstVerdict(a: CompositionVerdict, b: CompositionVerdict): CompositionVerdict {
  return VERDICT_RANK[b] > VERDICT_RANK[a] ? b : a
}

/**
 * 组合测试的入口。
 *
 * 版本语义：**用户选哪个 DSH 版本，就在沙箱里下载并运行那个版本**。
 * 给了多个版本就是矩阵，逐版本给出结论；不给则退回 `dsh.dshVersion`
 * （旧用法）或本机已安装的版本。
 */
/**
 * 大组合分批执行：每批独立跑一遍（独立沙箱），最后合并冲突。
 *
 * 跨批冲突靠注册面交叉比对：同一 target 被不同批次的插件注册，也算冲突。
 * 代价是批次之间的「加载顺序」不真实——所以分批只用于规模探测，
 * 最终结论仍建议整组跑一次。
 */
async function composeInChunks(
  pluginDirs: string[],
  options: ComposeOptions,
  chunkSize: number,
): Promise<CompositionResult> {
  const startedAt = Date.now()
  const chunks: string[][] = []
  for (let index = 0; index < pluginDirs.length; index += chunkSize) {
    chunks.push(pluginDirs.slice(index, index + chunkSize))
  }
  const batches: Array<{ plugins: CompositionPlugin[]; conflicts: CompositionConflict[] }> = []
  let verdict: CompositionVerdict = 'pass'
  let reusedAll = true

  for (const [index, chunk] of chunks.entries()) {
    options.onStep?.({
      phase: 'chunk',
      detail: `第 ${index + 1}/${chunks.length} 批（${chunk.length} 个插件）`,
      index,
      total: chunks.length,
    })
    const result = await composeOnVersion(chunk, options, undefined)
    batches.push({ plugins: result.report.plugins, conflicts: result.report.conflicts })
    verdict = worstVerdict(verdict, result.report.verdict)
    if (!result.report.reused) reusedAll = false
  }

  const merged = mergeBatchConflicts(batches)
  const advice = recommendKeep(buildConflictGraph(merged.plugins, merged.conflicts))
  const report: CompositionReport = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    mode: options.mode ?? 'mock',
    verdict,
    ...(reusedAll && chunks.length ? { reused: true } : {}),
    plugins: batches.flatMap((batch) => batch.plugins),
    conflicts: merged.conflicts,
    failures: [],
    advice: {
      keep: advice.keep,
      drop: advice.drop,
      edges: advice.graph.edges,
      components: advice.graph.components,
    },
    reproduce: {
      dshqVersion: readDshqVersion(),
      sources: options.sourceSnapshots ?? [],
      dshVersions: [],
      mode: options.mode ?? 'mock',
      ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
      ...(options.preflightPolicy ? { policy: options.preflightPolicy } : {}),
      environment: environmentFingerprint({ dshVersions: [] }),
      command: options.commandLine ?? 'dshq compose',
    },
    notes: [
      `分批执行：${chunks.length} 批 × 最多 ${chunkSize} 个插件。`,
      '跨批冲突按注册面合并；批次之间的加载顺序不真实，最终结论建议整组复跑。',
      ...advice.notes,
    ],
    durationMs: Date.now() - startedAt,
  }
  return { report: attachHash(report), ledgers: {} }
}

export async function compose(
  pluginDirs: string[],
  options: ComposeOptions = {},
): Promise<CompositionResult> {
  if (options.chunk && options.chunk > 0 && pluginDirs.length > options.chunk) {
    return composeInChunks(pluginDirs, options, options.chunk)
  }
  const specs = options.dshVersions?.length
    ? options.dshVersions
    : options.dsh?.dshVersion
      ? [options.dsh.dshVersion]
      : []

  // static / mock 与 DSH 版本无关；矩阵只对 real 有意义。
  const needsMatrix = (options.mode ?? 'mock') === 'real' && specs.length > 0
  if (!needsMatrix) {
    return composeOnVersion(pluginDirs, options, undefined)
  }

  const catalog = await fetchDshVersionCatalog()
  const resolved = resolveDshVersionSpecs(specs, catalog)
  const matrixStartedAt = Date.now()
  const results: CompositionVersionResult[] = []
  let aggregateVerdict: CompositionVerdict = 'pass'
  let firstBadVersion: string | undefined

  // 并行只对已缓存/已安装的版本有意义：首次安装会抢同一把锁，默认串行。
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 1, resolved.length))
  const runOne = async (
    target: (typeof resolved)[number],
    index: number,
  ): Promise<CompositionVersionResult | undefined> => {
    options.onVersion?.({
      index,
      total: resolved.length,
      requested: target.requested,
      dshVersion: target.version,
    })
    const startedAt = Date.now()

    // 先做声明兼容性预检：不满足就不下载、不启动。
    const analyses = await Promise.all(pluginDirs.map((dir) => analyzePlugin(dir)))
    const mismatches = analyses
      .map((analysis) => ({ analysis, mismatch: engineMismatch(analysis, target.version) }))
      .filter((item) => item.mismatch)
    if (mismatches.length) {
      const result: CompositionVersionResult = {
        requested: target.requested,
        dshVersion: target.version,
        source: target.source,
        verdict: 'pass',
        incompatible: true,
        engineRange: mismatches[0].mismatch?.range,
        durationMs: Date.now() - startedAt,
        conflicts: [],
        failures: [],
        plugins: summarizePlugins(analyses),
        notes: [
          `插件声明的 ${mismatches[0].mismatch?.field ?? 'engines'} 范围 ${mismatches[0].mismatch?.range} 不包含 DSH ${target.version}，未启动。`,
        ],
      }
      return result
    }

    const single = await composeOnVersion(pluginDirs, options, target.version)
    const observed = single.report.target
    const result: CompositionVersionResult = {
      requested: target.requested,
      dshVersion: target.version,
      source: target.source,
      verdict: single.report.verdict,
      incompatible: false,
      durationMs: Date.now() - startedAt,
      conflicts: single.report.conflicts,
      failures: single.report.failures,
      plugins: single.report.plugins,
      notes: single.report.notes,
      ...(single.report.serviceLayers ? { serviceLayers: single.report.serviceLayers } : {}),
      ...(single.report.reused ? { reused: true } : {}),
      ...(observed?.dshVersion ? { dshVersion: observed.dshVersion } : {}),
      ...(observed?.node ? { node: observed.node } : {}),
      ...(observed?.nodeSource ? { nodeSource: observed.nodeSource } : {}),
      ...(observed?.dshEnginesNode ? { dshEnginesNode: observed.dshEnginesNode } : {}),
    }
    return result
  }

  const collected: Array<CompositionVersionResult | undefined> = new Array(resolved.length)
  if (concurrency === 1) {
    for (const [index, target] of resolved.entries()) {
      collected[index] = await runOne(target, index)
    }
  } else {
    let cursor = 0
    const workers = Array.from({ length: concurrency }, async () => {
      for (;;) {
        const index = cursor++
        if (index >= resolved.length) return
        collected[index] = await runOne(resolved[index], index)
      }
    })
    await Promise.all(workers)
  }

  for (const result of collected) {
    if (!result) continue
    results.push(result)
    if (result.incompatible) continue
    if (result.verdict !== 'pass' && !firstBadVersion) firstBadVersion = result.dshVersion
    aggregateVerdict = worstVerdict(aggregateVerdict, result.verdict)
  }

  const last = results[results.length - 1]
  const report: CompositionReport = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    mode: 'real',
    verdict: aggregateVerdict,
    requested: specs,
    versions: results,
    aggregate: {
      tested: results.length,
      passed: results.filter((item) => item.verdict === 'pass' && !item.incompatible).length,
      failed: results.filter(
        (item) => item.verdict !== 'pass' && !item.incompatible,
      ).length,
      incompatible: results.filter((item) => item.incompatible).length,
      ...(firstBadVersion ? { firstBadVersion } : {}),
    },
    ...(results.length && results.every((item) => item.reused) ? { reused: true } : {}),
    plugins: last?.plugins ?? [],
    conflicts: last?.conflicts ?? [],
    failures: last?.failures ?? [],
    notes: [
      `矩阵模式：按用户选择的 ${results.length} 个 DSH 版本逐个在沙箱里下载并运行。`,
      '版本不满足插件 engines.dsh / peerDependencies 时标 incompatible，不下载、不启动。',
    ],
    durationMs: Date.now() - matrixStartedAt,
    reproduce: {
      dshqVersion: readDshqVersion(),
      sources: options.sourceSnapshots ?? [],
      dshVersions: results.map((item) => item.dshVersion),
      mode: 'real',
      ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
      ...(options.dsh?.allowNetwork !== undefined ? { allowNetwork: options.dsh.allowNetwork } : {}),
      ...(options.preflightPolicy ? { policy: options.preflightPolicy } : {}),
      environment: environmentFingerprint({
        dshVersions: results.map((item) => item.dshVersion),
        ...(options.dsh?.isolation ? { isolation: options.dsh.isolation } : {}),
      }),
      command: options.commandLine ?? 'dshq compose',
    },
  }
  return { report: attachHash(report), ledgers: {} }
}
