import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { analyzePlugin } from '../src/analyze.js'
import { simulatePlugin } from '../src/mock-cordis.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

/** 写一个最小 CJS 插件，返回目录。 */
async function fixture(name: string, applyBody: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-inject-'))
  dirs.push(dir)
  await writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      main: 'index.cjs',
      dsh: { description: 'inject fixture', profile: 'web' },
    }),
    'utf8',
  )
  await writeFile(
    path.join(dir, 'index.cjs'),
    [`exports.apply = function apply(ctx) {`, applyBody, `}`].join('\n'),
    'utf8',
  )
  return dir
}

describe('mock · ctx.inject 语义', () => {
  it('把 scoped context 传给 inject 回调（真实 Cordis 的标准写法）', async () => {
    // windows-mcp 的写法：ctx.inject(deps, (scoped) => scoped.effect(...))
    // 回调拿不到参数时会在 `scoped.effect` 上崩，被误判成插件 broken。
    const dir = await fixture(
      'inject-scoped',
      [
        `  ctx.inject(['web'], (scoped) => {`,
        `    scoped.effect(() => {})`,
        `    scoped.slots.register({ name: 'panel.inject-demo' })`,
        `  })`,
      ].join('\n'),
    )
    const analysis = await analyzePlugin(dir)
    const { ledger } = await simulatePlugin(analysis)

    expect(ledger.errors).toEqual([])
    expect(ledger.activated).toContain('web')
    expect(ledger.records.some((record) => record.kind === 'ui' && record.target === 'panel.inject-demo')).toBe(true)
  })

  it('执行 slots.inject 的生成器回调（DSH 自己的写法）', async () => {
    // DSH 官方插件普遍写 slots.inject(name, function* () { yield slots.register(…) })
    const dir = await fixture(
      'inject-generator',
      [
        `  ctx.slots.inject('main', function* () {`,
        `    yield ctx.slots.register({ name: 'main.generator-demo' })`,
        `  })`,
      ].join('\n'),
    )
    const analysis = await analyzePlugin(dir)
    const { ledger } = await simulatePlugin(analysis)

    expect(ledger.errors).toEqual([])
    expect(
      ledger.records.some((record) => record.kind === 'ui' && record.target === 'main.generator-demo'),
    ).toBe(true)
  })

  it('inject 回调里的异常记录到 ledger，而不是冒泡打断', async () => {
    const dir = await fixture(
      'inject-fail',
      [`  ctx.inject(['web'], () => {`, `    throw new Error('inject boom')`, `  })`].join('\n'),
    )
    const analysis = await analyzePlugin(dir)
    const { ledger } = await simulatePlugin(analysis)

    expect(ledger.errors.join('\n')).toContain('inject boom')
  })
})
