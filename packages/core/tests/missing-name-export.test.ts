import { describe, expect, it } from 'vitest'
import { runRules } from '../src/rules.js'
import type { PluginAnalysis } from '../src/types.js'

/**
 * 入口没导出 `name` 时 Cordis 把 fiber 命名为 `root`，按名字观察的工具
 * （dshq、依赖图、HMR）都找不到它。这条规则把根因直接说出来，而不是只报
 * 「60 秒内没有加载」，让作者去查依赖和入口路径。
 */
function analysis(overrides: Partial<PluginAnalysis>): PluginAnalysis {
  return {
    manifest: { name: 'dsh-glassbox', path: '/tmp/g', dsh: { bundle: { patch: './p.js' } } },
    graph: { nodes: [], edges: [] },
    entry: '/tmp/g/lib/index.js',
    files: [],
    imports: [],
    injections: [],
    provided: [],
    registrations: { tools: [], services: [], events: [], commands: [], ui: [] },
    spawns: [],
    leakRisks: [],
    usedServices: [],
    warnings: [],
    ...overrides,
  } as PluginAnalysis
}

const emptyLedger = {
  records: [],
  loadOrder: [],
  unloadOrder: [],
  duplicateRegistrations: [],
  loadTimeMs: 10,
  unloadTimeMs: 0,
  activated: [],
  deactivated: [],
  errors: [],
}

describe('lifecycle/missing-name-export', () => {
  it('flags an entry without an exported name', () => {
    const findings = runRules({
      analysis: analysis({ pluginName: undefined }),
      ledger: emptyLedger,
      scenarios: [],
      options: {},
    })
    const hit = findings.find((item) => item.ruleId === 'lifecycle/missing-name-export')
    expect(hit?.severity).toBe('warn')
    expect(hit?.message).toContain('root')
    expect(hit?.fix).toContain('export const name')
  })

  it('stays quiet when the entry exports a name', () => {
    const findings = runRules({
      analysis: analysis({ pluginName: 'dsh-glassbox' }),
      ledger: emptyLedger,
      scenarios: [],
      options: {},
    })
    expect(findings.some((item) => item.ruleId === 'lifecycle/missing-name-export')).toBe(false)
  })

  it('does not flag a package without an entry file', () => {
    // 没有入口是 manifest/entry 的问题，不该同时报缺 name。
    const findings = runRules({
      analysis: analysis({ entry: undefined, pluginName: undefined }),
      ledger: emptyLedger,
      scenarios: [],
      options: {},
    })
    expect(findings.some((item) => item.ruleId === 'lifecycle/missing-name-export')).toBe(false)
  })

  it('never flags a plain npm package without dsh metadata', () => {
    // zod / @dshq/core 这类包没有 dsh 字段，也不会被 Cordis 加载成 fiber。
    // 对它们报「缺 name 导出」是纯噪音。
    const findings = runRules({
      analysis: analysis({
        manifest: { name: 'zod', path: '/tmp/zod' } as PluginAnalysis['manifest'],
        pluginName: undefined,
      }),
      ledger: emptyLedger,
      scenarios: [],
      options: {},
    })
    expect(findings.some((item) => item.ruleId === 'lifecycle/missing-name-export')).toBe(false)
  })
})
