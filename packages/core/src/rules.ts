import { BASE_SERVICES } from './analyze.js'
import { findCycles } from './graph.js'
import type {
  EffectLedger,
  Finding,
  MatrixEntry,
  PluginAnalysis,
  ScenarioResult,
} from './types.js'

export type Dimension = 'correctness' | 'compatibility' | 'performance' | 'security'

export interface RuleContext {
  analysis: PluginAnalysis
  ledger: EffectLedger
  scenarios: ScenarioResult[]
  matrix?: MatrixEntry[]
  options: {
    strict?: boolean
    allowNetwork?: boolean
    loadTimeBudgetMs?: number
    effectBudget?: number
  }
}

export interface RuleDefinition {
  id: string
  dimension: Dimension
  evaluate: (ctx: RuleContext) => Finding[]
}

const finding = (
  ruleId: string,
  severity: Finding['severity'],
  message: string,
  extra: Partial<Finding> = {},
): Finding => ({
  ruleId,
  severity,
  evidenceStrength: 'observed',
  message,
  ...extra,
})

export const RULES: RuleDefinition[] = [
  {
    id: 'graph/no-cycles',
    dimension: 'correctness',
    evaluate: ({ analysis }) => {
      const cycles = findCycles(analysis.graph)
      if (!cycles.length) return []
      return [
        finding('graph/no-cycles', 'error', `发现 ${cycles.length} 个依赖环`, {
          target: cycles[0]?.join(' → '),
          evidence: cycles,
          fix: '打破循环依赖，或把共享逻辑下沉到独立服务。',
        }),
      ]
    },
  },
  {
    id: 'graph/missing-service',
    dimension: 'correctness',
    evaluate: ({ analysis }) => {
      const provided = new Set(analysis.provided)
      const missing = analysis.injections.filter(
        (dep) => !provided.has(dep) && !BASE_SERVICES.has(dep),
      )
      return missing.map((dep) =>
        finding('graph/missing-service', 'error', `依赖的服务 "${dep}" 没有被任何插件提供`, {
          target: dep,
          fix: `声明一个提供 "${dep}" 的插件，或从 inject 中移除它。`,
        }),
      )
    },
  },
  {
    id: 'graph/unused-dependency',
    dimension: 'correctness',
    evaluate: ({ analysis }) => {
      const used = new Set(analysis.usedServices)
      const provided = new Set(analysis.provided)
      return analysis.injections
        .filter((dep) => !used.has(dep) && !provided.has(dep) && BASE_SERVICES.has(dep))
        .map((dep) =>
          finding('graph/unused-dependency', 'warn', `声明了依赖 "${dep}"，但没有在代码中使用`, {
            target: dep,
            evidenceStrength: 'inferred',
            fix: `从 inject 中移除 "${dep}"，或实际使用 ctx.${dep}。`,
          }),
        )
    },
  },
  {
    id: 'effects/no-leak-on-unload',
    dimension: 'correctness',
    evaluate: ({ ledger }) => {
      const out: Finding[] = []
      for (const record of ledger.records.filter((r) => r.leaked)) {
        const inferred = record.evidenceStrength === 'inferred'
        out.push(
          finding(
            'effects/no-leak-on-unload',
            inferred ? 'warn' : 'error',
            inferred ? `静态扫描发现可能的泄漏点：${record.target}` : `卸载后残留 ${record.kind} "${record.target}"`,
            {
              target: record.target,
              evidenceStrength: record.evidenceStrength,
              evidence: inferred ? (record.snippet ?? record.target) : record,
              file: record.file,
              line: record.line,
              fix: '用 ctx.effect / ctx.on 的返回值，或把注册包进可回滚的 effect。',
            },
          ),
        )
      }
      for (const error of ledger.errors) {
        out.push(
          finding('effects/no-leak-on-unload', 'error', `卸载过程中出错：${error}`, {
            target: 'dispose',
            evidence: error,
            fix: '让 dispose 幂等，并捕获可预期的异常。',
          }),
        )
      }
      return out
    },
  },
  {
    id: 'effects/no-duplicate-registration',
    dimension: 'correctness',
    evaluate: ({ ledger }) =>
      ledger.duplicateRegistrations.map((key) =>
        finding('effects/no-duplicate-registration', 'error', `重复注册：${key}`, {
          target: key,
          fix: '注册前检查是否已存在；热重载时先 dispose 旧实例。',
        }),
      ),
  },
  {
    id: 'lifecycle/order',
    dimension: 'correctness',
    evaluate: ({ ledger }) => {
      if (!ledger.loadOrder.length || !ledger.unloadOrder.length) return []
      const expected = [...ledger.loadOrder].reverse()
      const actual = ledger.unloadOrder.filter((key) => expected.includes(key))
      const expectedFiltered = expected.filter((key) => actual.includes(key))
      const mismatch = actual.some((key, index) => key !== expectedFiltered[index])
      if (!mismatch) return []
      return [
        finding('lifecycle/order', 'warn', '卸载顺序与加载顺序不是严格逆序', {
          target: 'lifecycle',
          evidence: { expected: expectedFiltered, actual },
          fix: '让 disposer 按后进先出执行；不要手动打乱 effect 的释放顺序。',
        }),
      ]
    },
  },
  {
    id: 'coeffects/activate-on-provide',
    dimension: 'correctness',
    evaluate: ({ analysis, ledger }) => {
      if (!analysis.injections.length) return []
      if (ledger.activated.length) return []
      return [
        finding('coeffects/activate-on-provide', 'info', '没有观察到 coeffects 激活；如果插件使用 ctx.inject，请确认依赖在测试 profile 中可用', {
          target: analysis.injections.join(','),
          evidenceStrength: 'inferred',
          fix: '在测试 profile 中挂载依赖服务，或改用显式 inject。',
        }),
      ]
    },
  },
  {
    id: 'coeffects/deactivate-on-remove',
    dimension: 'correctness',
    evaluate: ({ analysis, ledger }) => {
      if (!analysis.injections.length) return []
      if (ledger.deactivated.length) return []
      return [
        finding('coeffects/deactivate-on-remove', 'info', '没有观察到依赖移除时的停用记录', {
          target: analysis.injections.join(','),
          evidenceStrength: 'inferred',
          fix: '为依赖移除场景增加测试；确认插件能优雅停用。',
        }),
      ]
    },
  },
  {
    id: 'runtime/unload-unobservable',
    dimension: 'correctness',
    evaluate: ({ ledger }) => {
      if (!ledger.unloadUnobservable) return []
      return [
        finding(
          'runtime/unload-unobservable',
          'info',
          '这次用的是常驻服务模板，进程被强制结束前拿不到卸载快照，卸载残留未验证',
          {
            target: 'runtime',
            evidenceStrength: 'inferred',
            fix: '插件 inject 的服务只有常驻模板才提供；想验证卸载，用 --profile-template sdk 单独跑一次（会缺服务，但能观测 dispose）。',
          },
        ),
      ]
    },
  },
  {
    id: 'runtime/stub-services',
    dimension: 'correctness',
    evaluate: ({ ledger }) => {
      if (!ledger.stubs?.length) return []
      return [
        finding(
          'runtime/stub-services',
          'info',
          `测试 profile 注入了宿主服务桩：${ledger.stubs.join(', ')}`,
          {
            target: 'runtime',
            evidenceStrength: 'observed',
            fix: '插件依赖真实桌面服务的行为（HTTP 路由、面板挂载）未在本次体检中验证。',
          },
        ),
      ]
    },
  },
  {
    id: 'hmr/preserve-state',
    dimension: 'correctness',
    evaluate: ({ ledger, options }) => {
      if (ledger.hmrInconclusive) {
        return [
          finding(
            'hmr/preserve-state',
            options.strict ? 'warn' : 'info',
            '文件变更热重载未在时间窗口内触发，未验证（不代表插件有问题）',
            {
              target: 'hmr',
              evidenceStrength: 'inferred',
              fix: '换一个 DSH 版本或在真实桌面环境里重跑，确认 HMR watcher 是否监听该插件目录。',
            },
          ),
        ]
      }
      if (ledger.hmrPassed === undefined) {
        return [
          finding(
            'hmr/preserve-state',
            options.strict ? 'warn' : 'info',
            '热重载尚未实测（没有触发重启）',
            {
              target: 'hmr',
              evidenceStrength: 'inferred',
              fix: '真实模式会在目标 active 后调用 fiber.restart()；拿不到结果时检查插件是否支持重启。',
            },
          ),
        ]
      }
      const modeLabel =
        ledger.hmrMode === 'file' ? '文件变更热重载' : ledger.hmrMode === 'restart' ? 'fiber restart 热重载' : '热重载'
      if (!ledger.hmrPassed) {
        return [
          finding('hmr/preserve-state', 'error', `${modeLabel}冒烟失败：没有回到 active`, {
            target: 'hmr',
            fix: '让 apply 幂等，清理上一次的注册和全局状态。',
          }),
        ]
      }
      if (ledger.hmrStatePreserved === true) {
        return [
          finding(
            'hmr/preserve-state',
            'info',
            `${modeLabel}通过，业务状态在重载前后保持一致`,
            {
              target: 'hmr',
              evidenceStrength: 'observed',
            },
          ),
        ]
      }
      if (ledger.hmrStatePreserved === false) {
        return [
          finding('hmr/preserve-state', 'warn', `${modeLabel}后业务状态发生变化`, {
            target: 'hmr',
            evidenceStrength: 'observed',
            fix: '在热重载时恢复 dshq:state 快照，或把状态移出插件实例。',
          }),
        ]
      }
      return [
        finding(
          'hmr/preserve-state',
          'info',
          `${modeLabel}冒烟通过（插件未实现 dshq:state 快照契约，未验证业务状态）`,
          {
            target: 'hmr',
            evidenceStrength: 'inferred',
            fix: '如需验证状态保留，实现 ctx.provide("dshq:state", { snapshot() { ... } })。',
          },
        ),
      ]
    },
  },
  {
    id: 'compat/dsh-version',
    dimension: 'compatibility',
    evaluate: ({ matrix }) => {
      if (!matrix?.length) {
        return [
          finding('compat/dsh-version', 'info', '未跑 DSH 版本矩阵；compatibility 维度标记为 untested', {
            target: 'matrix',
            evidenceStrength: 'inferred',
            fix: '运行 dshq matrix --dsh <versions>。',
          }),
        ]
      }
      const incompatible = matrix.filter((entry) => entry.incompatible)
      const realFailures = matrix.filter(
        (entry) => !entry.loaded && !entry.blocked && !entry.incompatible,
      )
      const blocked = matrix.filter((entry) => entry.blocked)
      const findings = realFailures.map((entry) =>
        finding('compat/dsh-version', 'error', `DSH ${entry.dshVersion} 加载失败`, {
          target: entry.dshVersion,
          evidence: entry.error,
          fix: '检查 DSH API 变更，或增加版本适配层。',
        }),
      )
      if (blocked.length) {
        findings.push(
          finding(
            'compat/dsh-version',
            'info',
            `${blocked.length} 个 DSH 版本因测试 profile 缺少宿主服务而未能验证`,
            {
              target: 'matrix',
              evidenceStrength: 'observed',
              fix: '在真实桌面 profile 中验证，或为测试 profile 提供对应服务。',
            },
          ),
        )
      }
      if (incompatible.length) {
        findings.push(
          finding(
            'compat/dsh-version',
            'info',
            `${incompatible.length} 个 DSH 版本在插件声明的 engines.dsh 范围外，未运行`,
            {
              target: 'matrix',
              evidenceStrength: 'inferred',
              evidence: incompatible.map((entry) => `${entry.dshVersion} (${entry.engineRange})`),
              fix: '如需支持这些版本，放宽 engines 范围并做适配。',
            },
          ),
        )
      }
      if (!realFailures.length && !blocked.length && !incompatible.length) return []
      return findings
    },
  },
  {
    id: 'perf/load-time-budget',
    dimension: 'performance',
    evaluate: ({ ledger, options }) => {
      // 口径包含宿主启动时（老探针没有 loading 快照），这个数字和插件本身
      // 无关，不能拿来扣分。
      if (ledger.loadTimeIncludesHostBoot) return []
      const budget = options.loadTimeBudgetMs ?? 500
      if (ledger.loadTimeMs <= budget) return []
      return [
        finding('perf/load-time-budget', 'warn', `加载耗时 ${Math.round(ledger.loadTimeMs)}ms，超过预算 ${budget}ms`, {
          target: 'load',
          evidence: { loadTimeMs: ledger.loadTimeMs, budget },
          fix: '把重活移到首次使用时；减少加载期的同步 I/O。',
        }),
      ]
    },
  },
  {
    id: 'perf/effect-count-budget',
    dimension: 'performance',
    evaluate: ({ ledger, options }) => {
      const budget = options.effectBudget ?? 100
      if (ledger.records.length <= budget) return []
      return [
        finding('perf/effect-count-budget', 'warn', `注册了 ${ledger.records.length} 个 effect，超过预算 ${budget}`, {
          target: 'effects',
          evidence: { effects: ledger.records.length, budget },
          fix: '合并批量注册；把冷门能力拆成子插件。',
        }),
      ]
    },
  },
  {
    id: 'security/no-unsafe-spawn',
    dimension: 'security',
    evaluate: ({ analysis, options }) => {
      const out: Finding[] = []
      // 同一个文件里几十处 spawn 逐条报会淹没真正的问题；按文件聚合成一条。
      const spawnsByFile = new Map<string, typeof analysis.spawns>()
      for (const site of analysis.spawns) {
        const list = spawnsByFile.get(site.file) ?? []
        list.push(site)
        spawnsByFile.set(site.file, list)
      }
      for (const [file, sites] of spawnsByFile) {
        out.push(
          finding(
            'security/no-unsafe-spawn',
            options.allowNetwork ? 'info' : 'warn',
            `插件启动外部进程 ${sites.length} 处`,
            {
              target: file,
              file,
              line: sites[0]?.line,
              evidenceStrength: 'inferred',
              evidence: sites
                .slice(0, 5)
                .map((site) => `第 ${site.line} 行：${site.snippet}`)
                .join('\n'),
              fix: '声明所需权限；对参数做白名单校验；优先使用 DSH 的沙箱。',
            },
          ),
        )
      }
      for (const risk of analysis.leakRisks.filter((r) => r.kind === 'worker' || r.kind === 'process')) {
        out.push(
          finding('security/no-unsafe-spawn', 'warn', `使用了 ${risk.kind}，需要确认生命周期与权限`, {
            target: `${risk.file}:${risk.line}`,
            file: risk.file,
            line: risk.line,
            evidenceStrength: 'inferred',
            evidence: risk.snippet,
          }),
        )
      }
      return out
    },
  },
  {
    id: 'security/env-access',
    dimension: 'security',
    evaluate: ({ analysis, options }) => {
      const reads = analysis.envReads ?? []
      if (!reads.length) return []
      return [
        finding(
          'security/env-access',
          options.allowNetwork ? 'info' : 'warn',
          `插件读取 ${reads.length} 个环境变量：${reads.slice(0, 5).join('、')}${
            reads.length > 5 ? ' 等' : ''
          }`,
          {
            target: 'environment',
            evidenceStrength: 'inferred',
            evidence: reads.join(', '),
            fix: '确认只读取必要变量；不要在插件里读取 API key / token。',
          },
        ),
      ]
    },
  },
  {
    id: 'lifecycle/missing-name-export',
    dimension: 'correctness',
    evaluate: ({ analysis }) => {
      // 只对 DSH 插件生效。普通 npm 包（zod、@dshq/core 这类）没有 dsh 字段，
      // 也不该导出 name——它们根本不会被 Cordis 加载成 fiber。
      if (!analysis.manifest.dsh) return []
      // 静态扫描入口导出是唯一可靠的信号：Cordis 用插件导出的 name 给 fiber
      // 命名，缺了就用祖先 fiber 的名字（实测 glassbox 0.2.2 是 `Include`，
      // 不一定是 `root`），所以运行时也猜不出这个结论。
      if (!analysis.entry || analysis.pluginName) return []
      return [
        finding(
          'lifecycle/missing-name-export',
          'warn',
          '入口没有导出 name：Cordis 会用祖先 fiber 的名字（常是 root 或宿主内部名）命名它，依赖 fiber 名的工具（依赖图、HMR 状态保留）看不到这个插件',
          {
            target: analysis.entry ? 'entry' : 'runtime',
            evidence: analysis.entry,
            fix: '在插件入口加 `export const name = "<插件名>"`，与 apply / inject 并列。',
          },
        ),
      ]
    },
  },
  {
    id: 'manifest/dsh-field',
    dimension: 'correctness',
    evaluate: ({ analysis }) =>
      analysis.manifest.dsh
        ? []
        : [
            finding('manifest/dsh-field', 'warn', 'package.json 缺少 dsh 字段；DSH 可能不会把它识别为插件', {
              target: 'package.json',
              fix: '添加 dsh 元数据（profile / bundle / client 等）。',
            }),
          ],
  },
  {
    id: 'manifest/entry',
    dimension: 'correctness',
    evaluate: ({ analysis }) =>
      analysis.entry
        ? []
        : [
            finding('manifest/entry', 'error', '没有找到入口文件', {
              target: 'package.json',
              fix: '设置 main/module，或提供 src/index.ts。',
            }),
          ],
  },
]

export function runRules(ctx: RuleContext): Finding[] {
  return RULES.flatMap((rule) => rule.evaluate(ctx))
}

export function dimensionForRule(ruleId: string): Dimension {
  if (ruleId.startsWith('compat/')) return 'compatibility'
  if (ruleId.startsWith('perf/')) return 'performance'
  if (ruleId.startsWith('security/')) return 'security'
  return 'correctness'
}
