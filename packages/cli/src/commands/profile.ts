import { profileScenarios, totalCost } from '@dshq/core'
import { printError, printProfile } from '../lib/output.js'
import { loadReport } from '../lib/report.js'

export interface ProfileCliOptions {
  report?: string
  json?: boolean
  top?: string
}

export async function profileCommand(options: ProfileCliOptions): Promise<void> {
  try {
    if (!options.report) throw new Error('missing --report <file>')
    const report = await loadReport(options.report)
    const buckets = profileScenarios(report.scenarios)
    const top = options.top ? Number(options.top) : 20
    const limited = buckets.slice(0, Number.isFinite(top) ? top : 20)

    if (options.json) {
      console.log(
        JSON.stringify(
          { plugin: report.plugin, cost: totalCost(report.scenarios), buckets: limited },
          null,
          2,
        ),
      )
    } else {
      printProfile(limited)
      console.log(`total cost ≈ ${totalCost(report.scenarios).toFixed(4)}`)
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
