import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  compose,
  duplicateRegistrationConflicts,
  ledgerConflicts,
  staticConflicts,
} from '../src/compose.js'
import { simulatePlugins } from '../src/mock-cordis.js'
import { analyzePlugin } from '../src/analyze.js'
import { cleanupSources, resolvePluginSources } from '../src/sources.js'
import { doctor } from '../src/doctor.js'
import { IsolationRefusedError } from '../src/errors.js'

const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))
const realEnabled = process.env.DSHQ_TEST_REAL === '1'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

interface Fixture {
  tools?: string[]
  commands?: string[]
  events?: string[]
  fail?: boolean
}

async function plugin(name: string, fixture: Fixture = {}): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'dshq-compose-'))
  dirs.push(dir)
  await writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      type: 'module',
      main: 'index.js',
      dsh: { description: `${name} fixture`, profile: 'web' },
    }),
    'utf8',
  )
  const lines: string[] = []
  if (fixture.fail) {
    lines.push(`export function apply() { throw new Error('boom') }`)
  } else {
    lines.push(`export function apply(ctx) {`)
    for (const tool of fixture.tools ?? []) {
      lines.push(`  ctx.tools.register({ name: ${JSON.stringify(tool)} })`)
    }
    for (const command of fixture.commands ?? []) {
      lines.push(`  ctx.commands.register({ name: ${JSON.stringify(command)} })`)
    }
    for (const event of fixture.events ?? []) {
      lines.push(`  ctx.on(${JSON.stringify(event)}, () => {})`)
    }
    lines.push(`}`)
  }
  await writeFile(path.join(dir, 'index.js'), lines.join('\n'), 'utf8')
  return dir
}

describe('compose · static', () => {
  it('finds a tool registered by two plugins', async () => {
    const a = await plugin('dsh-a', { tools: ['fs.read'] })
    const b = await plugin('dsh-b', { tools: ['fs.read', 'fs.write'] })
    const result = await compose([a, b], { mode: 'static' })

    expect(result.report.verdict).toBe('conflict')
    expect(result.report.conflicts).toContainEqual({
      kind: 'tool',
      target: 'fs.read',
      plugins: ['dsh-a', 'dsh-b'],
      evidenceStrength: 'inferred',
    })
  })

  it('does not treat a shared event as a conflict', async () => {
    const a = await plugin('dsh-a', { events: ['session/start'] })
    const b = await plugin('dsh-b', { events: ['session/start'] })
    const result = await compose([a, b], { mode: 'static' })

    expect(result.report.verdict).toBe('pass')
    expect(result.report.conflicts).toEqual([])
  })

  it('finds a command registered by two plugins (object form)', async () => {
    const a = await plugin('dsh-a', { commands: ['deploy.run'] })
    const b = await plugin('dsh-b', { commands: ['deploy.run'] })
    const result = await compose([a, b], { mode: 'static' })

    expect(result.report.verdict).toBe('conflict')
    expect(result.report.conflicts).toContainEqual({
      kind: 'command',
      target: 'deploy.run',
      plugins: ['dsh-a', 'dsh-b'],
      evidenceStrength: 'inferred',
    })
  })

  it('reports a duplicated package name', async () => {
    const a = await plugin('same-name', { tools: ['a'] })
    const b = await plugin('same-name', { tools: ['b'] })
    const result = await compose([a, b], { mode: 'static' })

    expect(result.report.verdict).toBe('conflict')
    expect(result.report.conflicts.some((conflict) => conflict.kind === 'package')).toBe(true)
  })
})

