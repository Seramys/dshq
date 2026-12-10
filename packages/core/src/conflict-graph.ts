import type { CompositionConflict, CompositionPlugin } from './types.js'

export interface ConflictEdge {
  /** 冲突双方（插件名），按字典序。 */
  a: string
  b: string
  kind: CompositionConflict['kind']
  target: string
}

export interface ConflictGraph {
  plugins: string[]
  edges: ConflictEdge[]
  /** 连通分量：一个分量内部存在冲突，分量之间互不相干。 */
  components: string[][]
  /** 每个插件的冲突邻居数。 */
  degree: Record<string, number>
}

export interface ConflictAdvice {
  graph: ConflictGraph
  /** 必须二选一的成对约束。 */
  pairConstraints: ConflictEdge[]
  /** 建议保留的插件集合（近似最大独立集）。 */
  keep: string[]
  /** 建议去掉的插件（冲突最少代价）。 */
  drop: string[]
  notes: string[]
}

/** 把冲突列表变成「插件 × 插件」的图。 */
export function buildConflictGraph(
  plugins: string[],
  conflicts: CompositionConflict[],
): ConflictGraph {
  const names = [...new Set(plugins)]
  const edges: ConflictEdge[] = []
  const seen = new Set<string>()
  for (const conflict of conflicts) {
    const owners = [...new Set(conflict.plugins)].sort()
    for (let i = 0; i < owners.length; i += 1) {
      for (let j = i + 1; j < owners.length; j += 1) {
        const key = `${owners[i]}\u0000${owners[j]}\u0000${conflict.kind}\u0000${conflict.target}`
        if (seen.has(key)) continue
        seen.add(key)
        edges.push({ a: owners[i], b: owners[j], kind: conflict.kind, target: conflict.target })
      }
    }
  }

  const degree: Record<string, number> = {}
  for (const name of names) degree[name] = 0
  const adjacency = new Map<string, Set<string>>()
  for (const name of names) adjacency.set(name, new Set())
  for (const edge of edges) {
    degree[edge.a] = (degree[edge.a] ?? 0) + 1
    degree[edge.b] = (degree[edge.b] ?? 0) + 1
    adjacency.get(edge.a)?.add(edge.b)
    adjacency.get(edge.b)?.add(edge.a)
  }

  // 连通分量（BFS）。
  const components: string[][] = []
  const visited = new Set<string>()
  for (const name of names) {
    if (visited.has(name)) continue
    const component: string[] = []
    const queue = [name]
    visited.add(name)
    while (queue.length) {
      const current = queue.shift()!
      component.push(current)
      for (const next of adjacency.get(current) ?? []) {
        if (visited.has(next)) continue
        visited.add(next)
        queue.push(next)
      }
    }
    components.push(component.sort())
  }

  return { plugins: names, edges, components, degree }
}

/**
 * 近似最大独立集（贪心：按度数从小到大选，选中后剔除其邻居）。
 *
 * 冲突图通常很小（几个到几十个节点），贪心足够好且结果可解释：
 * 「保留这些，去掉那些」比精确 NP-hard 解更适合给用户看。
 */
export function recommendKeep(graph: ConflictGraph): ConflictAdvice {
  const order = [...graph.plugins].sort(
    (a, b) => (graph.degree[a] ?? 0) - (graph.degree[b] ?? 0) || a.localeCompare(b),
  )
  const keep = new Set<string>()
  const blocked = new Set<string>()
  for (const name of order) {
    if (blocked.has(name)) continue
    keep.add(name)
    for (const edge of graph.edges) {
      if (edge.a === name) blocked.add(edge.b)
      if (edge.b === name) blocked.add(edge.a)
    }
  }
  const drop = graph.plugins.filter((name) => !keep.has(name))
  const notes: string[] = []
  if (graph.edges.length === 0) {
    notes.push('没有冲突：整组可以直接共存。')
  } else {
    notes.push(
      `冲突图 ${graph.plugins.length} 个插件、${graph.edges.length} 条边、${graph.components.length} 个连通分量。`,
    )
    if (drop.length) {
      notes.push(`保留 ${keep.size} 个、去掉 ${drop.length} 个即可共存（近似最大独立集）。`)
    }
  }
  return {
    graph,
    pairConstraints: graph.edges,
    keep: graph.plugins.filter((name) => keep.has(name)),
    drop,
    notes,
  }
}

/** 把多个分批结果里的冲突合并成一张图（跨批冲突靠注册面交叉比对）。 */
export function mergeBatchConflicts(
  batches: Array<{ plugins: CompositionPlugin[]; conflicts: CompositionConflict[] }>,
): { plugins: string[]; conflicts: CompositionConflict[] } {
  const plugins = new Set<string>()
  const byKey = new Map<string, CompositionConflict>()
  for (const batch of batches) {
    for (const plugin of batch.plugins) plugins.add(plugin.name)
    for (const conflict of batch.conflicts) {
      const key = `${conflict.kind}\u0000${conflict.target}`
      const existing = byKey.get(key)
      if (!existing) {
        byKey.set(key, { ...conflict, plugins: [...new Set(conflict.plugins)].sort() })
        continue
      }
      byKey.set(key, {
        ...existing,
        plugins: [...new Set([...existing.plugins, ...conflict.plugins])].sort(),
      })
    }
  }
  return {
    plugins: [...plugins].sort(),
    conflicts: [...byKey.values()].sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.target.localeCompare(b.target),
    ),
  }
}

/** 粗略耗时预估：按插件数 × 版本数 × 模式给一个区间。 */
export function estimateDuration(options: {
  plugins: number
  versions: number
  mode: 'static' | 'mock' | 'real'
  cached?: boolean
}): { seconds: number; label: string } {
  const perPlugin =
    options.mode === 'static' ? 0.02 : options.mode === 'mock' ? 0.6 : 15
  const perVersion = options.versions || 1
  const base = options.cached ? 0.2 : 1
  const seconds = Math.round(base + perPlugin * options.plugins * perVersion)
  const label =
    seconds < 10 ? `约 ${seconds} 秒` : `约 ${Math.round(seconds / 60)} 分钟`
  return { seconds, label }
}
