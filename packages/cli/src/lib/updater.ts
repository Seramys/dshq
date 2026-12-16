import { execa } from 'execa'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findDesktopDsh } from '@dshq/core'

const require = createRequire(import.meta.url)

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  /** npm 上的发布时间（有则展示）。 */
  publishedAt?: string
  /** 无法检查时的原因（离线、npm 不可用等）。 */
  reason?: string
  checkedAt: string
  /** 安装方式：决定"更新"按钮该做什么。 */
  installKind: 'npm' | 'local'
  /** 结果还没出来（npm view 在后台跑），调用方稍后再取一次。 */
  pending?: boolean
}

export interface ApplyUpdateResult {
  ok: boolean
  message: string
  command?: string
  /** 已替换运行中的代码：调用方应退出进程，让插件 supervisor 用新版本重新拉起。 */
  restart?: boolean
}

/** 更新过程的实时状态；界面轮询它来画进度条。 */
export interface UpdateProgress {
  running: boolean
  /** prepare | download | verify | restart | done | failed */
  stage: string
  percent: number
  message: string
  startedAt?: string
  finishedAt?: string
  result?: ApplyUpdateResult
}

let progress: UpdateProgress = {
  running: false,
  stage: 'idle',
  percent: 0,
  message: '',
}

export function getUpdateProgress(): UpdateProgress {
  return progress
}

function setProgress(patch: Partial<UpdateProgress>): void {
  progress = { ...progress, ...patch }
}

/**
 * 在子进程运行期间把百分比往前推。
 *
 * npm / pnpm 不会告诉我们真实进度，但「一直停在 0%」和「缓慢前进」对用户的
 * 体感差别很大。按时间估算，封顶在 cap，真到下一步时再跳上去。
 */
function ticker(cap: number, step = 2, everyMs = 700): () => void {
  const timer = setInterval(() => {
    if (progress.percent < cap) setProgress({ percent: Math.min(cap, progress.percent + step) })
  }, everyMs)
  timer.unref?.()
  return () => clearInterval(timer)
}

export function currentVersion(): string {
  // 测试用：DSHQ_FAKE_CURRENT 覆盖当前版本，方便验证「有新版本」的界面。
  if (process.env.DSHQ_FAKE_CURRENT) return process.env.DSHQ_FAKE_CURRENT
  try {
    return (require('../package.json') as { version: string }).version
  } catch {
    return '0.0.0'
  }
}

function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    value
      .split(/[.+-]/)
      .map((part) => (/^\d+$/.test(part) ? Number(part) : 0))
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export function isNewer(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}

/** 从 npm 的输出里取最后一个版本号；输出里混着警告也能用。 */
export function parseVersionOutput(stdout: string): string | undefined {
  const matches = stdout.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/g)
  return matches?.length ? matches[matches.length - 1] : undefined
}

/** 判断当前 CLI 是 npm 全局/本地安装，还是仓库源码里直接跑。 */
export function installKind(): 'npm' | 'local' {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return /node_modules[\\/]@dshq[\\/]cli/.test(here) ? 'npm' : 'local'
}

/**
 * 怎么调用 npm。
 *
 * Windows 上直接 spawn `npm.cmd` 会 EINVAL，必须走 shell；但走 shell 时
 * execa 拿不到真实退出码，npm 慢一点就变成「超时」，而且超时前已经打印的
 * 版本号会被当成错误原因——面板上就会出现「检查失败：2.0.1」这种鬼话。
 * 所以优先用 `node npm-cli.js`：不经 shell、退出码真实、也不依赖 PATH。
 */
function npmInvocation(): { command: string; prefixArgs: string[]; shell: boolean } {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (existsSync(cli)) return { command: process.execPath, prefixArgs: [cli], shell: false }
  return {
    command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
    prefixArgs: [],
    shell: process.platform === 'win32',
  }
}

