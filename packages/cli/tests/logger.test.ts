import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { RotatingLogger } from '../src/lib/logger.js'

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'dshq-log-'))
}

describe('RotatingLogger', () => {
  it('writes timestamped lines to the file', () => {
    const dir = tempDir()
    const file = path.join(dir, 'console.log')
    const logger = new RotatingLogger({ file, label: 'test' })
    logger.info('hello')
    logger.warn('careful')
    const content = readFileSync(file, 'utf8')
    expect(content).toContain('[test] INFO hello')
    expect(content).toContain('[test] WARN careful')
  })

  it('rotates once the file exceeds maxBytes and keeps maxFiles', () => {
    const dir = tempDir()
    const file = path.join(dir, 'console.log')
    const logger = new RotatingLogger({ file, maxBytes: 200, maxFiles: 2, label: 'rot' })
    for (let index = 0; index < 40; index += 1) {
      logger.info(`line ${index} ${'x'.repeat(40)}`)
    }
    const names = readdirSync(dir).sort()
    expect(names).toEqual(['console.log', 'console.log.1', 'console.log.2'])
    // 当前文件应远小于总量，说明确实发生了轮转
    expect(readFileSync(file, 'utf8').length).toBeLessThan(1000)
  })

  it('does not throw when the directory is not writable', () => {
    // 用一个普通文件当“目录”：mkdir 会立刻 ENOTDIR。
    // 不要用 /proc：Node 的 recursive mkdir 在 procfs 上会死循环（Linux CI 卡住）。
    const dir = tempDir()
    const blocker = path.join(dir, 'blocker')
    writeFileSync(blocker, 'x')
    const logger = new RotatingLogger({ file: path.join(blocker, 'x.log') })
    expect(() => logger.info('still fine')).not.toThrow()
  })

  it('records fatal errors with stack information', () => {
    const dir = tempDir()
    const file = path.join(dir, 'console.log')
    const logger = new RotatingLogger({ file })
    logger.fatal(new Error('boom'))
    expect(readFileSync(file, 'utf8')).toContain('boom')
  })

  it('truncates nothing when rotation is disabled by a huge limit', () => {
    const dir = tempDir()
    const file = path.join(dir, 'console.log')
    writeFileSync(file, 'existing\n')
    const logger = new RotatingLogger({ file, maxBytes: 10_000_000 })
    logger.info('appended')
    const content = readFileSync(file, 'utf8')
    expect(content.startsWith('existing\n')).toBe(true)
    expect(content).toContain('appended')
  })
})
