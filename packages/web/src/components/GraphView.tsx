import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Boxes,
  Database,
  LayoutPanelLeft,
  Radio,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import type { GraphNode, PluginGraph } from '@dshq/core'
import { useEdgesState, useNodesState } from '@xyflow/react'
import { cn } from '@/lib/utils'
import { edgeKindLabel, nodeKindLabel } from '@/lib/labels'

const KIND_STYLE: Record<
  GraphNode['kind'],
  { color: string; bg: string; border: string; icon: typeof Boxes; label: string }
> = {
  plugin: {
    color: 'var(--brand-fg)',
    bg: 'var(--brand-bg)',
    border: 'var(--brand-border)',
    icon: Boxes,
    label: '插件',
  },
  service: {
    color: 'var(--info-fg)',
    bg: 'var(--info-bg)',
    border: 'var(--info-border)',
    icon: Database,
    label: '服务',
  },
  tool: {
    color: 'var(--ok-fg)',
    bg: 'var(--ok-bg-soft)',
    border: 'var(--ok-border)',
    icon: Wrench,
    label: '工具',
  },
  event: {
    color: 'var(--warn-fg)',
    bg: 'var(--warn-bg-soft)',
    border: 'var(--warn-border)',
    icon: Radio,
    label: '事件',
  },
  command: {
    color: 'var(--brand-fg)',
    bg: 'var(--brand-bg-soft)',
    border: 'var(--brand-border)',
    icon: Terminal,
    label: '命令',
  },
  ui: {
    color: 'var(--neutral-fg)',
    bg: 'var(--neutral-bg)',
    border: 'var(--border-input)',
    icon: LayoutPanelLeft,
    label: '界面',
  },
  scenario: {
    color: 'var(--neutral-fg)',
    bg: 'var(--neutral-bg)',
    border: 'var(--border-input)',
    icon: Boxes,
    label: '场景',
  },
}

type DshqNodeData = {
  node: GraphNode
  selected?: boolean
}

