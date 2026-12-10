import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ComposeRunner } from '../src/lib/compose-runner.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const report = {
  schemaVersion: 1 as const,
  createdAt: new Date().toISOString(),
  mode: 'static' as const,
  verdict: 'pass' as const,
  plugins: [],
  conflicts: [],
  failures: [],
  notes: [],
  durationMs: 1,
}

async function waitFor(
  runner: ComposeRunner,
  id: string,
  done: (state: string) => boolean,
): Promise<void> {
  const deadline = Date.now() + 3000
  for (;;) {
    const job = await runner.getAsync(id)
    if (job && done(job.state)) return
    if (Date.now() > deadline) throw new Error('timeout')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('compose history', () => {
  it('persists finished jobs and restores them after restart', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-compose-history-'))
    dirs.push(dir)
    const historyFile = path.join(dir, 'history.json')

    const first = new ComposeRunner({ execute: async () => report, historyFile })
    const job = first.submit({ sources: ['./a'], mode: 'static' })
    await waitFor(first, job.id, (state) => state === 'done')

    const raw = JSON.parse(await readFile(historyFile, 'utf8')) as Array<{ id: string }>
    expect(raw.some((item) => item.id === job.id)).toBe(true)

    const second = new ComposeRunner({ execute: async () => report, historyFile })
    const restored = await second.listAsync()
    expect(restored.some((item) => item.id === job.id)).toBe(true)
  })

  it('skips persistence when historyFile is empty', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-compose-nohistory-'))
    dirs.push(dir)
    const runner = new ComposeRunner({ execute: async () => report, historyFile: '' })
    const job = runner.submit({ sources: ['./a'], mode: 'static' })
    await waitFor(runner, job.id, (state) => state === 'done')
    const listed = await runner.listAsync()
    expect(listed).toHaveLength(1)
  })
})