function runNpm(args: string[], timeout: number) {
  const invocation = npmInvocation()
  return execa(invocation.command, [...invocation.prefixArgs, ...args], {
    reject: false,
    timeout,
    windowsHide: true,
    shell: invocation.shell,
  })
}

let cache: { at: number; info: UpdateInfo } | undefined
let inflight: Promise<UpdateInfo> | undefined
const CACHE_MS = 10 * 60 * 1000

/** 真正去 npm 查一次；同一时刻只跑一个请求，结果进内存缓存。 */
function refresh(): Promise<UpdateInfo> {
  if (inflight) return inflight
  const current = currentVersion()
  const now = Date.now()
  inflight = (async () => {
    const info: UpdateInfo = {
      current,
      latest: current,
      hasUpdate: false,
      checkedAt: new Date(now).toISOString(),
      installKind: installKind(),
    }

    try {
      // npm 冷启动 + 网络慢时可能 30 秒以上；给足时间，别再制造假超时。
      const result = await runNpm(
        ['view', '@dshq/cli', 'version', '--registry=https://registry.npmjs.org/'],
        60_000,
      )
      const latest = parseVersionOutput(result.stdout ?? '')
      if (latest) {
        // 超时或非零退出但已经打印了版本号时，版本号本身仍然可信。
        info.latest = latest
        info.hasUpdate = isNewer(latest, current)
        if (result.timedOut) info.reason = 'npm 响应很慢，但已读到版本号'
      } else if (result.timedOut) {
        info.reason = 'npm view 超时（网络或镜像较慢）'
      } else if (result.exitCode !== 0) {
        info.reason = (result.stderr || result.stdout || 'npm view 失败').slice(-300)
      } else {
        info.reason = `npm 返回了无法解析的版本：${String(result.stdout).slice(0, 80)}`
      }
    } catch (error) {
      info.reason = error instanceof Error ? error.message : String(error)
    }

    cache = { at: now, info }
    return info
  })().finally(() => {
    inflight = undefined
  })
  return inflight
}

/**
 * 检查 npm 上的最新版本。
 *
 * 只读 `npm view`，不触发任何安装。离线或 npm 不可用时返回 `reason`，
 * 调用方据此决定是否展示（不展示按钮，而不是弹错误）。
 *
 * `npm view` 在冷启动时要 2 秒以上，不能让它卡住 HTTP 请求：控制台的
 * 老存活探测（1.5 秒超时）会因此误判「旧控制台」并把正在扫插件进程杀掉。
 * 所以非强制调用最多等 `waitMs`，超时就返回 `pending`，后台继续跑，
 * 结果进缓存，下一次调用立刻拿到完整信息。强制调用（用户点「检查更新」）
 * 则等真实结果。
 */
