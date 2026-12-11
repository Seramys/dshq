import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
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

/**
 * 控制台是不是当前这份代码跑起来的。
 *
 * 只看 4322 上有没有服务不够：升级 dshq 之后旧控制台进程还活着，页面会拿到
 * 旧版本号、旧接口，甚至 SPA 回落。所以既看 `/api/update` 是否存在，也比对
 * 它报的 `current` 与插件自己的版本——版本对不上就是旧进程，换掉。
 */
async function consoleUpToDate(timeout = 1500): Promise<boolean> {
  const expected = cliVersion()
  return new Promise((resolve) => {
    const request = http.get(`${CONSOLE_URL}/api/update`, { timeout }, (response) => {
      const type = String(response.headers['content-type'] ?? '')
      if (response.statusCode !== 200 || !type.includes('application/json')) {
        response.resume()
        // 旧控制台没有这个接口（SPA 回落成 text/html 或 404）：确实要重启。
        resolve(false)
        return
      }
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => {
        body += chunk
        if (body.length > 8192) response.destroy()
      })
      response.on('end', () => {
        try {
          const current = String((JSON.parse(body) as { current?: unknown }).current ?? '')
          resolve(!expected || current === expected)
        } catch {
          resolve(false)
        }
      })
      response.on('error', () => resolve(false))
    })
    // 探测超时/连接抖动不是「旧控制台」的证据：控制台可能正在忙。
    // 重启会直接杀掉正在跑的扫描，宁可这轮不处理，30 秒后再看。
    request.on('error', () => resolve(true))
    request.on('timeout', () => {
      request.destroy()
      resolve(true)
    })
  })
}

/**
 * 将要启动的那份 CLI 的版本。
 *
 * 控制台 `/api/update` 报的是它自己（@dshq/cli）的版本，所以这里也要读
 * 同一个包的 package.json，而不是插件自己的版本——两者在同一个 monorepo
 * 里通常一致，但仓库源码运行和 npm 安装混用时并不保证。
 */
function cliVersion(): string | undefined {
  try {
    const entry = resolveCli()
    if (!entry) return undefined
    const cliPkg = path.resolve(path.dirname(entry.args[0] ?? ''), '..', 'package.json')
    const pkg = JSON.parse(readFileSync(cliPkg, 'utf8')) as { name?: string; version?: string }
    return pkg.name === '@dshq/cli' ? pkg.version : undefined
  } catch {
    return undefined
  }
}

function runCommand(file: string, args: string[], timeout = 8000): Promise<{ stdout: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (error, stdout) => {
      resolve({ stdout: error ? '' : String(stdout ?? '') })
    })
  })
}

/** 结束占用 4322 的旧控制台（只杀监听该端口的 node 进程）。 */
async function stopStaleConsole(): Promise<void> {
  if (process.platform !== 'win32') {
    // POSIX 上用 lsof 找到监听进程再结束；找不到就放弃，交给用户重启。
    const result = await runCommand('sh', ['-c', `lsof -ti tcp:${CONSOLE_PORT}`], 5000)
    const pid = Number(result.stdout.trim().split(/\s+/)[0])
    if (Number.isFinite(pid) && pid > 0) process.kill(pid, 'SIGTERM')
    return
  }
  const result = await runCommand('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-NetTCPConnection -LocalPort ${CONSOLE_PORT} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`,
  ])
  const pid = Number(result.stdout.trim())
  if (Number.isFinite(pid) && pid > 0 && pid !== process.pid) {
    await runCommand('taskkill', ['/PID', String(pid), '/F'])
  }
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
    if (await consoleReachable()) {
      // 旧控制台没有 /api/update：换掉它，否则「检查更新」永远失败。
      if (await consoleUpToDate()) return
      console.log('[dshq] 检测到旧控制台，正在重启以启用新功能')
      await stopStaleConsole()
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) {
        await sleep(400)
        if (!(await consoleReachable())) break
      }
    }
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

  // 组合测试：面板里一句话就能跑「当前 profile 的第三方插件」，
  // 执行交给控制台的 compose 任务队列（外部子进程），不在 DSH 宿主里跑插件代码。
  tools.register({
    name: 'dshq_compose',
    description:
      'Run a DSHQ composition test on a set of plugins (or the current profile) and return the verdict, conflicts and a keep/drop suggestion.',
    parameters: {
      sources: {
        type: 'string',
        required: false,
        description:
          'Comma separated plugin sources (dirs, npm:pkg@ver, gh:owner/repo, .tgz). Omit to use the current profile.',
      },
      profile: {
        type: 'string',
        required: false,
        description: 'DSH profile name to compose when `sources` is omitted.',
      },
      mode: {
        type: 'string',
        required: false,
        description: 'static | mock | real (default: static).',
      },
      versions: {
        type: 'string',
        required: false,
        description: 'Comma separated DSH versions or tags, e.g. "latest,alpha".',
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args: unknown, value: unknown) => [
        { type: 'text', text: JSON.stringify(value, null, 2) },
      ],
    },
    async execute(args: {
      sources?: string
      profile?: string
      mode?: string
      versions?: string
    }) {
      const request = {
        ...(args.sources
          ? {
              sources: args.sources
                .split(',')
                .map((value) => value.trim())
                .filter(Boolean),
            }
          : { fromProfile: args.profile ?? 'web' }),
        mode: (args.mode ?? 'static') as 'static' | 'mock' | 'real',
        ...(args.versions
          ? {
              dshVersions: args.versions
                .split(',')
                .map((value) => value.trim())
                .filter(Boolean),
            }
          : {}),
      }
      return runComposeThroughConsole(request)
    },
  })
}

/**
 * 面板侧的组合入口：把任务交给控制台的 `/api/compose` 队列，
 * 轮询到结束再返回结论。控制台不在线时给出明确提示，而不是在宿主里跑。
 */
async function runComposeThroughConsole(request: Record<string, unknown>): Promise<unknown> {
  const submit = await fetch(`${CONSOLE_URL}/api/compose`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  }).catch(() => undefined)
  if (!submit?.ok) {
    return {
      ok: false,
      error: `控制台没有响应（${CONSOLE_URL}）。先在终端运行 dshq inspect，或打开 DSHQ 面板让它自动拉起。`,
    }
  }
  const job = (await submit.json()) as { id: string }
  const deadline = Date.now() + 10 * 60_000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const response = await fetch(`${CONSOLE_URL}/api/compose/${job.id}`, {
      cache: 'no-store',
    }).catch(() => undefined)
    if (!response?.ok) continue
    const current = (await response.json()) as {
      state: string
      report?: {
        verdict?: string
        conflicts?: unknown[]
        advice?: { keep?: string[]; drop?: string[] }
      }
      error?: string
      refused?: boolean
    }
    if (current.state === 'running' || current.state === 'queued') continue
    if (current.state !== 'done') {
      return {
        ok: false,
        state: current.state,
        refused: current.refused === true,
        error: current.error,
        hint: current.refused
          ? '远程插件需要沙箱后端；安装并启动 Docker Desktop 后重试。'
          : undefined,
      }
    }
    return {
      ok: true,
      jobId: job.id,
      url: `${CONSOLE_URL}/?embedded=1#/compose`,
      verdict: current.report?.verdict,
      conflicts: current.report?.conflicts?.length ?? 0,
      keep: current.report?.advice?.keep,
      drop: current.report?.advice?.drop,
    }
  }
  return { ok: false, error: '组合任务超时（10 分钟）', jobId: job.id }
}
