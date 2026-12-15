import type { Report } from '@dshq/core'
import { motion } from 'framer-motion'
import { Check, Grid3X3, Minus, RefreshCw, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { HoverCard, TooltipRow } from '@/components/Tooltip'
import { Badge, Button, Card, SectionHeader } from '@/components/ui'
import VersionHeatmap from '@/components/VersionHeatmap'
import { explainMatrixError, formatTestedAt, matrixState, matrixStateLabel } from '@/lib/matrix'
import type { EngineStatus } from '@/lib/engine'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

/** 矩阵每个阶段的人话说明；最慢的两步（装运行时、装测试 profile）单独点名。 */
const STAGE_LABEL: Record<string, string> = {
  prepare: '准备测试 profile',
  'install-runtime': '正在下载 DSH 运行时（首次约 790MB，之后走缓存）',
  'install-profile': '正在安装测试 profile（pnpm 装 700+ 个包，几分钟）',
  boot: '正在启动 DSH',
  probe: '正在加载/卸载插件',
  done: '收尾中',
}

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`
}

export default function MatrixPage({
  reports,
  scanning = false,
  onRunMatrix,
  onCancelScan,
  defaultVersions = [],
  engineStatus = null,
}: {
  reports: Report[]
  scanning?: boolean
  onRunMatrix?: (versions: string[]) => void
  onCancelScan?: () => void
  defaultVersions?: string[]
  engineStatus?: EngineStatus | null
}) {
  const [hover, setHover] = useState<string | null>(null)
  const [versionsInput, setVersionsInput] = useState(defaultVersions.join(', '))
  useEffect(() => {
    setVersionsInput((current) => (current ? current : defaultVersions.join(', ')))
  }, [defaultVersions])
  const submit = () => {
    const versions = versionsInput
      .split(',')
      .map((version) => version.trim())
      .filter((version) => /^[0-9A-Za-z.+-]+$/.test(version))
    onRunMatrix?.(versions)
  }
  const versions = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    // npm 上已发布的版本全部列出（未测试的显示为灰色），再接上报告里出现过的版本。
    for (const version of engineStatus?.availableVersions ?? []) {
      if (!seen.has(version)) {
        seen.add(version)
        out.push(version)
      }
    }
    for (const report of reports) {
      for (const entry of report.matrix ?? []) {
        if (!seen.has(entry.dshVersion)) {
          seen.add(entry.dshVersion)
          out.push(entry.dshVersion)
        }
      }
    }
    return out
  }, [reports, engineStatus])

  const testedVersions = useMemo(() => {
    const set = new Set<string>()
    for (const report of reports) {
      for (const entry of report.matrix ?? []) set.add(entry.dshVersion)
    }
    return set
  }, [reports])
  const missingVersions = versions.filter((version) => !testedVersions.has(version))
  const smartMissing = (engineStatus?.smartVersions ?? []).filter(
    (version) => !testedVersions.has(version),
  )
  const cells = reports.flatMap((report) =>
    (report.matrix ?? []).map((entry) => ({ report, entry })),
  )
  const blocked = cells.filter(({ entry }) => matrixState(entry) === 'blocked').length
  const incompatible = cells.filter(({ entry }) => matrixState(entry) === 'incompatible').length
  const failed = cells.filter(({ entry }) => matrixState(entry) === 'fail').length
  const passed = cells.length - failed - blocked - incompatible
  const coverage = cells.length
    ? Math.round((passed / Math.max(1, cells.length - blocked - incompatible)) * 100)
    : 0

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
      >
        <h1 className="text-[20px] font-semibold tracking-[-.03em]">版本矩阵</h1>
        <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
          {reports.length} 个插件 × {versions.length} 个 DSH 版本 · 已测 {cells.length} 格 ·{' '}
          {passed} 通过 · {failed} 失败{blocked ? ` · ${blocked} 环境不满足` : ''}
          {incompatible ? ` · ${incompatible} 声明不兼容` : ''} · {coverage}% 通过
          {engineStatus?.matrixProgress && (
            <span className="text-[var(--brand-fg)]">
              {' '}
              · 正在测 {engineStatus.matrixProgress.plugin} @ DSH{' '}
              {engineStatus.matrixProgress.dshVersion}（
              {engineStatus.matrixProgress.index + 1}/{engineStatus.matrixProgress.total}）
              {STAGE_LABEL[engineStatus.matrixProgress.stage ?? ''] &&
                ` · ${STAGE_LABEL[engineStatus.matrixProgress.stage!]}`}
              {engineStatus.matrixProgress.elapsedSeconds !== undefined &&
                ` · 已 ${formatElapsed(engineStatus.matrixProgress.elapsedSeconds)}`}
            </span>
          )}
          {scanning && !engineStatus?.matrixProgress && (
            <span className="text-[var(--brand-fg)]"> · 正在真实体检…</span>
          )}
        </p>
      </motion.div>

      <Card className="flex flex-wrap items-center gap-2.5 p-3">
        <div className="flex h-8 min-w-[240px] flex-1 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5">
          <Grid3X3 className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
          <input
            value={versionsInput}
            onChange={(event) => setVersionsInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
            placeholder="DSH 版本，逗号分隔，例如 0.2.2-rc.5, 0.3.0"
            className="h-full w-full bg-transparent font-mono text-[11px] outline-none placeholder:font-sans placeholder:text-[var(--text-tertiary)]"
          />
        </div>
        <Button variant="primary" onClick={submit} disabled={scanning}>
          {scanning ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Grid3X3 className="h-3.5 w-3.5" />
          )}
          {scanning ? '矩阵运行中…' : '运行版本矩阵'}
        </Button>
        <HoverCard
          content={
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium">智能补测</span>
                <span className="rounded-full bg-[var(--brand-bg)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--brand-fg)]">
                  {smartMissing.length} 个待测
                </span>
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                {engineStatus?.smartVersionsReason ||
                  '当前版本 + 最新稳定版 + 最近的预发布版（真实安装/启动，每个版本耗时较长）'}
              </p>
              {smartMissing.length ? (
                <TooltipRow
                  label="将补测"
                  value={<span className="font-mono">{smartMissing.join(' · ')}</span>}
                />
              ) : (
                <div className="mt-2 rounded-lg bg-[var(--surface-subtle)] px-2 py-1.5 text-[10px] text-[var(--text-tertiary)]">
                  智能清单里的版本都已测过，无需补测。
                </div>
              )}
            </>
          }
        >
          <Button
            variant="outline"
            onClick={() => onRunMatrix?.(smartMissing)}
            disabled={scanning || !smartMissing.length}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            智能补测（{smartMissing.length}）
          </Button>
        </HoverCard>
        <HoverCard
          content={
            <>
              <div className="text-[11px] font-medium">全部未测</div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                把全部未测试版本填进输入框；只建议在需要全量回归时使用。
              </p>
              {missingVersions.length > 0 && (
                <TooltipRow
                  label="未测版本"
                  value={<span className="font-mono">{missingVersions.join(' · ')}</span>}
                />
              )}
            </>
          }
        >
          <Button
            variant="ghost"
            onClick={() => setVersionsInput(missingVersions.join(', '))}
            disabled={scanning || !missingVersions.length}
          >
            全部未测（{missingVersions.length}）
          </Button>
        </HoverCard>
        {scanning && (
          <HoverCard
            content={
              <>
                <div className="text-[11px] font-medium">取消排队</div>
                <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                  只清空排队，正在跑的插件会完成。
                </p>
              </>
            }
          >
            <Button
              variant="ghost"
              onClick={onCancelScan}
              disabled={!engineStatus?.queued}
            >
              取消排队
            </Button>
          </HoverCard>
        )}
        <div className="flex w-full flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
          {scanning ? (
            <span className="text-[var(--brand-fg)]">
              正在真实体检
              {engineStatus?.current ? `：${engineStatus.current}` : '…'}
              {engineStatus?.queued ? ` · 队列 ${engineStatus.queued}` : ''}
              {engineStatus?.matrixProgress?.stage &&
                STAGE_LABEL[engineStatus.matrixProgress.stage] && (
                  <span className="ml-1 text-[var(--warn-fg)]">
                    · {STAGE_LABEL[engineStatus.matrixProgress.stage]}
                  </span>
                )}
              {engineStatus?.matrixProgress?.elapsedSeconds !== undefined && (
                <span className="ml-1 tabular-nums">
                  · 已 {formatElapsed(engineStatus.matrixProgress.elapsedSeconds)}
                </span>
              )}
            </span>
          ) : engineStatus?.lastError ? (
            <span className="text-[var(--bad-fg)]">最近错误：{engineStatus.lastError}</span>
          ) : engineStatus?.lastRunAt ? (
            <span>上次完成 {timeAgo(engineStatus.lastRunAt)}</span>
          ) : (
            <span>检测到新插件时会自动体检并跑矩阵。</span>
          )}
          {engineStatus?.runtime === 'mock' && (
            <span className="text-[var(--warn-fg)]">当前为模拟模式，数据仅用于预览。</span>
          )}
          <span>· 真实模式会安装/启动对应 DSH 版本（首次较慢），逐个插件加载/卸载。</span>
          {!!engineStatus?.availableVersions.length && (
            <span>· 灰色 = npm 上已发布但还没测试的版本；补测会把它们并入矩阵后重跑。</span>
          )}
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
            <Grid3X3 className="h-3.5 w-3.5" />
            <span className="text-[10px] tracking-[.02em]">检测组合</span>
          </div>
          <div className="mt-2 text-[20px] font-semibold tracking-[-.03em]">{cells.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
            <Check className="h-3.5 w-3.5" />
            <span className="text-[10px] tracking-[.02em]">加载成功</span>
          </div>
          <div className="mt-2 text-[20px] font-semibold tracking-[-.03em] text-[var(--ok-fg)]">
            {passed}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
            <TriangleAlert className="h-3.5 w-3.5" />
            <span className="text-[10px] tracking-[.02em]">加载失败</span>
          </div>
          <div className="mt-2 text-[20px] font-semibold tracking-[-.03em] text-[var(--bad-fg)]">
            {failed}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[var(--text-tertiary)]">
            <TriangleAlert className="h-3.5 w-3.5" />
            <span className="text-[10px] tracking-[.02em]">环境不满足</span>
          </div>
          <div className="mt-2 text-[20px] font-semibold tracking-[-.03em] text-[var(--warn-fg)]">
            {blocked}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-[var(--border)] px-4 py-3">
          <SectionHeader
            title="兼容性热力图"
            subtitle="绿色 = 加载成功，红色 = 加载失败；悬停看环境"
          />
        </div>
        <div className="overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-left text-[11px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-[210px] border-b border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2.5 text-[9px] font-medium tracking-[.02em] text-[var(--text-tertiary)]">
                  插件
                </th>
                {versions.map((version) => (
                  <th
                    key={version}
                    className="min-w-[92px] border-b border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-2.5 text-center font-mono text-[10px] font-medium text-[var(--text-secondary)]"
                  >
                    {version}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id} className="group">
                  <td className="sticky left-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface)] px-4 py-2.5 group-hover:bg-[var(--surface-subtle)]">
                    <div className="flex items-center gap-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-[var(--surface-tint)] text-[9px] font-semibold text-[var(--brand-fg)]">
                        {report.plugin.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">{report.plugin.name}</div>
                        <div className="font-mono text-[9px] text-[var(--text-tertiary)]">
                          v{report.plugin.version}
                        </div>
                      </div>
                    </div>
                  </td>
                  {versions.map((version) => {
                    const entry = report.matrix?.find((item) => item.dshVersion === version)
                    const key = `${report.id}:${version}`
                    if (!entry) {
                      return (
                        <td
                          key={version}
                          className="border-b border-[var(--border-subtle)] px-2 py-2.5 text-center text-[var(--text-disabled)]"
                        >
                          <Minus className="mx-auto h-3 w-3" />
                        </td>
                      )
                    }
                    return (
                      <td
                        key={version}
                        className="border-b border-[var(--border-subtle)] px-1.5 py-2"
                        onMouseEnter={() => setHover(key)}
                        onMouseLeave={() => setHover(null)}
                      >
                        <HoverCard
                          content={
                            <>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-medium">
                                  DSH {version}
                                </span>
                                <span
                                  className={cn(
                                    'rounded-full px-1.5 py-0.5 text-[9px] font-semibold',
                                    matrixState(entry) === 'pass' &&
                                      'bg-[var(--ok-bg)] text-[var(--ok-fg)]',
                                    matrixState(entry) === 'fail' &&
                                      'bg-[var(--bad-bg)] text-[var(--bad-fg)]',
                                    matrixState(entry) === 'blocked' &&
                                      'bg-[var(--warn-bg)] text-[var(--warn-fg)]',
                                    matrixState(entry) === 'incompatible' &&
                                      'bg-[var(--neutral-bg)] text-[var(--neutral-fg)]',
                                  )}
                                >
                                  {matrixStateLabel(entry)}
                                </span>
                              </div>
                              <TooltipRow
                                label="插件"
                                value={`${report.plugin.name} v${report.plugin.version}`}
                              />
                              <TooltipRow label="环境" value={`${entry.node} · ${entry.os}`} />
                              <TooltipRow label="测试时间" value={formatTestedAt(entry.testedAt)} />
                              {!entry.loaded && (
                                <div
                                  className={cn(
                                    'mt-2 rounded-lg px-2 py-1.5 text-[10px] leading-relaxed',
                                    matrixState(entry) === 'blocked'
                                      ? 'bg-[var(--warn-bg-soft)] text-[var(--warn-fg)]'
                                      : matrixState(entry) === 'incompatible'
                                        ? 'bg-[var(--surface-subtle)] text-[var(--text-tertiary)]'
                                        : 'bg-[var(--bad-bg-soft)] text-[var(--bad-fg)]',
                                  )}
                                >
                                  {explainMatrixError(entry)}
                                </div>
                              )}
                            </>
                          }
                        >
                          <div
                            className={cn(
                              'relative flex h-9 w-full items-center justify-center rounded-lg border text-[10px] font-semibold transition-all duration-200',
                              matrixState(entry) === 'pass' &&
                                'border-[var(--ok-border)] bg-[var(--ok-bg-soft)] text-[var(--ok-fg)] hover:bg-[var(--ok-bg)]',
                              matrixState(entry) === 'fail' &&
                                'border-[var(--bad-border)] bg-[var(--bad-bg-soft)] text-[var(--bad-fg)] hover:bg-[var(--bad-bg)]',
                              matrixState(entry) === 'blocked' &&
                                'border-[var(--warn-border)] bg-[var(--warn-bg-soft)] text-[var(--warn-fg)] hover:bg-[var(--warn-bg)]',
                              matrixState(entry) === 'incompatible' &&
                                'border-[var(--border-strong)] bg-[var(--neutral-bg)] text-[var(--text-tertiary)]',
                              hover === key && 'scale-[1.03] shadow-card',
                            )}
                          >
                            {matrixState(entry) === 'pass'
                              ? '成功'
                              : matrixState(entry) === 'blocked'
                                ? '阻塞'
                                : matrixState(entry) === 'incompatible'
                                  ? '不兼容'
                                  : '失败'}
                          </div>
                        </HoverCard>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 text-[10px] text-[var(--text-tertiary)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[var(--ok-bg)]" /> 加载成功
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[var(--bad-bg)]" /> 加载失败
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[var(--warn-bg)]" /> 环境不满足
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-[var(--neutral-bg)]" /> 声明不兼容
            </span>
            <span className="inline-flex items-center gap-1">
              <Minus className="h-2.5 w-2.5" /> 未测试
            </span>
          </div>
          <span>矩阵未跑时，兼容性维度会标记为「未测试」，不会静默给分。</span>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {reports.map((report) => (
          <Card key={report.id} className="p-3.5">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <div className="truncate text-[11px] font-medium">{report.plugin.name}</div>
                <div className="font-mono text-[9px] text-[var(--text-tertiary)]">
                  v{report.plugin.version}
                </div>
              </div>
              <Badge tone={report.badge} />
            </div>
            <VersionHeatmap versions={versions} entries={report.matrix} />
          </Card>
        ))}
      </div>
    </div>
  )
}
