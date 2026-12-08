import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { doctor } from '../src/doctor.js'

const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))

describe('doctor', () => {
  it('scores a clean plugin highly', async () => {
    const result = await doctor({
      pluginDir: example('clean-plugin'),
      allowUntested: true,
    })
    expect(result.report.score).toBeGreaterThanOrEqual(90)
    expect(result.report.badge).toBe('clean')
    expect(result.report.stats?.leaked).toBe(0)
  })

  it('flags a missing service as an error', async () => {
    const result = await doctor({ pluginDir: example('leaky-plugin') })
    const finding = result.findings.find(
      (item) => item.ruleId === 'graph/missing-service' && item.severity === 'error',
    )
    expect(finding).toBeDefined()
    expect(result.report.badge).toBe('broken')
  })

  it('flags cycles, dispose errors and unsafe spawns in the broken plugin', async () => {
    const result = await doctor({ pluginDir: example('broken-plugin') })
    expect(result.findings.some((item) => item.ruleId === 'graph/no-cycles')).toBe(true)
    expect(result.findings.some((item) => item.ruleId === 'effects/no-leak-on-unload')).toBe(true)
    expect(result.findings.some((item) => item.ruleId === 'security/no-unsafe-spawn')).toBe(true)
  })

  it('resolves host packages and the settings service without a false failure', async () => {
    const result = await doctor({ pluginDir: example('host-import-plugin'), allowUntested: true })
    expect(result.findings.some((item) => item.ruleId === 'runtime/load')).toBe(false)
    expect(result.findings.some((item) => item.ruleId === 'graph/missing-service')).toBe(false)
    expect(result.report.badge).toBe('clean')
  })

  it('stubs host services instead of crashing on ctx.web', async () => {
    const result = await doctor({ pluginDir: example('host-service-plugin'), allowUntested: true })
    expect(result.findings.some((item) => item.ruleId === 'runtime/load')).toBe(false)
    expect(result.findings.some((item) => item.ruleId === 'hmr/preserve-state' && item.severity === 'error')).toBe(false)
    expect(result.report.badge).toBe('clean')
  })
})
