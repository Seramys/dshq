import { describe, expect, it } from 'vitest'
import { ComposeRunner } from '../src/lib/compose-runner.js'
import { IsolationRefusedError } from '@dshq/core'

function fakeReport(verdict: 'pass' | 'broken') {
  return {
    schemaVersion: 1 as const,
    createdAt: new Date().toISOString(),
    mode: 'static' as const,
    verdict,
    plugins: [],
    conflicts: [],
    failures: [],
    notes: [],
    durationMs: 1,
  }
}

async function waitFor(
  runner: ComposeRunner,
  id: string,
  predicate: (job: NonNullable<ReturnType<ComposeRunner['get']>>) => boolean,
  timeoutMs = 3000,
): Promise<NonNullable<ReturnType<ComposeRunner['get']>>> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const job = runner.get(id)
    if (job && predicate(job)) return job
    if (Date.now() > deadline) throw new Error('timeout waiting for job')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('compose runner', () => {
  it('runs a queued job and stores its report', async () => {
    const runner = new ComposeRunner({ execute: async () => fakeReport('pass') })
    const job = runner.submit({ sources: ['./a'], mode: 'static' })
    const done = await waitFor(runner, job.id, (item) => item.state === 'done')
    expect(done.report?.verdict).toBe('pass')
    expect(done.logs.some((log) => log.phase === 'done')).toBe(true)
  })

  it('marks security refusals distinctly', async () => {
    const runner = new ComposeRunner({
      execute: async () => {
        throw new IsolationRefusedError('no sandbox backend')
      },
    })
    const job = runner.submit({ sources: ['npm:x@1'], mode: 'mock' })
    const failed = await waitFor(runner, job.id, (item) => item.state === 'failed')
    expect(failed.refused).toBe(true)
    expect(failed.error).toContain('no sandbox backend')
  })

  it('cancels a queued job before it runs', async () => {
    let release: (() => void) | undefined
    const runner = new ComposeRunner({
      execute: async () => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return fakeReport('pass')
      },
    })
    const first = runner.submit({ sources: ['./a'], mode: 'static' })
    const second = runner.submit({ sources: ['./b'], mode: 'static' })
    const cancelled = runner.cancel(second.id)
    expect(cancelled?.state).toBe('cancelled')
    release?.()
    await waitFor(runner, first.id, (item) => item.state === 'done')
    expect(runner.get(second.id)?.state).toBe('cancelled')
  })

  it('rejects a request without any plugin source', async () => {
    // 走进程内执行路径：worker 路径依赖构建产物，单测里不保证存在。
    const runner = new ComposeRunner({
      execute: async (request) => {
        const sources = request.sources ?? []
        if (!sources.length) throw new Error('没有选择任何插件')
        return fakeReport('pass')
      },
    })
    const job = runner.submit({ mode: 'static' })
    const failed = await waitFor(runner, job.id, (item) => item.state === 'failed')
    expect(failed.error).toContain('没有选择任何插件')
  })

  it('keeps only the most recent jobs', () => {
    const runner = new ComposeRunner({ execute: async () => fakeReport('pass'), maxJobs: 2 })
    const a = runner.submit({ sources: ['./a'] })
    const b = runner.submit({ sources: ['./b'] })
    const c = runner.submit({ sources: ['./c'] })
    const ids = runner.list().map((job) => job.id)
    expect(ids).not.toContain(a.id)
    expect(ids).toContain(c.id)
    expect(ids).toContain(b.id)
  })
})
