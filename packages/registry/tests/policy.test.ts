import { describe, expect, it } from 'vitest'
import { DEFAULT_POLICY, evaluatePolicy, normalizePolicy } from '../src/policy.js'

const base = normalizePolicy(DEFAULT_POLICY)

describe('normalizePolicy', () => {
  it('fills defaults and drops unknown roles', () => {
    const policy = normalizePolicy({
      minScore: 80,
      requireClean: true,
      environments: { production: { minScore: 95, roles: ['admin', 'root'] } },
      actions: { publish: { roles: ['publish', 'admin'] } },
    })
    expect(policy.minScore).toBe(80)
    expect(policy.environments.production?.roles).toEqual(['admin'])
    expect(policy.actions.publish.roles).toEqual(['publish', 'admin'])
    expect(policy.actions.deploy.roles).toEqual([])
  })

  it('clamps scores and tolerates garbage', () => {
    const policy = normalizePolicy({ minScore: 999, environments: [] as never })
    expect(policy.minScore).toBe(100)
    expect(policy.environments).toEqual({})
  })
})

describe('evaluatePolicy', () => {
  it('allows an unconstrained publish', () => {
    expect(evaluatePolicy(base, { action: 'publish', role: 'publish', score: 60 }).allowed).toBe(
      true,
    )
  })

  it('enforces the default score gate', () => {
    const policy = { ...base, minScore: 80 }
    expect(evaluatePolicy(policy, { action: 'publish', role: 'publish', score: 79 }).allowed).toBe(
      false,
    )
    expect(evaluatePolicy(policy, { action: 'publish', role: 'publish', score: 80 }).allowed).toBe(
      true,
    )
  })

  it('applies a stricter environment rule and names it in the reason', () => {
    const policy = normalizePolicy({
      minScore: 60,
      environments: { production: { minScore: 95, requireClean: true } },
    })
    const decision = evaluatePolicy(policy, {
      action: 'deploy',
      environment: 'production',
      role: 'admin',
      score: 90,
      badge: 'warning',
    })
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toContain('production')
    expect(decision.reason).toContain('95')
  })

  it('rejects unknown environments when any are registered', () => {
    const policy = normalizePolicy({ environments: { staging: {} } })
    const decision = evaluatePolicy(policy, {
      action: 'deploy',
      environment: 'production',
      role: 'admin',
    })
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toContain('未在策略中登记')
  })

  it('enforces action roles', () => {
    const policy = normalizePolicy({ actions: { 'run-real': { roles: ['admin'] } } })
    expect(evaluatePolicy(policy, { action: 'run-real', role: 'publish' }).allowed).toBe(false)
    expect(evaluatePolicy(policy, { action: 'run-real', role: 'admin' }).allowed).toBe(true)
  })

  it('rejects unauthenticated callers', () => {
    expect(evaluatePolicy(base, { action: 'publish', role: null }).allowed).toBe(false)
  })

  it('applies the environment allowlist over the default one', () => {
    const policy = normalizePolicy({
      allowlist: ['a', 'b'],
      environments: { production: { allowlist: ['a'] } },
    })
    expect(
      evaluatePolicy(policy, {
        action: 'deploy',
        environment: 'production',
        role: 'admin',
        plugin: 'b',
      }).allowed,
    ).toBe(false)
    expect(
      evaluatePolicy(policy, { action: 'deploy', role: 'admin', plugin: 'b' }).allowed,
    ).toBe(true)
  })
})