export async function checkForUpdate(
  options: { force?: boolean; waitMs?: number } = {},
): Promise<UpdateInfo> {
  const current = currentVersion()
  const now = Date.now()
  if (!options.force && cache && now - cache.at < CACHE_MS) return cache.info

  const task = refresh()
  if (options.force) return task

  const waitMs = options.waitMs ?? 600
  if (waitMs <= 0) {
    return {
      current,
      latest: current,
      hasUpdate: false,
      checkedAt: new Date(now).toISOString(),
      installKind: installKind(),
      pending: true,
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const placeholder = new Promise<UpdateInfo>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        current,
        latest: current,
        hasUpdate: false,
        checkedAt: new Date(now).toISOString(),
        installKind: installKind(),
        pending: true,
      })
    }, waitMs)
    timer.unref?.()
  })
  try {
    return await Promise.race([task, placeholder])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 执行更新。
 *
 * 面板用户装的是 DSH profile 里的 `@dshq/dsh-plugin`，所以有 profile 时优先
 * 更新它——这正是面板实际加载的那一份，和仓库源码、全局 CLI 都无关。
 * 更新成功后调用方退出控制台，插件 supervisor 会用新代码重新拉起。
 */
export async function applyUpdate(
  info: UpdateInfo,
  options: { profile?: string } = {},
): Promise<ApplyUpdateResult> {
  if (!info.hasUpdate) {
    setProgress({ running: false, stage: 'done', percent: 100, message: `已是最新版本 ${info.current}` })
    return { ok: true, message: `已是最新版本 ${info.current}` }
  }

  const startedAt = new Date().toISOString()
  setProgress({
    running: true,
    stage: 'prepare',
    percent: 3,
    message: '准备更新…',
    startedAt,
    finishedAt: undefined,
    result: undefined,
  })

  const finish = (result: ApplyUpdateResult): ApplyUpdateResult => {
    // 成功但需要重启时，进度必须保持在 running，并停在 100%：
    // 进程要 1 秒多才真正退出，如果这时把 running 设成 false，界面会先退回
    // 「更新」按钮，再等重启——用户看到的就是「进度闪一下就没了」。
    const restarting = result.ok && result.restart === true
    setProgress({
      running: restarting,
      stage: result.ok ? (restarting ? 'restart' : 'done') : 'failed',
      percent: result.ok ? 100 : progress.percent,
      message: restarting ? '下载完成，正在重启插件…' : result.message,
      finishedAt: new Date().toISOString(),
      result,
    })
    return result
  }

  const attempts: string[] = []

  // 1) 更新 DSH profile 里的插件包（面板用户的真实安装位置）。
  if (options.profile) {
    setProgress({ stage: 'prepare', percent: 6, message: '定位 DSH 桌面端…' })
    const dsh = await findDesktopDsh()
    if (dsh) {
      const spec = `@dshq/dsh-plugin@${info.latest}`
      setProgress({
        stage: 'download',
        percent: 10,
        message: `正在安装 @dshq/dsh-plugin@${info.latest} 到 profile "${options.profile}"…`,
      })
      const stopTicker = ticker(88)
      const result = await execa(
        dsh,
        ['plugin', '--profile', options.profile, 'add', spec],
        {
          reject: false,
          timeout: 600_000,
          windowsHide: true,
          shell: process.platform === 'win32',
        },
      )
      stopTicker()
      if (result.exitCode === 0) {
        setProgress({ stage: 'verify', percent: 92, message: '校验安装结果…' })
        cache = undefined
        return finish({
          ok: true,
          message: `已更新到 ${info.latest}，正在重启控制台…`,
          restart: true,
        })
      }
      attempts.push(`dsh plugin --profile ${options.profile} add ${spec}`)
      setProgress({ stage: 'download', percent: 40, message: 'profile 安装失败，改用全局 npm…' })
    }
  }

  // 2) 全局 npm 安装（CLI 用户 / 没有桌面端时）。
  setProgress({
    stage: 'download',
    percent: Math.max(progress.percent, 45),
    message: `正在安装 @dshq/cli@${info.latest}…`,
  })
  const stopNpmTicker = ticker(92)
  const result = await runNpm(['install', '-g', `@dshq/cli@${info.latest}`], 600_000)
  stopNpmTicker()
  if (result.exitCode === 0) {
    setProgress({ stage: 'verify', percent: 95, message: '校验安装结果…' })
    cache = undefined
    return finish({
      ok: true,
      message: `已更新到 ${info.latest}，正在重启控制台…`,
      restart: true,
    })
  }
  attempts.push(`npm i -g @dshq/cli@${info.latest}`)

  const detail = (result.stderr || result.stdout || '').slice(-400)
  const manual = attempts.join(' 或 ')
  if (info.installKind === 'local') {
    return finish({
      ok: false,
      message: `自动更新失败${detail ? `：${detail}` : ''}。当前控制台从仓库源码运行，请手动执行：${manual}`,
      command: manual,
    })
  }
  return finish({
    ok: false,
    message: `更新失败${detail ? `：${detail}` : ''}。可手动执行：${manual}`,
    command: manual,
  })
}
