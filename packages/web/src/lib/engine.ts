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
  matrixProgress: { plugin: string; dshVersion: string; index: number; total: number } | null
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

export type RunRequest =
  | { mode: 'all' | 'matrix' | 'cancel'; versions?: string[] }
  | { mode: 'scenario'; plugin: string; scenarios: string[] }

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