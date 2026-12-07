import type { Report } from '@dshq/core'
import { motion } from 'framer-motion'
import { ArrowUpRight, Play, RefreshCw, Search, SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Button, Card, EmptyState, ScoreRing, Select } from '@/components/ui'
import { formatMs, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

type Filter = 'all' | 'clean' | 'warning' | 'broken'
type Sort = 'score' | 'name' | 'recent'

export default function PluginsPage({
  reports,
  onOpenPlugin,
  scanning = false,
  onRunScan,
  runtime = null,
}: {
  reports: Report[]
  onOpenPlugin: (id: string) => void
  scanning?: boolean
  onRunScan?: () => void
  runtime?: 'dsh' | 'auto' | 'mock' | null
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('score')

  const list = useMemo(() => {
    const filtered = reports.filter((report) => {
      const matchesQuery = `${report.plugin.name} ${report.plugin.description ?? ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())
      const matchesFilter = filter === 'all' || report.badge === filter
      return matchesQuery && matchesFilter
    })
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.plugin.name.localeCompare(b.plugin.name)
      if (sort === 'recent') return b.generatedAt.localeCompare(a.generatedAt)
      return b.score - a.score
    })
  }, [reports, query, filter, sort])

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-.03em]">插件</h1>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
            {reports.length} 个报告 · {reports.filter((report) => report.badge === 'clean').length} 个健康
            {scanning && <span className="text-[var(--brand-fg)]"> · 正在体检…</span>}
            {!scanning && runtime === 'dsh' && (
              <span className="text-[var(--ok-fg)]"> · 真实 DSH 数据</span>
            )}
            {runtime === 'mock' && (
              <span className="text-[var(--warn-fg)]"> · 模拟模式（非真实数据）</span>
            )}
          </p>
        </div>
        <Button variant="primary" onClick={onRunScan} disabled={scanning}>
          {scanning ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {scanning ? '体检中…' : '运行体检'}
        </Button>
      </motion.div>

      <Card className="flex flex-wrap items-center gap-2 p-2.5">
        <div className="flex h-8 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5">
          <Search className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索插件名、描述…"
            className="h-full w-full bg-transparent text-[12px] outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
          {(
            [
              ['all', '全部'],
              ['clean', '健康'],
              ['warning', '待改进'],
              ['broken', '有问题'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[10px] font-medium transition-colors',
                filter === key
                  ? 'bg-[var(--surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(16,24,40,.06)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <Select
          value={sort}
          onChange={setSort}
          icon={SlidersHorizontal}
          label="排序方式"
          options={[
            { value: 'score', label: '按分数' },
            { value: 'name', label: '按名称' },
            { value: 'recent', label: '按时间' },
          ]}
        />
      </Card>

      {list.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((report, index) => {
            const tone = report.badge
            const dims = report.dimensions
            return (
              <motion.button
                key={report.id}
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: index * 0.04, ease: EASE }}
                onClick={() => onOpenPlugin(report.id)}
                className="group relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-lift"
              >
                <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-[radial-gradient(circle,rgba(99,91,255,.08),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[var(--brand-bg)] to-[var(--brand-bg-soft)] text-[11px] font-semibold text-[var(--brand-fg)]">
                    {report.plugin.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-semibold tracking-[-.01em]">
                        {report.plugin.name}
                      </span>
                      <Badge tone={tone} />
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[9px] text-[var(--text-tertiary)]">
                      v{report.plugin.version} · {report.plugin.path}
                    </div>
                    <div className="mt-1.5 line-clamp-1 text-[10px] text-[var(--text-tertiary)]">
                      {report.plugin.description ?? '没有描述'}
                    </div>
                  </div>
                  <ScoreRing score={report.score} tone={tone} size={64} stroke={5} label="" />
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ['问题', report.findings.length],
                    ['副作用', report.stats?.effects ?? 0],
                    ['残留', report.stats?.leaked ?? 0],
                    ['加载', formatMs(report.stats?.loadTimeMs ?? 0)],
                  ].map(([label, value]) => (
                    <div
                      key={String(label)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 py-1.5"
                    >
                      <div className="text-[12px] font-semibold leading-none tracking-[-.02em]">
                        {value}
                      </div>
                      <div className="mt-1 text-[9px] text-[var(--text-tertiary)]">{label}</div>
                    </div>
                  ))}
                </div>

                {dims && (
                  <div className="mt-3 flex gap-1">
                    {(
                      [
                        ['correctness', 'var(--ok-fg)'],
                        ['compatibility', '#635BFF'],
                        ['performance', 'var(--warn-fg)'],
                        ['security', '#0E7090'],
                      ] as const
                    ).map(([key, color]) => (
                      <div key={key} className="h-1 flex-1 overflow-hidden rounded-full bg-[#EEF0F6]">
                        <div
                          className="h-full rounded-full transition-all duration-700"
                          style={{ width: `${dims[key]}%`, background: color }}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[9px] text-[var(--text-tertiary)]">
                    更新于 {timeAgo(report.generatedAt)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-tertiary)] transition-colors group-hover:text-[var(--text-primary)]">
                    查看报告
                    <ArrowUpRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </div>
              </motion.button>
            )
          })}
        </div>
      ) : (
        <EmptyState
          title="没有匹配的插件"
          description="换一个搜索词，或者把过滤器切回 all。"
          action={
            <Button variant="outline" size="sm" onClick={() => { setQuery(''); setFilter('all') }}>
              清空筛选
            </Button>
          }
        />
      )}
    </div>
  )
}
