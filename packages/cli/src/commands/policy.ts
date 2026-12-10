import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  defaultPolicyFile,
  defaultUserPolicyFile,
  loadPolicyChain,
  POLICY_PRESETS,
  validatePolicy,
  type ComposePolicy,
  type PolicyPreset,
} from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface PolicyCliOptions {
  preset?: string
  project?: string
  user?: string
  json?: boolean
}

const PRESETS = Object.keys(POLICY_PRESETS) as PolicyPreset[]

/** `dshq policy show`：显示合并后的生效策略与来源。 */
export async function policyShowCommand(options: PolicyCliOptions): Promise<void> {
  try {
    const chain = await loadPolicyChain({
      ...(options.preset ? { preset: options.preset } : {}),
      ...(options.project ? { projectFile: options.project } : {}),
      ...(options.user ? { userFile: options.user } : {}),
    })
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            policy: chain.policy,
            sources: chain.sources.map((source) => ({
              kind: source.kind,
              label: source.label,
              file: source.file,
            })),
          },
          null,
          2,
        ),
      )
      return
    }
    console.log('')
    console.log(pc.bold('生效策略'))
    if (!chain.sources.length) {
      console.log(pc.dim('  没有找到任何策略（预设 / 用户级 / 项目级都为空）'))
    } else {
      for (const source of chain.sources) {
        console.log(`  ${pc.cyan(source.label)}${source.file ? pc.dim(`  ${source.file}`) : ''}`)
      }
    }
    console.log('')
    console.log(JSON.stringify(chain.policy, null, 2))
    console.log('')
    console.log(pc.dim(`预设可选：${PRESETS.join(' / ')}`))
    console.log(pc.dim(`用户级：${defaultUserPolicyFile()}`))
    console.log(pc.dim(`项目级：${defaultPolicyFile()}`))
    console.log('')
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

/** `dshq policy validate [file]`：校验策略文件。 */
export async function policyValidateCommand(
  file: string | undefined,
  options: PolicyCliOptions,
): Promise<void> {
  try {
    const target = file ?? options.project ?? defaultPolicyFile()
    if (!existsSync(target)) {
      throw new Error(`策略文件不存在：${target}`)
    }
    const parsed = JSON.parse(await readFile(path.resolve(target), 'utf8')) as ComposePolicy
    const problems = validatePolicy(parsed)
    if (options.json) {
      console.log(JSON.stringify({ file: target, valid: problems.length === 0, problems }, null, 2))
    } else if (problems.length) {
      console.log(`${pc.red('invalid')} ${target}`)
      for (const problem of problems) console.log(`  · ${problem}`)
    } else {
      console.log(`${pc.green('valid')} ${target}`)
    }
    if (problems.length) process.exitCode = 1
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
