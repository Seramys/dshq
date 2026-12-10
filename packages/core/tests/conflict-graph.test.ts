import { describe, expect, it } from 'vitest'
import {
  buildConflictGraph,
  estimateDuration,
  mergeBatchConflicts,
  recommendKeep,
} from '../src/conflict-graph.js'
import type { CompositionConflict } from '../src/types.js'

function conflict(kind: CompositionConflict['kind'], target: string, plugins: string[]): CompositionConflict {
  return { kind, target, plugins, evidenceStrength: 'observed' }
}

describe('conflict graph', () => {
  it('builds edges and connected components', () => {
    const graph = buildConflictGraph(
      ['a', 'b', 'c', 'd'],
      [conflict('tool', 'x', ['a', 'b']), conflict('tool', 'y', ['b', 'c'])],
    )
    expect(graph.edges).toHaveLength(2)
    expect(graph.components).toEqual([['a', 'b', 'c'], ['d']])
    expect(graph.degree.b).toBe(2)
  })

  it('recommends keeping the low-degree plugins', () => {
    const graph = buildConflictGraph(
      ['hub', 'a', 'b', 'c'],
      [
        conflict('tool', 'x', ['hub', 'a']),
        conflict('tool', 'y', ['hub', 'b']),
        conflict('tool', 'z', ['hub', 'c']),
      ],
    )
    const advice = recommendKeep(graph)
    expect(advice.drop).toEqual(['hub'])
    expect(advice.keep).toEqual(['a', 'b', 'c'])
  })

  it('says everything can coexist when there are no conflicts', () => {
    const advice = recommendKeep(buildConflictGraph(['a', 'b'], []))
    expect(advice.drop).toEqual([])
    expect(advice.notes[0]).toContain('没有冲突')
  })

  it('merges conflicts from multiple batches', () => {
    const merged = mergeBatchConflicts([
      {
        plugins: [{ name: 'a' }, { name: 'b' }] as never,
        conflicts: [conflict('tool', 'shared', ['a'])],
      },
      {
        plugins: [{ name: 'c' }, { name: 'd' }] as never,
        conflicts: [conflict('tool', 'shared', ['d'])],
      },
    ])
    expect(merged.plugins).toEqual(['a', 'b', 'c', 'd'])
    expect(merged.conflicts).toHaveLength(1)
    expect(merged.conflicts[0].plugins).toEqual(['a', 'd'])
  })

  it('estimates duration by mode and size', () => {
    const staticRun = estimateDuration({ plugins: 10, versions: 1, mode: 'static' })
    const realRun = estimateDuration({ plugins: 10, versions: 2, mode: 'real' })
    expect(realRun.seconds).toBeGreaterThan(staticRun.seconds * 100)
    expect(realRun.label).toContain('分钟')
  })
})
