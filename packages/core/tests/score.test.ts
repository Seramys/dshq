import { describe, expect, it } from 'vitest'
import { scoreFindings } from '../src/score.js'
import type { Finding } from '../src/types.js'

const finding = (overrides: Partial<Finding>): Finding => ({
  ruleId: 'graph/no-cycles',
  severity: 'error',
  evidenceStrength: 'observed',
  message: 'test',
  ...overrides,
})

describe('scoreFindings', () => {
  it('gives a clean score when there are no findings', () => {
    const result = scoreFindings([], undefined, { allowUntested: true })
    expect(result.score).toBe(100)
    expect(result.badge).toBe('clean')
  })

  it('breaks the badge on an observed error', () => {
    const result = scoreFindings([finding({})], undefined, { allowUntested: true })
    expect(result.badge).toBe('broken')
    expect(result.dimensions.correctness).toBe(90)
  })

  it('never lets an inferred error break the badge', () => {
    const result = scoreFindings(
      [finding({ severity: 'error', evidenceStrength: 'inferred' })],
      undefined,
      { allowUntested: true },
    )
    expect(result.badge).toBe('clean')
    expect(result.score).toBe(100)
  })

  it('lowers the score slightly for inferred warnings', () => {
    const result = scoreFindings(
      [finding({ severity: 'warn', evidenceStrength: 'inferred', target: 'a' })],
      undefined,
      { allowUntested: true },
    )
    expect(result.badge).toBe('clean')
    expect(result.score).toBeLessThan(100)
    expect(result.score).toBeGreaterThanOrEqual(95)
  })

  it('does not count declared-incompatible matrix cells against compatibility', () => {
    const matrix = [
      { dshVersion: '0.2.2-rc.5', node: 'v22', os: 'linux', loaded: true, findings: [] },
      {
        dshVersion: '0.2.2-rc.4',
        node: 'v22',
        os: 'linux',
        loaded: false,
        incompatible: true,
        findings: [],
      },
    ]
    const result = scoreFindings([], matrix, { allowUntested: true })
    expect(result.dimensions.compatibility).toBe(100)
    expect(result.coverage.compatibility).toBe('tested')
    expect(result.badge).toBe('clean')
  })

  it('treats an all-incompatible matrix as untested rather than failed', () => {
    const matrix = [
      {
        dshVersion: '0.2.2-rc.4',
        node: 'v22',
        os: 'linux',
        loaded: false,
        incompatible: true,
        findings: [],
      },
    ]
    const result = scoreFindings([], matrix, { allowUntested: true })
    expect(result.coverage.compatibility).toBe('untested')
  })

  it('cannot be clean without a compatibility matrix unless allowed', () => {
    const strict = scoreFindings([])
    expect(strict.badge).toBe('warning')
    expect(strict.coverage.compatibility).toBe('untested')

    const allowed = scoreFindings([], undefined, { allowUntested: true })
    expect(allowed.badge).toBe('clean')
  })
})
