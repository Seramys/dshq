import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzePlugin } from '../src/analyze.js'
import { findCycles } from '../src/graph.js'

const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))

describe('analyzePlugin', () => {
  it('finds tools, services, events and injections', async () => {
    const analysis = await analyzePlugin(example('clean-plugin'))
    expect(analysis.registrations.tools).toContain('get_weather')
    expect(analysis.provided).toContain('weatherService')
    expect(analysis.registrations.events).toContain('weather/refresh')
    expect(analysis.injections).toContain('tools')
    expect(analysis.graph.nodes.some((node) => node.kind === 'tool')).toBe(true)
  })

  it('detects a self dependency cycle', async () => {
    const analysis = await analyzePlugin(example('broken-plugin'))
    const cycles = findCycles(analysis.graph)
    expect(cycles.length).toBeGreaterThan(0)
  })

  it('detects leak risks and spawn sites', async () => {
    const analysis = await analyzePlugin(example('leaky-plugin'))
    expect(analysis.leakRisks.some((risk) => risk.kind === 'timer')).toBe(true)
    expect(analysis.leakRisks.some((risk) => risk.kind === 'global')).toBe(true)
  })
})
