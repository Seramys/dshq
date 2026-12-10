import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { doctor } from '@dshq/core'
import { initCommand } from '../src/commands/init.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('dshq init', () => {
  it('creates a plugin that passes doctor without a build step', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dshq-init-test-'))
    dirs.push(root)
    const dir = path.join(root, 'my-plugin')
    await initCommand(dir, { name: 'my-plugin' })

    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as {
      name: string
      main: string
      dsh?: unknown
    }
    expect(pkg.name).toBe('my-plugin')
    expect(pkg.main).toBe('index.js')
    expect(pkg.dsh).toBeTruthy()

    const result = await doctor({ pluginDir: dir, allowUntested: true })
    expect(result.report.badge).toBe('clean')
    expect(result.report.stats?.leaked ?? 0).toBe(0)
  })

  it('refuses a non-empty directory without --force', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dshq-init-busy-'))
    dirs.push(root)
    await initCommand(root, {})
    const previous = process.exitCode
    process.exitCode = undefined
    await initCommand(root, {})
    expect(process.exitCode).toBe(2)
    process.exitCode = previous
  })
})
