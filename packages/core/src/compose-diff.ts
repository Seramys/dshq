import type { CompositionReport } from './types.js'

export type DiffChangeKind = 'added' | 'removed' | 'changed'

export interface ComposeDiffEntry {
  kind: DiffChangeKind
  /** 两份报告里都能定位的字段：verdict 行用版本号，插件行用包名，冲突行用 kind:target。 */
  key: string
  detail: string
}

export interface ComposeDiff {
  /** 从 pass 变非 pass 的版本（矩阵模式）或整体 verdict 变化（单版本）。 */
  verdictRegressions: ComposeDiffEntry[]
  /** 新出现的冲突。 */
  addedConflicts: ComposeDiffEntry[]
  /** 消失的冲突（修复）。 */
  removedConflicts: ComposeDiffEntry[]
  /** 从 applied 变 failed/blocked 的插件。 */
  pluginRegressions: ComposeDiffEntry[]
  /** 从 failed/blocked 恢复 applied 的插件（修复）。 */
  pluginRecoveries: ComposeDiffEntry[]
  /** 任何变化都没有：两份报告等价。 */
  unchanged: boolean
}

function keyOfConflict(kind: string, target: string): string {
  return `${kind}:${target}`
}

function stateOfPlugin(plugin: {
  applied: boolean
  blocked?: boolean
}): 'ok' | 'blocked' | 'failed' {
  if (plugin.blocked) return 'blocked'
  return plugin.applied ? 'ok' : 'failed'
}

function conflictMap(report: CompositionReport): Map<string, string> {
  const map = new Map<string, string>()
  for (const conflict of report.conflicts ?? []) {
    map.set(keyOfConflict(conflict.kind, conflict.target), conflict.plugins.join(', '))
  }
  return map
}

function pluginMap(report: CompositionReport): Map<string, 'ok' | 'blocked' | 'failed'> {
  const map = new Map<string, 'ok' | 'blocked' | 'failed'>()
  for (const plugin of report.plugins ?? []) {
    map.set(plugin.name, stateOfPlugin(plugin))
  }
  return map
}

/** 矩阵模式的版本结论。 */
function versionMap(report: CompositionReport): Map<string, string> {
  const map = new Map<string, string>()
  for (const version of report.versions ?? []) {
    map.set(version.dshVersion, version.incompatible ? 'incompatible' : version.verdict)
  }
  return map
}

/**
 * 对比两份组合报告，找出「从好变坏」和「从坏变好」。
 *
 * - `verdictRegressions`：矩阵模式下逐版本对比；单版本退化为整体 verdict。
 * - 冲突按 `kind:target` 对齐；插件按包名对齐。
 * - blocked 是中间态：从 applied 变 blocked 记为回归，从 blocked 变 applied 记为修复，
 *   blocked→blocked 不算变化。
 */
