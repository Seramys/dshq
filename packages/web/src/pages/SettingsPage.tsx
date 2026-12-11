import {
  ArrowUp,
  Box,
  Check,
  Copy,
  Download,
  HardDrive,
  Loader2,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  Terminal,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, SectionHeader, Switch } from '@/components/ui'
import { useToast } from '@/components/Toaster'
import type { IsolationChoice } from '@/lib/engine'
import {
  checkUpdate,
  fetchUpdateInfo,
  runUpdateWithProgress,
  type UpdateInfo,
  type UpdateProgress,
} from '@/lib/update'
import {
  DEFAULT_REGISTRY_URL,
  getRegistryToken,
  getRegistryUrl,
  setRegistryConfig,
} from '@/lib/registry'
import { cn } from '@/lib/utils'

type Theme = 'light' | 'dark'

function CodeBlock({ code, description }: { code: string; description: string }) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast('命令已复制', 'success')
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      toast('剪贴板不可用', 'error')
    }
  }
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5">
        <span className="text-[10px] leading-snug text-[var(--text-tertiary)]">{description}</span>
        <button
          type="button"
          onClick={copy}
          title="复制命令"
          className="grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40"
        >
          {copied ? <Check className="h-3 w-3 text-[var(--ok-fg)]" /> : <Copy className="h-3 w-3" />}
        </button>
      </div>
      <pre className="overflow-auto px-3 py-2 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
        {code}
      </pre>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description: string
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <div className="text-[12px] font-medium">{label}</div>
        <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">{description}</div>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

