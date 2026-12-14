import { ChevronUp, ShieldCheck, Sparkles } from 'lucide-react'

import { NAV_ITEMS } from '@/components/TitleBar'
import type { ViewKind } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const GROUPS: Array<{ label: string; keys: ViewKind[] }> = [
  { label: '观测', keys: ['overview', 'plugins', 'matrix', 'compose'] },
  { label: '治理', keys: ['registry', 'enterprise', 'settings'] },
  { label: '支持', keys: ['feedback'] },
]

export default function Sidebar({
  active,
  onSelect,
  score,
}: {
  active: ViewKind
  onSelect: (key: ViewKind) => void
  score: number
}) {
  return (
    <aside className="flex w-[220px] shrink-0 flex-col bg-[var(--surface-muted)] px-3 pb-3 pt-1">
      <nav className="flex flex-col">
        {GROUPS.map((group) => (
          <div key={group.label} className="mb-2">
            <p className="mb-1 px-2 pt-2 text-[11px] font-medium tracking-wide text-[var(--text-tertiary)]">
              {group.label}
            </p>
            {group.keys.map((key) => {
              const item = NAV_ITEMS.find((entry) => entry.key === key)
              if (!item) return null
              const Icon = item.icon
              const isActive = key === active
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelect(key)}
                  className={cn(
                    'mb-0.5 flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-200',
                    isActive
                      ? 'border border-[var(--border-strong)] bg-[var(--surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(16,24,40,0.05)]'
                      : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.8} />
                  {item.label}
                  {key === 'plugins' && (
                    <span className="ml-auto rounded-full bg-[var(--surface-badge)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--brand-fg)]">
                      实时
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-[var(--brand-bg)] text-[var(--brand-fg)]">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] tracking-[.02em] text-[var(--text-tertiary)]">
                综合分
              </div>
              <div className="text-[15px] font-semibold leading-tight tracking-[-.03em]">
                {score}
                <span className="ml-1 text-[10px] font-normal text-[var(--text-tertiary)]">
                  / 100
                </span>
              </div>
            </div>
            <ChevronUp className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#EEF0F6]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#635BFF] to-[#8B7BFF] transition-all duration-700"
              style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 px-2 py-1 text-[11px] text-[var(--text-tertiary)]">
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
          尽力隔离
        </div>
        <div className="flex items-center gap-2 px-2 text-[11px] text-[var(--text-secondary)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-fg)]" />
          注册表 127.0.0.1:4323 · 本地
        </div>
      </div>
    </aside>
  )
}
