import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CapabilityKindName, CompositionReport } from './types.js'

export interface ComposePolicy {
  /** 最低通过率（0-1）；矩阵按版本、单版本按单个结论计算。 */
  minPassRate?: number
  /** 禁止出现的插件能力（net / process / fs / env）。 */
  forbidCapabilities?: CapabilityKindName[]
  /** 要求真实隔离（assurance.isolation === sandboxed）。 */
  requireIsolation?: boolean
  /** 是否允许 fake 服务（默认允许；设 false 时有 fake 即失败）。 */
  allowFakeServices?: boolean
  /** 禁止出现的 verdict（默认 broken/conflict/degraded）。 */
  forbidVerdicts?: CompositionReport['verdict'][]
  /** 例外：命中的规则对指定插件降为 warn。 */
  allowlist?: Array<{ plugin: string; rule: string; reason?: string }>
  /** 违规分级：error 阻断、warn 只记录（默认 error）。 */
  severity?: 'error' | 'warn'
}

export type PolicyPreset = 'strict' | 'balanced' | 'permissive'

/** 内置三档策略；项目文件在预设之上覆盖。 */
export const POLICY_PRESETS: Record<PolicyPreset, ComposePolicy> = {
  strict: {
    minPassRate: 1,
    forbidCapabilities: ['net', 'process'],
    requireIsolation: true,
    allowFakeServices: false,
    forbidVerdicts: ['broken', 'conflict', 'degraded'],
    severity: 'error',
  },
  balanced: {
    minPassRate: 1,
    forbidCapabilities: ['process'],
    requireIsolation: true,
    forbidVerdicts: ['broken', 'conflict'],
    severity: 'error',
  },
  permissive: {
    forbidVerdicts: ['broken'],
    severity: 'warn',
  },
}

export interface PolicySource {
  kind: 'preset' | 'user' | 'project'
  label: string
  file?: string
  policy: ComposePolicy
}

export function defaultUserPolicyFile(): string {
  return path.join(os.homedir(), '.dshq', 'policy.json')
}

/** 合并顺序：preset → 用户级 → 项目级（后者覆盖前者）。 */
export function mergePolicies(...policies: Array<ComposePolicy | undefined>): ComposePolicy {
  const out: ComposePolicy = {}
  for (const policy of policies) {
    if (!policy) continue
    if (policy.minPassRate !== undefined) out.minPassRate = policy.minPassRate
    if (policy.forbidCapabilities !== undefined) out.forbidCapabilities = policy.forbidCapabilities
    if (policy.requireIsolation !== undefined) out.requireIsolation = policy.requireIsolation
    if (policy.allowFakeServices !== undefined) out.allowFakeServices = policy.allowFakeServices
    if (policy.forbidVerdicts !== undefined) out.forbidVerdicts = policy.forbidVerdicts
    if (policy.allowlist !== undefined) out.allowlist = policy.allowlist
    if (policy.severity !== undefined) out.severity = policy.severity
  }
  return out
}

export async function loadPolicyChain(options: {
  preset?: PolicyPreset | string
  projectFile?: string
  userFile?: string
} = {}): Promise<{ policy: ComposePolicy; sources: PolicySource[] }> {
  const sources: PolicySource[] = []
  const preset = options.preset as PolicyPreset | undefined
  if (preset && POLICY_PRESETS[preset]) {
    sources.push({
      kind: 'preset',
      label: `预设 ${preset}`,
      policy: POLICY_PRESETS[preset],
    })
  }
  const userFile = options.userFile ?? defaultUserPolicyFile()
  const userPolicy = await loadPolicy(userFile)
  if (userPolicy) sources.push({ kind: 'user', label: '用户级', file: userFile, policy: userPolicy })

  const projectFile = options.projectFile ?? defaultPolicyFile()
  const projectPolicy = await loadPolicy(projectFile)
  if (projectPolicy) {
    sources.push({ kind: 'project', label: '项目级', file: projectFile, policy: projectPolicy })
  }
  return {
    policy: mergePolicies(...sources.map((source) => source.policy)),
    sources,
  }
}

/** 校验策略文件；返回可读问题列表（空数组表示合法）。 */
export function validatePolicy(policy: unknown): string[] {
  const problems: string[] = []
  if (!policy || typeof policy !== 'object') return ['策略必须是 JSON 对象']
  const value = policy as ComposePolicy
  if (value.minPassRate !== undefined) {
    if (typeof value.minPassRate !== 'number' || value.minPassRate < 0 || value.minPassRate > 1) {
      problems.push('minPassRate 必须是 0 到 1 之间的数字')
    }
  }
  if (value.forbidCapabilities !== undefined) {
    const allowed = new Set(['fs', 'net', 'process', 'env'])
    for (const kind of value.forbidCapabilities) {
      if (!allowed.has(kind)) problems.push(`forbidCapabilities 里有未知能力 "${kind}"`)
    }
  }
  if (value.forbidVerdicts !== undefined) {
    const allowed = new Set(['pass', 'conflict', 'broken', 'degraded'])
    for (const verdict of value.forbidVerdicts) {
      if (!allowed.has(verdict)) problems.push(`forbidVerdicts 里有未知结论 "${verdict}"`)
    }
  }
  if (value.allowlist !== undefined) {
    if (!Array.isArray(value.allowlist)) problems.push('allowlist 必须是数组')
    else {
      for (const entry of value.allowlist) {
        if (!entry || typeof entry.plugin !== 'string' || typeof entry.rule !== 'string') {
          problems.push('allowlist 每条必须包含 plugin 与 rule')
        }
      }
    }
  }
  if (value.severity !== undefined && value.severity !== 'error' && value.severity !== 'warn') {
    problems.push('severity 只能是 error 或 warn')
  }
  return problems
}

