import { renderBadge } from '@dshq/core'
import { printError } from '../lib/output.js'
import { loadReport, saveText } from '../lib/report.js'

export interface BadgeCliOptions {
  report?: string
  out?: string
  /** 配置了 registry 时，打印可直接贴进 README 的托管地址。 */
  registry?: string
}

/**
 * 徽章有两种来源，优先级不同：
 *
 * 1. registry 托管（`GET /badge/<plugin>.svg`）——每次 CI 发布报告后自动变，
 *    README 永远显示最新分数。配置了 registry 时优先用它。
 * 2. 本地渲染的 SVG——只有在没有 registry 时才落盘。
 *
 * 落盘的文件会停在生成那一刻的数字，所以这里会明确提示不要提交进仓库。
 */
export async function badgeCommand(options: BadgeCliOptions): Promise<void> {
  try {
    if (!options.report) throw new Error('missing --report <file>')
    const report = await loadReport(options.report)
    const registry = options.registry ?? process.env.DSHQ_REGISTRY_URL

    if (registry) {
      const base = registry.replace(/\/+$/, '')
      const url = `${base}/badge/${encodeURIComponent(report.plugin.name)}.svg`
      console.log(`badge → ${url}`)
      console.log('')
      console.log('README 里引用这个地址（registry 每次收到新报告都会更新它）：')
      console.log(`  [![dshq ${report.score} ${report.badge}]](${url})`)
      return
    }

    const svg = renderBadge(report)
    const out = options.out ?? 'dshq-badge.svg'
    const file = await saveText(out, svg)
    console.log(`badge → ${file}`)
    console.log('')
    console.log('注意：这个文件是生成时刻的快照，不要提交进仓库。')
    console.log('让它保持最新，二选一：')
    console.log('  - 配置 registry，引用 /badge/<plugin>.svg（见 dshq badge --registry <url>）')
    console.log('  - 用 Seramys/dshq/.github/workflows/badge.yml，每次 CI 重新生成到 gh-pages')
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
