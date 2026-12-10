import type { MatrixEntry } from '@dshq/core'
import { HoverCard, TooltipRow } from '@/components/Tooltip'
import { explainMatrixError, formatTestedAt, matrixState, matrixStateLabel } from '@/lib/matrix'
import { cn } from '@/lib/utils'

/**
 * 单个插件的版本热力格子图：每个 DSH 版本一格，绿=成功、红=失败、灰=未测试。
 * 版本列来自所有报告并集，所以同一行里的格子在不同插件间可以直接对比。
 * 悬停用带样式的卡片解释状态和原因，而不是浏览器原生 title。
 */
export default function VersionHeatmap({
  versions,
  entries = [],
  className,
}: {
  versions: string[]
  entries?: MatrixEntry[]
  className?: string
}) {
  const byVersion = new Map(entries.map((entry) => [entry.dshVersion, entry]))
  const passed = entries.filter((entry) => entry.loaded).length

  const tooltip = (version: string, entry: MatrixEntry | undefined) => {
    const state = matrixState(entry)
    return (
      <>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-medium">DSH {version}</span>
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[9px] font-semibold',
              state === 'pass' && 'bg-[var(--ok-bg)] text-[var(--ok-fg)]',
              state === 'fail' && 'bg-[var(--bad-bg)] text-[var(--bad-fg)]',
              state === 'blocked' && 'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
              state === 'incompatible' && 'bg-[var(--neutral-bg)] text-[var(--neutral-fg)]',
              state === 'untested' && 'bg-[var(--neutral-bg)] text-[var(--neutral-fg)]',
            )}
          >
            {matrixStateLabel(entry)}
          </span>
        </div>
        {entry ? (
          <>
            <TooltipRow label="环境" value={`${entry.node} · ${entry.os}`} />
            <TooltipRow label="测试时间" value={formatTestedAt(entry.testedAt)} />
            {!entry.loaded && (
              <div
                className={cn(
                  'mt-2 rounded-lg px-2 py-1.5 text-[10px] leading-relaxed',
                  state === 'blocked'
                    ? 'bg-[var(--warn-bg-soft)] text-[var(--warn-fg)]'
                    : state === 'incompatible'
                      ? 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]'
                      : 'bg-[var(--bad-bg-soft)] text-[var(--bad-fg)]',
                )}
              >
                {explainMatrixError(entry)}
              </div>
            )}
          </>
        ) : (
          <div className="mt-2 rounded-lg bg-[var(--surface-subtle)] px-2 py-1.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            还没有测试这个版本。到「版本矩阵」页点「智能补测」，或手动输入版本号运行。
          </div>
        )}
      </>
    )
  }

  return (
    <div className={cn('mt-3', className)}>
      {versions.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,22px)] gap-1">
          {versions.map((version) => {
            const entry = byVersion.get(version)
            const state = matrixState(entry)
            return (
              <HoverCard key={version} content={tooltip(version, entry)} label={`DSH ${version} ${state}`}>
                <button
                  type="button"
                  aria-label={`DSH ${version} ${matrixStateLabel(entry)}`}
                  className={cn(
                    'aspect-square w-[22px] rounded-[4px] border transition-transform duration-150',
                    'hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-fg)]/40',
                    state === 'pass' && 'border-[var(--ok-border)] bg-[var(--ok-bg)]',
                    state === 'fail' && 'border-[var(--bad-border)] bg-[var(--bad-bg)]',
                    state === 'blocked' && 'border-[var(--warn-border)] bg-[var(--warn-bg)]',
                    state === 'incompatible' &&
                      'border-[var(--border-strong)] bg-[var(--neutral-bg)]',
                    state === 'untested' &&
                      'border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]',
                  )}
                />
              </HoverCard>
            )
          })}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2 py-2 text-[9px] text-[var(--text-tertiary)]">
          矩阵未运行
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px] text-[var(--text-tertiary)]">
        <span>
          {entries.length
            ? `已测 ${entries.length}/${versions.length || entries.length} 个版本 · ${passed} 个加载成功`
            : '还没有测试任何版本'}
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--ok-bg)]" />
            成功
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--bad-bg)]" />
            失败
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--warn-bg)]" />
            环境不满足
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--neutral-bg)]" />
            声明不兼容
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]" />
            未测试
          </span>
        </span>
      </div>
    </div>
  )
}
