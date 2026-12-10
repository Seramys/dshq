import { execa } from 'execa'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** 判断当前 CLI 是 npm 全局/本地安装，还是仓库源码里直接跑。 */
export function installKind(): 'npm' | 'local' {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return /node_modules[\\/]@dshq[\\/]cli/.test(here) ? 'npm' : 'local'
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

    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    try {
      const result = await execa(
        npm,
        ['view', '@dshq/cli', 'version', '--registry=https://registry.npmjs.org/'],
        { reject: false, timeout: 20_000, windowsHide: true, shell: process.platform === 'win32' },
      )
      if (result.exitCode !== 0) {
        info.reason = (result.stderr || result.stdout || 'npm view 失败').slice(-300)
      } else {
        const latest = result.stdout.trim()
        if (/^\d+\.\d+\.\d+/.test(latest)) {
          info.latest = latest
          info.hasUpdate = isNewer(latest, current)
        } else {
          info.reason = `npm 返回了无法解析的版本：${latest.slice(0, 80)}`
        }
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
 * - npm 安装：`npm i -g @dshq/cli@latest`（只在用户点击时执行）。
 * - 仓库源码：不自动改源码，返回安装命令让用户自己跑。
 */
export async function applyUpdate(info: UpdateInfo): Promise<{
  ok: boolean
  message: string
  command?: string
}> {
  if (!info.hasUpdate) return { ok: true, message: `已是最新版本 ${info.current}` }

  if (info.installKind === 'local') {
    return {
      ok: false,
      message: `当前是仓库源码运行，不自动改源码。请手动更新：npm i -g @dshq/cli@${info.latest}`,
      command: `npm i -g @dshq/cli@${info.latest}`,
    }
  }

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const result = await execa(npm, ['install', '-g', `@dshq/cli@${info.latest}`], {
    reject: false,
    timeout: 300_000,
    windowsHide: true,
    shell: process.platform === 'win32',
  })
  if (result.exitCode !== 0) {
    return {
      ok: false,
      message: `更新失败：${(result.stderr || result.stdout).slice(-500)}`,
      command: `npm i -g @dshq/cli@${info.latest}`,
    }
  }
  cache = undefined
  return {
    ok: true,
    message: `已更新到 ${info.latest}，重启 dshq 生效`,
  }
}
