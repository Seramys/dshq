import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface ComposeRecommendCliOptions {
  plugins?: string
  registry?: string
  token?: string
  json?: boolean
  limit?: string
}

interface ComposeSummary {
  id: string
  receivedAt: string
  verdict: string
  mode: string
  trust?: string
  plugins: string[]
  dshVersions: string[]
}

/**
 * `dshq compose-recommend --plugins a,b`：在 registry 里找包含这些插件的
 * 已验证组合，按「精确集合 > pass > 最新」排序，输出可复用的命令。
 */
export async function composeRecommendCommand(options: ComposeRecommendCliOptions): Promise<void> {
  const wanted = (options.plugins ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!wanted.length) {
    printError('缺少 --plugins a,b')
    process.exitCode = 2
    return
  }

  const base = (options.registry ?? 'http://127.0.0.1:4323').replace(/\/+$/, '')
  const token = options.token ?? process.env.DSHQ_REGISTRY_TOKEN
  try {
    const response = await fetch(
      `${base}/api/compose?plugins=${encodeURIComponent(wanted.join(','))}`,
      {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      },
    )
    if (!response.ok) throw new Error(`registry HTTP ${response.status}`)
    const summaries = (await response.json()) as ComposeSummary[]
    const limit = Math.max(1, Number(options.limit ?? 5) || 5)
    const ranked = summaries
      .map((item) => {
        const exact = item.plugins.length === wanted.length
        const pass = item.verdict === 'pass'
        return { item, score: (exact ? 0 : 2) + (pass ? 0 : 1) }
      })
      .sort((a, b) => a.score - b.score || b.item.receivedAt.localeCompare(a.item.receivedAt))
      .slice(0, limit)

    if (options.json) {
      console.log(JSON.stringify(ranked.map((entry) => entry.item), null, 2))
    } else if (!ranked.length) {
      console.log('registry 里没有包含这组插件的组合报告。')
    } else {
      console.log('')
      console.log(`${pc.bold('dshq compose-recommend')}  ${wanted.join(', ')}`)
      console.log('')
      for (const { item } of ranked) {
        const verdict = item.verdict === 'pass' ? pc.green('pass') : pc.red(item.verdict)
        console.log(
          `${verdict}  ${item.plugins.join(', ')}${item.dshVersions.length ? `  @ ${item.dshVersions.join(', ')}` : ''}`,
        )
        console.log(
          pc.dim(
            `      ${base}/compose/${item.id}  ·  ${item.mode}  ·  ${item.receivedAt.slice(0, 10)}`,
          ),
        )
      }
      console.log('')
      console.log(pc.dim('复用：把上面的插件名加上 npm: 前缀传给 dshq compose'))
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
