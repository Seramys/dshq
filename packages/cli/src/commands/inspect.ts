import { checkSandboxBackend, loadScenarios } from '@dshq/core'
import os from 'node:os'
import path from 'node:path'
import pc from 'picocolors'
import { resolveIsolation } from '../lib/isolation.js'
import { createLogger } from '../lib/logger.js'
import { printError } from '../lib/output.js'
import { ProfileRunner, type EngineRuntime } from '../lib/profile-runner.js'
import { serveWeb } from '../lib/server.js'
import { ComposeRunner } from '../lib/compose-runner.js'
import { applyUpdate, checkForUpdate, getUpdateProgress } from '../lib/updater.js'

export interface InspectCliOptions {
  report?: string
  port?: string
  open?: boolean
  home?: string
  profile?: string
  real?: boolean
  runtimeMode?: string
  matrix?: string
  scenario?: string
  dshBin?: string
  dshCommand?: string
  dshCache?: string
  keepTemp?: boolean
  timeout?: string
  allowUntested?: boolean
  sandbox?: boolean
  isolation?: string
  strict?: boolean
  allowNetwork?: boolean
  includeCore?: boolean
}

function resolveRuntime(options: InspectCliOptions): EngineRuntime {
  if (options.runtimeMode === 'mock') return 'mock'
  if (options.runtimeMode === 'auto') return 'auto'
  return 'dsh'
}

function splitVersions(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((version) => version.trim())
    .filter(Boolean)
}

export async function inspectCommand(options: InspectCliOptions): Promise<void> {
  try {
    const port = options.port ? Number(options.port) : 4322
    const open = options.open !== false
    const listenPort = Number.isFinite(port) ? port : 4322

    // `--profile` (or no `--report` at all) makes the console scan the live
    // profile in the background, so a newly installed plugin appears on its own.
    const profileMode = !options.report || options.profile !== undefined

    const logFile =
      process.env.DSHQ_LOG_FILE ??
      path.join(os.homedir(), '.dshq', 'logs', 'console.log')
    const logger = createLogger({
      file: logFile,
      label: 'console',
      maxBytes: Number(process.env.DSHQ_LOG_MAX_BYTES ?? 5 * 1024 * 1024) || 5 * 1024 * 1024,
      maxFiles: Number(process.env.DSHQ_LOG_MAX_FILES ?? 3) || 3,
    })

    if (!profileMode) {
      const server = await serveWeb({ port: listenPort, reportPath: options.report, open })
      console.log(`dshq console → ${server.url}`)
      console.log(`logs → ${logFile}`)
      console.log('Press Ctrl+C to stop.')
      await waitForStop(server.close)
      return
    }

    const profile = options.profile ?? 'desktop'
    const timeoutMs = options.timeout ? Number(options.timeout) : undefined
    const runtime = resolveRuntime(options)
    const matrixVersions = splitVersions(
      options.matrix ?? process.env.DSHQ_MATRIX_VERSIONS,
    )
    const scenarios = options.scenario
      ? await loadScenarios(options.scenario, process.cwd())
      : undefined

    const runner = new ProfileRunner({
      profile,
      home: options.home,
      runtime,
      matrixVersions,
      doctor: {
        dshBin: options.dshBin,
        dshCommand: options.dshCommand,
        dshCacheDir: options.dshCache,
        keepTemp: options.keepTemp,
        timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : undefined,
        isolation: resolveIsolation(options),
        strict: options.strict,
        allowNetwork: options.allowNetwork,
      },
      logger,
    })
    // 场景由 runner 单独持有：手动跑场景时只覆盖该插件的结果，不影响自动体检。
    runner.setScenarios(scenarios ?? [])
    await runner.start()

    const status = runner.getStatus()
    if (!status.profileDir) {
      printError(status.lastError ?? `profile not found: ${profile}`)
      process.exitCode = 2
      return
    }

    const runtimeLabel =
      runtime === 'dsh' ? '真实 DSH 运行' : runtime === 'auto' ? '真实 DSH（失败时降级 mock）' : 'mock'
    logger.info(
      `watching profile "${status.profile}" — ${status.reportCount} cached report(s), ${runtimeLabel}, matrix ${status.matrixVersions.join(', ')}`,
    )
    console.log(
      pc.dim(
        `dshq: watching profile "${status.profile}" — ${status.reportCount} cached report(s), ${runtimeLabel}, matrix ${status.matrixVersions.join(', ')}`,
      ),
    )
    if (runtime === 'mock') {
      logger.warn('mock runtime — effect/leak data is simulated; use --real for real install/unload')
      console.log(pc.yellow('dshq: mock runtime — effect/leak data is simulated. Use --real for real install/unload.'))
    }

    // 组合测试：控制台只负责排队与展示，真正执行交给子进程（或注入的 execute）。
    const composeRunner = new ComposeRunner({
      logger: (message) => logger.info?.(message),
    })

    const server = await serveWeb({
      port: listenPort,
      open,
      registryUrl: process.env.DSHQ_REGISTRY_URL ?? 'http://127.0.0.1:4323',
      listProfiles: async () => {
        const { listProfiles, scanProfile } = await import('@dshq/core')
        const names = await listProfiles(options.home)
        const out: Array<{ name: string; plugins: Array<{ name: string; dir: string; mounted: boolean }> }> = []
        for (const name of names) {
          try {
            const scan = await scanProfile({ home: options.home, profile: name })
            out.push({
              name,
              plugins: scan.plugins.map((plugin) => ({
                name: plugin.name,
                dir: plugin.dir,
                mounted: plugin.mounted,
              })),
            })
          } catch {
            out.push({ name, plugins: [] })
          }
        }
        return out
      },
      checkUpdate: (force) => checkForUpdate({ force: force === true }),
      updateProgress: () => getUpdateProgress(),
      applyUpdate: async () => {
        const info = await checkForUpdate({ force: true })
        const result = await applyUpdate(info, { profile })
        // 新代码已经写进 profile；退出进程，插件的 supervisor 会用新版本重新拉起。
        if (result.restart) {
          setTimeout(() => {
            void (async () => {
              runner.stop()
              await server.close()
              process.exit(0)
            })()
          }, 1200)
        }
        return result
      },
      compose: {
        submit: (request) => composeRunner.submit(request as never),
        list: () => composeRunner.listAsync(),
        get: (id) => composeRunner.getAsync(id),
        cancel: (id) => composeRunner.cancel(id),
      },
      getReports: () => runner.getReports(),
      getStatus: () => runner.getStatus(),
      run: (body) => runner.handleRun(body),
      checkIsolation: (backend) => {
        if (backend !== 'docker' && backend !== 'wsl' && backend !== 'best-effort') {
          throw new Error(`unknown isolation backend "${backend}"`)
        }
        return checkSandboxBackend(backend)
      },
    })
    logger.info(`console listening on ${server.url}`)
    console.log(`dshq console → ${server.url}`)
    console.log(`logs → ${logFile}`)
    console.log(
      pc.dim(
        'new plugins are detected automatically; scans run one plugin at a time and results are cached',
      ),
    )
    console.log('Press Ctrl+C to stop.')
    process.on('uncaughtException', (error) => logger.fatal(error))
    process.on('unhandledRejection', (reason) => logger.fatal(reason))
    await waitForStop(async () => {
      runner.stop()
      await server.close()
      logger.info('console stopped')
    })
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

async function waitForStop(close: () => Promise<void>): Promise<void> {
  const stop = async () => {
    await close()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  await new Promise<void>(() => {})
}