export interface PolicyViolation {
  rule: string
  message: string
  severity: 'error' | 'warn'
}

export interface PolicyEvaluation {
  policy: ComposePolicy
  passRate: number
  violations: PolicyViolation[]
  passed: boolean
}

export function defaultPolicyFile(): string {
  return path.join(process.cwd(), 'dshq.policy.json')
}

export async function loadPolicy(file = defaultPolicyFile()): Promise<ComposePolicy | undefined> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as ComposePolicy
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

function reportPassRate(report: CompositionReport): number {
  if (report.versions?.length) {
    const tested = report.versions.filter((version) => !version.incompatible)
    if (!tested.length) return 0
    return tested.filter((version) => version.verdict === 'pass').length / tested.length
  }
  return report.verdict === 'pass' ? 1 : 0
}

function hasFakeServices(report: CompositionReport): boolean {
  return (report.notes ?? []).some((note) => /fake|测试服务/i.test(note))
}

/**
 * 用策略评估一份组合报告。
 *
 * 策略是「额外门禁」：compose 自身的 verdict 不变，策略违规只影响
 * `passed` 与退出码，并把原因写进审计。
 */
export function evaluatePolicy(
  report: CompositionReport,
  policy: ComposePolicy,
): PolicyEvaluation {
  const violations: PolicyViolation[] = []
  const passRate = reportPassRate(report)

  if (policy.minPassRate !== undefined && passRate + 1e-9 < policy.minPassRate) {
    violations.push({
      rule: 'minPassRate',
      severity: 'error',
      message: `通过率 ${(passRate * 100).toFixed(0)}% 低于策略要求 ${(policy.minPassRate * 100).toFixed(0)}%`,
    })
  }

  const forbiddenVerdicts = policy.forbidVerdicts ?? ['broken', 'conflict', 'degraded']
  if (forbiddenVerdicts.includes(report.verdict)) {
    violations.push({
      rule: 'forbidVerdicts',
      severity: 'error',
      message: `结论 ${report.verdict} 在禁止列表中`,
    })
  }

  if (policy.requireIsolation && report.assurance?.isolation !== 'sandboxed') {
    violations.push({
      rule: 'requireIsolation',
      severity: 'error',
      message: `要求真实隔离，实际为 ${report.assurance?.isolation ?? '未知'}`,
    })
  }

  if (policy.allowFakeServices === false && hasFakeServices(report)) {
    violations.push({
      rule: 'allowFakeServices',
      severity: 'error',
      message: '报告包含测试服务（fake），策略不允许',
    })
  }

  const forbidden = new Set(policy.forbidCapabilities ?? [])
  if (forbidden.size) {
    for (const plugin of report.plugins ?? []) {
      for (const capability of plugin.capabilities ?? []) {
        if (forbidden.has(capability.kind)) {
          violations.push({
            rule: 'forbidCapabilities',
            severity: 'error',
            message: `${plugin.name} 使用了被禁止的能力 ${capability.kind}（${capability.target}）`,
          })
        }
      }
    }
  }

  // allowlist 例外：命中规则对指定插件降为 warn。
  const adjusted = violations.map((violation) => {
    if (violation.severity !== 'error') return violation
    for (const entry of policy.allowlist ?? []) {
      if (entry.rule === violation.rule && violation.message.includes(entry.plugin)) {
        return {
          ...violation,
          severity: 'warn' as const,
          message: `${violation.message}（allowlist：${entry.reason ?? entry.plugin}）`,
        }
      }
    }
    return violation
  })
  // 整体 severity=warn 时，error 也降级为 warn：只记录不阻断。
  const finalViolations =
    policy.severity === 'warn'
      ? adjusted.map((violation) => ({ ...violation, severity: 'warn' as const }))
      : adjusted

  return {
    policy,
    passRate,
    violations: finalViolations,
    passed: finalViolations.every((item) => item.severity !== 'error'),
  }
}

export function renderPolicyEvaluation(evaluation: PolicyEvaluation): string {
  if (!evaluation.violations.length) return ''
  return evaluation.violations
    .map((violation) => `- [${violation.severity}] ${violation.rule}: ${violation.message}`)
    .join('\n')
}
