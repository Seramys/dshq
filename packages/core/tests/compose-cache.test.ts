import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clearComposeCache,
  composeCacheKey,
  digestPluginDir,
  readComposeCache,
  writeComposeCache,
} from '../src/compose-cache.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function plugin(content = 'export function apply() {}'): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-cc-'))
  dirs.push(dir)
  await writeFile(path.join(dir, 'index.js'), content, 'utf8')
  return dir
}

describe('compose cache', () => {
  it('changes the digest when plugin content changes', async () => {
    const dir = await plugin()
    const before = await digestPluginDir(dir)
    await writeFile(path.join(dir, 'index.js'), 'export function apply() { /* x */ }', 'utf8')
    const after = await digestPluginDir(dir)
    expect(after).not.toBe(before)
  })

  it('includes mode, dsh version and isolation in the key', () => {
    const base = { digest: 'abc', mode: 'real' }
    const a = composeCacheKey({ ...base, dshVersion: '0.2.2', isolation: 'auto' })
    const b = composeCacheKey({ ...base, dshVersion: '0.2.3', isolation: 'auto' })
    const c = composeCacheKey({ ...base, dshVersion: '0.2.2', isolation: 'docker' })
    const d = composeCacheKey({ ...base, dshVersion: '0.2.2', isolation: 'auto', mode: 'mock' } as never)
    expect(new Set([a, b, c, d]).size).toBe(4)
  })

  it('round-trips an entry and clears the cache', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-cc-store-'))
    dirs.push(dir)
    const entry = {
      key: 'k1',
      plugin: 'p',
      createdAt: new Date().toISOString(),
      result: { applied: true, blocked: false, records: 1, leaked: 0, capabilities: [] },
      context: { mode: 'mock' },
    }
    await writeComposeCache(dir, entry)
    expect((await readComposeCache(dir, 'k1'))?.plugin).toBe('p')
    expect(await clearComposeCache(dir)).toBe(1)
    expect(await readComposeCache(dir, 'k1')).toBeUndefined()
  })
})
