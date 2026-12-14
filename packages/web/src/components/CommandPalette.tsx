import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Report } from '@dshq/core'
import type { ViewKind } from '@/lib/navigation'
import { cn } from '@/lib/utils'

interface Item {
  id: string
  label: string
  group: string
  hint?: string
  run: () => void
}

export default function CommandPalette({
  open,
  onClose,
  reports,
  onNavigate,
  onOpenPlugin,
  onToggleTheme,
  onRunScan,
}: {
  open: boolean
  onClose: () => void
  reports: Report[]
  onNavigate: (kind: ViewKind) => void
  onOpenPlugin: (id: string) => void
  onToggleTheme: () => void
  onRunScan: () => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [open])

  const items = useMemo<Item[]>(
    () => [
      { id: 'overview', label: '打开概览', group: '导航', run: () => onNavigate('overview') },
      { id: 'plugins', label: '打开插件列表', group: '导航', run: () => onNavigate('plugins') },
      { id: 'matrix', label: '打开版本矩阵', group: '导航', run: () => onNavigate('matrix') },
      { id: 'registry', label: '打开注册表', group: '导航', run: () => onNavigate('registry') },
      { id: 'enterprise', label: '打开企业策略', group: '导航', run: () => onNavigate('enterprise') },
      { id: 'settings', label: '打开设置', group: '导航', run: () => onNavigate('settings') },
      { id: 'feedback', label: '打开反馈', group: '导航', run: () => onNavigate('feedback') },
      { id: 'theme', label: '切换主题', group: '操作', run: onToggleTheme },
      { id: 'scan', label: '运行一次体检', group: '操作', run: onRunScan },
      ...reports.map((report) => ({
        id: `plugin:${report.id}`,
        label: `打开 ${report.plugin.name}`,
        group: '插件',
        hint: `${report.score} · ${report.badge}`,
        run: () => onOpenPlugin(report.id),
      })),
    ],
    [reports, onNavigate, onOpenPlugin, onToggleTheme, onRunScan],
  )

  const filtered = items.filter((item) =>
    `${item.label} ${item.group}`.toLowerCase().includes(query.trim().toLowerCase()),
  )

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, filtered.length - 1)))
  }, [filtered.length])

  const run = (item: Item | undefined) => {
    if (!item) return
    item.run()
    onClose()
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-start justify-center bg-[#17181C]/25 px-4 pt-[14vh] backdrop-blur-[3px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose()
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[560px] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-translucent-strong)] shadow-lift backdrop-blur-xl"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
              <Search className="h-4 w-4 text-[var(--text-tertiary)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') onClose()
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    setActive((current) => Math.min(current + 1, filtered.length - 1))
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    setActive((current) => Math.max(current - 1, 0))
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    run(filtered[active])
                  }
                }}
                placeholder="搜索页面、插件或操作…"
                className="h-6 w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
              />
              <span className="rounded-md border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[9px] text-[var(--text-tertiary)]">
                esc
              </span>
            </div>

            <div className="max-h-[360px] overflow-auto p-1.5">
              {filtered.length ? (
                filtered.map((item, index) => {
                  const isActive = index === active
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => run(item)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors',
                        isActive
                          ? 'bg-[var(--surface-tint)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]',
                      )}
                    >
                      <span className="w-10 shrink-0 text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                        {item.group}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12px]">{item.label}</span>
                      {item.hint && (
                        <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                          {item.hint}
                        </span>
                      )}
                      {isActive && <CornerDownLeft className="h-3 w-3 text-[var(--text-tertiary)]" />}
                    </button>
                  )
                })
              ) : (
                <div className="px-3 py-8 text-center text-[11px] text-[var(--text-tertiary)]">
                  没有匹配的结果
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
