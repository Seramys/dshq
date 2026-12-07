import type { TraceSpan } from '@dshq/core'
import { cn } from '@/lib/utils'
import { formatMs } from '@/lib/format'

const KIND_COLOR: Record<string, string> = {
  agent: '#635BFF',
  llm: 'var(--info-fg)',
  tool: 'var(--ok-fg)',
  plugin: 'var(--warn-fg)',
  session: 'var(--brand-fg)',
  scenario: 'var(--neutral-fg)',
}

export default function TraceWaterfall({ spans }: { spans: TraceSpan[] }) {
  if (!spans.length) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] p-8 text-center text-[11px] text-[var(--text-tertiary)]">
        没有 trace 数据
      </div>
    )
  }

  const root = spans.find((span) => span.kind === 'agent') ?? spans[0]!
  const total = Math.max(1, root.end - root.start)
  const ordered = [...spans].sort((a, b) => a.start - b.start)

  return (
    <div className="space-y-1.5">
      {ordered.map((span) => {
        const left = Math.max(0, ((span.start - root.start) / total) * 100)
        const width = Math.max(1.5, (span.durationMs / total) * 100)
        const color =
          span.status === 'error' ? 'var(--bad-fg)' : (KIND_COLOR[span.kind] ?? 'var(--text-tertiary)')
        return (
          <div key={span.id} className="group grid grid-cols-[150px_1fr_62px] items-center gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
              <span className="truncate text-[11px] text-[var(--text-secondary)]">{span.name}</span>
            </div>
            <div className="relative h-5 rounded-md bg-[var(--surface-subtle)]">
              <div
                className={cn(
                  'absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full transition-all duration-300 group-hover:h-3',
                )}
                style={{
                  left: `${left}%`,
                  width: `${Math.min(100 - left, width)}%`,
                  background: `linear-gradient(90deg, ${color}, ${color}CC)`,
                  boxShadow: `0 0 0 3px ${color}14`,
                }}
                title={`${span.name} · ${formatMs(span.durationMs)} · ${span.status === 'error' ? '错误' : '正常'}`}
              />
            </div>
            <div className="text-right font-mono text-[10px] text-[var(--text-tertiary)]">
              {formatMs(span.durationMs)}
            </div>
          </div>
        )
      })}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[10px] text-[var(--text-tertiary)]">
        <span>0</span>
        <span>{formatMs(total)}</span>
      </div>
    </div>
  )
}
