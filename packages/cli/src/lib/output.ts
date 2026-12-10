import pc from 'picocolors'
import type {
  CompositionReport,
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
    const status = entry.loaded
      ? pc.green('loaded')
      : entry.incompatible
        ? pc.dim('skipped (engines.dsh)')
        : entry.blocked
          ? pc.yellow('blocked')
          : pc.red('failed')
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

export function printCompose(report: CompositionReport): void {
  const verdictColor = (verdict: CompositionReport['verdict']) =>
    verdict === 'pass'
      ? pc.green(verdict)
      : verdict === 'degraded'
        ? pc.yellow(verdict)
        : pc.red(verdict)

  console.log('')
  console.log(
    `${pc.bold('dshq compose')}  ${report.mode} · ${report.plugins.length} plugins · ${formatMs(
      report.durationMs,
    )}`,
  )
  console.log(`verdict ${verdictColor(report.verdict)}`)
  if (report.trust) {
    const isolation = report.assurance
      ? ` · isolation ${report.assurance.isolation}${
          report.assurance.trustBoundary ? ` (${report.assurance.trustBoundary})` : ''
        }`
      : ''
    console.log(pc.dim(`trust    ${report.trust}${isolation}`))
  }
  if (report.fallback?.occurred) {
    console.log(
      pc.yellow(
        `fallback ${report.fallback.policy}${report.fallback.reason ? ` · ${report.fallback.reason}` : ''}`,
      ),
    )
  }
  if (report.target) {
    console.log(
      pc.dim(
        `target   DSH ${report.target.dshVersion} · ${report.target.sandbox ?? report.target.isolation}`,
      ),
    )
    if (report.target.sandboxFallback) {
      console.log(pc.yellow(`warning  沙箱不可用，已退回 best-effort：${report.target.sandboxFallback}`))
    }
  }
  console.log('')

  for (const plugin of report.plugins) {
    const state = plugin.blocked
      ? pc.yellow('blocked')
      : plugin.applied
        ? pc.green('ok')
        : pc.red('failed')
    console.log(
      `  ${state}  ${pc.bold(plugin.name)}${plugin.version ? `@${plugin.version}` : ''}` +
        `  effects ${plugin.records}  leaked ${plugin.leaked}`,
    )
    if (plugin.error) console.log(`      ${pc.red(plugin.error)}`)
    if (plugin.blockedReason) console.log(`      ${pc.yellow(plugin.blockedReason)}`)
    if (plugin.capabilities.length) {
      const byKind = new Map<string, number>()
      for (const capability of plugin.capabilities) {
        byKind.set(capability.kind, (byKind.get(capability.kind) ?? 0) + capability.count)
      }
      const summary = [...byKind]
        .map(([kind, count]) => `${kind}×${count}`)
        .join('  ')
      console.log(`      ${pc.dim(`capabilities: ${summary}`)}`)
      for (const capability of plugin.capabilities) {
        if (capability.kind === 'process' || capability.kind === 'net') {
          console.log(`      ${pc.yellow(`${capability.kind}: ${capability.target}`)}`)
        }
      }
    }
  }

  if (report.conflicts.length) {
    console.log('')
    console.log(pc.bold('conflicts'))
    for (const conflict of report.conflicts) {
      console.log(
        `  ${pc.yellow(conflict.kind)} ${conflict.target}  ← ${conflict.plugins.join(', ')}` +
          (conflict.evidenceStrength === 'inferred' ? pc.dim(' (inferred)') : ''),
      )
    }
  }

  if (report.failures.length) {
    console.log('')
    console.log(pc.bold('failures'))
    for (const failure of report.failures) {
      console.log(`  ${pc.red(failure.plugin)}: ${failure.message}`)
    }
  }

  if (report.serviceLayers?.length) {
    const LABEL: Record<string, string> = {
      'L1-base': '底座已有',
      'L2-package': '单包',
      'L3-bundle': 'bundle',
      'L4-fake': 'fake',
      missing: '缺失',
    }
    console.log('')
    console.log(pc.bold('服务补齐'))
    for (const decision of report.serviceLayers) {
      const label = LABEL[decision.layer] ?? decision.layer
      const color =
        decision.layer === 'L1-base' || decision.layer === 'L2-package'
          ? pc.green
          : decision.layer === 'L3-bundle'
            ? pc.yellow
            : pc.red
      const target = decision.chosen ? ` ← ${decision.chosen.replace('@deepseek-ai/', '')}` : ''
      console.log(`  ${decision.service.padEnd(16)} ${color(label)}${target}  ${pc.dim(decision.reason)}`)
    }
  }

  if (report.advice?.edges?.length) {
    console.log('')
    console.log(pc.bold('冲突图建议'))
    for (const edge of report.advice.edges.slice(0, 10)) {
      console.log(`  ${edge.a} ↔ ${edge.b}  ${pc.dim(`${edge.kind}:${edge.target}`)}`)
    }
    if (report.advice.drop.length) {
      console.log(`  保留：${report.advice.keep.join(', ')}`)
      console.log(`  去掉：${pc.yellow(report.advice.drop.join(', '))}`)
    } else {
      console.log(`  整组可以共存（${report.advice.keep.length} 个插件）`)
    }
  }

  if (report.minimalFailing?.length) {
    console.log('')
    console.log(`minimal failing set: ${report.minimalFailing.join(', ')}`)
  }
  if (report.passingSubset?.length) {
    console.log('')
    console.log(`passing subset: ${report.passingSubset.join(', ')}`)
  }

  if (report.notes.length) {
    console.log('')
    for (const note of report.notes) console.log(pc.dim(`note: ${note}`))
  }
  console.log('')
}

export function printError(message: string): void {
  console.error(pc.red(`dshq: ${message}`))
}
