import path from 'node:path'
import pc from 'picocolors'
import { doctor, loadScenarios } from '@dshq/core'
import { printDoctorSummary, printError } from '../lib/output.js'
import { saveJson } from '../lib/report.js'

export interface DoctorCliOptions {
  plugin?: string
  profile?: string
  json?: boolean
  out?: string
  runtime?: boolean
  real?: boolean
  runtimeMode?: string
  dshBin?: string
  dshCommand?: string
  dshCache?: string
  keepTemp?: boolean
  timeout?: string
  strict?: boolean
  allowNetwork?: boolean
  allowUntested?: boolean
  matrix?: string
  scenario?: string
  dshVersion?: string
  sandbox?: boolean
  accept?: string[]
}

export async function doctorCommand(options: DoctorCliOptions): Promise<void> {
  try {
    const pluginDir = path.resolve(options.plugin ?? '.')
    const scenarios = options.scenario
      ? await loadScenarios(options.scenario, process.cwd())
      : undefined
    const runtime = options.real
      ? 'dsh'
      : options.runtimeMode === 'auto' || options.runtimeMode === 'dsh'
        ? options.runtimeMode
        : 'mock'
    const timeoutMs = options.timeout ? Number(options.timeout) : undefined

    if (runtime === 'dsh' && !options.json) {
      console.error(pc.dim('dshq: preparing a real DSH runtime…'))
    }
    if (options.sandbox && runtime !== 'dsh' && runtime !== 'auto') {
      console.error(pc.yellow('dshq: --sandbox 需要真实 DSH 运行时（--real 或 --runtime-mode dsh）'))
    }

    const result = await doctor({
      pluginDir,
      profile: options.profile ?? 'web',
      strict: options.strict,
      allowNetwork: options.allowNetwork,
      allowUntested: options.allowUntested,
      accept: options.accept,
      skipRuntime: options.runtime === false,
      dshVersion: options.dshVersion,
      scenarios,
      matrixVersions: options.matrix
        ? options.matrix
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean)
        : undefined,
      isolation: options.sandbox ? 'sandbox' : 'best-effort',
      runtime,
      dshBin: options.dshBin,
      dshCommand: options.dshCommand,
      dshCacheDir: options.dshCache,
      keepTemp: options.keepTemp,
      timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : undefined,
    })

    if (options.json) {
      console.log(JSON.stringify(result.report, null, 2))
    } else {
      printDoctorSummary(result)
    }

    if (options.out) {
      const file = await saveJson(options.out, result.report)
      if (!options.json) console.log(`report → ${file}`)
    }

    const hasError = result.findings.some(
      (item) => item.severity === 'error' && item.evidenceStrength === 'observed',
    )
    if (hasError) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
