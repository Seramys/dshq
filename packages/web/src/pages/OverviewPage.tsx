import type { Report } from '@dshq/core'
import { motion } from 'framer-motion'
import {
  ArrowUpRight,
  Boxes,
  CircleAlert,
  CircleCheck,
  Gauge,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Badge, Card, ProgressBar, ScoreRing, SectionHeader, StatCard } from '@/components/ui'
import type { HistoryEntry } from '@/lib/engine'
import { formatMs, isFrozen, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

function toneFor(score: number) {
  return score >= 90 ? 'clean' : score >= 70 ? 'warning' : 'broken'
}

export default function OverviewPage({
  reports,
  history = [],
  onOpenPlugin,
  onNavigate,
}: {
  reports: Report[]
  history?: HistoryEntry[]
  onOpenPlugin: (id: string) => void
  onNavigate: (kind: 'plugins' | 'matrix' | 'registry') => void
}) {
  const total = reports.length || 1
  const aggregateScore = Math.round(reports.reduce((sum, report) => sum + report.score, 0) / total)
  const observedAggregate = Math.round(
    reports.reduce((sum, report) => sum + (report.observedScore ?? report.score), 0) / total,
  )
  const tone = toneFor(aggregateScore)
  const errors = reports.reduce(
    (sum, report) => sum + report.findings.filter((finding) => finding.severity === 'error').length,
    0,
  )
  const warnings = reports.reduce(
    (sum, report) => sum + report.findings.filter((finding) => finding.severity === 'warn').length,
    0,
  )
  const leaked = reports.reduce((sum, report) => sum + (report.stats?.leaked ?? 0), 0)
  const inferred = reports.reduce(
    (sum, report) => sum + (report.stats?.inferredLeaks ?? 0),
    0,
  )
  const clean = reports.filter((report) => report.badge === 'clean').length

  const dimensions = {
    correctness:
      reports.reduce((sum, report) => sum + (report.dimensions?.correctness ?? 0), 0) / total,
    compatibility:
      reports.reduce((sum, report) => sum + (report.dimensions?.compatibility ?? 0), 0) / total,
    performance:
      reports.reduce((sum, report) => sum + (report.dimensions?.performance ?? 0), 0) / total,
    security: reports.reduce((sum, report) => sum + (report.dimensions?.security ?? 0), 0) / total,
  }

  const recent = [...reports].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)).slice(0, 4)
  const topFindings = [...reports.flatMap((report) => report.findings)]
    .sort(
      (a, b) =>
        ['error', 'warn', 'info'].indexOf(a.severity) - ['error', 'warn', 'info'].indexOf(b.severity),
    )
    .slice(0, 6)

  // 真实趋势：按天聚合体检历史；没有历史时只用今天的当前分数，不画假曲线。
  const trend = (() => {
    const frozen = isFrozen()
    const today = new Date()
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - index))
      return {
        key: `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`,
        day: `${date.getMonth() + 1}/${date.getDate()}`,
        score: null as number | null,
      }
    })
    const knownDays = new Set(days.map((day) => day.key))
    const buckets = new Map<string, { sum: number; count: number }>()
    // 冻结模式下历史日期不可控（会跨天），趋势只保留当天聚合，保证截图稳定。
    const source = frozen ? [] : history
    for (const entry of source) {
      const date = new Date(entry.at)
      if (Number.isNaN(date.getTime())) continue
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
      if (!knownDays.has(key)) continue
      const bucket = buckets.get(key) ?? { sum: 0, count: 0 }
      bucket.sum += entry.score
      bucket.count += 1
      buckets.set(key, bucket)
    }
    const todayKey = days[days.length - 1]!.key
    if (!buckets.has(todayKey) && reports.length) {
      buckets.set(todayKey, { sum: aggregateScore, count: 1 })
    }
    for (const day of days) {
      const bucket = buckets.get(day.key)
      if (bucket) day.score = Math.round(bucket.sum / bucket.count)
    }
    return days
  })()
  const trendPoints = trend.filter((day) => day.score !== null).length

  const loadTime = reports.reduce((sum, report) => sum + (report.stats?.loadTimeMs ?? 0), 0) / total

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: EASE }}
        className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]"
      >
        <Card className="relative overflow-hidden p-6" sheen>
          <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(99,91,255,.16),transparent_70%)]" />
          <div className="relative flex flex-col items-start gap-6 sm:flex-row sm:items-center">
            <ScoreRing score={aggregateScore} tone={tone} size={150} stroke={10} label="综合分" />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)]">
                <Sparkles className="h-3 w-3 text-[#635BFF]" />
                插件质量总览
              </div>
              <h1 className="mt-3 text-[26px] font-semibold leading-[1.1] tracking-[-.04em]">
                让每个 DSH 插件
                <br />
                都可被信任。
              </h1>
              <p className="mt-2 max-w-[420px] text-[12px] leading-relaxed text-[var(--text-secondary)]">
                {reports.length} 个插件 · {clean} 个健康 · {errors} 个错误 · {leaked} 处卸载残留
                {inferred ? ` · ${inferred} 处静态风险` : ''}。 所有结果来自同一份 v1 格式报告。
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Badge tone={tone} />
                <span
                  className="text-[10px] text-[var(--text-tertiary)]"
                  title="只统计真实 DSH 观察到的 findings；静态推断不计入"
                >
                  真实观察 {observedAggregate}
                </span>
                <span className="text-[10px] text-[var(--text-tertiary)]">
                  平均加载 {formatMs(loadTime)}
                </span>
                <span className="text-[10px] text-[var(--text-tertiary)]">
                  · {reports.filter((report) => report.runtime === 'dsh').length} 个真实 DSH 运行
                </span>
              </div>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-2.5">
          <StatCard
            label="插件"
            value={reports.length}
            icon={Boxes}
            tone="neutral"
            onClick={() => onNavigate('plugins')}
          />
          <StatCard label="健康" value={clean} icon={CircleCheck} tone="clean" />
          <StatCard
            label="错误"
            value={errors}
            icon={CircleAlert}
            tone="broken"
            onClick={() => onNavigate('plugins')}
          />
          <StatCard
            label="警告"
            value={warnings}
            icon={TriangleAlert}
            tone="warning"
            onClick={() => onNavigate('plugins')}
          />
          <StatCard
            label="卸载残留"
            value={leaked}
            icon={ShieldAlert}
            tone={leaked ? 'broken' : 'clean'}
            hint={inferred ? `+${inferred} 静态` : undefined}
          />
          <StatCard
            label="平均加载"
            value={formatMs(loadTime)}
            icon={Gauge}
            tone="neutral"
            onClick={() => onNavigate('matrix')}
          />
        </div>
      </motion.div>

      <div className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <Card className="p-5">
          <SectionHeader
            title="质量趋势"
            subtitle="最近 7 天 · 来自真实体检历史"
            action={
              <button
                type="button"
                onClick={() => onNavigate('plugins')}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                查看全部 <ArrowUpRight className="h-3 w-3" />
              </button>
            }
          />
          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 6, bottom: 0, left: -22 }}>
                <defs>
                  <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#635BFF" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#635BFF" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: 'var(--text-tertiary)' }}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    fontSize: 11,
                    boxShadow: '0 10px 30px -12px rgba(16,24,40,.25)',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="score"
                  stroke="#635BFF"
                  strokeWidth={2}
                  fill="url(#scoreFill)"
                  dot={{ r: 2.5, fill: '#635BFF', strokeWidth: 0 }}
                  connectNulls={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {trendPoints < 2 && (
            <div className="mt-2 text-[10px] text-[var(--text-tertiary)]">
              历史数据还不够，下一次真实体检后会继续累积。
            </div>
          )}
        </Card>

        <Card className="p-5">
          <SectionHeader title="维度得分" subtitle="按报告权重聚合" />
          <div className="space-y-3.5">
            {(
              [
                ['correctness', '正确性', 50],
                ['compatibility', '兼容性', 20],
                ['performance', '性能', 15],
                ['security', '安全', 15],
              ] as const
            ).map(([key, label, weight]) => {
              const untested =
                reports.length > 0 && reports.every((report) => report.coverage?.[key] === 'untested')
              const value = Math.round(dimensions[key])
              return (
                <div key={key}>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      {label}
                      <span className="ml-1.5 text-[9px] text-[var(--text-tertiary)]">{weight}%</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                      {untested ? '未测试' : value}
                    </span>
                  </div>
                  {untested ? (
                    <div className="h-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]" />
                  ) : (
                    <ProgressBar value={value} tone={toneFor(value)} />
                  )}
                </div>
              )
            })}
          </div>
          <div className="mt-4 rounded-lg bg-[var(--surface-subtle)] p-2.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            兼容性来自版本矩阵；没跑矩阵时会标记为「未测试」，不会静默给满分。
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <Card className="p-5">
          <SectionHeader
            title="最近报告"
            subtitle="按生成时间排序"
            action={
              <button
                type="button"
                onClick={() => onNavigate('plugins')}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                全部插件
              </button>
            }
          />
          <div className="space-y-1.5">
            {recent.map((report) => (
              <button
                key={report.id}
                type="button"
                onClick={() => onOpenPlugin(report.id)}
                className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-2.5 text-left transition-all hover:border-[var(--border)] hover:bg-[var(--surface-subtle)]"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[var(--brand-bg)] to-[var(--brand-bg-soft)] text-[10px] font-semibold text-[var(--brand-fg)]">
                  {report.plugin.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium">{report.plugin.name}</span>
                  <span className="block truncate font-mono text-[9px] text-[var(--text-tertiary)]">
                    v{report.plugin.version} · {report.plugin.path}
                  </span>
                </span>
                <span className="hidden text-right sm:block">
                  <span className="block text-[13px] font-semibold tracking-[-.02em]">
                    {report.score}
                  </span>
                  <span className="block text-[9px] text-[var(--text-tertiary)]">
                    {report.findings.length} 条问题
                  </span>
                </span>
                <Badge tone={report.badge} />
                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-tertiary)] opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <SectionHeader title="需要关注" subtitle="按严重级别排序" />
          <div className="space-y-1.5">
            {topFindings.map((finding, index) => (
              <div
                key={`${finding.ruleId}-${index}`}
                className="flex items-start gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--surface-subtle)]"
              >
                <span
                  className={cn(
                    'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                    finding.severity === 'error'
                      ? 'bg-[var(--bad-fg)]'
                      : finding.severity === 'warn'
                        ? 'bg-[var(--warn-fg)]'
                        : 'bg-[#635BFF]',
                  )}
                />
                <div className="min-w-0">
                  <div className="line-clamp-2 text-[11px] leading-snug text-[var(--text-secondary)]">
                    {finding.message}
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] text-[var(--text-tertiary)]">
                    {finding.ruleId}
                  </div>
                </div>
              </div>
            ))}
            {!topFindings.length && (
              <div className="rounded-lg bg-[var(--surface-subtle)] p-4 text-center text-[11px] text-[var(--text-tertiary)]">
                没有需要关注的问题。
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            title: '插件体检',
            body: '依赖图、副作用、生命周期、热更新、矩阵，一次跑完。',
            action: () => onNavigate('plugins'),
            icon: Boxes,
          },
          {
            title: '版本矩阵',
            body: '升级 DSH 前，先知道哪些插件会挂。',
            action: () => onNavigate('matrix'),
            icon: Gauge,
          },
          {
            title: '质量注册表',
            body: '把徽章和报告发布给团队。',
            action: () => onNavigate('registry'),
            icon: Sparkles,
          },
        ].map((item) => (
          <button
            key={item.title}
            type="button"
            onClick={item.action}
            className="group rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-lift"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--surface-tint)] text-[var(--brand-fg)]">
              <item.icon className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div className="mt-3 flex items-center gap-1 text-[12px] font-medium">
              {item.title}
              <ArrowUpRight className="h-3 w-3 text-[var(--text-tertiary)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
            <div className="mt-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
              {item.body}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}
