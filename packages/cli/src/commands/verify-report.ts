import path from 'node:path'
import pc from 'picocolors'
import {
  compareFingerprints,
  environmentFingerprint,
  loadReportFile,
  readReproduce,
  verifyReportHash,
} from '@dshq/core'
import { printError } from '../lib/output.js'

export interface VerifyReportCliOptions {
  json?: boolean
  /** 只校验哈希，不比较环境。 */
  hashOnly?: boolean
}

/**
 * `dshq verify-report <report.json>`：第三方复核一份组合报告。
 *
 * 做两件事：
 *  1. 校验报告内容哈希，确认未被篡改；
 *  2. 比较「报告里的环境指纹」与当前机器，明确告知结论是否可比。
 *
 * 不做重跑——重跑用 `dshq compose --reproduce <report.json>`。
 */
export async function verifyReportCommand(
  file: string,
  options: VerifyReportCliOptions,
): Promise<void> {
  try {
    const report = await loadReportFile(file)
    const hash = verifyReportHash(report)
    const reproduce = readReproduce(report)

    const current = environmentFingerprint({
      dshVersions: reproduce?.dshVersions ?? [],
      ...(reproduce?.isolation ? { isolation: reproduce.isolation } : {}),
    })
    const comparison = options.hashOnly
      ? { comparable: true, differences: [] }
      : compareFingerprints(reproduce?.environment, current)

    if (options.json) {
      console.log(
        JSON.stringify(
          {
            file: path.resolve(file),
            hashValid: hash.hashValid,
            storedHash: hash.storedHash,
            computedHash: hash.computedHash,
            reproducible: Boolean(reproduce),
            comparable: comparison.comparable,
            differences: comparison.differences,
            command: reproduce?.command,
          },
          null,
          2,
        ),
      )
    } else {
      console.log('')
      console.log(`${pc.bold('dshq verify-report')}  ${path.basename(file)}`)
      console.log('')
      console.log(
        hash.hashValid
          ? `  ${pc.green('HASH OK')}   报告内容未被篡改`
          : `  ${pc.red('HASH BAD')}  哈希缺失或不匹配（computed ${hash.computedHash.slice(0, 23)}…）`,
      )
      if (!reproduce) {
        console.log(`  ${pc.yellow('NO REPRO')} 报告里没有可复现清单（旧版本生成）`)
      } else {
        console.log(`  ${pc.dim('来源')}       ${reproduce.sources.map((item) => item.spec).join(', ') || '—'}`)
        console.log(`  ${pc.dim('DSH 版本')}   ${reproduce.dshVersions.join(', ') || '—'}`)
        console.log(`  ${pc.dim('命令')}       ${reproduce.command}`)
        if (comparison.comparable) {
          console.log(`  ${pc.green('ENV SAME')}  与当前环境一致，结论可直接比较`)
        } else {
          console.log(`  ${pc.yellow('ENV DIFF')}  与当前环境不同，结论不可直接比较：`)
          for (const difference of comparison.differences) {
            console.log(`             · ${difference}`)
          }
        }
      }
      console.log('')
    }
    if (!hash.hashValid) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
