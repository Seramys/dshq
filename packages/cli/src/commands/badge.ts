import { renderBadge } from '@dshq/core'
import { printError } from '../lib/output.js'
import { loadReport, saveText } from '../lib/report.js'

export interface BadgeCliOptions {
  report?: string
  out?: string
}

export async function badgeCommand(options: BadgeCliOptions): Promise<void> {
  try {
    if (!options.report) throw new Error('missing --report <file>')
    const report = await loadReport(options.report)
    const svg = renderBadge(report)
    const out = options.out ?? 'dshq-badge.svg'
    const file = await saveText(out, svg)
    console.log(`badge → ${file}`)
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
