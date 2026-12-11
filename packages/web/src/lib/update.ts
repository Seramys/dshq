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

/** 右上角定时检查的间隔：30 分钟；页面隐藏时不检查。 */
export const UPDATE_POLL_MS = 30 * 60 * 1000
