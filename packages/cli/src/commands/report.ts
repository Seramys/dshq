import { renderHtml } from '@dshq/core'
import { printError } from '../lib/output.js'
import { loadReport, saveText } from '../lib/report.js'

export interface ReportCliOptions {
  report?: string
  out?: string
}

export async function reportCommand(options: ReportCliOptions): Promise<void> {
  try {
    if (!options.report) throw new Error('missing --report <file>')
    const report = await loadReport(options.report)
    const html = renderHtml(report)
    const out = options.out ?? options.report.replace(/\.json$/i, '') + '.html'
    const file = await saveText(out, html)
    console.log(`html report → ${file}`)
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
