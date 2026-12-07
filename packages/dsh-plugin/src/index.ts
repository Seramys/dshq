import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dshq'
export const inject = ['tools']

const CONSOLE_PORT = 4322
const CONSOLE_URL = `http://127.0.0.1:${CONSOLE_PORT}`
const REGISTRY_PORT = 4323
const REGISTRY_URL = `http://127.0.0.1:${REGISTRY_PORT}`
const AUTOSTART_DISABLED = process.env.DSHQ_AUTOSTART === '0'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function serviceReachable(url: string, timeout = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get(url, { timeout }, (response) => {
      response.resume()
      resolve(true)
    })
    request.on('error', () => resolve(false))
    request.on('timeout', () => {
      request.destroy()
      resolve(false)
    })
  })
}

/** 4322 上是否已有服务在监听（dshq inspect 或静态报告控制台都算）。 */
function consoleReachable(timeout = 800): Promise<boolean> {
  return serviceReachable(`${CONSOLE_URL}/api/status`, timeout)
}

interface CliLaunch {
  command: string
  args: string[]
  cwd: string
  shell: boolean
}

/**
 * 找到可执行的 CLI：
 *   1. DSHQ_CLI 指向的 index.js；
 *   2. 依赖里的 @dshq/cli（发布后由 npm 安装）；
 *   3. monorepo 里同级的 packages/cli/dist/index.js（当前开发环境）；
 *   4. PATH 上的 dshq 命令。
 */
function resolveCli(): CliLaunch | undefined {
  const candidates: string[] = []
  if (process.env.DSHQ_CLI) candidates.push(process.env.DSHQ_CLI)
  try {
    const require = createRequire(import.meta.url)
    const pkg = require.resolve('@dshq/cli/package.json')
    candidates.push(path.join(path.dirname(pkg), 'dist', 'index.js'))
  } catch {
    // 没有安装 @dshq/cli 时继续尝试 monorepo 路径
  }
  const here = path.dirname(fileURLToPath(import.meta.url))
  candidates.push(path.resolve(here, '..', '..', 'cli', 'dist', 'index.js'))

  const entry = candidates.find((candidate) => existsSync(candidate))
  if (entry) {
    // 让 CLI 的 findWebDist 同时能命中 process.cwd()/packages/web/dist 和同级 web/dist。
    const cwd = path.resolve(path.dirname(entry), '..', '..', '..')
    return { command: process.execPath, args: [entry], cwd, shell: false }
  }

  return { command: 'dshq', args: [], cwd: process.cwd(), shell: true }
}

function startConsole(): void {
  if (AUTOSTART_DISABLED) return
  if (process.env.DSHQ_AUTOSTART_CHILD === '1') return

  const cli = resolveCli()
  if (!cli) {
    console.warn('[dshq] 没有找到 @dshq/cli，无法自动启动控制台')
    return
  }

  const profile = process.env.DSH_PROFILE ?? process.env.DSHQ_PROFILE ?? 'desktop'
  const args = [
    ...cli.args,
    'inspect',
    '--profile',
    profile,
    '--no-open',
    '--port',
    String(CONSOLE_PORT),
  ]
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DSHQ_AUTOSTART_CHILD: '1',
  }
  // DSH 桌面端可能把插件跑在 Electron 主进程里；这个环境变量让 Electron 以 Node 运行。
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'

  try {
    const child = spawn(cli.command, args, {
      cwd: cli.cwd,
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: cli.shell,
    })
    child.unref()
    console.log(`[dshq] 正在自动启动控制台（profile=${profile}, ${CONSOLE_URL}）`)
  } catch (error) {
    console.warn('[dshq] 自动启动控制台失败：', error)
  }
}

function resolveRegistry(): string | undefined {
  const candidates: string[] = []
  if (process.env.DSHQ_REGISTRY) candidates.push(process.env.DSHQ_REGISTRY)
  try {
    const require = createRequire(import.meta.url)
    const pkg = require.resolve('@dshq/registry/package.json')
    candidates.push(path.join(path.dirname(pkg), 'dist', 'server.js'))
  } catch {
    // 没安装 registry 包时走 monorepo 路径
  }
  const here = path.dirname(fileURLToPath(import.meta.url))
  candidates.push(path.resolve(here, '..', '..', 'registry', 'dist', 'server.js'))
  return candidates.find((candidate) => existsSync(candidate))
}

