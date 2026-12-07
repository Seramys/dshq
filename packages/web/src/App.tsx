import { motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Report } from '@dshq/core'
import CommandPalette from '@/components/CommandPalette'
import ErrorBoundary from '@/components/ErrorBoundary'
import Sidebar from '@/components/Sidebar'
import TitleBar from '@/components/TitleBar'
import { useToast } from '@/components/Toaster'
import { Card } from '@/components/ui'
import { loadReports } from '@/lib/data'
import {
  engineEndpointAvailable,
  fetchEngineStatus,
  isEngineBusy,
  runEngine,
  type EngineStatus,
} from '@/lib/engine'
import { useHostSidebarOpen } from '@/lib/host'
import { type View, type ViewKind } from '@/lib/navigation'
import {
  nextLayout,
  readNavLayout,
  resolvePlacement,
  writeNavLayout,
  type NavLayout,
} from '@/lib/layout'
import EnterprisePage from '@/pages/EnterprisePage'
import MatrixPage from '@/pages/MatrixPage'
import OverviewPage from '@/pages/OverviewPage'
import PluginDetailPage from '@/pages/PluginDetailPage'
import PluginsPage from '@/pages/PluginsPage'
import RegistryPage from '@/pages/RegistryPage'
import SettingsPage from '@/pages/SettingsPage'

const EASE = [0.22, 1, 0.36, 1] as const

type Theme = 'light' | 'dark'

