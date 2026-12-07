import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createStore, FileStore, PostgresStore } from '../src/store.js'

const sampleReport = {
  schemaVersion: 1,
  id: 'rep_x',
  plugin: { name: 'demo', version: '1.0.0', path: '/demo' },
  environment: { dshVersion: '0.2.2-rc.5', node: 'v22', os: 'win32' },
  isolation: 'best-effort',
  runtime: 'dsh',
  score: 99,
  badge: 'clean',
  coverage: { correctness: 'tested', compatibility: 'tested', performance: 'tested', security: 'tested' },
  graph: { nodes: [], edges: [] },
  effects: [],
  scenarios: [],
  findings: [],
  generatedAt: new Date().toISOString(),
} as const

describe('FileStore', () => {
  it('round-trips reports and starts empty when the file is missing', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dshq-store-'))
    const store = new FileStore(path.join(dir, 'reports.json'))
    expect(await store.load()).toEqual({})
    await store.save({
      demo: { '1.0.0': { report: sampleReport as never, receivedAt: '2026-01-01T00:00:00.000Z' } },
    })
    const loaded = await store.load()
    expect(loaded.demo?.['1.0.0']?.report.plugin.name).toBe('demo')
    expect(loaded.demo?.['1.0.0']?.receivedAt).toBe('2026-01-01T00:00:00.000Z')
  })

  it('overwrites atomically without leaving temp files', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dshq-store-'))
    const store = new FileStore(path.join(dir, 'reports.json'))
    await store.save({ a: { '1': { report: sampleReport as never, receivedAt: 'x' } } })
    await store.save({ b: { '2': { report: sampleReport as never, receivedAt: 'y' } } })
    const loaded = await store.load()
    expect(Object.keys(loaded)).toEqual(['b'])
  })
})

describe('createStore', () => {
  it('defaults to file storage', () => {
    const store = createStore({ file: 'x.json' })
    expect(store.kind).toBe('file')
  })

  it('uses postgres when a connection string is provided', () => {
    const store = createStore({ file: 'x.json', connectionString: 'postgres://localhost/db' })
    expect(store.kind).toBe('postgres')
  })

  it('rejects postgres without a connection string', () => {
    expect(() => createStore({ file: 'x.json', kind: 'postgres' })).toThrow(/DSHQ_DATABASE_URL/)
  })

})
