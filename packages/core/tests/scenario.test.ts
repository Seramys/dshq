import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzePlugin } from '../src/analyze.js'
import { runScenario } from '../src/scenario.js'
import { loadScenarios } from '../src/scenario.js'

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url))
const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))

describe('scenario runner', () => {
  it('passes the clean weather scenario', async () => {
    const analysis = await analyzePlugin(example('clean-plugin'))
    const scenarios = await loadScenarios('examples/scenarios/clean.yaml', projectRoot)
    const result = runScenario(analysis, scenarios[0]!)
    expect(result.passed).toBe(true)
    expect(result.trace.length).toBeGreaterThan(1)
    expect(result.trace.some((span) => span.kind === 'tool')).toBe(true)
  })

  it('fails the broken scenario', async () => {
    const analysis = await analyzePlugin(example('broken-plugin'))
    const scenarios = await loadScenarios('examples/scenarios/broken.yaml', projectRoot)
    const result = runScenario(analysis, scenarios[0]!)
    expect(result.passed).toBe(false)
  })
})
