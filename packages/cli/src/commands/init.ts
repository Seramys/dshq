import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface InitCliOptions {
  force?: boolean
  name?: string
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'dsh-plugin'
}

const INDEX_JS = (name: string): string => `export const name = '${name}'
export const inject = ['tools']

export function apply(ctx) {
  ctx.tools.register({
    name: '${name.replace(/-/g, '_')}_ping',
    description: 'Ping ${name}. Replace this with a real tool.',
    parameters: {},
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async () => ({ ok: true, plugin: '${name}' }),
  })
}
`

const README = (name: string): string => `# ${name}

A DSH plugin scaffolded by dshq.

\`\`\`bash
dshq doctor --plugin .
dshq test:contract --plugin .
dshq publish:check --plugin .
\`\`\`
`

const WORKFLOW = `name: dshq

on:
  push:
    branches: [main]
  pull_request:

jobs:
  doctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npx @dshq/cli doctor --plugin . --allow-untested
      - run: npx @dshq/cli test:contract --plugin .
`

/**
 * `dshq init [dir]`：生成一个能立刻通过 doctor 与契约测试的插件骨架。
 *
 * 默认生成纯 JS（不需要构建步骤），保证 `doctor --plugin .` 开箱即跑。
 */
export async function initCommand(target: string, options: InitCliOptions): Promise<void> {
  try {
    const dir = path.resolve(target)
    if (existsSync(dir)) {
      const entries = (await readdir(dir)).filter((entry) => entry !== '.git')
      if (entries.length && !options.force) {
        throw new Error(`目录非空：${dir}（加 --force 覆盖）`)
      }
    }
    const name = slug(options.name ?? path.basename(dir))
    await mkdir(path.join(dir, 'src'), { recursive: true })

    await writeFile(
      path.join(dir, 'package.json'),
      `${JSON.stringify(
        {
          name,
          version: '0.1.0',
          type: 'module',
          main: 'index.js',
          description: `${name} — a DSH plugin.`,
          dsh: { description: `${name} — a DSH plugin.`, profile: 'web' },
          engines: { dsh: '>=0.2.0' },
          scripts: {
            doctor: 'dshq doctor --plugin .',
            contract: 'dshq test:contract --plugin .',
          },
        },
        null,
        2,
      )}\n`,
      'utf8',
    )
    await writeFile(path.join(dir, 'index.js'), INDEX_JS(name), 'utf8')
    await writeFile(path.join(dir, 'README.md'), README(name), 'utf8')
    await mkdir(path.join(dir, '.github', 'workflows'), { recursive: true })
    await writeFile(path.join(dir, '.github', 'workflows', 'dshq.yml'), WORKFLOW, 'utf8')

    console.log('')
    console.log(`${pc.green('created')} ${dir}`)
    console.log(`  package.json · index.js · README.md · .github/workflows/dshq.yml`)
    console.log('')
    console.log(pc.dim('下一步：'))
    console.log(`  cd ${path.relative(process.cwd(), dir) || '.'}`)
    console.log('  dshq dev')
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
