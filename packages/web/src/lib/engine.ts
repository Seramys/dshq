export interface HistoryEntry {
  at: string
  plugin: string
  version: string
  score: number
  badge: 'clean' | 'warning' | 'broken'
  findings: number
  errors: number
  runtime: 'mock' | 'dsh'
}

export interface EngineStatus {
  available: true
  profile: string
  profileDir: string
  runtime: 'dsh' | 'auto' | 'mock'
  running: boolean
  queued: number
  current: string | null
  reportCount: number
  matrixVersions: string[]
  availableVersions: string[]
  history: HistoryEntry[]
  matrixProgress: {
    plugin: string
    dshVersion: string
    index: number
    total: number
    /** 当前这一步：装运行时、装测试 profile 都要几分钟。 */
    stage?: 'prepare' | 'install-runtime' | 'install-profile' | 'boot' | 'probe' | 'done'
    detail?: string
    /** 这一格从开始到现在已经过了多少秒。 */
    elapsedSeconds?: number
  } | null
  smartVersions: string[]
  smartVersionsReason: string
  scenarios: ScenarioOption[]
  lastRunAt: string | null
  lastError: string | null
}

let available: boolean | undefined

/** 只有 404 才判定「这个控制台没有引擎」，网络/5xx 抖动时继续重试。 */
export function engineEndpointAvailable(): boolean {
  return available !== false
}

export async function fetchEngineStatus(): Promise<EngineStatus | null> {
  if (available === false) return null
  try {
    const response = await fetch('/api/status', { cache: 'no-store' })
    if (response.status === 404) {
      available = false
      return null
    }
    if (!response.ok) return null
    available = true
    return (await response.json()) as EngineStatus
  } catch {
    return null
  }
}

export interface ScenarioOption {
  id: string
  name: string
  steps: number
  assertions: number
  tools: string[]
  /** 自动生成的场景只属于该插件；空表示显式 YAML 场景。 */
  plugin?: string
}

/** 执行环境。auto 是 CLI 默认的自动阶梯，界面上只让用户选后三种。 */
export type IsolationMode = 'auto' | 'docker' | 'wsl' | 'best-effort'
export type IsolationChoice = 'docker' | 'wsl' | 'best-effort'

export interface IsolationStatus {
  backend: IsolationChoice
  available: boolean
  installed?: boolean
  running?: boolean
  reason: string
  downloadUrl?: string
  startHint?: string
}

export type RunRequest = (
  | { mode: 'all' | 'matrix' | 'cancel'; versions?: string[] }
  | { mode: 'scenario'; plugin: string; scenarios: string[] }
) & { isolation?: IsolationMode }

/** 运行前探测执行环境：装没装、启没启动、缺什么。 */
export async function checkIsolation(backend: IsolationChoice): Promise<IsolationStatus | null> {
  try {
    const response = await fetch(`/api/isolation?backend=${encodeURIComponent(backend)}`, {
      cache: 'no-store',
    })
    if (!response.ok) return null
    return (await response.json()) as IsolationStatus
  } catch {
    return null
  }
}

export async function runEngine(request: RunRequest): Promise<EngineStatus | null> {
  try {
    const response = await fetch('/api/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
    if (!response.ok) return null
    return (await response.json()) as EngineStatus
  } catch {
    return null
  }
}

export function isEngineBusy(status: EngineStatus | null): boolean {
  return Boolean(status && (status.running || status.queued > 0))
}