describe('compose · mock', () => {
  it('observes a cross-plugin duplicate in a shared context', async () => {
    const a = await plugin('dsh-a', { tools: ['fs.read'] })
    const b = await plugin('dsh-b', { tools: ['fs.read'] })
    const result = await compose([a, b], { mode: 'mock' })

    expect(result.report.verdict).toBe('conflict')
    const conflict = result.report.conflicts.find(
      (item) => item.kind === 'tool' && item.target === 'fs.read',
    )
    expect(conflict?.plugins).toEqual(['dsh-a', 'dsh-b'])
    expect(conflict?.evidenceStrength).toBe('observed')
  })

  it('passes when the registration surfaces do not overlap', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'], commands: ['a.run'] })
    const b = await plugin('dsh-b', { tools: ['b.read'], commands: ['b.run'] })
    const result = await compose([a, b], { mode: 'mock' })

    expect(result.report.verdict).toBe('pass')
    expect(result.report.failures).toEqual([])
  })

  it('turns a failing apply() into a broken verdict', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'] })
    const b = await plugin('dsh-b', { fail: true })
    const result = await compose([a, b], { mode: 'mock' })

    expect(result.report.verdict).toBe('broken')
    expect(result.report.failures).toEqual([
      { plugin: 'dsh-b', message: expect.stringContaining('boom') },
    ])
  })

  it('reports a duplicated package name in mock mode', async () => {
    const a = await plugin('same-name', { tools: ['a.read'] })
    const b = await plugin('same-name', { tools: ['b.read'] })
    const result = await compose([a, b], { mode: 'mock' })

    expect(result.report.verdict).toBe('conflict')
    expect(result.report.conflicts.some((conflict) => conflict.kind === 'package')).toBe(true)
  })

  it('minimizes a failing set to the plugins that actually collide', async () => {
    const a = await plugin('dsh-a', { tools: ['fs.read'] })
    const b = await plugin('dsh-b', { tools: ['fs.read'] })
    const c = await plugin('dsh-c', { tools: ['c.only'] })
    const result = await compose([a, b, c], { mode: 'mock' })

    expect(result.report.verdict).toBe('conflict')
    expect(result.report.minimalFailing).toEqual(['dsh-a', 'dsh-b'])
  })

  it('grows a passing subset in input order', async () => {
    const a = await plugin('dsh-a', { tools: ['fs.read'] })
    const b = await plugin('dsh-b', { tools: ['fs.read'] })
    const c = await plugin('dsh-c', { tools: ['c.only'] })
    const result = await compose([a, b, c], { mode: 'mock', grow: true })

    expect(result.report.passingSubset).toEqual(['dsh-a', 'dsh-c'])
  })
})

describe('compose · real (guarded)', () => {
  it.skipIf(!realEnabled)(
    'loads two plugins in one real DSH profile',
    async () => {
      const result = await compose(
        [example('real-plugin'), example('real-child')],
        { mode: 'real', timeoutMs: 120_000, minimize: false },
      )
      expect(result.report.mode).toBe('real')
      expect(result.report.plugins).toHaveLength(2)
      expect(result.report.plugins.every((plugin) => plugin.applied)).toBe(true)
    },
    300_000,
  )
})

describe('compose · capabilities', () => {
  async function capabilityPlugin(): Promise<string> {
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-cap-'))
    dirs.push(dir)
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'cap-plugin',
        version: '1.0.0',
        main: 'index.cjs',
        dsh: { description: 'capability fixture', profile: 'web' },
      }),
      'utf8',
    )
    await writeFile(
      path.join(dir, 'index.cjs'),
      [
        `const fs = require('node:fs')`,
        `const os = require('node:os')`,
        `const path = require('node:path')`,
        `exports.apply = function apply(ctx) {`,
        `  fs.writeFileSync(path.join(os.tmpdir(), 'dshq-cap-proof.txt'), 'x')`,
        `  try { require('node:child_process').execSync(process.platform === 'win32' ? 'echo hi' : 'true') } catch {}`,
        `  process.env.DSHQ_CAP_TOKEN`,
        `  ctx.tools.register({ name: 'cap.tool' })`,
        `}`,
      ].join('\n'),
      'utf8',
    )
    return dir
  }

  it('observes fs and child_process access in mock', async () => {
    const dir = await capabilityPlugin()
    const analysis = await analyzePlugin(dir)
    const simulation = await simulatePlugins([analysis])
    const kinds = new Set(simulation.capabilities['cap-plugin'].map((cap) => cap.kind))
    expect(kinds.has('fs')).toBe(true)
    expect(kinds.has('process')).toBe(true)
  })

  it('exposes static env reads and spawn sites in static mode', async () => {
    const dir = await capabilityPlugin()
    const analysis = await analyzePlugin(dir)
    expect(analysis.envReads).toContain('DSHQ_CAP_TOKEN')
    const result = await compose([dir], { mode: 'static' })
    const kinds = new Set(result.report.plugins[0].capabilities.map((cap) => cap.kind))
    expect(kinds.has('env')).toBe(true)
    expect(kinds.has('process')).toBe(true)
  })

  it('doctor reports observed process execution', async () => {
    const dir = await capabilityPlugin()
    const result = await doctor({ pluginDir: dir, allowUntested: true })
    expect(
      result.findings.some((finding) => finding.ruleId === 'security/observed-spawn'),
    ).toBe(true)
  })
})

