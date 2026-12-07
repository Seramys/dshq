import type { Role } from './auth.js'

/**
 * 企业策略。
 *
 * 第一版只有一个全局门槛（requireClean/minScore/allowlist），粒度太粗：
 * 生产环境和测试环境用同一套规则，也无法区分“谁能发布报告”“谁能把插件部署到
 * 某个环境”“谁能用真实 DSH 跑插件”。这里把策略拆成两部分：
 *
 *  - environments：每个环境（production/staging/preview…）有自己的准入门槛和
 *    允许操作的角色；
 *  - actions：动作级授权（publish / deploy / run-real），规定哪些角色能做。
 *
 * 旧的 requireClean/minScore/allowlist 字段保留为“默认规则”，没有任何环境
 * 配置时行为与旧版完全一致。
 */

export type PolicyAction = 'publish' | 'deploy' | 'run-real'

export const POLICY_ACTIONS: PolicyAction[] = ['publish', 'deploy', 'run-real']

export interface ScopeRule {
  /** 最低分；继承默认规则时可为空。 */
  minScore?: number
  requireClean?: boolean
  allowlist?: string[]
  /** 允许执行该动作的角色；空数组 = 任意已认证角色。 */
  roles: Role[]
}

export interface EnvironmentRule extends ScopeRule {}

export interface Policy {
  // —— 默认规则（向后兼容） ——
  requireClean: boolean
  minScore: number
  allowlist: string[]
  // —— 场景级授权 ——
  environments: Record<string, EnvironmentRule>
  actions: Record<PolicyAction, ScopeRule>
}

export interface PolicyInput {
  action: PolicyAction
  environment?: string
  role: Role | 'open' | null
  plugin?: string
  score?: number
  badge?: string
}

export interface PolicyDecision {
  allowed: boolean
  reason?: string
  /** 实际生效的环境规则名；未指定环境时为 undefined。 */
  environment?: string
}

export const DEFAULT_POLICY: Policy = {
  requireClean: false,
  minScore: 0,
  allowlist: [],
  environments: {},
  actions: {
    publish: { roles: [] },
    deploy: { roles: [] },
    'run-real': { roles: [] },
  },
}

const ROLES: Role[] = ['read', 'publish', 'admin']

function roleList(value: unknown): Role[] {
  if (!Array.isArray(value)) return []
  return ROLES.filter((role) => value.map(String).includes(role))
}

function scoreRule(value: unknown, fallback: number): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : fallback
}

function normalizeScope(value: unknown, fallback: ScopeRule = { roles: [] }): ScopeRule {
  const raw = (value ?? {}) as Partial<ScopeRule>
  return {
    minScore:
      raw.minScore === undefined ? fallback.minScore : scoreRule(raw.minScore, fallback.minScore ?? 0),
    requireClean:
      raw.requireClean === undefined ? fallback.requireClean : Boolean(raw.requireClean),
    allowlist: Array.isArray(raw.allowlist)
      ? raw.allowlist.map(String)
      : fallback.allowlist,
    roles: Array.isArray(raw.roles) ? roleList(raw.roles) : [...fallback.roles],
  }
}

/** 把任意 JSON 规范成 Policy；未知字段丢弃，缺失字段用默认值。 */
export function normalizePolicy(value: unknown): Policy {
  const raw = (value ?? {}) as Partial<Policy>
  const environmentsRaw =
    raw.environments && typeof raw.environments === 'object' ? raw.environments : {}
  const environments: Record<string, EnvironmentRule> = {}
  for (const [name, rule] of Object.entries(environmentsRaw)) {
    const key = name.trim()
    if (!key) continue
    environments[key] = normalizeScope(rule, {
      minScore: scoreRule(raw.minScore, 0),
      requireClean: Boolean(raw.requireClean),
      allowlist: Array.isArray(raw.allowlist) ? raw.allowlist.map(String) : [],
      roles: [],
    })
  }
  const actionsRaw =
    raw.actions && typeof raw.actions === 'object' ? raw.actions : {}
  const actions = {} as Record<PolicyAction, ScopeRule>
  for (const action of POLICY_ACTIONS) {
    actions[action] = normalizeScope((actionsRaw as Record<string, unknown>)[action], {
      roles: [],
    })
  }
  return {
    requireClean: Boolean(raw.requireClean),
    minScore: scoreRule(raw.minScore, 0),
    allowlist: Array.isArray(raw.allowlist) ? raw.allowlist.map(String) : [],
    environments,
    actions,
  }
}

/**
 * 判断一次操作是否被策略放行。
 *
 * 规则顺序：动作角色 → 环境角色 → 环境准入门槛（分数/徽章/白名单）。
 * 任一环节不通过都返回明确的 reason，方便审计和 UI 展示。
 */
export function evaluatePolicy(policy: Policy, input: PolicyInput): PolicyDecision {
  const environment = input.environment?.trim() || undefined
  const environmentRule = environment ? policy.environments[environment] : undefined
  if (environment && Object.keys(policy.environments).length && !environmentRule) {
    return { allowed: false, reason: `环境 ${environment} 未在策略中登记`, environment }
  }

  const actionRule = policy.actions[input.action]
  if (input.role === null) {
    return { allowed: false, reason: '未认证', environment }
  }
  if (actionRule?.roles.length && input.role !== 'open' && !actionRule.roles.includes(input.role)) {
    return {
      allowed: false,
      reason: `角色 ${input.role} 无权执行 ${input.action}`,
      environment,
    }
  }
  if (
    environmentRule?.roles.length &&
    input.role !== 'open' &&
    !environmentRule.roles.includes(input.role)
  ) {
    return {
      allowed: false,
      reason: `角色 ${input.role} 无权操作环境 ${environment}`,
      environment,
    }
  }

  const minScore = environmentRule?.minScore ?? policy.minScore
  const requireClean = environmentRule?.requireClean ?? policy.requireClean
  const allowlist = environmentRule?.allowlist ?? policy.allowlist

  if (allowlist.length && input.plugin && !allowlist.includes(input.plugin)) {
    return {
      allowed: false,
      reason: `${environment ? `环境 ${environment} 的` : ''}企业白名单不包含 ${input.plugin}`,
      environment,
    }
  }
  if (typeof input.score === 'number' && input.score < minScore) {
    return {
      allowed: false,
      reason: `${environment ? `环境 ${environment} 的` : ''}最低分 ${minScore}，当前 ${input.score}`,
      environment,
    }
  }
  if (requireClean && input.badge && input.badge !== 'clean') {
    return {
      allowed: false,
      reason: `${environment ? `环境 ${environment} ` : ''}要求健康徽章，当前 ${input.badge}`,
      environment,
    }
  }
  return { allowed: true, environment }
}
