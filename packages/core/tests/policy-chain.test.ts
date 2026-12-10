import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  evaluatePolicy,
  loadPolicyChain,
  mergePolicies,
  POLICY_PRESETS,
  validatePolicy,
} from '../src/policy.js'
import type { CompositionReport } from '../src/types.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function dir(): Promise<string> {
  const value = await mkdtemp(path.join(tmpdir(), 'dshq-policy-'))
  dirs.push(value)
  return value
}

function report(overrides: Partial<CompositionReport> = {}): CompositionReport {
  return {
    schemaVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    mode: 'static',
    verdict: 'pass',
    plugins: [],
    conflicts: [],
    failures: [],
    notes: [],
    durationMs: 1,
    ...overrides,
  } as CompositionReport
}

describe('policy chain', () => {
  it('layers preset, user and project policies in order', async () => {
    const root = await dir()
    const userFile = path.join(root, 'user.json')
    const projectFile = path.join(root, 'project.json')
    await writeFile(userFile, JSON.stringify({ forbidCapabilities: ['env'] }), 'utf8')
    await writeFile(projectFile, JSON.stringify({ minPassRate: 0.5 }), 'utf8')

    const chain = await loadPolicyChain({
      preset: 'strict',
      userFile,
      projectFile,
    })
    expect(chain.sources.map((source) => source.kind)).toEqual(['preset', 'user', 'project'])
    // 项目级只覆盖 minPassRate，preset 的其他字段保留。
    expect(chain.policy.minPassRate).toBe(0.5)
    expect(chain.policy.forbidCapabilities).toEqual(['env'])
    expect(chain.policy.requireIsolation).toBe(true)
  })

  it('merges later policies over earlier ones', () => {
    const merged = mergePolicies(
      POLICY_PRESETS.strict,
      { forbidCapabilities: ['fs'] },
      { severity: 'warn' },
    )
    expect(merged.forbidCapabilities).toEqual(['fs'])
    expect(merged.severity).toBe('warn')
    expect(merged.minPassRate).toBe(1)
  })

  it('validates unknown capabilities, verdicts and severities', () => {
    const problems = validatePolicy({
      minPassRate: 2,
      forbidCapabilities: ['network'],
      forbidVerdicts: ['weird'],
      severity: 'loud',
      allowlist: [{ plugin: 'x' }],
    } as never)
    expect(problems.length).toBeGreaterThanOrEqual(4)
  })

  it('downgrades allowlisted violations to warn', () => {
    const evaluation = evaluatePolicy(
      report({
        plugins: [
          {
            name: 'canary',
            dir: '/x',
            applied: true,
            blocked: false,
            loadTimeMs: 0,
            records: 0,
            leaked: 0,
            capabilities: [{ kind: 'env', target: 'HOME', count: 1 }],
          },
        ],
      }),
      {
        forbidCapabilities: ['env'],
        allowlist: [{ plugin: 'canary', rule: 'forbidCapabilities', reason: 'fixture' }],
      },
    )
    expect(evaluation.passed).toBe(true)
    expect(evaluation.violations[0].severity).toBe('warn')
    expect(evaluation.violations[0].message).toContain('fixture')
  })

  it('downgrades everything when severity is warn', () => {
    const evaluation = evaluatePolicy(report({ verdict: 'broken' }), {
      forbidVerdicts: ['broken'],
      severity: 'warn',
    })
    expect(evaluation.passed).toBe(true)
    expect(evaluation.violations[0].severity).toBe('warn')
  })
})
