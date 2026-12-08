import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyAccept, loadAccept, parseCliAccept } from '../src/accept.js'
import type { Finding } from '../src/types.js'

const dirs: string[] = []

async function pluginDir(config?: unknown, pkg?: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-accept-'))
  dirs.push(dir)
  await mkdir(dir, { recursive: true })
  if (config !== undefined) {
    await writeFile(path.join(dir, 'dshq.config.json'), JSON.stringify(config), 'utf8')
  }
  if (pkg !== undefined) {
    await writeFile(path.join(dir, 'package.json'), JSON.stringify(pkg), 'utf8')
  }
  return dir
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const spawnFinding = (file: string): Finding => ({
  ruleId: 'security/no-unsafe-spawn',
  severity: 'warn',
  evidenceStrength: 'inferred',
  message: '插件启动外部进程 1 处',
  target: file,
  file,
})

describe('loadAccept', () => {
  it('reads dshq.config.json', async () => {
    const dir = await pluginDir({
      accept: [{ rule: 'security/no-unsafe-spawn', target: 'lib/agy.js', reason: '设计如此' }],
    })
    const loaded = await loadAccept(dir)
    expect(loaded.source).toBe('dshq.config.json')
    expect(loaded.entries).toHaveLength(1)
    expect(loaded.problems).toHaveLength(0)
  })

  it('falls back to the package.json dshq field', async () => {
    const dir = await pluginDir(undefined, {
      name: 'x',
      dshq: { accept: [{ rule: 'perf/load-time-budget', reason: '冷启动含构建' }] },
    })
    const loaded = await loadAccept(dir)
    expect(loaded.source).toBe('package.json#dshq')
    expect(loaded.entries[0]?.rule).toBe('perf/load-time-budget')
  })

  it('rejects an entry without a reason', async () => {
    const dir = await pluginDir({ accept: [{ rule: 'security/no-unsafe-spawn' }] })
    const loaded = await loadAccept(dir)
    expect(loaded.entries).toHaveLength(0)
    expect(loaded.problems[0]?.ruleId).toBe('accept/invalid')
    expect(loaded.problems[0]?.severity).toBe('error')
  })

  it('rejects an invalid expires date', async () => {
    const dir = await pluginDir({
      accept: [{ rule: 'x/y', reason: 'ok', expires: 'not-a-date' }],
    })
    const loaded = await loadAccept(dir)
    expect(loaded.problems[0]?.message).toContain('expires')
  })

  it('reports a malformed file instead of crashing', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-accept-'))
    dirs.push(dir)
    await writeFile(path.join(dir, 'dshq.config.json'), '{ not json', 'utf8')
    const loaded = await loadAccept(dir)
    expect(loaded.problems[0]?.message).toContain('解析失败')
  })
})

describe('applyAccept', () => {
  it('moves matching findings out of the scored list', async () => {
    const dir = await pluginDir()
    const findings = [spawnFinding('lib/agy.js'), spawnFinding('lib/other.js')]
    const result = applyAccept(
      findings,
      [{ rule: 'security/no-unsafe-spawn', target: 'lib/agy.js', reason: '设计如此' }],
      { pluginDir: dir },
    )
    expect(result.accepted).toHaveLength(1)
    expect(result.accepted[0]?.message).toContain('已声明：设计如此')
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.file).toBe('lib/other.js')
  })

  it('does not accept an expired declaration', async () => {
    const dir = await pluginDir()
    const result = applyAccept(
      [spawnFinding('lib/agy.js')],
      [
        {
          rule: 'security/no-unsafe-spawn',
          target: 'lib/agy.js',
          reason: '旧豁免',
          expires: '2020-01-01',
        },
      ],
      { pluginDir: dir, now: new Date('2026-01-01') },
    )
    expect(result.accepted).toHaveLength(0)
    expect(result.findings).toHaveLength(1)
    expect(result.stale).toHaveLength(0)
  })

  it('marks an unused declaration as stale', async () => {
    const dir = await pluginDir()
    const result = applyAccept(
      [],
      [{ rule: 'security/no-unsafe-spawn', target: 'lib/gone.js', reason: '已修复' }],
      { pluginDir: dir },
    )
    expect(result.stale).toHaveLength(1)
  })

  it('accepts a whole rule when no target is given', async () => {
    const dir = await pluginDir()
    const result = applyAccept(
      [spawnFinding('a.js'), spawnFinding('b.js')],
      [{ rule: 'security/no-unsafe-spawn', reason: '整个规则不适用' }],
      { pluginDir: dir },
    )
    expect(result.accepted).toHaveLength(2)
  })
})

describe('parseCliAccept', () => {
  it('parses rule:target pairs', () => {
    expect(parseCliAccept(['security/no-unsafe-spawn:lib/agy.js'])).toEqual([
      {
        rule: 'security/no-unsafe-spawn',
        target: 'lib/agy.js',
        reason: '命令行 --accept',
      },
    ])
  })

  it('accepts a bare rule', () => {
    expect(parseCliAccept(['perf/load-time-budget'])[0]?.target).toBeUndefined()
  })
})
