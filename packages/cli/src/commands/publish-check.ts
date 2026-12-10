import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { doctor } from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface PublishCheckCliOptions {
  plugin?: string
  json?: boolean
  /** 额外要求：版本矩阵至少覆盖一个版本。 */
  requireMatrix?: boolean
}

interface Check {
  label: string
  status: 'pass' | 'fail' | 'warn'
  detail?: string
}

/**
 * `dshq publish:check`：发布前一条命令判断「能不能发」。
 *
 * 汇总 manifest、体检分数、卸载残留、契约、README 徽章与 CI workflow。
 * 只做本地判断，不替用户发布。
 */
export async function publishCheckCommand(options: PublishCheckCliOptions): Promise<void> {
  const pluginDir = path.resolve(options.plugin ?? '.')
  try {
    const result = await doctor({ pluginDir, allowUntested: true })
    const { analysis, report, ledger } = result
    const checks: Check[] = []

    checks.push({
      label: 'package.json 有 name 和 main',
      status: analysis.manifest.name && analysis.manifest.main ? 'pass' : 'fail',
      detail: `${analysis.manifest.name}${analysis.manifest.main ? ` · ${analysis.manifest.main}` : ''}`,
    })
    checks.push({
      label: '声明 dsh 元数据',
      status: analysis.manifest.dsh ? 'pass' : 'warn',
    })
    checks.push({
      label: '体检达到 clean',
      status: report.badge === 'clean' ? 'pass' : report.badge === 'warning' ? 'warn' : 'fail',
      detail: `score ${report.score} · ${report.badge}`,
    })
    checks.push({
      label: '卸载无残留',
      status: (report.stats?.leaked ?? 0) === 0 ? 'pass' : 'fail',
      detail: `${report.stats?.leaked ?? 0} 个残留`,
    })
    checks.push({
      label: '没有重复注册',
      status: ledger.duplicateRegistrations.length === 0 ? 'pass' : 'fail',
      detail: ledger.duplicateRegistrations.slice(0, 3).join(', ') || undefined,
    })
    checks.push({
      label: '在 mock 运行时能加载',
      status: ledger.errors.length === 0 ? 'pass' : 'fail',
      detail: ledger.errors[0],
    })

    const readmePath = path.join(pluginDir, 'README.md')
    let readme = ''
    try {
      readme = await readFile(readmePath, 'utf8')
    } catch {
      // missing README
    }
    checks.push({
      label: 'README 有 dshq 徽章',
      status: /dshq[^\n]*badge|badge[^\n]*dshq/i.test(readme) ? 'pass' : 'warn',
      detail: readme ? undefined : '缺少 README.md',
    })

    const workflow = path.join(pluginDir, '.github', 'workflows', 'dshq.yml')
    checks.push({
      label: 'CI 里有 dshq 门禁',
      status: existsSync(workflow) ? 'pass' : 'warn',
      detail: existsSync(workflow) ? undefined : '建议用 dshq init 生成',
    })

    if (options.requireMatrix) {
      checks.push({
        label: '版本矩阵有覆盖',
        status: (report.matrix?.length ?? 0) > 0 ? 'pass' : 'fail',
        detail: `${report.matrix?.length ?? 0} 个版本`,
      })
    }

    const failed = checks.filter((check) => check.status === 'fail')
    if (options.json) {
      console.log(JSON.stringify({ checks, ready: failed.length === 0 }, null, 2))
    } else {
      console.log('')
      console.log(`${pc.bold('dshq publish:check')}  ${analysis.manifest.name}@${analysis.manifest.version}`)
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
      console.log(
        failed.length
          ? pc.red('还不能发布：先修掉 FAIL 项。')
          : pc.green('可以发布（WARN 项按需处理）。'),
      )
      console.log('')
    }
    if (failed.length) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
