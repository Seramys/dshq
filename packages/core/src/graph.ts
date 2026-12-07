import type { EdgeKind, GraphEdge, GraphNode, NodeKind, PluginGraph } from './types.js'

let edgeSeq = 0

export class GraphBuilder {
  private nodes = new Map<string, GraphNode>()
  private edges = new Map<string, GraphEdge>()

  addNode(node: GraphNode): GraphNode {
    const existing = this.nodes.get(node.id)
    if (existing) {
      this.nodes.set(node.id, {
        ...existing,
        ...node,
        meta: { ...(existing.meta ?? {}), ...(node.meta ?? {}) },
      })
      return this.nodes.get(node.id)!
    }
    this.nodes.set(node.id, node)
    return node
  }

  addEdge(from: string, to: string, kind: EdgeKind, meta?: Record<string, unknown>): GraphEdge {
    const id = `${kind}:${from}->${to}:${edgeSeq++}`
    const edge: GraphEdge = { id, from, to, kind, meta }
    this.edges.set(id, edge)
    return edge
  }

  hasNode(id: string): boolean {
    return this.nodes.has(id)
  }

  node(id: string): GraphNode | undefined {
    return this.nodes.get(id)
  }

  build(): PluginGraph {
    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
    }
  }
}

export function nodeId(kind: NodeKind, name: string): string {
  return `${kind}:${name}`
}

export function findCycles(graph: PluginGraph): string[][] {
  const adjacency = new Map<string, string[]>()
  for (const edge of graph.edges) {
    if (edge.kind !== 'dependsOn') continue
    const list = adjacency.get(edge.from) ?? []
    list.push(edge.to)
    adjacency.set(edge.from, list)
  }

  const cycles: string[][] = []
  const visited = new Set<string>()
  const inStack = new Set<string>()
  const stack: string[] = []

  const visit = (node: string) => {
    if (inStack.has(node)) {
      const start = stack.indexOf(node)
      if (start >= 0) cycles.push([...stack.slice(start), node])
      return
    }
    if (visited.has(node)) return
    visited.add(node)
    inStack.add(node)
    stack.push(node)
    for (const next of adjacency.get(node) ?? []) visit(next)
    stack.pop()
    inStack.delete(node)
  }

  for (const node of adjacency.keys()) visit(node)
  return dedupeCycles(cycles)
}

function dedupeCycles(cycles: string[][]): string[][] {
  const seen = new Set<string>()
  const result: string[][] = []
  for (const cycle of cycles) {
    const key = [...cycle].sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    result.push(cycle)
  }
  return result
}

export function impactOf(graph: PluginGraph, start: string): string[] {
  const reverse = new Map<string, string[]>()
  for (const edge of graph.edges) {
    const list = reverse.get(edge.to) ?? []
    list.push(edge.from)
    reverse.set(edge.to, list)
  }
  const result = new Set<string>()
  const queue = [start]
  while (queue.length) {
    const current = queue.shift()!
    for (const next of reverse.get(current) ?? []) {
      if (result.has(next)) continue
      result.add(next)
      queue.push(next)
    }
  }
  return Array.from(result)
}

export function graphToMermaid(graph: PluginGraph): string {
  const lines = ['graph LR']
  const safe = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, '_')
  for (const node of graph.nodes) {
    const shape =
      node.kind === 'plugin'
        ? ['[[', ']]']
        : node.kind === 'service'
          ? ['[(', ')]']
          : node.kind === 'tool'
            ? ['([', '])']
            : ['[', ']']
    lines.push(`  ${safe(node.id)}${shape[0]}"${node.name}"${shape[1]}`)
  }
  for (const edge of graph.edges) {
    lines.push(`  ${safe(edge.from)} -->|${edge.kind}| ${safe(edge.to)}`)
  }
  return lines.join('\n')
}

export function graphStats(graph: PluginGraph): { nodes: number; edges: number; byKind: Record<string, number> } {
  const byKind: Record<string, number> = {}
  for (const node of graph.nodes) byKind[node.kind] = (byKind[node.kind] ?? 0) + 1
  return { nodes: graph.nodes.length, edges: graph.edges.length, byKind }
}
