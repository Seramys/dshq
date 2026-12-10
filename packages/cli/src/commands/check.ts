import pc from 'picocolors'
import { doctor, scanProfile, type DoctorOptions, type Report } from '@dshq/core'
import { resolveIsolation } from '../lib/isolation.js'
import { printError } from '../lib/output.js'
import { saveJson } from '../lib/report.js'

export interface CheckCliOptions {
  home?: string
  profile?: string
  json?: boolean
  out?: string
  real?: boolean
  runtimeMode?: string
  dshBin?: string
  dshCommand?: string
  dshCache?: string
  keepTemp?: boolean
  timeout?: string
  sandbox?: boolean
  isolation?: string
  allowUntested?: boolean
  strict?: boolean
  allowNetwork?: boolean
  matrix?: string
  includeCore?: boolean
  failOn?: string
}

function badge(report: Report): string {
  const text = `${String(report.score).padStart(3)} ${report.badge}`
  return report.badge === 'clean'
    ? pc.green(text)
    : report.badge === 'warning'
      ? pc.yellow(text)
      : pc.red(text)
}

export async function checkCommand(options: CheckCliOptions): Promise<void> {
  try {
    const scan = await scanProfile({
      home: options.home,
      profile: options.profile,
      includeCore: options.includeCore,
    })

    if (!scan.plugins.length) {
      printError(
        `no third-party plugins found in profile "${scan.profile}" (${scan.profileDir}). Install one with: dsh plugin --profile ${scan.profile} add <package>`,
      )
      process.exitCode = 1
      return
    }

    const runtime =
      options.real || options.runtimeMode === 'dsh'
        ? 'dsh'
        : options.runtimeMode === 'auto'
          ? 'auto'
          : 'mock'
    const timeoutMs = options.timeout ? Number(options.timeout) : undefined
    const matrixVersions = options.matrix
      ? options.matrix
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      : undefined

    if (runtime === 'dsh' && !options.json) {
      console.error(pc.dim(`dshq: checking ${scan.plugins.length} plugin(s) with a real DSH runtime…`))
    }

    const reports: Report[] = []
    for (const plugin of scan.plugins) {
      if (!options.json) {
        console.error(pc.dim(`  checking ${plugin.name}…`))
      }
      const doctorOptions: DoctorOptions = {
        pluginDir: plugin.dir,
        profile: scan.profile,
        runtime,
        allowUntested: options.allowUntested,
        strict: options.strict,
        allowNetwork: options.allowNetwork,
        dshBin: options.dshBin,
        dshCommand: options.dshCommand,
        dshCacheDir: options.dshCache,
        keepTemp: options.keepTemp,
        timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : undefined,
        matrixVersions,
        isolation: resolveIsolation(options),
      }
      try {
        const result = await doctor(doctorOptions)
        reports.push(result.report)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!options.json) console.error(pc.red(`  ${plugin.name}: ${message}`))
        reports.push({
          schemaVersion: 1,
          id: `rep_error_${plugin.name}`,
          plugin: { name: plugin.name, version: '0.0.0', path: plugin.dir },
          environment: { dshVersion: 'unknown', node: process.version, os: process.platform },
          isolation: 'best-effort',
          runtime: 'mock',
          score: 0,
          badge: 'broken',
          coverage: {
            correctness: 'tested',
            compatibility: 'untested',
            performance: 'tested',
            security: 'tested',
          },
          graph: { nodes: [], edges: [] },
          effects: [],
          scenarios: [],
          findings: [
            {
              ruleId: 'runtime/dshq',
              severity: 'error',
              evidenceStrength: 'observed',
              message,
              target: plugin.name,
            },
          ],
          generatedAt: new Date().toISOString(),
        })
      }
    }

    if (options.json) {
      console.log(JSON.stringify(reports, null, 2))
    } else {
      console.log('')
      console.log(`${pc.bold('dshq check')}  profile ${pc.bold(scan.profile)}  ${pc.dim(scan.profileDir)}`)
      console.log('')
      const width = Math.max(...reports.map((report) => report.plugin.name.length), 10)
      for (const report of reports) {
        const errors = report.findings.filter((item) => item.severity === 'error').length
        const warnings = report.findings.filter((item) => item.severity === 'warn').length
        console.log(
          `  ${report.plugin.name.padEnd(width)}  ${badge(report)}  ` +
            `${String(errors).padStart(2)} err  ${String(warnings).padStart(2)} warn  ` +
            `${String(report.stats?.effects ?? report.effects.length).padStart(3)} effects`,
        )
      }
      const avg = Math.round(reports.reduce((sum, report) => sum + report.score, 0) / reports.length)
      const clean = reports.filter((report) => report.badge === 'clean').length
      console.log('')
      console.log(`  ${reports.length} plugins · avg ${avg} · ${clean} clean`)
      console.log('')
    }

    if (options.out) {
      const file = await saveJson(options.out, reports)
      if (!options.json) console.log(`reports → ${file}`)
    }

    const failOn = options.failOn ?? 'error'
    if (failOn !== 'never') {
      const hasError = reports.some((report) =>
        report.findings.some((item) => item.severity === 'error'),
      )
      const hasWarn = reports.some((report) =>
        report.findings.some((item) => item.severity === 'warn'),
      )
      if (failOn === 'error' && hasError) process.exitCode = 1
      if (failOn === 'warning' && (hasError || hasWarn)) process.exitCode = 1
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
