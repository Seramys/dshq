export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  checkedAt: string
  installKind: 'npm' | 'local'
  reason?: string
  /** 控制台还在后台查 npm，几秒后再取一次即可。 */
  pending?: boolean
}

export interface ApplyUpdateResult {
  ok: boolean
  message: string
  command?: string
  /** 控制台正在重启，稍等片刻刷新即可。 */
  restart?: boolean
}

/** 检查失败的原因，界面据此给出可操作的提示。 */
export type UpdateFailure =
  | { kind: 'offline'; message: string }
  | { kind: 'stale-console'; message: string }
  | { kind: 'http'; message: string }

export interface UpdateCheckResult {
  info: UpdateInfo | null
  failure?: UpdateFailure
}

/**
 * 只读检查更新。
 *
 * 关键：控制台比页面旧时 `/api/update` 会回落到 index.html（SPA fallback），
 * `response.ok` 仍为 true，但内容不是 JSON。这里按 content-type 识别，
 * 报「控制台需要重启」而不是含糊的「不可用」。
 */
export async function checkUpdate(force = false): Promise<UpdateCheckResult> {
  let response: Response
  try {
    response = await fetch(`/api/update${force ? '?force=1' : ''}`, { cache: 'no-store' })
  } catch (error) {
    return {
      info: null,
      failure: { kind: 'offline', message: error instanceof Error ? error.message : String(error) },
    }
  }
  const type = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    return { info: null, failure: { kind: 'http', message: `HTTP ${response.status}` } }
  }
  if (!type.includes('application/json')) {
    return {
      info: null,
      failure: {
        kind: 'stale-console',
        message: '本地控制台还是旧版本，重启 DSHQ（或重新运行 dshq inspect）后再试。',
      },
    }
  }
  try {
    return { info: (await response.json()) as UpdateInfo }
  } catch (error) {
    return {
      info: null,
      failure: { kind: 'http', message: error instanceof Error ? error.message : String(error) },
    }
  }
}

/** 兼容旧调用：只要 info。 */
export async function fetchUpdateInfo(force = false): Promise<UpdateInfo | null> {
  return (await checkUpdate(force)).info
}

/** 更新进度：安装可能要几分钟，界面轮询这个而不是等 POST 返回。 */
export interface UpdateProgress {
  running: boolean
  stage: string
  percent: number
  message: string
  result?: ApplyUpdateResult
}

export async function fetchUpdateProgress(): Promise<UpdateProgress | null> {
  try {
    const response = await fetch('/api/update/progress', { cache: 'no-store' })
    if (!response.ok) return null
    return (await response.json()) as UpdateProgress
  } catch {
    return null
  }
}

/** 触发更新；立刻返回，实际进度用 fetchUpdateProgress 轮询。 */
export async function applyUpdate(): Promise<ApplyUpdateResult> {
  try {
    const response = await fetch('/api/update/apply', { method: 'POST' })
    if (!response.ok) {
      return { ok: false, message: `更新失败：HTTP ${response.status}` }
    }
    return (await response.json()) as ApplyUpdateResult
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 触发更新并持续汇报进度，直到结束。
 *
 * 服务端 POST 立即返回 202，真正的结果在 /api/update/progress 里。
 * 控制台更新成功后会自行退出重启，轮询拿不到响应就当作「正在重启」。
 */
export async function runUpdateWithProgress(
  onProgress: (progress: UpdateProgress) => void,
): Promise<ApplyUpdateResult> {
  const started = await applyUpdate()
  if (!started.ok) return started

  let last: UpdateProgress | null = null
  for (let i = 0; i < 1200; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const progress = await fetchUpdateProgress()
    if (!progress) {
      // 控制台已退出，正在被插件重新拉起。
      const message = '已更新，控制台正在重启…'
      onProgress({ running: true, stage: 'restart', percent: 100, message })
      return { ok: true, message, restart: true }
    }
    last = progress
    onProgress(progress)
    if (!progress.running) {
      return progress.result ?? { ok: false, message: progress.message || '更新失败' }
    }
  }
  return last?.result ?? { ok: false, message: '更新超时' }
}

/** 右上角定时检查的间隔：30 分钟；页面隐藏时不检查。 */
export const UPDATE_POLL_MS = 30 * 60 * 1000

/** 刚装到的版本记在这里，进程重启前用它压掉过期的「有更新」提示。 */
export const INSTALLED_VERSION_KEY = 'dshq.installedVersion'

/** a 是否比 b 新（只比数字段，和 CLI 的 compareVersions 同口径）。 */
export function isNewer(a: string, b: string): boolean {
  const parse = (value: string): number[] =>
    value.split(/[.+-]/).map((part) => (/^\d+$/.test(part) ? Number(part) : 0))
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}
