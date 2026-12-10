import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  ChevronDown,
  CircleSlash,
  CornerDownLeft,
  Download,
  Loader2,
  Package,
  Play,
  Plus,
  ShieldAlert,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Report } from '@dshq/core'
import ConflictGraph from '@/components/ConflictGraph'
import { Badge, Button, Card, SectionHeader, Select } from '@/components/ui'
import {
  cancelComposeJob,
  fetchComposeJob,
  fetchComposeJobs,
  isComposeJobActive,
  submitCompose,
  type ComposeJob,
  type ComposeRequest,
} from '@/lib/compose'
import type { EngineStatus } from '@/lib/engine'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

type Mode = 'static' | 'mock' | 'real'

const MODE_LABEL: Record<Mode, string> = {
  static: '静态',
  mock: '模拟',
  real: '真机',
}

const MODE_HINT: Record<Mode, string> = {
  static: '只读声明面，不执行插件代码，毫秒级',
  mock: '在隔离环境里执行 apply()，检查注册冲突',
  real: '真实 DSH 进程加载整组插件，最权威',
}

const STATE_LABEL: Record<ComposeJob['state'], string> = {
  queued: '排队中',
  running: '执行中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

const VERDICT_TONE: Record<string, 'clean' | 'warning' | 'broken' | 'neutral'> = {
  pass: 'clean',
  degraded: 'warning',
  conflict: 'warning',
  broken: 'broken',
}

interface VerifiedCombo {
  id: string
  receivedAt: string
  verdict: string
  mode: string
  plugins: string[]
  dshVersions: string[]
}

const VERDICT_LABEL: Record<string, string> = {
  pass: '通过',
  degraded: '降级',
  conflict: '冲突',
  broken: '失败',
}

function isRemoteSource(source: string): boolean {
  return /^(npm:|gh:|git:|https?:)/i.test(source) || /\.(tgz|tar\.gz)$/i.test(source)
}

interface ProfilePlugin {
  name: string
  dir?: string
  mounted?: boolean
}

interface LocalProfile {
  name: string
  plugins: ProfilePlugin[]
}

interface SourceSuggestion {
  key: string
  name: string
  value: string
  group: 'profile' | 'downloaded'
  profile?: string
  version?: string
  description?: string
  mounted?: boolean
  score?: number
  badge?: 'clean' | 'warning' | 'broken'
}

interface SourceMeta {
  label: string
  profile?: string
  downloaded?: boolean
}

export default function ComposePage({
  engineStatus = null,
  reports = [],
}: {
  engineStatus?: EngineStatus | null
  reports?: Report[]
}) {
  const [sources, setSources] = useState<string[]>([])
  const [input, setInput] = useState('')
  const [mode, setMode] = useState<Mode>('static')
  const [versions, setVersions] = useState('')
  const [isolation, setIsolation] = useState<'auto' | 'docker' | 'wsl' | 'none'>('auto')
  // 本机真实 profile 列表（来自 /api/profiles），含每个 profile 的第三方插件。
  const [localProfiles, setLocalProfiles] = useState<LocalProfile[]>([])
  // profile 插件 / 插件列表里的插件被选中后，用友好名称显示来源，值仍然传目录给 runner。
  const [sourceMeta, setSourceMeta] = useState<Record<string, SourceMeta>>({})
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const [suggestionDismissed, setSuggestionDismissed] = useState(false)
  const [allowNetwork, setAllowNetwork] = useState(false)
  const [job, setJob] = useState<ComposeJob | null>(null)
  const [history, setHistory] = useState<ComposeJob[]>([])
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState<VerifiedCombo[]>([])
  const timer = useRef<number | undefined>(undefined)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggestionRef = useRef<HTMLDivElement>(null)

  const hasRemote = useMemo(() => sources.some(isRemoteSource), [sources])
  const needsSandbox = hasRemote && mode !== 'static'

  useEffect(() => {
    void fetch('/api/profiles', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : []))
      .then((items: LocalProfile[]) => {
        if (!Array.isArray(items)) return
        setLocalProfiles(items.filter((item) => item && typeof item.name === 'string'))
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    void fetchComposeJobs().then(setHistory)
    void fetch('/api/registry/compose', { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<VerifiedCombo[]>) : []))
      .then((items) => setVerified(Array.isArray(items) ? items : []))
      .catch(() => setVerified([]))
  }, [])

  // 实时进度：优先 SSE，失败时退回轮询。
  useEffect(() => {
    if (!job || !isComposeJobActive(job)) return
    const source = new EventSource(`/api/compose/${encodeURIComponent(job.id)}/stream`)
    let closed = false

    source.addEventListener('log', (event) => {
      const entry = JSON.parse((event as MessageEvent).data) as ComposeJob['logs'][number]
      setJob((current) =>
        current && current.id === job.id
          ? { ...current, logs: [...current.logs, entry] }
          : current,
      )
    })
    source.addEventListener('done', async (event) => {
      closed = true
      source.close()
      const payload = JSON.parse((event as MessageEvent).data) as {
        state: ComposeJob['state']
        report?: ComposeJob['report']
        error?: string
        refused?: boolean
      }
      const next = await fetchComposeJob(job.id)
      setJob(
        next ?? {
          ...job,
          state: payload.state,
          report: payload.report,
          error: payload.error,
          refused: payload.refused,
        },
      )
    })
    source.addEventListener('error', () => {
      if (closed) return
      source.close()
      // 退回轮询，保证旧浏览器/代理下也能看到结果。
      timer.current = window.setTimeout(async () => {
        const next = await fetchComposeJob(job.id)
        if (next) setJob(next)
      }, 1200)
    })

    return () => {
      closed = true
      source.close()
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [job?.id, job?.state])

  useEffect(() => {
    if (job && !isComposeJobActive(job)) {
      void fetchComposeJobs().then(setHistory)
    }
  }, [job])

  // 联想候选分两组：
  //   1. 插件列表（报告）里的插件——也就是用户下载 / 体检过的那些；
  //   2. 本机 profile 里其余第三方插件（包括同一个包在别的 profile 里的副本）。
  // 按真实目录去重，避免同名包在两组里重复出现。
  const suggestions = useMemo<SourceSuggestion[]>(() => {
    const normalizeDir = (value: string) => value.replace(/\\/g, '/').toLowerCase()
    const profilesByDir = new Map<string, { profile: string; mounted?: boolean }>()
    const reportsByName = new Map<string, Report>()
    for (const report of reports) reportsByName.set(report.plugin.name, report)
    for (const entry of localProfiles) {
      for (const plugin of entry.plugins ?? []) {
        if (!plugin?.dir) continue
        profilesByDir.set(normalizeDir(plugin.dir), {
          profile: entry.name,
          ...(plugin.mounted ? { mounted: true } : {}),
        })
      }
    }

    const downloaded: SourceSuggestion[] = []
    const reportedDirs = new Set<string>()
    for (const report of reports) {
      const dir = report.plugin.path
      const dirKey = dir ? normalizeDir(dir) : ''
      if (dirKey && reportedDirs.has(dirKey)) continue
      if (dirKey) reportedDirs.add(dirKey)
      const installed = dirKey ? profilesByDir.get(dirKey) : undefined
      downloaded.push({
        key: `report:${report.id}`,
        name: report.plugin.name,
        value: dir || `npm:${report.plugin.name}@${report.plugin.version}`,
        group: 'downloaded',
        version: report.plugin.version,
        score: report.score,
        badge: report.badge,
        ...(installed?.profile ? { profile: installed.profile } : {}),
        ...(installed?.mounted ? { mounted: true } : {}),
        ...(report.plugin.description ? { description: report.plugin.description } : {}),
      })
    }

    const installedOnly: SourceSuggestion[] = []
    for (const entry of localProfiles) {
      for (const plugin of entry.plugins ?? []) {
        if (!plugin?.dir) continue
        if (reportedDirs.has(normalizeDir(plugin.dir))) continue
        const report = reportsByName.get(plugin.name)
        installedOnly.push({
          key: `profile:${entry.name}:${plugin.dir}`,
          name: plugin.name,
          value: plugin.dir,
          group: 'profile',
          profile: entry.name,
          ...(plugin.mounted ? { mounted: true } : {}),
          ...(report
            ? { version: report.plugin.version, score: report.score, badge: report.badge }
            : {}),
        })
      }
    }

    const byName = (a: SourceSuggestion, b: SourceSuggestion) =>
      a.name.localeCompare(b.name) || (a.profile ?? '').localeCompare(b.profile ?? '')
    return [...downloaded.sort(byName), ...installedOnly.sort(byName)]
  }, [localProfiles, reports])

  const suggestionQuery = input.startsWith('./') ? input.slice(2).trim().toLowerCase() : ''
  const filteredSuggestions = useMemo(() => {
    if (!suggestionQuery) return suggestions
    return suggestions.filter((item) =>
      `${item.name} ${item.profile ?? ''} ${item.version ?? ''}`
        .toLowerCase()
        .includes(suggestionQuery),
    )
  }, [suggestionQuery, suggestions])
  const showSuggestions =
    input.startsWith('./') && !suggestionDismissed && filteredSuggestions.length > 0

  useEffect(() => {
    setActiveSuggestion((current) => Math.min(current, Math.max(0, filteredSuggestions.length - 1)))
  }, [filteredSuggestions.length])

  // 点空白处收起候选，避免遮住下面的模式 / 版本设置。
  useEffect(() => {
    if (!showSuggestions) return
    const onPointerDown = (event: PointerEvent) => {
      if (suggestionRef.current?.contains(event.target as Node)) return
      setSuggestionDismissed(true)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [showSuggestions])

  const chooseSuggestion = useCallback((item: SourceSuggestion | undefined) => {
    if (!item) return
    setSources((current) => (current.includes(item.value) ? current : [...current, item.value]))
    setSourceMeta((current) => ({
      ...current,
      [item.value]: {
        label: item.name,
        ...(item.profile ? { profile: item.profile } : {}),
        ...(item.group === 'downloaded' ? { downloaded: true } : {}),
      },
    }))
    setInput('')
    setSuggestionDismissed(true)
    inputRef.current?.focus()
  }, [])

  const addSource = useCallback(() => {
    const value = input.trim()
    if (!value) return
    setSources((current) => (current.includes(value) ? current : [...current, value]))
    setInput('')
  }, [input])

  const commitSource = useCallback(() => {
    if (showSuggestions) {
      chooseSuggestion(
        filteredSuggestions[Math.min(activeSuggestion, filteredSuggestions.length - 1)],
      )
      return
    }
    addSource()
  }, [activeSuggestion, addSource, chooseSuggestion, filteredSuggestions, showSuggestions])

  const removeSource = useCallback((source: string) => {
    setSources((current) => current.filter((item) => item !== source))
    setSourceMeta((current) => {
      if (!(source in current)) return current
      const next = { ...current }
      delete next[source]
      return next
    })
  }, [])

  const start = useCallback(async () => {
    setError(null)
    const request: ComposeRequest = {
      sources,
      mode,
      isolation,
      allowNetwork,
      ...(versions.trim()
        ? {
            dshVersions: versions
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean),
          }
        : {}),
    }
    if (!request.sources?.length) {
      setError('至少添加一个插件来源。输入 ./ 可以列出本机插件。')
      return
    }
    try {
      const created = await submitCompose(request)
      setJob(created)
      void fetchComposeJobs().then(setHistory)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [allowNetwork, isolation, mode, sources, versions])

  const cancel = useCallback(async () => {
    if (!job) return
    const next = await cancelComposeJob(job.id)
    if (next) setJob(next)
  }, [job])

  const active = isComposeJobActive(job)
  const report = job?.report

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-1 pb-8"
    >
      <SectionHeader
        title="组合测试"
        subtitle="选一组插件，在隔离环境里真实下载并运行对应 DSH 版本，检查它们能否一起工作。控制台只下发任务，执行在外部 runner 里。"
      />

      <Card className="p-5">
        <div className="flex flex-col gap-4">
          <div>
            <div className="mb-2 text-[12px] font-semibold text-[var(--text-primary)]">插件来源</div>
            <div className="flex flex-wrap gap-2">
              {sources.map((source) => {
                const meta = sourceMeta[source]
                return (
                  <span
                    key={source}
                    title={source}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-2 py-1 font-mono text-[11px]"
                  >
                    <Package size={12} className="opacity-60" />
                    <span className="max-w-[220px] truncate">{meta?.label ?? source}</span>
                    {meta?.profile && (
                      <span className="rounded bg-[var(--surface-subtle)] px-1 font-sans text-[9px] text-[var(--text-tertiary)]">
                        {meta.profile}
                      </span>
                    )}
                    {meta?.downloaded && (
                      <span className="rounded bg-[var(--surface-tint)] px-1 font-sans text-[9px] text-[var(--text-secondary)]">
                        已下载
                      </span>
                    )}
                    {isRemoteSource(source) && (
                      <span className="rounded bg-[var(--surface-tint)] px-1 font-sans text-[9px] text-[var(--brand-fg)]">
                        远程
                      </span>
                    )}
                    <button
                      type="button"
                      className="opacity-50 hover:opacity-100"
                      onClick={() => removeSource(source)}
                      title="移除"
                    >
                      <X size={12} />
                    </button>
                  </span>
                )
              })}
              {!sources.length && (
                <span className="text-[11px] text-[var(--text-secondary)]">
                  还没有添加插件，输入{' '}
                  <code className="rounded bg-[var(--surface-subtle)] px-1 font-mono">./</code>{' '}
                  从本机选择。
                </span>
              )}
            </div>

            <div className="relative mt-2" ref={suggestionRef}>
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <input
                    ref={inputRef}
                    value={input}
                    onChange={(event) => {
                      setInput(event.target.value)
                      setSuggestionDismissed(false)
                      setActiveSuggestion(0)
                    }}
                    onKeyDown={(event) => {
                      if (showSuggestions) {
                        if (event.key === 'ArrowDown') {
                          event.preventDefault()
                          setActiveSuggestion(
                            (current) => (current + 1) % filteredSuggestions.length,
                          )
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault()
                          setActiveSuggestion(
                            (current) =>
                              (current - 1 + filteredSuggestions.length) %
                              filteredSuggestions.length,
                          )
                        } else if (event.key === 'Enter') {
                          event.preventDefault()
                          chooseSuggestion(
                            filteredSuggestions[
                              Math.min(activeSuggestion, filteredSuggestions.length - 1)
                            ],
                          )
                        } else if (event.key === 'Escape') {
                          event.preventDefault()
                          setSuggestionDismissed(true)
                        }
                      } else if (event.key === 'Enter') {
                        addSource()
                      }
                    }}
                    onFocus={() => {
                      if (input.startsWith('./')) setSuggestionDismissed(false)
                    }}
                    role="combobox"
                    aria-expanded={showSuggestions}
                    aria-controls="compose-source-suggestions"
                    aria-autocomplete="list"
                    placeholder="./ 选择本机插件，或 npm:dsh-cost@0.1.0 / gh:owner/repo#main"
                    className="h-8 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] pl-2.5 pr-8 font-mono text-[11px] outline-none focus:border-[var(--brand-fg)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!input.startsWith('./')) setInput('./')
                      setSuggestionDismissed(false)
                      setActiveSuggestion(0)
                      inputRef.current?.focus()
                    }}
                    title="列出本机 profile 与插件列表里的插件"
                    className="absolute right-1 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                  >
                    <ChevronDown size={13} />
                  </button>

                  <AnimatePresence>
                    {showSuggestions && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        id="compose-source-suggestions"
                        role="listbox"
                        className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-lift"
                      >
                        <div className="max-h-[280px] overflow-auto p-1.5">
                          {filteredSuggestions.map((item, index) => {
                            const previous = filteredSuggestions[index - 1]
                            const groupStart = !previous || previous.group !== item.group
                            const added = sources.includes(item.value)
                            const active = index === activeSuggestion
                            return (
                              <div key={item.key}>
                                {groupStart && (
                                  <div className="flex items-center gap-1.5 px-1.5 pb-1 pt-2 text-[9px] font-semibold tracking-[.04em] text-[var(--text-tertiary)]">
                                    {item.group === 'profile'
                                      ? '本机 profile'
                                      : '插件列表（已下载）'}
                                    <span className="font-normal normal-case tracking-normal">
                                      {
                                        filteredSuggestions.filter(
                                          (entry) => entry.group === item.group,
                                        ).length
                                      }{' '}
                                      个
                                    </span>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onMouseEnter={() => setActiveSuggestion(index)}
                                  onClick={() => chooseSuggestion(item)}
                                  disabled={added}
                                  title={item.value}
                                  className={cn(
                                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors',
                                    active
                                      ? 'bg-[var(--surface-tint)]'
                                      : 'hover:bg-[var(--surface-hover)]',
                                    added && 'opacity-55',
                                  )}
                                >
                                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-[var(--surface-subtle)] text-[var(--text-tertiary)]">
                                    {item.group === 'profile' ? (
                                      <Package size={11} />
                                    ) : (
                                      <Download size={11} />
                                    )}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-mono text-[11px] text-[var(--text-primary)]">
                                      {item.name}
                                    </span>
                                    {item.description && (
                                      <span className="block truncate text-[9px] text-[var(--text-tertiary)]">
                                        {item.description}
                                      </span>
                                    )}
                                  </span>
                                  {item.badge && (
                                    <Badge
                                      tone={item.badge}
                                      dot={false}
                                      className="!px-1.5 !py-0 !text-[8px]"
                                    >
                                      {item.score ?? '—'}
                                    </Badge>
                                  )}
                                  {item.mounted && (
                                    <span className="rounded bg-[var(--surface-tint)] px-1 py-0.5 text-[8px] text-[var(--ok-fg)]">
                                      已挂载
                                    </span>
                                  )}
                                  {item.profile && (
                                    <span className="rounded border border-[var(--border)] px-1 py-0.5 text-[8px] text-[var(--text-tertiary)]">
                                      {item.profile}
                                    </span>
                                  )}
                                  {item.version && (
                                    <span className="font-mono text-[9px] text-[var(--text-tertiary)]">
                                      v{item.version}
                                    </span>
                                  )}
                                  {added ? (
                                    <Check size={12} className="text-[var(--ok-fg)]" />
                                  ) : active ? (
                                    <CornerDownLeft
                                      size={11}
                                      className="text-[var(--text-tertiary)]"
                                    />
                                  ) : null}
                                </button>
                              </div>
                            )
                          })}
                        </div>
                        <div className="flex items-center gap-2 border-t border-[var(--border)] px-2.5 py-1.5 text-[9px] text-[var(--text-tertiary)]">
                          <span className="inline-flex items-center gap-1">
                            <CornerDownLeft size={10} /> 添加
                          </span>
                          <span>↑↓ 选择</span>
                          <span>esc 关闭</span>
                          <span className="ml-auto">{filteredSuggestions.length} 个候选</span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={commitSource}
                  disabled={!input.trim() && !showSuggestions}
                >
                  <Plus size={12} /> 添加
                </Button>
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-secondary)]">
                输入 <code className="rounded bg-[var(--surface-subtle)] px-1 font-mono">./</code>{' '}
                智能列出本机 profile 与插件列表里的插件；也可以直接粘贴 npm / gh / tarball 或本地目录。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <div className="mb-2 text-[12px] font-semibold">模式</div>
              <div className="flex gap-1.5">
                {(['static', 'mock', 'real'] as Mode[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setMode(item)}
                    title={MODE_HINT[item]}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors',
                      mode === item
                        ? 'border-[var(--brand-fg)] bg-[var(--brand-bg)] text-[var(--brand-fg)]'
                        : 'border-[var(--border-input)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    {MODE_LABEL[item]}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-secondary)]">
                {MODE_HINT[mode]}
              </p>
            </div>

            <div>
              <div className="mb-2 text-[12px] font-semibold">DSH 版本</div>
              <input
                value={versions}
                onChange={(event) => setVersions(event.target.value)}
                placeholder="0.2.2-rc.5 或 latest,alpha"
                className="h-8 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-2.5 font-mono text-[11px] outline-none focus:border-[var(--brand-fg)]"
              />
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-secondary)]">
                留空用本机版本；多个用逗号分隔，会逐个下载对应版本执行。
              </p>
            </div>

            <div>
              <div className="mb-2 text-[12px] font-semibold">隔离</div>
              <Select
                value={isolation}
                options={[
                  { value: 'auto', label: '自动（Docker → WSL2）' },
                  { value: 'docker', label: 'Docker' },
                  { value: 'wsl', label: 'WSL2 + bubblewrap' },
                  { value: 'none', label: '不隔离（仅本地可信）' },
                ]}
                onChange={(value) => setIsolation(value as typeof isolation)}
                className="w-full"
              />
              <label className="mt-2 flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={allowNetwork}
                  onChange={(event) => setAllowNetwork(event.target.checked)}
                />
                允许插件联网（execute 阶段）
              </label>
            </div>
          </div>

          {sources.length > 10 && (
            <div className="flex items-start gap-2 rounded-lg border border-[#DCE3F5] bg-[#F5F8FF] px-3 py-2 text-[11px] text-[#3B4B7A]">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                共 {sources.length} 个插件。真机模式会逐个启动，建议先在 CLI 用
                <code className="mx-1 rounded bg-white px-1">--chunk 8</code>
                分批探测冲突，再整组复跑。
              </span>
            </div>
          )}

          {needsSandbox && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F5D9A8] bg-[#FFFBF2] px-3 py-2 text-[11px] text-[#8A5B00]">
              <ShieldAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                包含远程插件：{mode === 'mock' ? '模拟' : '真机'}模式必须在沙箱里执行。
                没有可用后端会直接拒绝，不会在宿主上跑陌生代码。
              </span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F5C6C6] bg-[#FFF6F6] px-3 py-2 text-[11px] text-[#A02B2B]">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={() => void start()} disabled={active}>
              {active ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              {active ? '执行中…' : '开始检测'}
            </Button>
            {active && (
              <Button variant="outline" size="sm" onClick={() => void cancel()}>
                <CircleSlash size={12} /> 取消
              </Button>
            )}
            {engineStatus?.availableVersions?.length ? (
              <span className="text-[10px] text-[var(--text-secondary)]">
                npm 上共 {engineStatus.availableVersions.length} 个 DSH 版本
              </span>
            ) : null}
          </div>
        </div>
      </Card>

      {job && (
        <JobView
          job={job}
          onApplyAdvice={(drop) => {
            const dropped = new Set(drop)
            setSources((current) =>
              current.filter((source) => {
                const name = source.replace(/^npm:/, '').replace(/@[^/]*$/, '')
                return !dropped.has(name)
              }),
            )
          }}
        />
      )}

      {verified.length > 0 && (
        <Card className="p-5">
          <SectionHeader
            title="已验证组合"
            subtitle="来自 registry：已经真实跑过并留下报告的组合，可一键填入来源。"
          />
          <div className="mt-3 flex flex-col gap-1.5">
            {verified.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-border)] px-3 py-2 text-[11px]"
              >
                <Badge tone={VERDICT_TONE[item.verdict] ?? 'neutral'}>
                  {VERDICT_LABEL[item.verdict] ?? item.verdict}
                </Badge>
                <span className="font-mono">{item.plugins.join(', ')}</span>
                {item.dshVersions.length > 0 && (
                  <span className="opacity-60">@ {item.dshVersions.join(', ')}</span>
                )}
                <span className="ml-auto flex gap-2">
                  <button
                    type="button"
                    className="text-[10px] text-[var(--brand-fg)] hover:underline"
                    onClick={() => {
                      setSources(item.plugins.map((name) => `npm:${name}`))
                      if (item.dshVersions.length) setVersions(item.dshVersions.join(','))
                    }}
                  >
                    填入来源
                  </button>
                  <a
                    className="text-[10px] text-[var(--text-secondary)] hover:underline"
                    href={item.id ? `/compose/${item.id}` : '#'}
                    target="_blank"
                    rel="noreferrer"
                  >
                    分享页
                  </a>
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {history.length > 1 && (
        <Card className="p-5">
          <SectionHeader title="最近任务" subtitle="控制台只保留最近的任务记录。" />
          <div className="mt-3 flex flex-col gap-1.5">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setJob(item)}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] hover:bg-[var(--surface-hover)]"
              >
                <Badge tone={item.state === 'done' ? 'clean' : item.state === 'failed' ? 'broken' : 'neutral'}>
                  {STATE_LABEL[item.state]}
                </Badge>
                <span className="font-mono opacity-60">{item.id.slice(0, 8)}</span>
                <span className="opacity-70">
                  {item.request.mode ?? 'mock'} · {(item.request.sources?.length ?? 0) + (item.request.fromProfile ? 1 : 0)} 个来源
                </span>
                {item.report && <span className="ml-auto opacity-70">{VERDICT_LABEL[item.report.verdict] ?? item.report.verdict}</span>}
              </button>
            ))}
          </div>
        </Card>
      )}
    </motion.div>
  )
}

function JobView({
  job,
  onApplyAdvice,
}: {
  job: ComposeJob
  onApplyAdvice?: (drop: string[]) => void
}) {
  const report = job.report
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          tone={job.state === 'done' ? 'clean' : job.state === 'failed' ? 'broken' : 'neutral'}
        >
          {STATE_LABEL[job.state]}
        </Badge>
        {report && (
          <Badge tone={VERDICT_TONE[report.verdict] ?? 'neutral'}>
            {VERDICT_LABEL[report.verdict] ?? report.verdict}
          </Badge>
        )}
        {report?.trust && (
          <span className="text-[10px] text-[var(--text-secondary)]">
            信任 {report.trust === 'remote' ? '远程' : '本地'}
            {report.trustGrade ? ` (${report.trustGrade})` : ''}
            {report.assurance ? ` · 隔离 ${report.assurance.isolation}` : ''}
          </span>
        )}
        {report?.policy && (
          <Badge tone={report.policy.passed ? 'clean' : 'broken'}>
            策略 {report.policy.passed ? '通过' : '未通过'}
          </Badge>
        )}
        <span className="ml-auto font-mono text-[10px] opacity-50">{job.id.slice(0, 8)}</span>
      </div>

      {job.refused && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#F5C6C6] bg-[#FFF6F6] px-3 py-2 text-[11px] text-[#A02B2B]">
          <ShieldAlert size={14} className="mt-0.5 shrink-0" />
          <span>{job.error ?? '安全策略拒绝执行'}</span>
        </div>
      )}

      {report?.versions?.length ? (
        <div className="mt-4">
          <div className="mb-2 text-[12px] font-semibold">版本矩阵</div>
          <div className="overflow-hidden rounded-lg border border-[var(--border-border)]">
            <table className="w-full text-[11px]">
              <thead className="bg-[var(--surface-tint)] text-left text-[10px] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-1.5">版本</th>
                  <th className="px-3 py-1.5">结论</th>
                  <th className="px-3 py-1.5">Node</th>
                  <th className="px-3 py-1.5">耗时</th>
                </tr>
              </thead>
              <tbody>
                {report.versions.map((entry) => (
                  <tr key={`${entry.requested}-${entry.dshVersion}`} className="border-t border-[var(--border-border)]">
                    <td className="px-3 py-1.5 font-mono">
                      {entry.dshVersion}
                      {entry.requested !== entry.dshVersion && (
                        <span className="ml-1 opacity-50">← {entry.requested}</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {entry.incompatible ? (
                        <span className="text-[#8A5B00]">声明不兼容</span>
                      ) : (
                        <Badge tone={VERDICT_TONE[entry.verdict] ?? 'neutral'}>
                          {VERDICT_LABEL[entry.verdict] ?? entry.verdict}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-1.5 font-mono opacity-70">{entry.node ?? '—'}</td>
                    <td className="px-3 py-1.5 opacity-70">
                      {entry.durationMs ? `${(entry.durationMs / 1000).toFixed(1)}s` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {report?.plugins?.length ? (
        <div className="mt-4">
          <div className="mb-2 text-[12px] font-semibold">插件</div>
          <div className="flex flex-col gap-1.5">
            {report.plugins.map((plugin) => (
              <div
                key={plugin.name}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-border)] px-3 py-2 text-[11px]"
              >
                {plugin.blocked ? (
                  <Badge tone="neutral">未验证</Badge>
                ) : plugin.applied ? (
                  <Badge tone="clean"><Check size={10} /> 正常</Badge>
                ) : (
                  <Badge tone="broken">失败</Badge>
                )}
                <span className="font-semibold">{plugin.name}</span>
                {plugin.version && <span className="font-mono opacity-50">@{plugin.version}</span>}
                <span className="opacity-70">effects {plugin.records}</span>
                <span className="opacity-70">leaked {plugin.leaked}</span>
                {plugin.capabilities.length > 0 && (
                  <span className="ml-auto flex gap-1">
                    {[...new Set(plugin.capabilities.map((capability) => capability.kind))].map(
                      (kind) => (
                        <span
                          key={kind}
                          className="rounded bg-[var(--surface-tint)] px-1.5 py-0.5 text-[9px] text-[var(--brand-fg)]"
                        >
                          {kind}
                        </span>
                      ),
                    )}
                  </span>
                )}
                {(plugin.error || plugin.blockedReason) && (
                  <div className="w-full text-[10px] text-[#A02B2B]">
                    {plugin.error ?? plugin.blockedReason}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {report?.advice?.edges?.length ? (
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[12px] font-semibold">冲突图</span>
            {report.advice.drop.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onApplyAdvice?.(report.advice!.drop)}
                title="把建议去掉的插件从来源列表移除"
              >
                按建议保留
              </Button>
            )}
          </div>
          <ConflictGraph
            edges={report.advice.edges}
            keep={report.advice.keep}
            drop={report.advice.drop}
            components={report.advice.components}
          />
          <div className="mt-2 flex flex-wrap gap-3 text-[10px]">
            <span className="text-[var(--text-secondary)]">
              保留 {report.advice.keep.length} 个 · 去掉{' '}
              <span className="text-[#A02B2B]">{report.advice.drop.join(', ') || '无'}</span>
            </span>
          </div>
        </div>
      ) : null}

      {report?.conflicts?.length ? (
        <div className="mt-4">
          <div className="mb-2 text-[12px] font-semibold">冲突</div>
          <div className="flex flex-col gap-1">
            {report.conflicts.map((conflict) => (
              <div key={`${conflict.kind}-${conflict.target}`} className="text-[11px]">
                <span className="rounded bg-[var(--surface-tint)] px-1.5 py-0.5 font-mono text-[10px]">
                  {conflict.kind}
                </span>
                <span className="ml-1.5 font-mono">{conflict.target}</span>
                <span className="ml-1.5 opacity-60">← {conflict.plugins.join(', ')}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {report?.minimalFailing?.length ? (
        <p className="mt-3 text-[11px]">
          最小失败集：<span className="font-mono">{report.minimalFailing.join(', ')}</span>
        </p>
      ) : null}

      {report?.policy && !report.policy.passed && report.policy.violations.length ? (
        <div className="mt-3 rounded-lg border border-[#F5C6C6] bg-[#FFF6F6] px-3 py-2">
          <div className="mb-1 text-[11px] font-semibold text-[#A02B2B]">策略违规</div>
          <ul className="flex flex-col gap-0.5">
            {report.policy.violations.map((violation) => (
              <li key={`${violation.rule}-${violation.message}`} className="text-[10px] text-[#A02B2B]">
                · {violation.rule}: {violation.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {report?.notes?.length ? (
        <div className="mt-4">
          <div className="mb-1 text-[12px] font-semibold">说明</div>
          <ul className="flex flex-col gap-0.5">
            {report.notes.map((note) => (
              <li key={note} className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
                · {note}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {job.logs.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[11px] text-[var(--text-secondary)]">
            执行日志（{job.logs.length}）
          </summary>
          <div className="mt-2 max-h-56 overflow-auto rounded-lg bg-[var(--surface-tint)] p-2 font-mono text-[10px] leading-relaxed">
            {job.logs.map((entry, index) => (
              <div key={`${entry.at}-${index}`}>
                <span className="opacity-50">{entry.at.slice(11, 19)}</span>{' '}
                <span className="opacity-70">{entry.phase}</span> {entry.detail}
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  )
}