function readTheme(): Theme {
  try {
    // ?theme=dark 方便截图/视觉回归和分享深色链接。
    const forced = new URLSearchParams(window.location.search).get('theme')
    if (forced === 'dark' || forced === 'light') return forced
    return localStorage.getItem('dshq.theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function readMotion(): boolean {
  try {
    return localStorage.getItem('dshq.reduceMotion') === '1'
  } catch {
    return false
  }
}

function readEmbedded(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('embedded') === '1'
  } catch {
    return false
  }
}

function readViewFromHash(): View {
  try {
    const raw = window.location.hash.replace(/^#\/?/, '')
    const [kind, ...rest] = raw.split('/')
    if (kind === 'plugins') {
      return { kind: 'plugins', pluginId: rest.length ? decodeURIComponent(rest.join('/')) : undefined }
    }
    if (['overview', 'matrix', 'registry', 'enterprise', 'settings'].includes(kind)) {
      return { kind: kind as ViewKind }
    }
  } catch {
    // 忽略损坏的 hash
  }
  return { kind: 'overview' }
}

export default function App() {
  const toast = useToast()
  const [reports, setReports] = useState<Report[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>(() => readViewFromHash())
  const [commandOpen, setCommandOpen] = useState(false)
  const [theme, setTheme] = useState<Theme>(() => readTheme())
  const [reduceMotion, setReduceMotion] = useState(() => readMotion())
  const [embedded] = useState(() => readEmbedded())
  const [navLayout, setNavLayout] = useState<NavLayout>(() => readNavLayout())
  const [width, setWidth] = useState(() => window.innerWidth)
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null)
  const hostSidebarOpen = useHostSidebarOpen(embedded)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    let cancelled = false
    loadReports()
      .then((value) => {
        if (!cancelled) setReports(value)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 实时体检引擎：轮询状态；从「运行中」变回空闲时重新拉取报告。
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    let wasRunning = false
    let lastCompleted: string | null = null
    let initialized = false

    const tick = async () => {
      const status = await fetchEngineStatus()
      if (cancelled) return
      if (!status) {
        if (engineEndpointAvailable()) timer = window.setTimeout(tick, 5000)
        return
      }
      setEngineStatus(status)
      const running = status.running || status.queued > 0
      // 一次 mock 体检可能 200ms 内结束，轮询看不到 running 的中间态；
      // 只要 lastRunAt 变了就重新取报告。
      const completed = status.lastRunAt
      const finished = initialized && completed !== null && completed !== lastCompleted
      if ((wasRunning && !running) || finished) {
        const value = await loadReports()
        if (!cancelled) setReports(value)
      }
      wasRunning = running
      lastCompleted = completed
      initialized = true
      timer = window.setTimeout(tick, running ? 1500 : 5000)
    }

    void tick()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [])

  const engineBusy = isEngineBusy(engineStatus)

  const runScan = async () => {
    const status = await runEngine({ mode: 'all' })
    if (!status) {
      toast('体检服务不可用：请在 DSH 外启动 dshq inspect，或等待控制台就绪。', 'error')
      return
    }
    setEngineStatus(status)
    toast('已开始真实 DSH 体检，完成后会自动刷新。', 'success')
  }

  const runMatrix = async (versions: string[]) => {
    const status = await runEngine({ mode: 'matrix', versions })
    if (!status) {
      toast('体检服务不可用：请在 DSH 外启动 dshq inspect，或等待控制台就绪。', 'error')
      return
    }
    setEngineStatus(status)
    toast(
      versions.length
        ? `已开始真实版本矩阵：${versions.join(', ')}`
        : '已开始真实版本矩阵。',
      'success',
    )
  }

  const runScenarios = async (plugin: string, scenarios: string[]) => {
    const status = await runEngine({ mode: 'scenario', plugin, scenarios })
    if (!status) {
      toast('体检服务不可用：请在 DSH 外启动 dshq inspect', 'error')
      return
    }
    setEngineStatus(status)
    toast(`已开始真实场景测试：${scenarios.length} 个场景`, 'success')
  }

  const cancelScan = async () => {
    const status = await runEngine({ mode: 'cancel' })
    if (status) {
      setEngineStatus(status)
      toast('已清空排队；正在跑的插件会完成。')
    }
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    try {
      localStorage.setItem('dshq.theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion)
    try {
      localStorage.setItem('dshq.reduceMotion', reduceMotion ? '1' : '0')
    } catch {
      // ignore
    }
  }, [reduceMotion])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [view.kind, view.pluginId, reduceMotion])

  // 视图与 URL hash 同步，复制链接可以直接打开对应页面 / 插件详情。
  useEffect(() => {
    const next =
      view.kind === 'plugins' && view.pluginId
        ? `#/plugins/${encodeURIComponent(view.pluginId)}`
        : `#/${view.kind}`
    if (window.location.hash !== next) window.history.replaceState(null, '', next)
  }, [view.kind, view.pluginId])

  useEffect(() => {
    const onHash = () => setView(readViewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommandOpen((open) => !open)
      }
      if (event.key === 'Escape') setCommandOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const activeReport = useMemo(
    () => reports.find((report) => report.id === view.pluginId),
    [reports, view.pluginId],
  )

  const aggregateScore = reports.length
    ? Math.round(reports.reduce((sum, report) => sum + report.score, 0) / reports.length)
    : 0

  const activeKind: ViewKind = view.kind
  const placement = resolvePlacement(navLayout, width, { hostSidebarOpen })
  const showTopNav = placement === 'top'

  const openPlugin = (id: string) => setView({ kind: 'plugins', pluginId: id })

  const page = (() => {
    if (loading) {
      return (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Card key={index} className="h-24 animate-pulse bg-[var(--surface-subtle)]" />
          ))}
        </div>
      )
    }
    if (view.kind === 'overview') {
      return (
        <OverviewPage
          reports={reports}
          history={engineStatus?.history ?? []}
          onOpenPlugin={openPlugin}
          onNavigate={(kind) => setView({ kind })}
        />
      )
    }
    if (view.kind === 'plugins' && activeReport) {
      return (
        <PluginDetailPage
          report={activeReport}
          onBack={() => setView({ kind: 'plugins' })}
          onRunScan={runScan}
          scenarioOptions={engineStatus?.scenarios ?? []}
          engineBusy={engineBusy}
          onRunScenarios={runScenarios}
        />
      )
    }
    if (view.kind === 'plugins') {
      return (
        <PluginsPage
          reports={reports}
          onOpenPlugin={openPlugin}
          scanning={engineBusy}
          onRunScan={runScan}
          runtime={engineStatus?.runtime ?? null}
        />
      )
    }
    if (view.kind === 'matrix') {
      return (
        <MatrixPage
          reports={reports}
          scanning={engineBusy}
          onRunMatrix={runMatrix}
          onCancelScan={cancelScan}
          defaultVersions={engineStatus?.matrixVersions ?? []}
          engineStatus={engineStatus}
        />
      )
    }
    if (view.kind === 'registry') return <RegistryPage reports={reports} />
    if (view.kind === 'enterprise') return <EnterprisePage />
    return (
      <SettingsPage
        theme={theme}
        onThemeChange={setTheme}
        reduceMotion={reduceMotion}
        onReduceMotion={setReduceMotion}
      />
    )
  })()

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--surface-muted)] text-[var(--text-primary)]">
      <TitleBar
        active={activeKind}
        onNavigate={(kind) => setView({ kind })}
        onCommand={() => setCommandOpen(true)}
        onRefresh={() => window.location.reload()}
        showNav={showTopNav}
        placement={placement}
        navLayout={navLayout}
        onTogglePlacement={() => {
          const next = nextLayout(navLayout, width, { hostSidebarOpen })
          setNavLayout(next)
          writeNavLayout(next)
        }}
        embedded={embedded}
      />
      <div className="flex min-h-0 grow">
        {!showTopNav && (
          <Sidebar
            active={activeKind}
            onSelect={(kind) => setView({ kind })}
            score={aggregateScore}
          />
        )}
        <main className="mb-2 mr-2 min-w-0 grow overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
          <div ref={scrollRef} className="app-texture h-full overflow-auto p-5">
            <motion.div
              key={`${view.kind}:${view.pluginId ?? ''}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: EASE }}
              className="mx-auto w-full max-w-[1440px]"
            >
              <ErrorBoundary key={`${view.kind}:${view.pluginId ?? ''}`}>{page}</ErrorBoundary>
            </motion.div>
          </div>
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        reports={reports}
        onNavigate={(kind) => setView({ kind })}
        onOpenPlugin={openPlugin}
        onToggleTheme={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
        onRunScan={() => toast('正在启动一次全量体检…', 'success')}
      />

      <div
        className={`pointer-events-none fixed bottom-3 z-40 ${
          showTopNav ? 'left-3' : 'left-[236px]'
        } hidden items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-translucent-strong)] px-3 py-1.5 text-[10px] text-[var(--text-tertiary)] shadow-card backdrop-blur md:flex`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-fg)]" />
        报告格式 v1 · 尽力隔离 · 共 {reports.length} 份报告
      </div>
    </div>
  )
}
