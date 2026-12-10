import { watch } from 'node:fs'
import { doctor } from '@dshq/core'
import pc from 'picocolors'
import { printError } from '../lib/output.js'

export interface DevCliOptions {
  plugin?: string
  debounce?: string
}

const IGNORED = /(^|[\\/])(node_modules|\.git|dist|\.dshq)([\\/]|$)/

/**
 * `dshq dev`：监听插件目录，保存即重跑体检。
 *
 * 只跑 mock 体检（毫秒到秒级），不做真实 DSH 启动；真实矩阵留给 CI/发布前。
 */
export async function devCommand(options: DevCliOptions): Promise<void> {
  const pluginDir = options.plugin ?? '.'
  const debounceMs = Math.max(100, Number(options.debounce ?? 350))

  let running = false
  let queued = false
  let timer: NodeJS.Timeout | undefined

  const run = async (): Promise<void> => {
    if (running) {
      queued = true
      return
    }
    running = true
    const startedAt = Date.now()
    try {
      const result = await doctor({ pluginDir, allowUntested: true })
      const { report } = result
      const errors = report.findings.filter((finding) => finding.severity === 'error').length
      const warnings = report.findings.filter((finding) => finding.severity === 'warn').length
      const badgeColor =
        report.badge === 'clean' ? pc.green : report.badge === 'warning' ? pc.yellow : pc.red
      console.log('')
      console.log(
        `${pc.dim(new Date().toLocaleTimeString())}  ${pc.bold(report.plugin.name)}  ` +
          `score ${pc.bold(String(report.score))}  ${badgeColor(report.badge)}  ` +
          `${pc.red(`${errors} errors`)} ${pc.yellow(`${warnings} warnings`)}  ` +
          `leaked ${report.stats?.leaked ?? 0}  ${pc.dim(`${Date.now() - startedAt}ms`)}`,
      )
      for (const finding of report.findings.slice(0, 3)) {
        console.log(pc.dim(`  · ${finding.ruleId}: ${finding.message}`))
      }
    } catch (error) {
      printError(error instanceof Error ? error.message : String(error))
    } finally {
      running = false
      if (queued) {
        queued = false
        void run()
      }
    }
  }

  await run()
  console.log('')
  console.log(pc.dim(`watching ${pluginDir} — Ctrl+C 退出`))

  const watcher = watch(pluginDir, { recursive: true }, (_event, filename) => {
    const name = String(filename ?? '')
    if (!name || IGNORED.test(name)) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void run(), debounceMs)
  })
  watcher.on('error', (error) => printError(String(error)))

  await new Promise<void>((resolve) => {
    process.once('SIGINT', () => {
      watcher.close()
      if (timer) clearTimeout(timer)
      resolve()
    })
  })
}
