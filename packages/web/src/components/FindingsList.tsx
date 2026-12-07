import type { Finding } from '@dshq/core'
import { AlertTriangle, Info, OctagonAlert } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { ruleLabel, severityLabel } from '@/lib/labels'

const SEVERITY = {
  error: { color: 'var(--bad-fg)', bg: 'var(--bad-bg)', icon: OctagonAlert },
  warn: { color: 'var(--warn-fg)', bg: 'var(--warn-bg)', icon: AlertTriangle },
  info: { color: 'var(--brand-fg)', bg: 'var(--brand-bg)', icon: Info },
} as const

const FILTERS: Array<{ key: 'all' | 'error' | 'warn' | 'info'; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'error', label: '错误' },
  { key: 'warn', label: '警告' },
  { key: 'info', label: '提示' },
]

export default function FindingsList({
  findings,
  compact = false,
}: {
  findings: Finding[]
  compact?: boolean
}) {
  const [filter, setFilter] = useState<'all' | 'error' | 'warn' | 'info'>('all')
  const filtered = findings.filter((finding) => filter === 'all' || finding.severity === filter)
  const countsByRule = new Map<string, number>()
  for (const finding of findings) {
    countsByRule.set(finding.ruleId, (countsByRule.get(finding.ruleId) ?? 0) + 1)
  }
  const ruleSummary = [...countsByRule.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {FILTERS.map(({ key, label }) => {
          const count =
            key === 'all' ? findings.length : findings.filter((f) => f.severity === key).length
          const active = filter === key
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(key)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors',
                active
                  ? 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(16,24,40,.05)]'
                  : 'border-transparent text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              {label}
              <span className="ml-1 text-[9px] opacity-70">{count}</span>
            </button>
          )
        })}
      </div>

      {!compact && (
        <div className="mb-3 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {ruleSummary.map(([ruleId, count]) => (
              <span
                key={ruleId}
                className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-[9px] text-[var(--text-tertiary)]"
              >
                {ruleLabel(ruleId)}
                <span className="ml-1 font-mono opacity-70">{count}</span>
              </span>
            ))}
          </div>
          <div className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            「推断」不是真实运行结果：规则只在源码里匹配 setInterval / addEventListener /
            process.on 等模式，无法判断是否会被清理。点开「查看证据」看命中的源码行，再判断是否为真的泄漏；真实残留只来自本次 DSH 卸载观察。
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {filtered.map((finding, index) => {
          const style = SEVERITY[finding.severity]
          const Icon = style.icon
          return (
            <div
              key={`${finding.ruleId}-${finding.target ?? ''}-${index}`}
              className="group flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors hover:border-[var(--border-strong)]"
            >
              <span
                className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg"
                style={{ background: style.bg, color: style.color }}
                title={severityLabel(finding.severity)}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px] font-medium leading-snug">{finding.message}</span>
                  {finding.evidenceStrength === 'inferred' && (
                    <span
                      className="rounded-full bg-[var(--surface-hover)] px-1.5 py-0.5 text-[9px] text-[var(--text-tertiary)]"
                      title="由静态扫描推断，未在运行时验证"
                    >
                      推断
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[var(--text-tertiary)]">
                  <span>{ruleLabel(finding.ruleId)}</span>
                  <span className="font-mono opacity-70">{finding.ruleId}</span>
                  {finding.target && (
                    <span className="truncate font-mono">· {finding.target}</span>
                  )}
                  {finding.file && (
                    <span className="font-mono">
                      · {finding.file}:{finding.line ?? 0}
                    </span>
                  )}
                </div>
                {!compact && finding.fix && (
                  <div className="mt-1.5 rounded-lg bg-[var(--surface-subtle)] px-2 py-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    <span className="mr-1 text-[var(--text-tertiary)]">建议</span>
                    {finding.fix}
                  </div>
                )}
                {!compact && typeof finding.evidence === 'string' && (
                  <details className="mt-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-[10px]">
                    <summary className="cursor-pointer text-[var(--text-tertiary)]">查看证据</summary>
                    <pre className="mt-1.5 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
                      {finding.evidence}
                    </pre>
                    {finding.file && (
                      <div className="mt-1 font-mono text-[9px] text-[var(--text-tertiary)]">
                        {finding.file}:{finding.line ?? 0}
                      </div>
                    )}
                  </details>
                )}
              </div>
            </div>
          )
        })}
        {!filtered.length && (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] p-6 text-center text-[11px] text-[var(--text-tertiary)]">
            这个级别没有问题。
          </div>
        )}
      </div>
    </div>
  )
}
