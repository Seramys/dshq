import path from 'node:path'
import pc from 'picocolors'
import { doctor } from '@dshq/core'
import { printError, printMatrix } from '../lib/output.js'
import { saveJson } from '../lib/report.js'

export interface MatrixCliOptions {
  plugin?: string
  dsh?: string
  json?: boolean
  out?: string
  real?: boolean
  runtimeMode?: string
  dshBin?: string
  dshCommand?: string
  dshCache?: string
  keepTemp?: boolean
  timeout?: string
}

export async function matrixCommand(options: MatrixCliOptions): Promise<void> {
  try {
    const versions = (options.dsh ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    if (!versions.length) throw new Error('missing --dsh <versions>')
    const runtime = options.real
      ? 'dsh'
      : options.runtimeMode === 'auto' || options.runtimeMode === 'dsh'
        ? options.runtimeMode
        : 'mock'
    const timeoutMs = options.timeout ? Number(options.timeout) : undefined
    if (runtime === 'dsh' && !options.json) {
      console.error(pc.dim('dshq: preparing real DSH matrix…'))
    }
    const result = await doctor({
      pluginDir: path.resolve(options.plugin ?? '.'),
      matrixVersions: versions,
      dshVersion: versions[versions.length - 1],
      profile: 'web',
      runtime,
      dshBin: options.dshBin,
      dshCommand: options.dshCommand,
      dshCacheDir: options.dshCache,
      keepTemp: options.keepTemp,
      timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : undefined,
    })
    if (options.json) {
      console.log(JSON.stringify(result.report.matrix ?? [], null, 2))
    } else {
      printMatrix(result.report.matrix ?? [])
    }
    if (options.out) {
      const file = await saveJson(options.out, result.report)
      if (!options.json) console.log(`report → ${file}`)
    }
    if ((result.report.matrix ?? []).some((entry) => !entry.loaded)) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
