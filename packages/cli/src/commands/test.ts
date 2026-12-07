import path from 'node:path'
import { analyzePlugin, loadScenarios, runScenarios } from '@dshq/core'
import { printError, printScenarioResults } from '../lib/output.js'

export interface TestCliOptions {
  plugin?: string
  scenario?: string
  json?: boolean
}

export async function testCommand(options: TestCliOptions): Promise<void> {
  try {
    if (!options.scenario) {
      throw new Error('missing --scenario <glob>')
    }
    const pluginDir = path.resolve(options.plugin ?? '.')
    const analysis = await analyzePlugin(pluginDir)
    const scenarios = await loadScenarios(options.scenario, process.cwd())
    const results = runScenarios(analysis, scenarios)

    if (options.json) {
      console.log(JSON.stringify({ plugin: analysis.manifest.name, results }, null, 2))
    } else {
      printScenarioResults(results)
    }
    if (results.some((result) => !result.passed)) process.exitCode = 1
    if (!results.length) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
