import pc from 'picocolors'
import type {
  DoctorResult,
  MatrixEntry,
  ProfileBucket,
  Report,
  ScenarioResult,
} from '@dshq/core'
import { formatMs } from '@dshq/core'

const badgeColor = (badge: Report['badge']) =>
  badge === 'clean' ? pc.green(badge) : badge === 'warning' ? pc.yellow(badge) : pc.red(badge)

const severityColor = (severity: string) =>
  severity === 'error' ? pc.red(severity) : severity === 'warn' ? pc.yellow(severity) : pc.cyan(severity)

export function printDoctorSummary(result: DoctorResult): void {
  const { report } = result
  const findings = report.findings
  const errors = findings.filter((f) => f.severity === 'error').length
  const warnings = findings.filter((f) => f.severity === 'warn').length
  const infos = findings.filter((f) => f.severity === 'info').length

  console.log('')
  console.log(`${pc.bold('dshq')}  ${pc.bold(report.plugin.name)}@${report.plugin.version}`)
  console.log(
    `score ${pc.bold(String(report.score))} / ${badgeColor(report.badge)}   ` +
      `DSH ${report.environment.dshVersion}   ${report.environment.os}`,
  )
  console.log(
    `nodes ${report.stats?.nodes ?? report.graph.nodes.length}  ` +
      `effects ${report.stats?.effects ?? report.effects.length}  ` +
      `leaked ${report.stats?.leaked ?? 0}  ` +
      `load ${formatMs(report.stats?.loadTimeMs ?? 0)}`,
  )
  console.log(
    `${pc.red(`${errors} errors`)}  ${pc.yellow(`${warnings} warnings`)}  ${pc.cyan(`${infos} info`)}`,
  )
  console.log('')

  for (const finding of findings.slice(0, 20)) {
    const where = finding.file ? pc.dim(` ${finding.file}:${finding.line ?? 0}`) : ''
    console.log(`  ${severityColor(finding.severity).padEnd(7)} ${pc.dim(finding.ruleId)}  ${finding.message}${where}`)
    if (finding.fix) console.log(`         ${pc.dim(`→ ${finding.fix}`)}`)
  }
  if (findings.length > 20) console.log(pc.dim(`  … ${findings.length - 20} more`))

  const accepted = report.accepted ?? []
  if (accepted.length) {
    console.log('')
    console.log(
      pc.dim(
        `${accepted.length} 条发现已声明接受（${report.acceptSource ?? 'accept'}），不计分：`,
      ),
    )
    for (const finding of accepted.slice(0, 10)) {
      console.log(pc.dim(`  ${finding.ruleId}  ${finding.message}`))
    }
    if (accepted.length > 10) console.log(pc.dim(`  … ${accepted.length - 10} more`))
  }
  console.log('')
}

export function printScenarioResults(results: ScenarioResult[]): void {
  console.log('')
  for (const result of results) {
    const status = result.passed ? pc.green('PASS') : pc.red('FAIL')
    console.log(`${status}  ${result.name}  ${pc.dim(`${result.durationMs}ms`)}`)
    for (const assertion of result.assertions) {
      console.log(`  ${assertion.passed ? pc.green('✓') : pc.red('✗')} ${assertion.message}`)
    }
  }
  const passed = results.filter((r) => r.passed).length
  console.log('')
  console.log(`${passed}/${results.length} scenarios passed`)
  console.log('')
}

export function printMatrix(entries: MatrixEntry[]): void {
  console.log('')
  for (const entry of entries) {
    const status = entry.loaded ? pc.green('loaded') : pc.red('failed')
    console.log(`  DSH ${entry.dshVersion.padEnd(10)} ${status}  ${pc.dim(`${entry.node} / ${entry.os}`)}`)
    if (entry.error) console.log(pc.dim(`    ${entry.error}`))
  }
  console.log('')
}

export function printProfile(buckets: ProfileBucket[]): void {
  console.log('')
  const header = ['kind', 'name', 'count', 'total', 'avg', 'tokens', 'cost']
  console.log(
    pc.dim(
      `${header[0].padEnd(8)} ${header[1].padEnd(26)} ${header[2].padStart(5)} ${header[3].padStart(9)} ${header[4].padStart(8)} ${header[5].padStart(8)} ${header[6].padStart(8)}`,
    ),
  )
  for (const bucket of buckets) {
    console.log(
      `${bucket.kind.padEnd(8)} ${bucket.key.split(':').slice(1).join(':').slice(0, 26).padEnd(26)} ` +
        `${String(bucket.count).padStart(5)} ${formatMs(bucket.totalMs).padStart(9)} ` +
        `${formatMs(bucket.avgMs).padStart(8)} ${String(bucket.tokens).padStart(8)} ${bucket.cost.toFixed(4).padStart(8)}`,
    )
  }
  console.log('')
}

export function printError(message: string): void {
  console.error(pc.red(`dshq: ${message}`))
}
