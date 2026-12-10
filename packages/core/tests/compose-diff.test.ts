import { describe, expect, it } from 'vitest'
import { diffComposeReports, renderComposeBadge, renderComposeDiff } from '../src/compose-diff.js'
import type { CompositionReport } from '../src/types.js'

function report(overrides: Partial<CompositionReport> = {}): CompositionReport {
  return {
    schemaVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    mode: 'real',
    verdict: 'pass',
    plugins: [
      { name: 'a', dir: '/a', applied: true, blocked: false, loadTimeMs: 0, records: 1, leaked: 0, capabilities: [] },
    ],
    conflicts: [],
    failures: [],
    notes: [],
    durationMs: 1,
    ...overrides,
  } as CompositionReport
}

describe('compose diff', () => {
  it('reports no change for identical reports', () => {
    const diff = diffComposeReports(report(), report())
    expect(diff.unchanged).toBe(true)
    expect(renderComposeDiff(diff)).toContain('没有变化')
  })

  it('flags a version going from pass to broken', () => {
    const before = report({
      versions: [
        { requested: 'x', dshVersion: '0.2.2', source: 'exact', verdict: 'pass', incompatible: false, durationMs: 1, conflicts: [], failures: [], plugins: [], notes: [] },
      ],
    })
    const after = report({
      versions: [
        { requested: 'x', dshVersion: '0.2.2', source: 'exact', verdict: 'broken', incompatible: false, durationMs: 1, conflicts: [], failures: [], plugins: [], notes: [] },
      ],
    })
    const diff = diffComposeReports(before, after)
    expect(diff.verdictRegressions).toHaveLength(1)
    expect(diff.verdictRegressions[0].detail).toContain('pass → broken')
  })

  it('separates added and removed conflicts', () => {
    const before = report({
      conflicts: [{ kind: 'tool', target: 'a.read', plugins: ['x'], evidenceStrength: 'observed' }],
    })
    const after = report({
      conflicts: [{ kind: 'tool', target: 'b.write', plugins: ['y', 'z'], evidenceStrength: 'observed' }],
    })
    const diff = diffComposeReports(before, after)
    expect(diff.addedConflicts.map((entry) => entry.key)).toEqual(['tool:b.write'])
    expect(diff.removedConflicts.map((entry) => entry.key)).toEqual(['tool:a.read'])
  })

  it('detects plugin regression and recovery', () => {
    const before = report()
    const after = report({
      plugins: [
        { name: 'a', dir: '/a', applied: false, blocked: false, loadTimeMs: 0, records: 0, leaked: 0, capabilities: [] },
      ],
    })
    expect(diffComposeReports(before, after).pluginRegressions).toHaveLength(1)
    expect(diffComposeReports(after, before).pluginRecoveries).toHaveLength(1)
  })

  it('only calls a badge compose-clean when nothing is faked', () => {
    expect(renderComposeBadge(report())).toContain('compose-clean')
    expect(renderComposeBadge(report(), { hasFakeServices: true })).toContain('compose pass')
    expect(renderComposeBadge(report({ verdict: 'broken' }))).toContain('compose broken')
  })
})
