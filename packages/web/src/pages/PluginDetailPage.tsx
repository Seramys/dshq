import type { Report } from '@dshq/core'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Copy,
  Download,
  Gauge,
  Play,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import FindingsList from '@/components/FindingsList'
import GraphView from '@/components/GraphView'
import TraceWaterfall from '@/components/TraceWaterfall'
import {
  Badge,
  Button,
  Card,
  ProgressBar,
  ScoreRing,
  SectionHeader,
  Tabs,
} from '@/components/ui'
import { useToast } from '@/components/Toaster'
import { assertionLabel, effectKindLabel } from '@/lib/labels'
import { formatMs, isFrozen, timeAgo } from '@/lib/format'
import { explainMatrixError, matrixState, matrixStateLabel } from '@/lib/matrix'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

type TabKey = 'overview' | 'graph' | 'effects' | 'scenarios' | 'findings' | 'matrix'

export default function PluginDetailPage({
  report,
  onBack,
  onRunScan,
  scenarioOptions = [],
  engineBusy = false,
  onRunScenarios,
  embedded = false,
}: {
  report: Report
  onBack: () => void
  onRunScan?: () => void
  /** 是否在 DSH 的 iframe（?embedded=1）里打开。 */
  embedded?: boolean
  scenarioOptions?: Array<{
    id: string
    name: string
    steps: number
    assertions: number
    tools: string[]
    plugin?: string
  }>
  engineBusy?: boolean
  onRunScenarios?: (plugin: string, scenarios: string[]) => void
}) {
  const toast = useToast()
  const [tab, setTab] = useState<TabKey>('overview')
  const [selectedNodeId, setSelectedNodeId] = useState<string>()
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(report.scenarios[0]?.id ?? '')
  const [picked, setPicked] = useState<string[]>([])
  // 自动场景只属于生成它的插件；显式 YAML 场景（无 plugin）对所有插件可选。
  const optionsForPlugin = scenarioOptions.filter(
    (option) => !option.plugin || option.plugin === report.plugin.name,
  )

  const tone = report.badge
  const dims = report.dimensions ?? {
    correctness: 0,
    compatibility: 0,
    performance: 0,
    security: 0,
  }
  const observedEffects = report.effects.filter(
    (effect) => effect.evidenceStrength === 'observed',
  )
  const inferredRisks = report.effects.filter(
    (effect) => effect.evidenceStrength !== 'observed',
  )
  const leaked = observedEffects.filter((effect) => effect.leaked)
  const selectedScenario = useMemo(
    () => report.scenarios.find((scenario) => scenario.id === selectedScenarioId) ?? report.scenarios[0],
    [report.scenarios, selectedScenarioId],
  )

  const tabs = [
    { key: 'overview', label: '概览' },
    { key: 'graph', label: '依赖图', count: report.graph.nodes.length },
    { key: 'effects', label: '副作用', count: observedEffects.length },
    { key: 'scenarios', label: '场景', count: report.scenarios.filter((item) => !item.skipped).length },
    { key: 'findings', label: '问题', count: report.findings.length },
    { key: 'matrix', label: '矩阵', count: report.matrix?.length ?? 0 },
  ]

  /**
   * 面板嵌在 DSH 里时，这个页面只是 iframe 中的一页；点「打开」要在浏览器里
   * 打开同一个插件的完整页面。本来就在浏览器里时，改成复制链接——那时再开
   * 一个新标签只是重复当前页。
   */
  const pluginUrl = () => {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = `#/plugins/${encodeURIComponent(report.id)}`
    return url.toString()
  }

  const openInBrowser = () => {
    const url = pluginUrl()
    if (embedded) {
      window.open(url, '_blank', 'noopener')
      return
    }
    void navigator.clipboard
      .writeText(url)
      .then(() => toast('插件链接已复制', 'success'))
      .catch(() => toast('当前浏览器不允许写剪贴板', 'error'))
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${report.plugin.name.replace(/[^A-Za-z0-9_.-]/g, '-')}-${report.plugin.version}-report.json`
    anchor.click()
    URL.revokeObjectURL(url)
    toast('报告 JSON 已导出', 'success')
  }

  const copyBadge = async () => {
    const markdown = `[![dshq](http://127.0.0.1:4323/badge/${report.plugin.name}.svg)](http://127.0.0.1:4323/api/reports/${report.plugin.name})`
    try {
      await navigator.clipboard.writeText(markdown)
      toast('徽章 Markdown 已复制', 'success')
    } catch {
      toast('当前浏览器不允许写剪贴板', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        返回插件列表
      </button>

      <Card className="relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(99,91,255,.12),transparent_70%)]" />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[var(--brand-bg)] to-[var(--brand-bg-soft)] text-[13px] font-semibold text-[var(--brand-fg)]">
            {report.plugin.name.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[19px] font-semibold tracking-[-.03em]">{report.plugin.name}</h1>
              <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                v{report.plugin.version}
              </span>
              <Badge tone={tone} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--text-tertiary)]">
              <span className="font-mono">{report.plugin.path}</span>
              <span>·</span>
              <span>DSH {report.environment.dshVersion}</span>
              <span>·</span>
              <span>{report.environment.os}</span>
              <span>·</span>
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-[.02em]',
                  report.runtime === 'dsh'
                    ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                    : 'bg-[var(--surface-hover)] text-[var(--text-tertiary)]',
                )}
              >
                {report.runtime === 'dsh' ? '真实 DSH' : '模拟运行时'}
              </span>
              <span>·</span>
              <span>更新于 {timeAgo(report.generatedAt)}</span>
            </div>
            {report.plugin.description && (
              <p className="mt-2 max-w-[620px] text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {report.plugin.description}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <ScoreRing score={report.score} tone={tone} size={86} stroke={6} label="得分" />
            <span
              className="text-[9px] text-[var(--text-tertiary)]"
              title="综合分包含静态推断；真实观察分只统计真实 DSH 运行中观察到的 findings"
            >
              真实观察 {report.observedScore ?? report.score}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              onClick={
                onRunScan ??
                (() => toast('体检服务不可用：请在 DSH 外启动 dshq inspect', 'error'))
              }
            >
              <Play className="h-3 w-3" />
              重新体检
            </Button>
            <Button variant="outline" size="sm" onClick={copyBadge}>
              <Copy className="h-3 w-3" />
              徽章
            </Button>
            <Button variant="outline" size="sm" onClick={exportJson}>
              <Download className="h-3 w-3" />
              导出
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={openInBrowser}
              title={embedded ? '在浏览器里打开这个插件的完整页面' : '复制这个插件的链接'}
            >
              <ArrowUpRight className="h-3 w-3" />
              {embedded ? '打开' : '复制链接'}
            </Button>
          </div>
        </div>
      </Card>

      <Tabs tabs={tabs} value={tab} onChange={(key) => setTab(key as TabKey)} />

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.22, ease: EASE }}
        >
          {tab === 'overview' && (
            <div className="grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    {
                      label: '节点',
                      value: report.stats?.nodes ?? report.graph.nodes.length,
                      Icon: BadgeCheck,
                    },
                    {
                      label: '副作用',
                      value: report.stats?.effects ?? report.effects.length,
                      Icon: Wrench,
                    },
                    { label: '卸载残留', value: report.stats?.leaked ?? 0, Icon: ShieldCheck },
                    {
                      label: '加载耗时',
                      value: formatMs(report.stats?.loadTimeMs ?? 0),
                      Icon: Gauge,
                    },
                  ].map(({ label, value, Icon }) => (
                    <Card key={label} className="p-3">
                      <Icon className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.8} />
                      <div className="mt-2 text-[17px] font-semibold leading-none tracking-[-.03em]">
                        {value}
                      </div>
                      <div className="mt-1 text-[10px] text-[var(--text-tertiary)]">{label}</div>
                    </Card>
                  ))}
                </div>

                <Card className="p-5">
                  <SectionHeader title="维度得分" subtitle="权重来自 v1 报告格式" />
                  <div className="space-y-3.5">
                    {(
                      [
                        ['correctness', '正确性', 50],
                        ['compatibility', '兼容性', 20],
                        ['performance', '性能', 15],
                        ['security', '安全', 15],
                      ] as const
                    ).map(([key, label, weight]) => {
                      const untested = report.coverage?.[key] === 'untested'
                      const value = Math.round(dims[key])
                      return (
                        <div key={key}>
                          <div className="mb-1.5 flex items-center justify-between text-[11px]">
                            <span className="text-[var(--text-secondary)]">
                              {label}
                              <span className="ml-1.5 text-[9px] text-[var(--text-tertiary)]">
                                {weight}%
                              </span>
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                              {untested ? '未测试' : value}
                            </span>
                          </div>
                          {untested ? (
                            <div className="h-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]" />
                          ) : (
                            <ProgressBar
                              value={value}
                              tone={value >= 90 ? 'clean' : value >= 70 ? 'warning' : 'broken'}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </Card>
              </div>

              <div className="space-y-4">
                <Card className="p-5">
                  <SectionHeader
                    title="最新场景"
                    subtitle={selectedScenario?.name ?? '没有场景'}
                    action={
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                        {formatMs(selectedScenario?.durationMs ?? 0)}
                      </span>
                    }
                  />
                  {selectedScenario?.skipped ? (
                    <div className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg-soft)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--warn-fg)]">
                      {selectedScenario.skippedReason ??
                        '这个场景没有执行：插件在测试 profile 里没有进入 active。'}
                    </div>
                  ) : selectedScenario ? (
                    <TraceWaterfall spans={selectedScenario.trace} />
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center text-[11px] text-[var(--text-tertiary)]">
                      还没有场景结果
                    </div>
                  )}
                </Card>

                <Card className="p-5">
                  <SectionHeader title="问题清单" subtitle="按严重级别排序" />
                  <FindingsList findings={report.findings.slice(0, 5)} compact />
                </Card>
              </div>
            </div>
          )}

          {tab === 'graph' && (
            <div className="space-y-3">
              <GraphView
                graph={report.graph}
                selectedId={selectedNodeId}
                onSelect={(node) => setSelectedNodeId(node?.id)}
              />
              <div className="grid gap-2 sm:grid-cols-3">
                <Card className="p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">依赖</div>
                  <div className="mt-1 text-[12px] font-medium">
                    {report.graph.edges.filter((edge) => edge.kind === 'dependsOn').length}
                  </div>
                </Card>
                <Card className="p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">注册</div>
                  <div className="mt-1 text-[12px] font-medium">
                    {report.graph.edges.filter((edge) => edge.kind === 'registers').length}
                  </div>
                </Card>
                <Card className="p-3">
                  <div className="text-[10px] text-[var(--text-tertiary)]">服务</div>
                  <div className="mt-1 text-[12px] font-medium">
                    {report.graph.nodes.filter((node) => node.kind === 'service').length}
                  </div>
                </Card>
              </div>
            </div>
          )}

          {tab === 'effects' && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
                <div>
                  <div className="text-[12px] font-medium">真实副作用清单</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
                    {observedEffects.length} 项真实副作用 · {leaked.length} 项真实残留
                    {inferredRisks.length ? ` · ${inferredRisks.length} 项静态风险（单独列出）` : ''}
                  </div>
                </div>
                <Badge
                  tone={leaked.length ? 'broken' : inferredRisks.length ? 'warning' : 'clean'}
                />
              </div>
              <div className="overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[var(--surface-subtle)] text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                    <tr>
                      <th className="px-4 py-2 font-medium">状态</th>
                      <th className="px-4 py-2 font-medium">类型</th>
                      <th className="px-4 py-2 font-medium">目标</th>
                      <th className="px-4 py-2 font-medium">创建时间</th>
                      <th className="px-4 py-2 font-medium">回收时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {observedEffects.map((effect) => (
                      <tr
                        key={effect.id}
                        className={cn(
                          'border-t border-[var(--border-subtle)]',
                          effect.leaked && 'bg-[var(--bad-bg-soft)]',
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-[.02em]',
                              effect.leaked
                                ? effect.evidenceStrength === 'observed'
                                  ? 'bg-[var(--bad-bg)] text-[var(--bad-fg)]'
                                  : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]'
                                : effect.revertedAt
                                  ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                                  : 'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
                            )}
                            title={
                              effect.leaked && effect.evidenceStrength !== 'observed'
                                ? '源码扫描推断的风险，不等同于真实卸载残留'
                                : undefined
                            }
                          >
                            <span className="h-1 w-1 rounded-full bg-current" />
                            {effect.leaked
                              ? effect.evidenceStrength === 'observed'
                                ? '残留'
                                : '静态风险'
                              : effect.revertedAt
                                ? '已回收'
                                : '运行中'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-[10px] text-[var(--text-secondary)]">
                          {effectKindLabel(effect.kind)}
                          {effect.evidenceStrength !== 'observed' && (
                            <span className="ml-1 text-[9px] text-[var(--text-tertiary)]">
                              · 静态推断
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[10px]">{effect.target}</td>
                        <td className="px-4 py-2.5 font-mono text-[10px] text-[var(--text-tertiary)]">
                          {isFrozen() ? '09:00:00' : new Date(effect.createdAt).toLocaleTimeString()}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[10px] text-[var(--text-tertiary)]">
                          {effect.revertedAt ? (isFrozen() ? '09:00:01' : new Date(effect.revertedAt).toLocaleTimeString()) : '—'}
                        </td>
                      </tr>
                    ))}
                    {!observedEffects.length && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-tertiary)]">
                          没有观察到真实副作用记录
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {inferredRisks.length > 0 && (
                <div className="border-t border-[var(--border)]">
                  <div className="px-4 py-3">
                    <div className="text-[12px] font-medium">
                      静态风险 · 源码扫描（{inferredRisks.length}）
                    </div>
                    <div className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                      规则只在源码里匹配 setInterval / addEventListener / process.on 等模式，
                      无法判断是否会被清理，所以单独列出、不计入真实残留。展开可以看到命中的源码行，由你判断是否真的是泄漏。
                    </div>
                  </div>
                  <div className="border-t border-[var(--border-subtle)]">
                    {inferredRisks.map((risk) => (
                      <details
                        key={risk.id}
                        className="group border-b border-[var(--border-subtle)] px-4 py-2.5 last:border-b-0"
                      >
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-[11px] [&::-webkit-details-marker]:hidden">
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--warn-bg)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--warn-fg)]">
                            <span className="h-1 w-1 rounded-full bg-current" />
                            静态风险
                          </span>
                          <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-[var(--text-secondary)]">
                            {risk.target}
                          </span>
                          <span className="shrink-0 text-[9px] text-[var(--text-tertiary)]">
                            查看源码
                          </span>
                        </summary>
                        <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5">
                          <div className="font-mono text-[9px] text-[var(--text-tertiary)]">
                            {risk.file ?? '—'}:{risk.line ?? 0}
                          </div>
                          <pre className="mt-1 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
                            {risk.snippet ?? '旧报告没有保存源码片段，重新体检后可见。'}
                          </pre>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}

          {tab === 'scenarios' && (
            <Card className="mb-4 p-4">
              <SectionHeader
                title="真实场景测试"
                subtitle="按插件注册面自动生成，也可叠加 --scenario 的 YAML 场景；全部在真实 DSH 里执行"
              />
              {optionsForPlugin.length ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {optionsForPlugin.map((option) => {
                      const active = picked.includes(option.id)
                      // 场景里的工具必须由该插件提供，否则跑起来必然 missing。
                      const pluginTools = new Set(
                        report.graph.nodes
                          .filter((node) => node.kind === 'tool')
                          .map((node) => node.name),
                      )
                      const missingTools = option.tools.filter(
                        (tool) => !pluginTools.has(tool),
                      )
                      const applicable = missingTools.length === 0
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={active}
                          disabled={!applicable}
                          onClick={() =>
                            setPicked((current) =>
                              active
                                ? current.filter((id) => id !== option.id)
                                : [...current, option.id],
                            )
                          }
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
                            !applicable && 'cursor-not-allowed opacity-50',
                            active
                              ? 'border-[var(--brand-border)] bg-[var(--brand-bg)] font-medium text-[var(--brand-fg)]'
                              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
                          )}
                          title={
                            applicable
                              ? `${option.steps} 步 · ${option.assertions} 条断言`
                              : `该场景需要工具 ${missingTools.join(', ')}，此插件没有提供`
                          }
                        >
                          {option.name}
                        </button>
                      )
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={engineBusy || !picked.length}
                      onClick={() => onRunScenarios?.(report.plugin.name, picked)}
                    >
                      <Play className="h-3 w-3" />
                      运行所选场景
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!picked.length}
                      onClick={() => setPicked([])}
                    >
                      清空
                    </Button>
                    <span className="text-[10px] text-[var(--text-tertiary)]">
                      {engineBusy
                        ? '正在真实 DSH 中执行，完成后自动刷新…'
                        : '只会真实执行所选场景；工具步骤需要场景里显式声明。'}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  还没有可用场景。启动控制台时加{' '}
                  <code className="font-mono">--scenario examples/scenarios/*.yaml</code>{' '}
                  即可在这里选择并真实运行。
                </div>
              )}
            </Card>
          )}

          {tab === 'scenarios' && (
            <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
              <Card className="p-2">
                {report.scenarios.map((scenario) => (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => setSelectedScenarioId(scenario.id)}
                    className={cn(
                      'mb-1 flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors',
                      selectedScenario?.id === scenario.id
                        ? 'bg-[var(--surface-tint)]'
                        : 'hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                        scenario.skipped
                          ? 'bg-[var(--warn-fg)]'
                          : scenario.passed
                            ? 'bg-[var(--ok-fg)]'
                            : 'bg-[var(--bad-fg)]',
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-medium">{scenario.name}</span>
                      <span className="mt-0.5 block font-mono text-[9px] text-[var(--text-tertiary)]">
                        {scenario.skipped
                          ? '未执行'
                          : `${scenario.assertions.filter((item) => item.passed).length}/${scenario.assertions.length} · ${formatMs(scenario.durationMs)}`}
                      </span>
                    </span>
                  </button>
                ))}
                {!report.scenarios.length && (
                  <div className="p-6 text-center text-[11px] text-[var(--text-tertiary)]">
                    没有场景
                  </div>
                )}
              </Card>

              <div className="space-y-3">
                <Card className="p-5">
                  <SectionHeader
                    title={selectedScenario?.name ?? '场景'}
                    subtitle={
                      selectedScenario?.skipped
                        ? '未执行'
                        : selectedScenario?.passed
                          ? '通过'
                          : '未通过'
                    }
                    action={
                      <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                        {selectedScenario?.id}
                      </span>
                    }
                  />
                  {selectedScenario?.skipped ? (
                    <div className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg-soft)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--warn-fg)]">
                      {selectedScenario.skippedReason ??
                        '这个场景没有执行：插件在测试 profile 里没有进入 active。'}
                    </div>
                  ) : selectedScenario ? (
                    <TraceWaterfall spans={selectedScenario.trace} />
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center text-[11px] text-[var(--text-tertiary)]">
                      选择一个场景
                    </div>
                  )}
                </Card>

                {selectedScenario && (
                  <Card className="p-5">
                    <SectionHeader title="断言" />
                    <div className="space-y-1.5">
                      {selectedScenario.assertions.map((assertion, index) => (
                        <div
                          key={`${assertion.kind}-${index}`}
                          className="flex items-center gap-2 rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2 text-[11px]"
                        >
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              assertion.passed ? 'bg-[var(--ok-fg)]' : 'bg-[var(--bad-fg)]',
                            )}
                          />
                          <span className="shrink-0 text-[10px] text-[var(--text-tertiary)]">
                            {assertionLabel(assertion.kind)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                            {assertion.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </div>
            </div>
          )}

          {tab === 'findings' && (
            <Card className="p-5">
              <SectionHeader
                title="问题清单"
                subtitle={`${report.findings.length} 条 · ${report.findings.filter((f) => f.severity === 'error').length} 个错误 · ${report.findings.filter((f) => f.severity === 'warn').length} 个警告 · ${report.findings.filter((f) => f.severity === 'info').length} 个提示`}
              />
              <FindingsList findings={report.findings} />
            </Card>
          )}

          {tab === 'matrix' && (
            <Card className="p-5">
              <SectionHeader title="DSH 版本矩阵" subtitle="加载成功 / 失败" />
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {(report.matrix ?? []).map((entry) => (
                  <div
                    key={`${entry.dshVersion}-${entry.os}`}
                    className={cn(
                      'rounded-xl border p-3',
                      matrixState(entry) === 'pass' &&
                        'border-[var(--ok-border)] bg-[var(--ok-bg-soft)]',
                      matrixState(entry) === 'fail' &&
                        'border-[var(--bad-border)] bg-[var(--bad-bg-soft)]',
                      matrixState(entry) === 'blocked' &&
                        'border-[var(--warn-border)] bg-[var(--warn-bg-soft)]',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[12px] font-medium">DSH {entry.dshVersion}</span>
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-[.02em]',
                          matrixState(entry) === 'pass' &&
                            'bg-[var(--ok-bg)] text-[var(--ok-fg)]',
                          matrixState(entry) === 'fail' &&
                            'bg-[var(--bad-bg)] text-[var(--bad-fg)]',
                          matrixState(entry) === 'blocked' &&
                            'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
                        )}
                      >
                        {matrixStateLabel(entry)}
                      </span>
                    </div>
                    <div className="mt-2 font-mono text-[9px] text-[var(--text-tertiary)]">
                      {entry.node} / {entry.os}
                    </div>
                    {entry.error && (
                      <div
                        className={cn(
                          'mt-2 rounded-lg bg-[var(--surface)] px-2 py-1.5 text-[9px] leading-relaxed',
                          matrixState(entry) === 'blocked'
                            ? 'text-[var(--warn-fg)]'
                            : 'text-[var(--bad-fg)]',
                        )}
                      >
                        {explainMatrixError(entry)}
                      </div>
                    )}
                  </div>
                ))}
                {!report.matrix?.length && (
                  <div className="col-span-full rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-[11px] text-[var(--text-tertiary)]">
                    还没有跑版本矩阵。执行 <code>dshq matrix --dsh 0.2.3,0.3.0</code>。
                  </div>
                )}
              </div>
            </Card>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
