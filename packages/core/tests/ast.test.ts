import { describe, expect, it } from 'vitest'
import { analyzeAst } from '../src/ast.js'

const kinds = (content: string) =>
  analyzeAst(content, 'lib/index.js').leakRisks.map((risk) => risk.kind)

describe('analyzeAst', () => {
  it('resolves constant and concatenated event names', () => {
    const result = analyzeAst(
      [
        "const PREFIX = 'dshq/'",
        "const CHILD = PREFIX + 'child'",
        'export function apply(ctx) {',
        '  ctx.on(CHILD, () => {})',
        "  ctx.once('dshq/once', () => {})",
        '}',
      ].join('\n'),
      'index.js',
    )
    expect(result.events.map((event) => event.name).sort()).toEqual([
      'dshq/child',
      'dshq/once',
    ])
  })

  it('ignores regex.exec but keeps bare spawn and child_process.exec', () => {
    const result = analyzeAst(
      [
        'const m = /a/.exec(text)',
        "const { exec } = require('node:child_process')",
        "exec('ls')",
        "require('node:child_process').execFile('x')",
      ].join('\n'),
      'index.js',
    )
    expect(result.spawns.map((spawn) => spawn.line)).toEqual([3, 4])
  })

  it('drops listeners that are cleaned up in the same scope', () => {
    expect(
      kinds(
        [
          'function start(target, on) {',
          "  target.addEventListener('x', on)",
          "  target.removeEventListener('x', on)",
          '}',
        ].join('\n'),
      ),
    ).toEqual([])
  })

  it('keeps listeners that are never removed, and ignores once/AbortSignal', () => {
    expect(
      kinds(
        [
          "target.addEventListener('a', handler)",
          "target.addEventListener('b', handler, { once: true })",
          "signal.addEventListener('abort', handler)",
        ].join('\n'),
      ),
    ).toEqual(['listener'])
  })

  it('clears timers when clearInterval is present in the scope', () => {
    expect(kinds("const t = setInterval(fn, 10)\nclearInterval(t)")).toEqual([])
    expect(kinds('const t = setInterval(fn, 10)')).toEqual(['timer'])
  })

  it('reports globalThis writes but not reads or calls', () => {
    expect(kinds('globalThis.__state = 1')).toEqual(['global'])
    expect(kinds('const x = globalThis.__state')).toEqual([])
    // 可选链上的 addEventListener 仍然是一个未清理的监听器，算 listener 而不是 global。
    expect(kinds("globalThis.addEventListener?.('x', fn)")).toEqual(['listener'])
  })
})