function startRegistry(): void {
  if (AUTOSTART_DISABLED) return
  if (process.env.DSHQ_AUTOSTART_CHILD === '1') return
  const server = resolveRegistry()
  if (!server) {
    console.warn('[dshq] 没有找到 @dshq/registry，无法自动启动注册表')
    return
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(REGISTRY_PORT),
    DSHQ_AUTOSTART_CHILD: '1',
  }
  if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
  try {
    const child = spawn(process.execPath, [server], {
      cwd: path.resolve(path.dirname(server), '..', '..', '..'),
      env,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.unref()
    console.log(`[dshq] 正在自动启动注册表（${REGISTRY_URL}）`)
  } catch (error) {
    console.warn('[dshq] 自动启动注册表失败：', error)
  }
}

let registryBusy = false

async function ensureRegistry(): Promise<void> {
  if (AUTOSTART_DISABLED || registryBusy) return
  registryBusy = true
  try {
    if (await serviceReachable(`${REGISTRY_URL}/health`)) return
    startRegistry()
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      await sleep(400)
      if (await serviceReachable(`${REGISTRY_URL}/health`)) {
        console.log('[dshq] 注册表已就绪')
        return
      }
    }
    console.warn('[dshq] 注册表在 15 秒内没有就绪，可手动运行 dshq registry')
  } finally {
    registryBusy = false
  }
}

let consoleBusy = false

/** 4322 没起来时自动拉起 dshq inspect；已有的控制台不会被重复启动。 */
async function ensureConsole(): Promise<void> {
  if (AUTOSTART_DISABLED || consoleBusy) return
  consoleBusy = true
  try {
    if (await consoleReachable()) return
    startConsole()
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      await sleep(400)
      if (await consoleReachable()) {
        console.log('[dshq] 控制台已就绪')
        return
      }
    }
    console.warn('[dshq] 控制台在 20 秒内没有就绪，可手动运行 dshq inspect --profile desktop')
  } finally {
    consoleBusy = false
  }
}

/**
 * Loaded lazily so a missing/broken `@dshq/core` degrades to a tool-level error
 * instead of failing the whole plugin activation.
 */
async function loadCore() {
  return import('@dshq/core')
}

/**
 * Server half of the DSHQ plugin.
 *
 * Registers a model-facing tool so an agent can ask for a quality report.
 * The client half (./client) renders the cockpit panel in the DSH Web UI.
 */
export function apply(ctx: any): void {
  // 面板 iframe 指向 4322；插件加载时先把控制台和注册表拉起来，用户不需要开终端。
  void ensureConsole()
  void ensureRegistry()

  // 轻量 supervisor：进程挂了在 30 秒内重新拉起；已有服务不会重复启动。
  const keepAlive = setInterval(() => {
    void ensureConsole()
    void ensureRegistry()
  }, 30_000)
  keepAlive.unref?.()
  try {
    ctx?.on?.('dispose', () => clearInterval(keepAlive))
  } catch {
    // 老版本宿主没有 dispose 事件时忽略
  }

  const tools = ctx?.tools
  if (!tools?.register) return

  tools.register({
    name: 'dshq_doctor',
    description:
      'Run DSHQ quality checks on a DSH plugin directory: dependency graph, effect leaks, lifecycle, compatibility and score.',
    parameters: {
      path: {
        type: 'string',
        required: false,
        description:
          'Plugin directory to check. Omit to check every third-party plugin installed in the current DSH profile.',
      },
      profile: {
        type: 'string',
        required: false,
        description: 'DSH profile name to scan when `path` is omitted.',
      },
      matrix: {
        type: 'string',
        required: false,
        description: 'Comma separated DSH versions, e.g. "0.2.3,0.3.0".',
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: JSON.stringify(value, null, 2) },
      ],
    },
    async execute(args: { path?: string; profile?: string; matrix?: string }) {
      const { doctor, scanProfile } = await loadCore()
      const matrixVersions = args.matrix
        ? args.matrix
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean)
        : undefined

      // No path: check everything the current profile has installed.
      if (!args.path) {
        const scan = await scanProfile({ profile: args.profile })
        const reports = []
        for (const plugin of scan.plugins) {
          const result = await doctor({
            pluginDir: plugin.dir,
            matrixVersions,
            runtime: 'dsh',
            allowUntested: true,
          })
          reports.push({
            plugin: result.report.plugin.name,
            version: result.report.plugin.version,
            score: result.report.score,
            badge: result.report.badge,
            findings: result.report.findings.slice(0, 10),
          })
        }
        return { profile: scan.profile, profileDir: scan.profileDir, reports }
      }

      const pluginDir = path.resolve(args.path)
      const result = await doctor({
        pluginDir,
        matrixVersions,
        runtime: 'dsh',
        allowUntested: true,
      })
      return {
        plugin: result.report.plugin.name,
        version: result.report.plugin.version,
        score: result.report.score,
        badge: result.report.badge,
        findings: result.report.findings.slice(0, 20),
        report: result.report,
      }
    },
  })
}