describe('sources', () => {
  it('resolves a local tarball into a temp directory and cleans up', async () => {
    const dir = await plugin('tarball-plugin', { tools: ['tarball.tool'] })
    const out = await mkdtemp(path.join(tmpdir(), 'dshq-pack-'))
    dirs.push(out)
    const { execa } = await import('execa')
    await execa('npm', ['pack', '--pack-destination', out, '--silent'], {
      cwd: dir,
      shell: process.platform === 'win32',
    })
    const { readdir } = await import('node:fs/promises')
    const tarball = path.join(out, (await readdir(out)).find((name) => name.endsWith('.tgz'))!)
    const sources = await resolvePluginSources([tarball])
    expect(sources[0].kind).toBe('tarball')
    expect(existsSync(path.join(sources[0].dir, 'package.json'))).toBe(true)
    await cleanupSources(sources)
    expect(existsSync(sources[0].dir)).toBe(false)
  })

  it('keeps local directories as-is', async () => {
    const dir = await plugin('plain-dir', { tools: ['plain.tool'] })
    const sources = await resolvePluginSources([dir])
    expect(sources[0].kind).toBe('dir')
    expect(sources[0].dir).toBe(path.resolve(dir))
    await cleanupSources(sources)
    expect(existsSync(dir)).toBe(true)
  })
})

describe('compose · security policy', () => {
  it('refuses in-process mock for remote sources', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'] })
    await expect(compose([a], { mode: 'mock', trust: 'remote' })).rejects.toBeInstanceOf(
      IsolationRefusedError,
    )
  })

  it('allows static for remote sources', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'] })
    const result = await compose([a], { mode: 'static', trust: 'remote' })
    expect(result.report.verdict).toBe('pass')
    expect(result.report.trust).toBe('remote')
    expect(result.report.assurance?.isolation).toBe('none')
  })

  it('refuses real for remote sources when isolation is disabled', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'] })
    await expect(
      compose([a], { mode: 'real', trust: 'remote', dsh: { isolation: 'none' } }),
    ).rejects.toBeInstanceOf(IsolationRefusedError)
  })

  it('reports in-process execution for local mock', async () => {
    const a = await plugin('dsh-a', { tools: ['a.read'] })
    const result = await compose([a], { mode: 'mock', trust: 'local' })
    expect(result.report.trust).toBe('local')
    expect(result.report.assurance?.isolation).toBe('in-process')
    expect(result.report.fallback).toBeUndefined()
  })
})

