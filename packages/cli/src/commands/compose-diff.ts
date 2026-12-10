import { readFile } from 'node:fs/promises'
import path from 'node:path'
import pc from 'picocolors'
import { diffComposeReports, renderComposeDiff, type CompositionReport } from '@dshq/core'
import { printError } from '../lib/output.js'

export interface ComposeDiffCliOptions {
  json?: boolean
  /** 有回归时以非零退出（CI 用）。 */
  check?: boolean
}

async function loadReport(file: string): Promise<CompositionReport> {
  const raw = await readFile(path.resolve(file), 'utf8')
  return JSON.parse(raw) as CompositionReport
}

/**
 * `dshq compose diff <before.json> <after.json>`：对比两次组合报告。
 *
 * 关注「从好变坏」：版本结论、新增冲突、插件回归。修复项也会列出来，
 * 但不会让退出码非零。
 */
export async function composeDiffCommand(
  beforeFile: string,
  afterFile: string,
  options: ComposeDiffCliOptions,
): Promise<void> {
  try {
    const before = await loadReport(beforeFile)
    const after = await loadReport(afterFile)
    const diff = diffComposeReports(before, after)

    if (options.json) {
      console.log(JSON.stringify(diff, null, 2))
    } else {
      console.log('')
      console.log(
        `${pc.bold('dshq compose diff')}  ${path.basename(beforeFile)} → ${path.basename(afterFile)}`,
      )
      console.log('')
      console.log(renderComposeDiff(diff))
      console.log('')
    }

    if (options.check) {
      const regressed =
        diff.verdictRegressions.length > 0 ||
        diff.addedConflicts.length > 0 ||
        diff.pluginRegressions.length > 0
      process.exitCode = regressed ? 1 : 0
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
