import { describe, expect, it } from 'vitest'
import type { BundleIndex } from '../src/bundle-index.js'
import { parsePatchRows } from '../src/bundle-index.js'
import type { ServiceIndex } from '../src/service-index.js'
import { layeredToClosure, resolveServiceLayers } from '../src/service-layers.js'

function serviceIndex(providers: ServiceIndex['providers']): ServiceIndex {
  return { dshVersion: '0.0.0-test', generatedAt: '', providers }
}

function bundleIndex(bundles: BundleIndex['bundles']): BundleIndex {
  return { dshVersion: '0.0.0-test', generatedAt: '', bundles }
}

describe('four-layer service resolution', () => {
  it('uses L1 when the base already provides the service', () => {
    const result = resolveServiceLayers({
      wanted: ['sessions'],
      serviceIndex: serviceIndex([
        { service: 'sessions', package: '@deepseek-ai/dsh-session', requires: [], side: 'host' },
      ]),
      bundleIndex: bundleIndex([]),
      baseServices: ['sessions'],
    })
    expect(result.decisions[0].layer).toBe('L1-base')
    expect(result.packages).toEqual([])
  })

  it('prefers a self-contained single package (L2) over a bundle', () => {
    const result = resolveServiceLayers({
      wanted: ['webServer'],
      serviceIndex: serviceIndex([
        {
          service: 'webServer',
          package: '@deepseek-ai/dsh-host-webserver',
          requires: [],
          side: 'host',
        },
      ]),
      bundleIndex: bundleIndex([
        {
          name: '@deepseek-ai/dsh-web-app',
          patches: ['./cordis.patch.yml'],
          packages: ['@deepseek-ai/dsh-host-webserver', '@deepseek-ai/dsh-client-ui-chat'],
          rowCount: 127,
        },
      ]),
    })
    expect(result.decisions[0].layer).toBe('L2-package')
    expect(result.packages).toEqual(['@deepseek-ai/dsh-host-webserver'])
    expect(result.bundles).toEqual([])
  })

  it('falls back to the lightest bundle (L3) when the package needs missing services', () => {
    const result = resolveServiceLayers({
      wanted: ['tools'],
      serviceIndex: serviceIndex([
        {
          service: 'tools',
          package: '@deepseek-ai/dsh-tools',
          requires: ['systemPrompt'],
          side: 'host',
        },
      ]),
      bundleIndex: bundleIndex([
        {
          name: '@deepseek-ai/dsh-web-app',
          patches: [],
          packages: ['@deepseek-ai/dsh-tools'],
          rowCount: 127,
        },
        {
          name: '@deepseek-ai/dsh-sdk-minimal',
          patches: [],
          packages: ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-system-prompt'],
          rowCount: 37,
        },
      ]),
    })
    expect(result.decisions[0].layer).toBe('L3-bundle')
    // 选行数最少的，不是第一个
    expect(result.bundles).toEqual(['@deepseek-ai/dsh-sdk-minimal'])
  })

  it('uses L4 fake when no host provider exists', () => {
    const result = resolveServiceLayers({
      wanted: ['metrics'],
      serviceIndex: serviceIndex([
        { service: 'metrics', package: '@deepseek-ai/dsh-client-ui-x', requires: [], side: 'client' },
      ]),
      bundleIndex: bundleIndex([]),
    })
    expect(result.decisions[0].layer).toBe('L4-fake')
    expect(result.fake).toEqual(['metrics'])
    expect(result.decisions[0].reason).toContain('client')
  })

  it('reports missing when a provider exists but no bundle contains it and deps are unmet', () => {
    const result = resolveServiceLayers({
      wanted: ['weird'],
      serviceIndex: serviceIndex([
        { service: 'weird', package: '@deepseek-ai/dsh-weird', requires: ['nope'], side: 'host' },
      ]),
      bundleIndex: bundleIndex([]),
    })
    expect(result.decisions[0].layer).toBe('missing')
    expect(result.missing).toEqual(['weird'])
  })

  it('walks the closure of a chosen provider', () => {
    const result = resolveServiceLayers({
      wanted: ['agents'],
      serviceIndex: serviceIndex([
        { service: 'agents', package: '@deepseek-ai/dsh-agent', requires: ['sessionProjections'], side: 'host' },
        { service: 'sessionProjections', package: '@deepseek-ai/dsh-session-projection', requires: [], side: 'host' },
      ]),
      bundleIndex: bundleIndex([]),
    })
    // 依赖先被解析，所以 provider 顺序是「被依赖者在前」。
    expect(result.packages).toEqual([
      '@deepseek-ai/dsh-session-projection',
      '@deepseek-ai/dsh-agent',
    ])
    expect(result.decisions.map((decision) => decision.service)).toEqual([
      'sessionProjections',
      'agents',
    ])
  })

  it('converts to the legacy closure shape', () => {
    const resolution = resolveServiceLayers({
      wanted: ['sessions'],
      serviceIndex: serviceIndex([
        { service: 'sessions', package: '@deepseek-ai/dsh-session', requires: [], side: 'host' },
      ]),
      bundleIndex: bundleIndex([]),
    })
    const closure = layeredToClosure(resolution)
    expect(closure.packages).toEqual(['@deepseek-ai/dsh-session'])
    expect(closure.resolved).toEqual([
      { service: 'sessions', provider: '@deepseek-ai/dsh-session' },
    ])
  })
})

describe('bundle patch parsing', () => {
  it('handles the !!js custom tag without dropping rows', () => {
    const patch = [
      '- insert:',
      "    - id: a",
      "      name: '@deepseek-ai/dsh-session'",
      "      config:",
      "        root: !!js dshHomePath('sessions')",
      "    - id: b",
      "      name: '@deepseek-ai/dsh-tools'",
      '- id: c',
      "  name: '@deepseek-ai/dsh-system-prompt'",
      '  disabled: !!js "!ctx.get(\'profileContext\')"',
    ].join('\n')
    const parsed = parsePatchRows(patch)
    expect(parsed.rowCount).toBe(3)
    expect(parsed.packages).toEqual([
      '@deepseek-ai/dsh-session',
      '@deepseek-ai/dsh-tools',
      '@deepseek-ai/dsh-system-prompt',
    ])
  })
})
