import { dimensionForRule, type Dimension } from './rules.js'
import type { Coverage, Finding, MatrixEntry } from './types.js'
import { clamp } from './utils.js'

export interface ScoreResult {
  score: number
  badge: 'clean' | 'warning' | 'broken'
  dimensions: Record<Dimension, number>
  coverage: Coverage
}

const WEIGHTS: Record<Dimension, number> = {
  correctness: 0.5,
  compatibility: 0.2,
  performance: 0.15,
  security: 0.15,
}

export function scoreFindings(
  findings: Finding[],
  matrix?: MatrixEntry[],
  options: { allowUntested?: boolean } = {},
): ScoreResult {
  const deductions: Record<Dimension, number> = {
    correctness: 0,
    compatibility: 0,
    performance: 0,
    security: 0,
  }

  const seen = new Set<string>()
  for (const item of findings) {
    if (item.severity === 'info') continue
    const key = `${item.ruleId}:${item.target ?? ''}:${item.evidenceStrength}`
    if (seen.has(key)) continue
    seen.add(key)
    const dimension = dimensionForRule(item.ruleId)

    if (item.evidenceStrength === 'observed') {
      deductions[dimension] += item.severity === 'error' ? 10 : 3
    } else if (item.severity === 'warn') {
      // Inferred findings never produce an error, but a warning still lowers
      // the score a little so "100 / clean" never sits next to real warnings.
      deductions[dimension] += 1
    }
  }

  const testedMatrix = matrix?.length ?? 0
  const blockedMatrix = matrix?.filter((entry) => entry.blocked).length ?? 0
  // 声明不兼容（engines 范围外）根本没跑，和 blocked 一样不该进兼容性分母，
  // 否则“插件没打算支持的版本”会被算成加载失败。
  const incompatibleMatrix = matrix?.filter((entry) => entry.incompatible).length ?? 0
  const scoredMatrix = Math.max(0, testedMatrix - blockedMatrix - incompatibleMatrix)
  const dimensions: Record<Dimension, number> = {
    correctness: clamp(100 - deductions.correctness, 0, 100),
    compatibility: scoredMatrix
      ? clamp((100 * matrix!.filter((entry) => entry.loaded).length) / scoredMatrix, 0, 100)
      : 0,
    performance: clamp(100 - deductions.performance, 0, 100),
    security: clamp(100 - deductions.security, 0, 100),
  }

  const coverage: Coverage = {
    correctness: 'tested',
    compatibility: scoredMatrix ? 'tested' : 'untested',
    performance: 'tested',
    security: 'tested',
  }

  let weighted = 0
  let totalWeight = 0
  for (const dimension of Object.keys(WEIGHTS) as Dimension[]) {
    if (coverage[dimension] === 'untested') continue
    weighted += dimensions[dimension] * WEIGHTS[dimension]
    totalWeight += WEIGHTS[dimension]
  }
  const observedErrors = findings.filter(
    (item) => item.evidenceStrength === 'observed' && item.severity === 'error',
  ).length
  let score = totalWeight ? Math.round(weighted / totalWeight) : 0

  // An observed error must never produce a "warning-looking" score.
  // Cap the score so the number and the badge agree; each additional error lowers the cap.
  if (observedErrors > 0) {
    score = Math.min(score, Math.max(30, 69 - (observedErrors - 1) * 10))
  }

  const hasError = observedErrors > 0
  const allTested = coverage.compatibility === 'tested'
  const cleanAllowed = allTested || options.allowUntested === true

  let badge: ScoreResult['badge'] = 'warning'
  if (hasError || score < 70) badge = 'broken'
  else if (score >= 90 && cleanAllowed) badge = 'clean'

  return { score, badge, dimensions, coverage }
}

export function scoreLabel(score: number): string {
  if (score >= 90) return 'A'
  if (score >= 80) return 'B'
  if (score >= 70) return 'C'
  if (score >= 60) return 'D'
  return 'F'
}
