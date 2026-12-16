import { motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Report } from '@dshq/core'
import CommandPalette from '@/components/CommandPalette'
import ErrorBoundary from '@/components/ErrorBoundary'
import Sidebar from '@/components/Sidebar'
import TitleBar, { NAV_ITEMS } from '@/components/TitleBar'
import { useToast } from '@/components/Toaster'
import RunIsolationDialog from '@/components/RunIsolationDialog'
import { Card } from '@/components/ui'
import { loadReports } from '@/lib/data'
import {
  checkUpdate,
  INSTALLED_VERSION_KEY,
  isNewer,
  runUpdateWithProgress,
  UPDATE_POLL_MS,
  type UpdateInfo,
  type UpdateProgress,
} from '@/lib/update'
import {
  engineEndpointAvailable,
  fetchEngineStatus,
  isEngineBusy,
  runEngine,
  type EngineStatus,
  type IsolationChoice,
  type RunRequest,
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
import ComposePage from '@/pages/ComposePage'
import FeedbackPage from '@/pages/FeedbackPage'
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

/** 默认执行环境：首次打开是 Docker；设置里改过就按用户的来。 */
function readIsolation(): IsolationChoice {
  try {
    const stored = localStorage.getItem('dshq.isolation')
    if (stored === 'docker' || stored === 'wsl' || stored === 'best-effort') return stored
  } catch {
    // localStorage 被禁用时用默认值。
  }
  return 'docker'
}

function writeIsolation(value: IsolationChoice): void {
  try {
    localStorage.setItem('dshq.isolation', value)
  } catch {
    // 存不了也不影响本次运行。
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
    if (
      ['overview', 'matrix', 'compose', 'registry', 'enterprise', 'settings', 'feedback'].includes(
        kind,
      )
    ) {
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
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [theme, setTheme] = useState<Theme>(() => readTheme())
  const [reduceMotion, setReduceMotion] = useState(() => readMotion())
  const [embedded] = useState(() => readEmbedded())
  const [navLayout, setNavLayout] = useState<NavLayout>(() => readNavLayout())
  const [width, setWidth] = useState(() => window.innerWidth)
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null)
  const hostSidebarOpen = useHostSidebarOpen(embedded)
  const scrollRef = useRef<HTMLDivElement>(null)
  // 反馈页的「当前页」写的是用户从哪来，而不是 feedback 自己。
  const lastPageKind = useRef<ViewKind>('overview')
  useEffect(() => {
    if (view.kind !== 'feedback') lastPageKind.current = view.kind
  }, [view.kind])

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

  // 运行前先确认执行环境：插件代码会真实执行，不能静默挑后端。
  const [isolation, setIsolation] = useState<IsolationChoice>(() => readIsolation())
  const [pendingRun, setPendingRun] = useState<{ request: RunRequest; title: string } | null>(null)

  const requestRun = (request: RunRequest, title: string) => {
    setPendingRun({ request, title })
  }

  const isolationLabel = (choice: IsolationChoice) =>
    choice === 'docker' ? 'Docker 容器' : choice === 'wsl' ? 'WSL2' : '尽力隔离'

  const executeRun = async (request: RunRequest, choice: IsolationChoice) => {
    const status = await runEngine({ ...request, isolation: choice })
    if (!status) {
      toast('体检服务不可用：请在 DSH 外启动 dshq inspect，或等待控制台就绪。', 'error')
      return
    }
    setEngineStatus(status)
    if (request.mode === 'all') {
      toast(`已开始真实 DSH 体检（${isolationLabel(choice)}），完成后会自动刷新。`, 'success')
    } else if (request.mode === 'matrix') {
      const versions = request.versions ?? []
      toast(
        versions.length
          ? `已开始真实版本矩阵（${isolationLabel(choice)}）：${versions.join(', ')}`
          : `已开始真实版本矩阵（${isolationLabel(choice)}）。`,
        'success',
      )
    } else if (request.mode === 'scenario') {
      toast(`已开始真实场景测试（${isolationLabel(choice)}）：${request.scenarios.length} 个场景`, 'success')
    }
  }

  const runScan = () => {
    requestRun({ mode: 'all' }, '开始体检')
  }

  const runMatrix = (versions: string[]) => {
    requestRun({ mode: 'matrix', versions }, versions.length ? `版本矩阵：${versions.join(', ')}` : '版本矩阵')
  }

  const runScenarios = (plugin: string, scenarios: string[]) => {
    requestRun({ mode: 'scenario', plugin, scenarios }, `场景测试：${scenarios.length} 个场景`)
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

  // 定时检查新版本；只有真的有新版本时右上角才出现「更新」。
  useEffect(() => {
    let cancelled = false
    let retry: number | undefined
    const check = async () => {
      if (document.visibilityState === 'hidden') return
      const { info } = await checkUpdate()
      if (cancelled) return
      // 刚更新完、进程还没重启时，旧进程报的 current 仍是老版本，
      // 轮询会把「有更新」又设回来。装过的版本记在 sessionStorage 里，
      // 只要 latest 不超过它就不再显示按钮。
      const installed = sessionStorage.getItem(INSTALLED_VERSION_KEY)
      const stillOld = info?.hasUpdate && (!installed || isNewer(info.latest, installed))
      setUpdateInfo(stillOld ? info : null)
      // 控制台冷启动时 npm view 要两秒多，先回 pending；几秒后自动补一刀。
      if (info?.pending) retry = window.setTimeout(() => void check(), 3000)
    }
    void check()
    const timer = window.setInterval(() => void check(), UPDATE_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearTimeout(retry)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null)

  const runUpdate = async () => {
    if (updateProgress?.running) return
    setUpdateProgress({ running: true, stage: 'prepare', percent: 2, message: '准备更新…' })
    const result = await runUpdateWithProgress(setUpdateProgress)
    if (result.ok) {
      // 更新成功就立刻撤掉按钮，不等下一次轮询：用户已经装好了，
      // 还挂着「更新」按钮会让人以为没生效。
      setUpdateInfo(null)
      // 记下装到的版本：进程重启前旧进程报的 current 还是老版本，
      // 轮询会把「有更新」又设回来，这个记录用来压掉它。
      if (updateInfo?.latest) sessionStorage.setItem(INSTALLED_VERSION_KEY, updateInfo.latest)
      setUpdateProgress((current) =>
        current
          ? { ...current, running: true, stage: 'restart', percent: 100, message: '下载完成，正在重启插件…' }
          : current,
      )
    }
    toast(result.message, result.ok ? 'success' : 'error')
    if (result.restart) {
      // 控制台正在重启；等插件把它拉起来后自动刷新。
      // 这段时间进度条保持在 100% 的「正在重启插件…」，不会退回「更新」按钮。
      setTimeout(() => window.location.reload(), 6000)
      return
    }
    setUpdateProgress(null)
  }

  useEffect(() => {
    const onHash = () => setView(readViewFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // 嵌在 DSH 面板里时，把当前页签回报给面板，让它重开时回到同一页。
  useEffect(() => {
    if (!embedded) return
    try {
      window.parent?.postMessage(
        { type: 'dshq:navigate', hash: window.location.hash },
        '*',
      )
    } catch {
      // 非嵌入环境
    }
  }, [embedded, view.kind, view.pluginId])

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
          embedded={embedded}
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
    if (view.kind === 'compose') {
      return (
        <ComposePage engineStatus={engineStatus} reports={reports} />
      )
    }
    if (view.kind === 'registry') return <RegistryPage reports={reports} />
    if (view.kind === 'enterprise') return <EnterprisePage />
    if (view.kind === 'feedback') {
      const fromLabel =
        NAV_ITEMS.find((item) => item.key === lastPageKind.current)?.label ?? '概览'
      return <FeedbackPage reports={reports} engineStatus={engineStatus} fromPage={fromLabel} />
    }
    return (
      <SettingsPage
        theme={theme}
        onThemeChange={setTheme}
        reduceMotion={reduceMotion}
        onReduceMotion={setReduceMotion}
        isolation={isolation}
        onIsolationChange={(value) => {
          setIsolation(value)
          writeIsolation(value)
        }}
        progress={updateProgress}
        onProgressChange={setUpdateProgress}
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
        update={updateInfo ? { latest: updateInfo.latest } : null}
        updateProgress={updateProgress}
        onUpdate={() => void runUpdate()}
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

      <RunIsolationDialog
        open={pendingRun !== null}
        title={pendingRun?.title ?? ''}
        initial={isolation}
        onClose={() => setPendingRun(null)}
        onConfirm={(choice) => {
          const pending = pendingRun
          if (!pending) return
          // 弹窗里的选择只作用于这一次；默认值只由设置页决定。
          setPendingRun(null)
          void executeRun(pending.request, choice)
        }}
      />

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