export default function SettingsPage({
  theme,
  onThemeChange,
  reduceMotion,
  onReduceMotion,
  isolation,
  onIsolationChange,
  progress,
  onProgressChange,
}: {
  theme: Theme
  onThemeChange: (theme: Theme) => void
  reduceMotion: boolean
  onReduceMotion: (value: boolean) => void
  isolation: IsolationChoice
  onIsolationChange: (value: IsolationChoice) => void
  /** 更新进度由 App 持有，设置页和右上角共用同一份。 */
  progress: UpdateProgress | null
  onProgressChange: (progress: UpdateProgress | null) => void
}) {
  const toast = useToast()
  const [registryUrl, setRegistryUrl] = useState(() => getRegistryUrl())
  const [registryToken, setRegistryToken] = useState(() => getRegistryToken())
  const [registryState, setRegistryState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'updating'>('idle')
  const [updateMessage, setUpdateMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchUpdateInfo().then((info) => {
      if (!cancelled && info) setUpdate(info)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const saveRegistry = () => {
    setRegistryConfig(registryUrl, registryToken)
    setRegistryState('idle')
    toast('注册表连接已保存', 'success')
  }

  const testRegistry = async () => {
    setRegistryState('testing')
    try {
      const base = (registryUrl.trim() || DEFAULT_REGISTRY_URL).replace(/\/$/, '')
      const token = registryToken.trim()
      const response = await fetch(`${base}/health`, {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      setRegistryState(response.ok ? 'ok' : 'fail')
    } catch {
      setRegistryState('fail')
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-.03em]">设置</h1>
        <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
          外观、隔离级别和本地 CLI 的快捷入口
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader title="外观" subtitle="与 Liuhen 桌面端一致的浅色系统" />
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { key: 'light', label: '浅色', icon: Sun, bg: '#f5f6fa', surface: '#ffffff' },
                { key: 'dark', label: '深色', icon: Moon, bg: '#17181d', surface: '#202128' },
              ] as const
            ).map((option) => {
              const active = theme === option.key
              const Icon = option.icon
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onThemeChange(option.key)}
                  className={cn(
                    'relative overflow-hidden rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
                    active
                      ? 'border-[var(--text-primary)] shadow-card'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]',
                  )}
                >
                  <div
                    className="mb-2 h-14 rounded-lg border border-black/5"
                    style={{ background: option.bg }}
                  >
                    <div
                      className="m-2 h-6 rounded-md"
                      style={{ background: option.surface }}
                    />
                    <div className="mx-2 h-1.5 w-10 rounded-full bg-[#635BFF]/70" />
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-medium">
                    <Icon className="h-3.5 w-3.5" />
                    {option.label}
                    {active && <Check className="ml-auto h-3.5 w-3.5 text-[var(--ok-fg)]" />}
                  </div>
                </button>
              )
            })}
          </div>
          <div className="mt-3 border-t border-[var(--border-subtle)] pt-1">
            <Toggle
              checked={reduceMotion}
              onChange={onReduceMotion}
              label="减少动画"
              description="关闭页面切换、图表和卡片的过渡动画。"
            />
          </div>
        </Card>

        <Card className="p-5">
          <SectionHeader
            title="默认执行环境"
            subtitle="每次运行前还会再确认一次；报告会标注实际使用的后端"
          />
          <div className="space-y-2">
            {(
              [
                {
                  key: 'docker',
                  label: 'Docker 容器',
                  icon: Box,
                  tag: '默认',
                  description:
                    '隔离最彻底：独立文件系统、网络与进程空间。需要本机已启动 Docker Desktop。',
                },
                {
                  key: 'wsl',
                  label: 'WSL2',
                  icon: HardDrive,
                  tag: undefined,
                  description:
                    '在 WSL 发行版里运行，有 VM 边界和只读根。适合 Windows 没有 Docker 的环境。',
                },
                {
                  key: 'best-effort',
                  label: '尽力隔离',
                  icon: ShieldAlert,
                  tag: undefined,
                  description:
                    '直接在本机运行：临时目录、默认断网、资源限制。不是安全边界，只测可信插件。',
                },
              ] as const
            ).map((option) => {
              const active = isolation === option.key
              const Icon = option.icon
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onIsolationChange(option.key)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
                    active
                      ? 'border-[#635BFF] bg-[#635BFF]/5'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]',
                  )}
                >
                  <span
                    className={cn(
                      'grid h-8 w-8 shrink-0 place-items-center rounded-lg',
                      active
                        ? 'bg-[#635BFF]/10 text-[#635BFF]'
                        : 'bg-[var(--surface-hover)] text-[var(--text-secondary)]',
                    )}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-[12px] font-medium">{option.label}</span>
                      {option.tag ? (
                        <Badge tone="neutral" dot={false}>
                          {option.tag}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                      {option.description}
                    </span>
                  </span>
                  {active ? (
                    <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--ok-fg)]" />
                  ) : null}
                </button>
              )
            })}
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <SectionHeader
          title="注册表连接"
          subtitle="本地或远程 registry 的地址与 token（只保存在本机 localStorage）"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] text-[var(--text-secondary)]">注册表地址</span>
            <input
              value={registryUrl}
              onChange={(event) => setRegistryUrl(event.target.value)}
              placeholder={DEFAULT_REGISTRY_URL}
              className="h-9 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 font-mono text-[11px] outline-none focus:border-[#635BFF]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              访问 token（可选）
            </span>
            <input
              type="password"
              value={registryToken}
              onChange={(event) => setRegistryToken(event.target.value)}
              placeholder="publish / admin token"
              className="h-9 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 font-mono text-[11px] outline-none focus:border-[#635BFF]"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={saveRegistry}>
            保存连接
          </Button>
          <Button variant="outline" size="sm" onClick={() => void testRegistry()}>
            {registryState === 'testing' ? '测试中…' : '测试连接'}
          </Button>
          {registryState === 'ok' && <span className="text-[10px] text-[var(--ok-fg)]">已连接</span>}
          {registryState === 'fail' && <span className="text-[10px] text-[var(--bad-fg)]">连接失败</span>}
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
          远程 registry 启动时设置 <code className="font-mono">DSHQ_REGISTRY_HOST</code> 和{' '}
          <code className="font-mono">DSHQ_REGISTRY_TOKENS</code>（read / publish / admin），
          需要读权限时再加 <code className="font-mono">DSHQ_REGISTRY_REQUIRE_READ=1</code>。
        </p>
      </Card>

      <Card className="p-5">
        <SectionHeader
          title="CLI 快捷入口"
          subtitle="dshq 的所有能力都能从命令行复现"
          action={
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[9px] text-[var(--text-tertiary)]">
              <Terminal className="h-3 w-3" />
              v0.1.0
            </span>
          }
        />
        <div className="grid gap-2 md:grid-cols-2">
          <CodeBlock
            code="dshq doctor --plugin ./my-plugin --json --out report.json"
            description="体检单个插件，输出完整 JSON 报告"
          />
          <CodeBlock
            code="dshq test --scenario 'scenarios/*.yaml' --plugin ."
            description="按场景断言跑插件测试"
          />
          <CodeBlock
            code="dshq matrix --plugin . --dsh 0.2.3,0.3.0"
            description="在指定的 DSH 版本上跑兼容矩阵"
          />
          <CodeBlock
            code="dshq inspect --report report.json"
            description="启动本地质量控制台（127.0.0.1:4322）"
          />
          <CodeBlock
            code="dshq report --report report.json --out report.html"
            description="把报告渲染成独立的 HTML 页面"
          />
          <CodeBlock
            code="dshq badge --report report.json --out badge.svg"
            description="生成可放进 README 的评分徽章"
          />
          <CodeBlock
            code="dshq registry publish --report report.json --url http://127.0.0.1:4323"
            description="把报告发布到本地注册表"
          />
          <CodeBlock code="npm run build && npm test" description="构建全部包并运行测试" />
        </div>
      </Card>

      <Card className="p-5">
        <SectionHeader title="关于" subtitle="DSHQ — DSH 插件质量平台" />
        <div className="grid gap-2 text-[11px] sm:grid-cols-3">
          {[
            ['当前版本', update?.current ?? '—'],
            ['报告格式', 'v1（已冻结）'],
            ['输出', 'JSON · HTML · SVG 徽章'],
          ].map(([label, value]) => (
            <div
              key={label}
              className="relative overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2"
            >
              <div className="text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                {label}
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-medium">
                <span>{value}</span>
                {label === '当前版本' && progress?.running && (
                  <span
                    className="text-[10px] font-semibold tabular-nums text-[var(--brand-fg)]"
                    aria-live="polite"
                  >
                    {Math.round(progress.percent)}%
                  </span>
                )}
              </div>
              {/* 进度条贴着卡片底边，和百分比一起更新。 */}
              {label === '当前版本' && progress?.running && (
                <span
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--brand-fg)] transition-[width] duration-500"
                  style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
                  aria-hidden="true"
                />
              )}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={updateState !== 'idle'}
            onClick={async () => {
              setUpdateState('checking')
              setUpdateMessage(null)
              const result = await checkUpdate(true)
              setUpdate(result.info)
              setUpdateState('idle')
              if (!result.info) {
                setUpdateMessage(
                  result.failure?.kind === 'stale-console'
                    ? result.failure.message
                    : `检查失败：${result.failure?.message ?? '控制台不可用'}`,
                )
              } else if (result.info.reason) {
                setUpdateMessage(`检查失败：${result.info.reason}`)
              } else if (result.info.hasUpdate) {
                setUpdateMessage(`发现新版本 ${result.info.latest}（当前 ${result.info.current}）。`)
              } else {
                setUpdateMessage(`已是最新版本 ${result.info.current}。`)
              }
            }}
          >
            {updateState === 'checking' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            检查更新
          </Button>
          {update?.hasUpdate && (
            <Button
              variant="primary"
              size="sm"
              disabled={updateState !== 'idle'}
              onClick={async () => {
                setUpdateState('updating')
                setUpdateMessage('正在更新…')
                const result = await runUpdateWithProgress(onProgressChange)
                onProgressChange(null)
                setUpdateState('idle')
                setUpdateMessage(result.message)
                toast(result.message, result.ok ? 'success' : 'error')
                if (result.ok) setUpdate({ ...update, hasUpdate: false, current: update.latest })
                // 控制台会自己退出并由插件重新拉起，页面等新进程起来后自动刷新。
                if (result.restart) setTimeout(() => window.location.reload(), 6000)
              }}
            >
              {updateState === 'updating' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              {updateState === 'updating' && progress
                ? `更新中 ${Math.round(progress.percent)}%`
                : `下载并更新到 ${update.latest}`}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open('https://github.com/deepseek-ai/deepseek-harness', '_blank')}
          >
            DSH 官方仓库
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.open('https://arxiv.org/abs/2608.25512', '_blank')}
          >
            Cordis 论文
          </Button>
        </div>
        {updateMessage && (
          <div
            className={cn(
              'mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px]',
              update?.hasUpdate
                ? 'border-[var(--brand-border)] bg-[var(--brand-bg)] text-[var(--brand-fg)]'
                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
            )}
          >
            {update?.hasUpdate ? (
              <ArrowUp className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span>{updateMessage}</span>
          </div>
        )}
      </Card>
    </div>
  )
}
