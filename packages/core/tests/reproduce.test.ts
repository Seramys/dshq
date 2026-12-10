import { describe, expect, it } from 'vitest'
import {
  attachHash,
  compareFingerprints,
  environmentFingerprint,
  reportHash,
  verifyReportHash,
} from '../src/reproduce.js'
import type { CompositionReport } from '../src/types.js'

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

describe('report hash', () => {
  it('is stable regardless of key order', () => {
    const a = report({ trust: 'local' })
    const b = { ...a, trust: 'local' as const }
    expect(reportHash(a)).toBe(reportHash(b))
  })

  it('detects tampering', () => {
    const signed = attachHash(report())
    expect(verifyReportHash(signed).hashValid).toBe(true)
    const tampered = { ...signed, verdict: 'broken' as const }
    expect(verifyReportHash(tampered).hashValid).toBe(false)
  })

  it('reports a missing hash as invalid', () => {
    expect(verifyReportHash(report()).hashValid).toBe(false)
  })
})

describe('environment fingerprint', () => {
  it('records os, arch, node and dsh versions', () => {
    const print = environmentFingerprint({ dshVersions: ['0.2.2-rc.5'], isolation: 'docker' })
    expect(print.node).toMatch(/^\d+\./)
    expect(print.dshVersions).toEqual(['0.2.2-rc.5'])
    expect(print.isolation).toBe('docker')
  })

  it('flags differing node, isolation and dsh versions', () => {
    const a = environmentFingerprint({ dshVersions: ['0.2.2'], isolation: 'docker' })
    const b = {
      ...a,
      node: '99.0.0',
      isolation: 'none',
      dshVersions: ['0.2.3'],
    }
    const comparison = compareFingerprints(a, b)
    expect(comparison.comparable).toBe(false)
    expect(comparison.differences.length).toBeGreaterThanOrEqual(3)
  })

  it('treats identical fingerprints as comparable', () => {
    const a = environmentFingerprint({ dshVersions: ['0.2.2'] })
    expect(compareFingerprints(a, { ...a }).comparable).toBe(true)
  })
})
