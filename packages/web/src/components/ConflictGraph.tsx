import { Background, BackgroundVariant, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'

export interface ConflictEdgeInput {
  a: string
  b: string
  kind: string
  target: string
}

/** 连通分量分色：同一分量的节点同色，便于看出「谁和谁是一伙的」。 */
const PALETTE = [
  { bg: '#EEF2FF', border: '#635BFF', fg: '#3730A3' },
  { bg: '#FFF4E5', border: '#F79009', fg: '#8A5B00' },
  { bg: '#ECFDF5', border: '#12B76A', fg: '#046C4E' },
  { bg: '#FEF3F2', border: '#E65A7E', fg: '#A02B2B' },
  { bg: '#F0F9FF', border: '#0BA5EC', fg: '#035A8A' },
  { bg: '#F5F3FF', border: '#8B5CF6', fg: '#5B21B6' },
]

export default function ConflictGraph({
  edges,
  keep = [],
  drop = [],
  components = [],
  className,
}: {
  edges: ConflictEdgeInput[]
  keep?: string[]
  drop?: string[]
  components?: string[][]
  className?: string
}) {
  const { nodes, flowEdges } = useMemo(() => {
    const componentOf = new Map<string, number>()
    components.forEach((component, index) => {
      for (const name of component) componentOf.set(name, index)
    })

    // 环状布局：按连通分量分组，组内均匀分布。
    const groups = new Map<number, string[]>()
    for (const edge of edges) {
      for (const name of [edge.a, edge.b]) {
        const index = componentOf.get(name) ?? 0
        const list = groups.get(index) ?? []
        if (!list.includes(name)) list.push(name)
        groups.set(index, list)
      }
    }

    const keepSet = new Set(keep)
    const dropSet = new Set(drop)
    const flowNodes: Node[] = []
    let ring = 0
    for (const [componentIndex, names] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const palette = PALETTE[componentIndex % PALETTE.length]
      const radius = names.length > 1 ? 110 + ring * 40 : 0
      names.forEach((name, index) => {
        const angle = (2 * Math.PI * index) / Math.max(1, names.length)
        flowNodes.push({
          id: name,
          position: {
            x: 360 + Math.cos(angle) * radius + (ring % 2 ? 60 : 0),
            y: 240 + Math.sin(angle) * radius,
          },
          data: { label: name },
          style: {
            background: dropSet.has(name) ? '#FFF1F3' : keepSet.has(name) ? palette.bg : '#F9FAFB',
            border: `1.5px solid ${dropSet.has(name) ? '#E65A7E' : palette.border}`,
            color: dropSet.has(name) ? '#A02B2B' : palette.fg,
            borderRadius: 10,
            padding: '6px 10px',
            fontSize: 11,
            fontWeight: 600,
            textDecoration: dropSet.has(name) ? 'line-through' : 'none',
            width: 'auto',
            minWidth: 90,
          },
        })
      })
      ring += 1
    }

    const flowEdges: Edge[] = edges.map((edge, index) => ({
      id: `e${index}`,
      source: edge.a,
      target: edge.b,
      label: `${edge.kind}:${edge.target}`,
      animated: false,
      style: { stroke: '#E65A7E', strokeWidth: 1.4 },
      labelStyle: { fill: '#A02B2B', fontSize: 9 },
      labelBgStyle: { fill: '#FFF6F6' },
    }))

    return { nodes: flowNodes, flowEdges }
  }, [components, drop, edges, keep])

  if (!edges.length) return null

  return (
    <div className={cn('h-[420px] w-full overflow-hidden rounded-xl border border-[var(--border-border)]', className)}>
      <ReactFlow nodes={nodes} edges={flowEdges} fitView nodesDraggable={false} nodesConnectable={false}>
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}
