import path from 'node:path'
import pc from 'picocolors'
import { detectSandbox, doctor, loadScenarios } from '@dshq/core'
import { resolveIsolation } from '../lib/isolation.js'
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
  isolation?: string
  accept?: string[]
  profileTemplate?: string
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
    const isolation = resolveIsolation(options)
    if (isolation !== 'best-effort' && runtime !== 'dsh' && runtime !== 'auto') {
      console.error(pc.yellow('dshq: --sandbox / --isolation 需要真实 DSH 运行时（--real 或 --runtime-mode dsh）'))
    }
    // 显式指定的后端先查一次：不可用就立刻报错，别开始跑才发现。
    // auto 不预检——适配器本来就要走一遍阶梯，预检会让每次真实运行探测两遍。
    if ((isolation === 'docker' || isolation === 'wsl') && (runtime === 'dsh' || runtime === 'auto')) {
      const availability = await detectSandbox({ backend: isolation, timeoutMs: 20_000 })
      if (!availability.available) {
        throw new Error(
          `${isolation} 不可用：${availability.reason ?? '原因未知'}。请先启动/安装，或改用 --isolation auto（自动阶梯）或 --isolation best-effort。`,
        )
      }
      if (!options.json) {
        console.error(
          pc.dim(
            `dshq: sandbox ${availability.backend}${
              availability.distro ? ` (${availability.distro})` : ''
            }`,
          ),
        )
      }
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
      isolation,
      profileTemplate: options.profileTemplate as
        | 'web'
        | 'headless'
        | 'acp'
        | 'sdk'
        | 'sdk-minimal'
        | undefined,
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
