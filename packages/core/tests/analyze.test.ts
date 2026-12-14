import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzePlugin } from '../src/analyze.js'
import { findCycles } from '../src/graph.js'

const example = (name: string) =>
  fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url))

describe('analyzePlugin', () => {
  it('finds tools, services, events and injections', async () => {
    const analysis = await analyzePlugin(example('clean-plugin'))
    expect(analysis.registrations.tools).toContain('get_weather')
    expect(analysis.provided).toContain('weatherService')
    expect(analysis.registrations.events).toContain('weather/refresh')
    expect(analysis.injections).toContain('tools')
    expect(analysis.graph.nodes.some((node) => node.kind === 'tool')).toBe(true)
  })

  it('detects a self dependency cycle', async () => {
    const analysis = await analyzePlugin(example('broken-plugin'))
    const cycles = findCycles(analysis.graph)
    expect(cycles.length).toBeGreaterThan(0)
  })

  it('detects leak risks and spawn sites', async () => {
    const analysis = await analyzePlugin(example('leaky-plugin'))
    expect(analysis.leakRisks.some((risk) => risk.kind === 'timer')).toBe(true)
    expect(analysis.leakRisks.some((risk) => risk.kind === 'global')).toBe(true)
  })
})

describe('spawn detection', () => {
  it('recognizes execSync / spawnSync as process spawns', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-spawn-sync-'))
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'spawn-sync-fixture', main: 'index.js' }),
      'utf8',
    )
    await writeFile(
      path.join(dir, 'index.js'),
      [
        `import { execSync } from 'node:child_process'`,
        `export function apply(ctx) {`,
        `  execSync('whoami')`,
        `  ctx.tools.register({ name: 'x' })`,
        `}`,
      ].join('\n'),
      'utf8',
    )
    const analysis = await analyzePlugin(dir)
    expect(analysis.spawns.some((site) => /execSync/.test(site.snippet))).toBe(true)
  })
})

describe('scanPluginName with minified bundles', () => {
  it('reads the local binding behind `X as name`', async () => {
    const { analyzePlugin } = await import('../src/analyze.js')
    const { mkdtemp, writeFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-name-'))
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'dsh-cost-meter', main: 'index.js' }), 'utf8')
    await writeFile(
      path.join(dir, 'index.js'),
      'var Tt="cost-meter";function Mt(e){}export{kt as Config,Mt as apply,Tt as name};\n',
      'utf8',
    )
    const analysis = await analyzePlugin(dir)
    expect(analysis.pluginName).toBe('cost-meter')
  })
})

describe('scanPluginName keeps the unminified shape', () => {
  const scan = async (code: string) => {
    const { analyzePlugin } = await import('../src/analyze.js')
    const { mkdtemp, writeFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const dir = await mkdtemp(path.join(tmpdir(), 'dshq-name2-'))
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'pkg', main: 'index.js' }), 'utf8')
    await writeFile(path.join(dir, 'index.js'), code, 'utf8')
    return (await analyzePlugin(dir)).pluginName
  }

  it('reads `export { name }` without an alias', async () => {
    expect(await scan('const name="plain";export{name};\n')).toBe('plain')
  })

  it('reads `var name` re-exported as itself', async () => {
    expect(await scan('var name="b";export{name as name};\n')).toBe('b')
  })

  it('ignores a template literal (generator source, not a real name)', async () => {
    // `dshq init` 生成的骨架里就有 `export const name = '${name}'`；
    // 把它当成插件名会让按名字匹配全部错位。
    expect(await scan('export const name = `${name}`\nexport function apply(){}\n')).toBeUndefined()
    expect(await scan('var name = `${name}`;\nexport{name};\n')).toBeUndefined()
  })
})
