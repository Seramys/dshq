import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendComposeAudit } from '../src/audit.js'
import { evaluatePolicy } from '../src/policy.js'
import {
  addTrustEntry,
  classifySourceTrust,
  digestSourceDir,
  loadTrustStore,
  saveTrustStore,
} from '../src/trust.js'
import type { CompositionReport } from '../src/types.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function pluginDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-trust-'))
  dirs.push(dir)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', main: 'index.js' }), 'utf8')
  await writeFile(path.join(dir, 'index.js'), 'export function apply() {}', 'utf8')
  return dir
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

describe('trust store', () => {
  it('grades a remote source T2, then T1 after review, and downgrades on content change', async () => {
    const dir = await pluginDir()
    const storeDir = await mkdtemp(path.join(tmpdir(), 'dshq-trust-store-'))
    dirs.push(storeDir)
    const storeFile = path.join(storeDir, 'trust.json')
    const digest = await digestSourceDir(dir)

    const t2 = await classifySourceTrust({
      spec: 'npm:x@1.0.0',
      kind: 'npm',
      dir,
      store: { version: 1, entries: [] },
    })
    expect(t2.level).toBe('T2')

    const store = addTrustEntry(await loadTrustStore(storeFile), {
      spec: 'npm:x@1.0.0',
      digest,
    })
    await saveTrustStore(store, storeFile)

    const t1 = await classifySourceTrust({
      spec: 'npm:x@1.0.0',
      kind: 'npm',
      dir,
      store,
    })
    expect(t1.level).toBe('T1')

    await writeFile(path.join(dir, 'index.js'), 'export function apply() { /* changed */ }', 'utf8')
    const downgraded = await classifySourceTrust({
      spec: 'npm:x@1.0.0',
      kind: 'npm',
      dir,
      store,
    })
    expect(downgraded.level).toBe('T2')
    expect(downgraded.reason).toContain('不一致')
  })

  it('treats local directories as T0 without reading the store', async () => {
    const dir = await pluginDir()
    const trust = await classifySourceTrust({ spec: dir, kind: 'dir', dir })
    expect(trust.level).toBe('T0')
    expect(trust.digest).toBe('')
  })
})

describe('policy', () => {
  it('fails when the pass rate is below the threshold', () => {
    const evaluation = evaluatePolicy(
      report({
        versions: [
          { requested: 'a', dshVersion: '0.2.2', source: 'exact', verdict: 'pass', incompatible: false, durationMs: 1, conflicts: [], failures: [], plugins: [], notes: [] },
          { requested: 'b', dshVersion: '0.2.3', source: 'exact', verdict: 'broken', incompatible: false, durationMs: 1, conflicts: [], failures: [], plugins: [], notes: [] },
        ],
      }),
      { minPassRate: 1 },
    )
    expect(evaluation.passed).toBe(false)
    expect(evaluation.violations[0].rule).toBe('minPassRate')
  })

  it('fails on forbidden capabilities', () => {
    const evaluation = evaluatePolicy(
      report({
        plugins: [
          {
            name: 'evil',
            dir: '/x',
            applied: true,
            blocked: false,
            loadTimeMs: 0,
            records: 0,
            leaked: 0,
            capabilities: [{ kind: 'net', target: 'api.example.com', count: 1 }],
          },
        ],
      }),
      { forbidCapabilities: ['net'] },
    )
    expect(evaluation.passed).toBe(false)
    expect(evaluation.violations[0].message).toContain('net')
  })

  it('requires sandboxed isolation when asked', () => {
    const evaluation = evaluatePolicy(
      report({ assurance: { isolation: 'host' } }),
      { requireIsolation: true },
    )
    expect(evaluation.passed).toBe(false)
    expect(evaluation.violations[0].rule).toBe('requireIsolation')
  })

  it('passes a clean report under a reasonable policy', () => {
    const evaluation = evaluatePolicy(report({ assurance: { isolation: 'sandboxed' } }), {
      minPassRate: 1,
      requireIsolation: true,
      forbidCapabilities: ['net', 'process'],
    })
    expect(evaluation.passed).toBe(true)
  })
})

describe('audit', () => {
  it('appends one JSON line per run', async () => {
    const dir = await pluginDir()
    const file = path.join(dir, 'audit.jsonl')
    await appendComposeAudit(
      {
        mode: 'static',
        sources: [{ spec: 'npm:x@1', digest: 'sha256:abc', trust: 'T2' }],
        dshVersions: [],
        verdict: 'pass',
        trust: 'remote',
        isolation: 'none',
        policyViolations: [],
        durationMs: 1,
      },
      file,
    )
    const lines = (await readFile(file, 'utf8')).trim().split('\n')
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0]) as Record<string, unknown>
    expect(entry.user).toBeTruthy()
    expect(entry.mode).toBe('static')
  })
})