export function diffComposeReports(
  before: CompositionReport,
  after: CompositionReport,
): ComposeDiff {
  const diff: ComposeDiff = {
    verdictRegressions: [],
    addedConflicts: [],
    removedConflicts: [],
    pluginRegressions: [],
    pluginRecoveries: [],
    unchanged: true,
  }

  // 1. 版本结论（矩阵）或整体结论（单版本）。
  const beforeVersions = versionMap(before)
  const afterVersions = versionMap(after)
  if (beforeVersions.size || afterVersions.size) {
    const keys = new Set([...beforeVersions.keys(), ...afterVersions.keys()])
    for (const key of keys) {
      const beforeValue = beforeVersions.get(key)
      const afterValue = afterVersions.get(key)
      if (!beforeValue) {
        diff.verdictRegressions.push({
          kind: 'added',
          key,
          detail: `新测试的版本：${afterValue ?? '未知'}`,
        })
      } else if (!afterValue) {
        diff.verdictRegressions.push({
          kind: 'removed',
          key,
          detail: `本次没有测试该版本（之前 ${beforeValue}）`,
        })
      } else if (beforeValue !== afterValue) {
        const isRegression =
          (beforeValue === 'pass') &&
          afterValue !== 'pass'
        if (isRegression) {
          diff.verdictRegressions.push({
            kind: 'changed',
            key,
            detail: `${key}：${beforeValue} → ${afterValue}`,
          })
        }
      }
    }
  } else if (before.verdict !== after.verdict) {
    const isRegression =
      (before.verdict === 'pass') &&
      after.verdict !== 'pass'
    if (isRegression) {
      diff.verdictRegressions.push({
        kind: 'changed',
        key: before.mode,
        detail: `整体结论：${before.verdict} → ${after.verdict}`,
      })
    }
  }

  // 2. 冲突。
  const beforeConflicts = conflictMap(before)
  const afterConflicts = conflictMap(after)
  for (const [key, owners] of afterConflicts) {
    if (!beforeConflicts.has(key)) {
      diff.addedConflicts.push({
        kind: 'added',
        key,
        detail: `${key} ← ${owners}`,
      })
    }
  }
  for (const [key, owners] of beforeConflicts) {
    if (!afterConflicts.has(key)) {
      diff.removedConflicts.push({
        kind: 'removed',
        key,
        detail: `${key} ← ${owners}（已修复）`,
      })
    }
  }

  // 3. 插件状态。
  const beforePlugins = pluginMap(before)
  const afterPlugins = pluginMap(after)
  for (const [name, afterState] of afterPlugins) {
    const beforeState = beforePlugins.get(name)
    if (!beforeState) continue
    if (beforeState === 'ok' && afterState !== 'ok') {
      diff.pluginRegressions.push({
        kind: 'changed',
        key: name,
        detail: `${name}：${beforeState} → ${afterState}`,
      })
    }
    if (beforeState !== 'ok' && afterState === 'ok') {
      diff.pluginRecoveries.push({
        kind: 'changed',
        key: name,
        detail: `${name}：${beforeState} → ${afterState}（已修复）`,
      })
    }
  }

  diff.unchanged =
    !diff.verdictRegressions.length &&
    !diff.addedConflicts.length &&
    !diff.removedConflicts.length &&
    !diff.pluginRegressions.length &&
    !diff.pluginRecoveries.length

  return diff
}

/** 渲染成人类可读的 Markdown（PR 评论直接可用）。 */
export function renderComposeDiff(diff: ComposeDiff): string {
  if (diff.unchanged) return '两次组合报告没有变化。'
  const out: string[] = []
  if (diff.verdictRegressions.length) {
    out.push('### 结论变化')
    for (const entry of diff.verdictRegressions) out.push(`- ${entry.detail}`)
  }
  if (diff.addedConflicts.length) {
    out.push('### 新增冲突')
    for (const entry of diff.addedConflicts) out.push(`- ${entry.detail}`)
  }
  if (diff.removedConflicts.length) {
    out.push('### 已修复的冲突')
    for (const entry of diff.removedConflicts) out.push(`- ${entry.detail}`)
  }
  if (diff.pluginRegressions.length) {
    out.push('### 插件回归')
    for (const entry of diff.pluginRegressions) out.push(`- ${entry.detail}`)
  }
  if (diff.pluginRecoveries.length) {
    out.push('### 插件恢复')
    for (const entry of diff.pluginRecoveries) out.push(`- ${entry.detail}`)
  }
  return out.join('\n\n')
}

/** 组合徽章 SVG：只有全 pass 且没有 fake 服务时才是绿色。 */
export function renderComposeBadge(
  report: CompositionReport,
  options: { hasFakeServices?: boolean } = {},
): string {
  const pass = report.verdict === 'pass'
  const color = pass ? '#12B76A' : report.verdict === 'degraded' ? '#F79009' : '#E65A7E'
  // 有 fake 服务时只能算 partial，不能叫 clean。
  const label =
    pass && !options.hasFakeServices ? 'compose-clean' : `compose ${report.verdict}`
  const width = 24 + label.length * 7.2 + 16
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="28" role="img" aria-label="dshq: ${label}">
  <rect width="${Math.ceil(width)}" height="28" rx="6" fill="#17181c"/>
  <rect x="0" y="0" width="56" height="28" rx="6" fill="${color}"/>
  <text x="28" y="18" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" fill="#fff">dshq</text>
  <text x="64" y="18" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" fill="#fff">${label}</text>
</svg>`
}
