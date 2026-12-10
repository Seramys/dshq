import { doctor } from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface ContractCliOptions {
  plugin?: string
  json?: boolean
}

interface ContractCheck {
  id: string
  label: string
  status: 'pass' | 'fail' | 'warn'
  detail?: string
}

/**
 * `dshq test:contract`：插件契约测试。
 *
 * 不追求业务正确，只验证「作为一个 DSH 插件，它有没有遵守最低契约」：
 * manifest 完整、导出 apply、能加载、卸载不残留、不重复注册。
 */
export async function contractCommand(options: ContractCliOptions): Promise<void> {
  const pluginDir = options.plugin ?? '.'
  try {
    const result = await doctor({ pluginDir, allowUntested: true })
    const { analysis, ledger, report } = result
    const checks: ContractCheck[] = []

    checks.push({
      id: 'manifest/name',
      label: 'package.json 有合法 name',
      status: analysis.manifest.name ? 'pass' : 'fail',
      detail: analysis.manifest.name,
    })
    checks.push({
      id: 'manifest/dsh',
      label: '声明了 dsh 字段',
      status: analysis.manifest.dsh ? 'pass' : 'warn',
      detail: analysis.manifest.dsh ? undefined : 'DSH 可能不会识别为插件',
    })
    checks.push({
      id: 'manifest/entry',
      label: '有可加载的入口文件',
      status: analysis.entry ? 'pass' : 'fail',
      detail: analysis.entry,
    })
    checks.push({
      id: 'module/apply',
      label: '入口导出 apply(ctx)',
      status: ledger.activated.length || ledger.records.length ? 'pass' : 'fail',
      detail: ledger.errors[0],
    })
    checks.push({
      id: 'lifecycle/unload',
      label: '卸载后没有残留 effect',
      status: (report.stats?.leaked ?? 0) === 0 ? 'pass' : 'fail',
      detail: `${report.stats?.leaked ?? 0} 个残留`,
    })
    checks.push({
      id: 'effects/duplicate',
      label: '没有重复注册',
      status: ledger.duplicateRegistrations.length === 0 ? 'pass' : 'fail',
      detail: ledger.duplicateRegistrations.slice(0, 3).join(', ') || undefined,
    })
    checks.push({
      id: 'manifest/engines',
      label: '声明 engines.dsh',
      status: analysis.manifest.engines?.dsh ? 'pass' : 'warn',
      detail: analysis.manifest.engines?.dsh ?? '建议声明兼容范围',
    })

    const failed = checks.filter((check) => check.status === 'fail')
    if (options.json) {
      console.log(JSON.stringify({ checks, passed: failed.length === 0 }, null, 2))
    } else {
      console.log('')
      console.log(`${pc.bold('dshq contract')}  ${analysis.manifest.name}`)
      console.log('')
      for (const check of checks) {
        const mark =
          check.status === 'pass'
            ? pc.green('PASS')
            : check.status === 'warn'
              ? pc.yellow('WARN')
              : pc.red('FAIL')
        console.log(`  ${mark}  ${check.label}${check.detail ? pc.dim(`  ${check.detail}`) : ''}`)
      }
      console.log('')
    }
    if (failed.length) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