function DshqNode({ data, selected }: NodeProps<Node<DshqNodeData>>) {
  const node = data.node
  const style = KIND_STYLE[node.kind] ?? KIND_STYLE.ui
  const Icon = style.icon
  return (
    <div
      className={cn(
        'group flex min-w-[168px] items-center gap-2.5 rounded-[10px] border bg-[var(--surface)] px-3 py-2.5 transition-all duration-200',
        selected ? 'shadow-lift' : 'shadow-[0_1px_2px_rgba(16,24,40,0.06)]',
      )}
      style={{
        borderColor: selected ? style.color : 'var(--border)',
        boxShadow: selected ? `0 0 0 3px ${style.bg}` : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" />
      <span
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-transform duration-200 group-hover:scale-105"
        style={{ background: style.bg, color: style.color }}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
      </span>
      <div className="min-w-0">
        <div className="truncate text-[12px] font-medium leading-tight">{node.name}</div>
        <div className="mt-0.5 text-[9px] tracking-[.02em]" style={{ color: style.color }}>
          {nodeKindLabel(node.kind)}
        </div>
      </div>
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" />
    </div>
  )
}

const nodeTypes = { dshq: DshqNode }

function layout(graph: PluginGraph): Node<DshqNodeData>[] {
  const plugins = graph.nodes.filter((node) => node.kind === 'plugin')
  const others = graph.nodes.filter((node) => node.kind !== 'plugin')
  const positions = new Map<string, { x: number; y: number }>()

  plugins.forEach((plugin, index) => {
    positions.set(plugin.id, { x: 0, y: index * 260 })
  })

  const rows = Math.max(3, Math.min(4, Math.ceil(Math.sqrt(Math.max(1, others.length)))))
  others.forEach((node, index) => {
    const column = Math.floor(index / rows)
    const row = index % rows
    positions.set(node.id, {
      x: 280 + column * 240,
      y: (row - (rows - 1) / 2) * 100,
    })
  })

  return graph.nodes.map((node) => ({
    id: node.id,
    type: 'dshq',
    position: positions.get(node.id) ?? { x: 0, y: 0 },
    data: { node },
  }))
}

function edgeColor(kind: string): string {
  if (kind === 'dependsOn') return 'var(--text-tertiary)'
  if (kind === 'provides') return 'var(--info-fg)'
  if (kind === 'subscribes') return 'var(--warn-fg)'
  return 'var(--brand-border)'
}

export default function GraphView({
  graph,
  selectedId,
  onSelect,
}: {
  graph: PluginGraph
  selectedId?: string
  onSelect?: (node: GraphNode | undefined) => void
}) {
  const initialNodes = useMemo(() => layout(graph), [graph])
  const initialEdges = useMemo<Edge[]>(
    () =>
      graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.from,
        target: edge.to,
        animated: edge.kind === 'dependsOn',
        style: {
          stroke: edgeColor(edge.kind),
          strokeWidth: edge.kind === 'dependsOn' ? 1.4 : 1.8,
          strokeDasharray: edge.kind === 'dependsOn' ? '5 4' : undefined,
        },
        label: edgeKindLabel(edge.kind),
        labelStyle: { fontSize: 9, fill: '#98A2B3' },
        labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.9 },
      })),
    [graph],
  )

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    setNodes(layout(graph))
  }, [graph, setNodes])

  useEffect(() => {
    setEdges(initialEdges)
  }, [initialEdges, setEdges])

  const selected = graph.nodes.find((node) => node.id === selectedId)

  return (
    <div className="relative h-[480px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        minZoom={0.35}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_event, node) => onSelect?.(graph.nodes.find((item) => item.id === node.id))}
        onPaneClick={() => onSelect?.(undefined)}
        className="[&_.react-flow__edge-label]:font-mono"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#D9DDEA" />
        <Controls
          showInteractive={false}
          className="!rounded-lg !border !border-[var(--border)] !bg-[var(--surface)] !shadow-card"
        />
        <MiniMap
          pannable
          zoomable
          className="!rounded-lg !border !border-[var(--border)] !bg-[var(--surface)]"
          nodeColor={(node) => {
            const kind = (node.data as DshqNodeData)?.node?.kind ?? 'ui'
            return KIND_STYLE[kind]?.color ?? '#98A2B3'
          }}
          maskColor="rgba(245,246,250,.7)"
        />
      </ReactFlow>

      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
        {(Object.keys(KIND_STYLE) as GraphNode['kind'][])
          .filter((kind) => kind !== 'scenario')
          .map((kind) => (
            <span
              key={kind}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-translucent-strong)] px-2 py-1 text-[9px] font-medium tracking-[.02em] backdrop-blur"
              style={{ color: KIND_STYLE[kind].color }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: KIND_STYLE[kind].color }}
              />
              {nodeKindLabel(kind)}
            </span>
          ))}
      </div>

      {selected && (
        <div className="absolute bottom-3 left-3 max-w-[320px] rounded-xl border border-[var(--border)] bg-[var(--surface-translucent-strong)] p-3 shadow-card backdrop-blur">
          <div className="flex items-center gap-2">
            <span
              className="grid h-6 w-6 place-items-center rounded-md text-[9px] font-semibold"
              style={{
                background: KIND_STYLE[selected.kind].bg,
                color: KIND_STYLE[selected.kind].color,
              }}
            >
              {nodeKindLabel(selected.kind).slice(0, 1)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium">{selected.name}</div>
              <div className="font-mono text-[9px] text-[var(--text-tertiary)]">{selected.id}</div>
            </div>
          </div>
          {selected.file && (
            <div className="mt-2 font-mono text-[10px] text-[var(--text-tertiary)]">
              {selected.file}:{selected.line ?? 0}
            </div>
          )}
          {selected.meta && (
            <pre className="mt-2 max-h-24 overflow-auto rounded-lg bg-[var(--surface-subtle)] p-2 font-mono text-[9px] leading-relaxed text-[var(--text-secondary)]">
              {JSON.stringify(selected.meta, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