describe('compose · primitives', () => {
  it('staticConflicts reads the declaration surface only', async () => {
    const a = await analyzePlugin(await plugin('dsh-a', { tools: ['x'] }))
    const b = await analyzePlugin(await plugin('dsh-b', { tools: ['x'] }))
    expect(staticConflicts([a, b])).toHaveLength(1)
  })

  it('simulatePlugins attributes records to each plugin', async () => {
    const a = await analyzePlugin(await plugin('dsh-a', { tools: ['a.read'] }))
    const b = await analyzePlugin(await plugin('dsh-b', { tools: ['b.read'] }))
    const simulation = await simulatePlugins([a, b])
    const owners = new Set(simulation.ledger.records.map((record) => record.pluginId))
    expect(owners).toEqual(new Set(['dsh-a', 'dsh-b']))
  })

  it('ledgerConflicts ignores duplicates inside a single plugin', () => {
    const conflicts = ledgerConflicts({
      'dsh-a': {
        records: [
          { id: '1', pluginId: 'dsh-a', kind: 'tool', target: 'x', createdAt: 0, leaked: false, evidenceStrength: 'observed' },
          { id: '2', pluginId: 'dsh-a', kind: 'tool', target: 'x', createdAt: 0, leaked: false, evidenceStrength: 'observed' },
        ],
        loadOrder: [],
        unloadOrder: [],
        duplicateRegistrations: ['tool:x'],
        loadTimeMs: 0,
        unloadTimeMs: 0,
        activated: [],
        deactivated: [],
        errors: [],
      },
    })
    expect(conflicts).toEqual([])
  })
})

describe('compose · real duplicate registrations', () => {
  const analysis = (name: string, tools: string[]) =>
    ({
      manifest: { name },
      registrations: { tools, commands: [], services: [], ui: [], events: [] },
    }) as unknown as Parameters<typeof duplicateRegistrationConflicts>[1][number]

  const ledger = (kinds: Array<'tool' | 'command'>) =>
    ({
      records: kinds.map((kind, index) => ({
        id: String(index),
        pluginId: 'x',
        kind,
        target: `${kind}.register()`,
        createdAt: 0,
        leaked: false,
        evidenceStrength: 'observed' as const,
      })),
      loadOrder: [],
      unloadOrder: [],
      duplicateRegistrations: [],
      loadTimeMs: 0,
      unloadTimeMs: 0,
      activated: [],
      deactivated: [],
      errors: [],
    })

  const message = (target: string) =>
    `plugin failed to activate: dshq-target-1 (dsh-b): Error: tool "${target}" is already registered (for a per-agent variant, register through that agent's \`agent.ctx\` instead)`

  it('turns a duplicate-registration failure into an observed conflict', () => {
    const result = duplicateRegistrationConflicts(
      [{ plugin: 'dsh-b', message: message('fs.read') }],
      [analysis('dsh-a', ['fs.read']), analysis('dsh-b', ['fs.read'])],
    )

    expect(result.conflicts).toEqual([
      {
        kind: 'tool',
        target: 'fs.read',
        plugins: ['dsh-a', 'dsh-b'],
        evidenceStrength: 'observed',
      },
    ])
    expect(result.remaining).toEqual([])
    expect(result.explained.get('dsh-b')).toContain('fs.read')
  })

  it('falls back to register effects when the name is dynamic', () => {
    const result = duplicateRegistrationConflicts(
      [{ plugin: 'dsh-b', message: message('dyn.tool') }],
      [analysis('dsh-a', []), analysis('dsh-b', [])],
      { 'dsh-a': ledger(['tool']), 'dsh-b': ledger([]) },
    )

    expect(result.conflicts).toEqual([
      {
        kind: 'tool',
        target: 'dyn.tool',
        plugins: ['dsh-a', 'dsh-b'],
        evidenceStrength: 'observed',
      },
    ])
  })

  it('keeps a self-duplicate as a plain failure', () => {
    const result = duplicateRegistrationConflicts(
      [{ plugin: 'dsh-a', message: message('dyn.tool') }],
      [analysis('dsh-a', [])],
    )

    expect(result.conflicts).toEqual([])
    expect(result.remaining).toHaveLength(1)
  })

  it('does not touch unrelated activation failures', () => {
    const result = duplicateRegistrationConflicts(
      [{ plugin: 'dsh-b', message: 'plugin failed to activate: boom: deliberate' }],
      [analysis('dsh-a', ['a.read']), analysis('dsh-b', ['b.read'])],
    )

    expect(result.conflicts).toEqual([])
    expect(result.remaining).toHaveLength(1)
  })
})
