import {
  Boxes,
  Command,
  ExternalLink,
  Globe2,
  Grid3X3,
  LayoutDashboard,
  MessageSquare,
  PackageCheck,
  PanelLeft,
  PanelTop,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  ArrowUp,
} from 'lucide-react'
import type { ViewKind } from '@/lib/navigation'
import { cn } from '@/lib/utils'

export const NAV_ITEMS: Array<{ key: ViewKind; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'overview', label: '概览', icon: LayoutDashboard },
  { key: 'plugins', label: '插件', icon: Boxes },
  { key: 'matrix', label: '版本矩阵', icon: Grid3X3 },
  { key: 'compose', label: '组合', icon: PackageCheck },
  { key: 'registry', label: '注册表', icon: Globe2 },
  { key: 'enterprise', label: '企业策略', icon: ShieldCheck },
  { key: 'settings', label: '设置', icon: Settings2 },
  { key: 'feedback', label: '反馈', icon: MessageSquare },
]

export default function TitleBar({
  active,
  onNavigate,
  onCommand,
  onRefresh,
  showNav,
  placement,
  navLayout,
  onTogglePlacement,
  embedded = false,
  update,
  updateProgress,
  onUpdate,
}: {
  active: ViewKind
  onNavigate: (kind: ViewKind) => void
  onCommand: () => void
  onRefresh: () => void
  /** 顶部导航模式下，导航项直接放在这一栏里。 */
  showNav: boolean
  placement: 'top' | 'side'
  /** auto = 跟随宿主/窗口；top / side = 用户手动固定。 */
  navLayout: 'auto' | 'top' | 'side'
  onTogglePlacement: () => void
  embedded?: boolean
  /** 有新版本时才传：右上角出现「↑ 更新」。 */
  update?: { latest: string } | null
  /** 更新进行中：按钮变成进度显示，避免用户以为卡住了。 */
  updateProgress?: { running: boolean; percent: number; message: string } | null
  onUpdate?: () => void
}) {
  return (
    <div className="flex h-11 w-full shrink-0 select-none items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3">
      <div className="flex shrink-0 items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center">
          <img
            src="/brand/qmark-96.png"
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-6 w-6 select-none"
          />
        </span>
        <span className="text-[13px] font-semibold tracking-tight">dshq</span>
        {!showNav && (
          <span className="hidden text-[11px] text-[var(--text-tertiary)] md:inline">插件质量</span>
        )}
      </div>

      <span className="h-4 w-px shrink-0 bg-[var(--border-strong)]" />

      {showNav ? (
        <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const isActive = key === active
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] transition-colors',
                  isActive
                    ? 'bg-[var(--surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(16,24,40,.06)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]',
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                {label}
              </button>
            )
          })}
        </nav>
      ) : (
        <div className="min-w-0 grow" />
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {/* 更新进行中（含最后的重启阶段）只显示进度，不再显示「更新」按钮。
            条件不能依赖 update：更新成功后会立刻把 update 清空。 */}
        {updateProgress?.running && (
          <div
            className="relative flex items-center gap-1 overflow-hidden rounded-full border border-[var(--brand-border)] bg-[var(--brand-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--brand-fg)]"
            title={updateProgress.message}
            aria-live="polite"
          >
            {/* 进度条铺在按钮底下，百分比和文案照常可读。 */}
            <span
              className="absolute inset-y-0 left-0 bg-[var(--brand-fg)] opacity-15 transition-[width] duration-500"
              style={{ width: `${Math.max(4, Math.min(100, updateProgress.percent))}%` }}
              aria-hidden="true"
            />
            <RefreshCw className="relative h-3 w-3 animate-spin" />
            {updateProgress.percent >= 100 ? (
              <span className="relative">正在重启插件…</span>
            ) : (
              <span className="relative tabular-nums">{Math.round(updateProgress.percent)}%</span>
            )}
          </div>
        )}
        {update && !updateProgress?.running && (
          <button
            type="button"
            onClick={onUpdate}
            className="flex items-center gap-1 rounded-full border border-[var(--brand-border)] bg-[var(--brand-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--brand-fg)] transition-colors hover:border-[var(--brand-fg)]"
            title={`有新版本 ${update.latest}，点击更新`}
          >
            <ArrowUp className="h-3 w-3" />
            <span>更新</span>
          </button>
        )}
        <button
          type="button"
          onClick={onCommand}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
          title="搜索页面、插件或操作"
        >
          <Search className="h-3 w-3" />
          <span className="hidden lg:inline">搜索</span>
          <kbd className="hidden rounded-[4px] border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1 text-[9px] lg:inline">
            <Command className="inline h-2 w-2 align-[-1px]" />K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onRefresh}
          className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)]"
          title="重新扫描当前 profile"
        >
          <RefreshCw className="h-3 w-3" />
          <span className="hidden lg:inline">刷新</span>
        </button>
        {embedded && (
          <a
            href={window.location.origin}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] no-underline transition-colors hover:border-[var(--border-strong)]"
            title="在新窗口打开"
          >
            <ExternalLink className="h-3 w-3" />
            <span className="hidden lg:inline">新窗口</span>
          </a>
        )}
        <button
          type="button"
          onClick={onTogglePlacement}
          className={cn(
            'flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors',
            navLayout === 'auto'
              ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              : 'border-[var(--brand-border)] bg-[var(--brand-bg)] text-[var(--brand-fg)] hover:border-[var(--brand-fg)]',
          )}
          title={
            navLayout === 'auto'
              ? `当前：自动跟随（${placement === 'top' ? '顶部' : '侧边'}）。点击固定为${placement === 'top' ? '侧边' : '顶部'}导航`
              : '当前：已手动固定。点击恢复自动跟随'
          }
        >
          {placement === 'top' ? (
            <PanelLeft className="h-3 w-3" />
          ) : (
            <PanelTop className="h-3 w-3" />
          )}
          <span className="hidden lg:inline">
            {navLayout === 'auto' ? '自动' : placement === 'top' ? '顶部' : '侧边'}
          </span>
        </button>
      </div>
    </div>
  )
}
