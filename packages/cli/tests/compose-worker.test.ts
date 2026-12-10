import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runComposeWorker } from '../src/lib/compose-worker.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function plugin(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-worker-'))
  dirs.push(dir)
  await writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'worker-fixture', version: '1.0.0', main: 'index.js', dsh: {} }),
    'utf8',
  )
  await writeFile(path.join(dir, 'index.js'), 'export function apply() {}', 'utf8')
  return dir
}

function capture(): { lines: Array<Record<string, unknown>>; restore: () => void } {
  const lines: Array<Record<string, unknown>> = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: string | Uint8Array) => {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        lines.push(JSON.parse(line) as Record<string, unknown>)
      } catch {
        // ignore non-JSON
      }
    }
    return true
  }) as typeof process.stdout.write
  return { lines, restore: () => void (process.stdout.write = original) }
}

describe('compose worker', () => {
  it('emits a report for a local plugin', async () => {
    const sink = capture()
    try {
      await runComposeWorker({
        sources: [await plugin()],
        mode: 'mock',
      })
    } finally {
      sink.restore()
    }
    const report = sink.lines.find((line) => line.type === 'report')
    expect(report).toBeTruthy()
    expect((report?.report as { verdict: string }).verdict).toBe('pass')
  })

  it('emits an error when no plugin is provided', async () => {
    const sink = capture()
    try {
      await runComposeWorker({ mode: 'mock' })
    } finally {
      sink.restore()
    }
    expect(sink.lines.some((line) => line.type === 'error')).toBe(true)
  })
})
