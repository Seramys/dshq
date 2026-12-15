import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execa } from 'execa'
import {
  DEFAULT_DESKTOP_VERSION,
  buildDefaultScenarios,
  doctor,
  selectSmartVersions,
  readManifest,
  scanProfile,
  type DoctorOptions,
  type Report,
  type Scenario,
} from '@dshq/core'

export type EngineRuntime = 'dsh' | 'auto' | 'mock'

/** 每次真实体检留下的一条历史，用于概览的真实趋势（不再用公式生成）。 */
export interface HistoryEntry {
  at: string
  plugin: string
  version: string
  score: number
  badge: Report['badge']
  findings: number
  errors: number
  runtime: Report['runtime']
}

export interface EngineStatus {
  available: true
  profile: string
  profileDir: string
  runtime: EngineRuntime
  running: boolean
  queued: number
  current: string | null
  reportCount: number
  matrixVersions: string[]
  /** npm 上已发布的全部 DSH 版本；矩阵页用它展示“未测试”的灰色列。 */
  availableVersions: string[]
  /** 最近 500 条真实体检历史。 */
  history: HistoryEntry[]
  /** 正在测的矩阵版本（真实进度，null 表示没在跑矩阵）。 */
  matrixProgress: {
    plugin: string
    dshVersion: string
    index: number
    total: number
    /** 当前这一步：装运行时、装测试 profile 都要几分钟，界面要单独显示。 */
    stage?: 'prepare' | 'install-runtime' | 'install-profile' | 'boot' | 'probe' | 'done'
    detail?: string
    /** 这一格从开始到现在已经过了多少秒。 */
    elapsedSeconds?: number
  } | null
  /** 智能选版建议：当前版本 + 最新稳定版 + 最近预发布版。 */
  smartVersions: string[]
  smartVersionsReason: string
  lastRunAt: string | null
  lastError: string | null
  /** 可选场景：显式 --scenario 文件 + 每个插件按注册面自动生成的通用场景。 */
  scenarios: Array<{
    id: string
    name: string
    steps: number
    assertions: number
    /** 场景里显式调用的工具名，用来判断对某个插件是否适用。 */
    tools: string[]
    /** 自动生成的场景只属于这个插件；空表示显式 YAML 场景，对任何插件适用。 */
    plugin?: string
  }>
}

interface CacheEntry {
  fingerprint: string
  report: Report
  ranAt: string
}

interface CacheFile {
  version: 1
  profile: string
  profileDir: string
  runtime: EngineRuntime
  matrixVersions: string[]
  entries: Record<string, CacheEntry>
  history?: HistoryEntry[]
}

interface ScanPlugin {
  name: string
  dir: string
}

interface QueueItem {
  plugin: ScanPlugin
}

export interface ProfileRunnerOptions {
  profile: string
  home?: string
  runtime: EngineRuntime
  matrixVersions: string[]
  pollMs?: number
  doctor?: Omit<DoctorOptions, 'pluginDir' | 'profile' | 'runtime' | 'matrixVersions'>
  /** 可选日志器；不传则用 console。 */
  logger?: { info: (message: string) => void; warn: (message: string) => void; error: (message: string) => void }
}

const VERSION_RE = /^[0-9A-Za-z.+-]+$/

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function fingerprint(dir: string): Promise<string> {
  try {
    const pkg = path.join(dir, 'package.json')
    const [info, manifest] = await Promise.all([stat(pkg), readManifest(dir)])
    return `${manifest.version}:${Math.round(info.mtimeMs)}`
  } catch {
    return 'unknown'
  }
}

function normalizeVersions(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const out: string[] = []
  for (const value of values) {
    const version = String(value).trim()
    if (version && VERSION_RE.test(version) && !out.includes(version)) out.push(version)
    if (out.length >= 8) break
  }
  return out
}

/**
 * 实时体检引擎。
 *
 * - 持续扫描 profile，发现新插件/版本变化就排进队列；
 * - 每次体检都走指定的 runtime（默认真实 DSH），并把版本矩阵一起跑完；
 * - 结果缓存在内存和 `~/.dshq/cache/inspect-<profile>.json`，刷新页面直接读缓存，
 *   不会每次请求都重新启动 DSH；
 * - 同一时刻只跑一个插件，状态通过 /api/status 暴露。
 */
export class ProfileRunner {
  private readonly profile: string
  private readonly home?: string
  private readonly runtime: EngineRuntime
  private readonly pollMs: number
  private readonly doctorOptions: ProfileRunnerOptions['doctor']
  private readonly logger: NonNullable<ProfileRunnerOptions['logger']>
  private matrixVersions: string[]
  private versionsConfigured: boolean
  /** 用户在运行弹窗里显式选择的执行环境；只影响该次运行。 */
  private runIsolation?: 'auto' | 'docker' | 'wsl' | 'best-effort' | 'sandbox'

  private profileDir = ''
  private plugins: ScanPlugin[] = []
  private order: string[] = []
  private entries = new Map<string, CacheEntry>()
  private queue: QueueItem[] = []
  private running = false
  private current: string | null = null
  private lastRunAt: string | null = null
  private lastError: string | null = null
  private scanBusy = false
  private timer: ReturnType<typeof setInterval> | undefined
  private started = false
  private persistChain: Promise<void> = Promise.resolve()
  private readonly cacheFile: string
  private readonly versionsFile: string
  private availableVersions: string[] = []
  private history: HistoryEntry[] = []
  private matrixProgress: EngineStatus['matrixProgress'] = null
  private cancelRequested = false
  private scenarios: Scenario[] = []
  /** 一次性场景运行：只跑指定插件、只跑指定场景，结果不写回缓存报告。 */
  private scenarioRequest:
    | { plugin: string; scenarioIds: string[] }
    | undefined

  constructor(options: ProfileRunnerOptions) {
    this.profile = options.profile
    this.home = options.home
    this.runtime = options.runtime
    this.pollMs = options.pollMs ?? 5000
    this.doctorOptions = options.doctor
    this.logger = options.logger ?? console
    this.versionsConfigured = options.matrixVersions.length > 0
    this.matrixVersions = options.matrixVersions.length
      ? options.matrixVersions
      : [DEFAULT_DESKTOP_VERSION]
    this.cacheFile = path.join(
      os.homedir(),
      '.dshq',
      'cache',
      `inspect-${this.profile.replace(/[^\w.-]/g, '_')}.json`,
    )
    this.versionsFile = path.join(os.homedir(), '.dshq', 'cache', 'dsh-versions.json')
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    await this.loadCache()
    await this.scan()
    this.timer = setInterval(() => void this.scan(), this.pollMs)
    this.timer.unref?.()
    void this.loadVersions()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  getStatus(): EngineStatus {
    return {
      available: true,
      profile: this.profile,
      profileDir: this.profileDir,
      runtime: this.runtime,
      running: this.running,
      queued: this.queue.length,
      current: this.current,
      reportCount: this.entries.size,
      matrixVersions: [...this.matrixVersions],
      availableVersions: [...this.availableVersions],
      history: this.history.slice(-500),
      matrixProgress: this.matrixProgress,
      smartVersions: this.smartSelection().versions,
      smartVersionsReason: this.smartSelection().reason,
      lastRunAt: this.lastRunAt,
      lastError: this.lastError,
      scenarios: [
        ...this.scenarios.map((scenario) => ({
          id: scenario.id,
          name: scenario.name ?? scenario.id,
          steps: scenario.steps.length,
          assertions: scenario.assertions.length,
          tools: [
            ...new Set(
              scenario.steps
                .filter((step) => step.type === 'tool')
                .map((step) => step.name),
            ),
          ],
        })),
        ...[...this.entries.keys()].flatMap((plugin) =>
          this.autoScenariosFor(plugin).map((scenario) => ({
            id: scenario.id,
            name: scenario.name ?? scenario.id,
            steps: scenario.steps.length,
            assertions: scenario.assertions.length,
            tools: [
              ...new Set(
                scenario.steps
                  .filter((step) => step.type === 'tool')
                  .map((step) => step.name),
              ),
            ],
            plugin,
          })),
        ),
      ],
    }
  }

  getReports(): Report[] {
    const ordered: Report[] = []
    for (const name of this.order) {
      const entry = this.entries.get(name)
      if (entry) ordered.push(entry.report)
    }
    for (const [name, entry] of this.entries) {
      if (!this.order.includes(name)) ordered.push(entry.report)
    }
    return ordered
  }

  setScenarios(scenarios: Scenario[]): void {
    this.scenarios = scenarios
  }

  /** 来自 POST /api/run：全量重跑、换矩阵版本，或跑指定场景。 */
  async handleRun(body: unknown): Promise<EngineStatus> {
    const request = (body ?? {}) as {
      mode?: unknown
      versions?: unknown
      plugin?: unknown
      scenarios?: unknown
      isolation?: unknown
    }
    if (
      request.isolation === 'auto' ||
      request.isolation === 'docker' ||
      request.isolation === 'wsl' ||
      request.isolation === 'best-effort' ||
      request.isolation === 'sandbox'
    ) {
      this.runIsolation = request.isolation
    }
    if (request.mode === 'cancel') {
      // 清空排队；正在测的版本会在下一个版本边界停下，避免留下半截 DSH 子进程。
      this.queue = []
      this.scenarioRequest = undefined
      this.cancelRequested = true
      return this.getStatus()
    }
    if (request.mode === 'scenario') {
      const plugin = String(request.plugin ?? '')
      const ids = Array.isArray(request.scenarios)
        ? request.scenarios.map(String)
        : []
      if (!plugin || !ids.length) {
        this.lastError = 'scenario run requires plugin and scenarios'
        return this.getStatus()
      }
      this.scenarioRequest = { plugin, scenarioIds: ids }
      const target = this.plugins.find((item) => item.name === plugin)
      if (target) this.enqueue(target, true)
      return this.getStatus()
    }
    const versions =
      request.mode === 'matrix' || Array.isArray(request.versions)
        ? normalizeVersions(request.versions)
        : []

    if (versions.length) {
      this.matrixVersions = versions
      this.versionsConfigured = true
      this.lastError = null
      await this.persist()
    }

    for (const plugin of this.plugins) this.enqueue(plugin)
    if (!this.plugins.length) await this.scan()
    return this.getStatus()
  }

  /** 从已缓存的报告图自动生成该插件的通用场景（工具调用 / 事件）。 */
  private autoScenariosFor(pluginName: string): Scenario[] {
    const report = this.entries.get(pluginName)?.report
    if (!report) return []
    const tools = (report.graph?.nodes ?? [])
      .filter((node) => node.kind === 'tool' && (!node.plugin || node.plugin === pluginName))
      .map((node) => node.name)
    const events = (report.graph?.nodes ?? [])
      .filter((node) => node.kind === 'event' && (!node.plugin || node.plugin === pluginName))
      .map((node) => node.name)
    return buildDefaultScenarios({
      plugin: pluginName,
      tools,
      events,
      profile: this.profile,
    })
  }

  private smartSelection() {
    // 保持原有分配逻辑不变：当前在用的 + 最新稳定版 + 最近 N 个预发布版。
    // 这里只负责「选哪些版本」；每个选中的版本都会按精确版本下载对应 DSH 执行。
    return selectSmartVersions(this.availableVersions, {
      current: this.matrixVersions,
      limit: Math.max(3, Math.min(6, this.availableVersions.length)),
    })
  }

  private enqueue(plugin: ScanPlugin, force = false): void {
    if (this.current === plugin.name) return
    if (!force && this.queue.some((item) => item.plugin.name === plugin.name)) return
    if (force) this.queue = this.queue.filter((item) => item.plugin.name !== plugin.name)
    this.queue.push({ plugin })
    void this.drain()
  }

  private async drain(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        const { plugin } = this.queue.shift()!
        this.current = plugin.name
        const scenarioRun =
          this.scenarioRequest?.plugin === plugin.name ? this.scenarioRequest : undefined
        if (scenarioRun) this.scenarioRequest = undefined
        try {
          const selected = scenarioRun
            ? [
                ...this.scenarios,
                ...this.autoScenariosFor(plugin.name),
              ].filter((scenario) => scenarioRun.scenarioIds.includes(scenario.id))
            : undefined
          if (scenarioRun && !selected?.length) {
            throw new Error('没有找到所选场景（检查 dshq inspect --scenario 配置）')
          }
          const result = await doctor({
            ...this.doctorOptions,
            onMatrixVersion: selected
              ? undefined
              : (info) => {
                  if (this.cancelRequested) return false
                  this.matrixProgress = { plugin: plugin.name, ...info }
                },
            pluginDir: plugin.dir,
            profile: this.profile,
            runtime: this.runtime,
            // 手动跑场景只验证场景本身：不重跑版本矩阵，否则每个场景都要装/启动多个 DSH。
            matrixVersions: selected ? undefined : this.matrixVersions,
            allowUntested: true,
            ...(this.runIsolation ? { isolation: this.runIsolation } : {}),
            ...(selected ? { scenarios: selected } : {}),
          })
          this.matrixProgress = null
          if (this.cancelRequested) {
            // 已测完的版本是真实结果，照常写入；只是不再继续排队。
            this.cancelRequested = false
            this.queue = []
            this.lastError = '已取消：剩余插件与矩阵版本未执行'
          }
          const fp = await fingerprint(plugin.dir)
          const ranAt = new Date().toISOString()
          if (scenarioRun) {
            // 手动跑场景：只更新场景结果，避免把“矩阵未跑”之类的临时状态写进主报告。
            const existing = this.entries.get(plugin.name)
            if (existing) {
              const report = { ...existing.report, scenarios: result.report.scenarios }
              this.entries.set(plugin.name, { ...existing, report })
              this.logger.info(
                `scenario run ${plugin.name}: ${report.scenarios.map((item) => `${item.name}=${item.passed ? 'pass' : 'fail'}`).join(', ')}`,
              )
            }
            this.lastError = null
            this.lastRunAt = new Date().toISOString()
            await this.persist()
            continue
          }
          this.entries.set(plugin.name, { fingerprint: fp, report: result.report, ranAt })
          this.recordHistory(result.report, ranAt)
          if (!this.order.includes(plugin.name)) this.order.push(plugin.name)
          this.logger.info(
            `scan ${plugin.name}@${result.report.plugin.version} score=${result.report.score} badge=${result.report.badge}`,
          )
          this.lastError = null
        } catch (error) {
          this.lastError = `${plugin.name}: ${errorMessage(error)}`
          this.logger.error(`scan ${plugin.name} failed: ${errorMessage(error)}`)
        }
        this.lastRunAt = new Date().toISOString()
        await this.persist()
      }
    } finally {
      this.running = false
      this.current = null
    }
  }

  private recordHistory(report: Report, at: string): void {
    this.history.push({
      at,
      plugin: report.plugin.name,
      version: report.plugin.version,
      score: report.score,
      badge: report.badge,
      findings: report.findings.length,
      errors: report.findings.filter((finding) => finding.severity === 'error').length,
      runtime: report.runtime,
    })
    if (this.history.length > 2000) this.history = this.history.slice(-2000)
  }

  private async scan(): Promise<void> {
    if (this.scanBusy) return
    this.scanBusy = true
    try {
      const result = await scanProfile({ home: this.home, profile: this.profile })
      this.profileDir = result.profileDir
      this.plugins = result.plugins.map((plugin) => ({ name: plugin.name, dir: plugin.dir }))
      this.order = this.plugins.map((plugin) => plugin.name)

      const present = new Set(this.plugins.map((plugin) => plugin.name))
      let pruned = false
      for (const name of [...this.entries.keys()]) {
        if (!present.has(name)) {
          this.entries.delete(name)
          pruned = true
        }
      }
      if (pruned) await this.persist()

      for (const plugin of this.plugins) {
        const fp = await fingerprint(plugin.dir)
        const entry = this.entries.get(plugin.name)
        if (!entry || entry.fingerprint !== fp) this.enqueue(plugin)
      }
    } catch (error) {
      this.lastError = errorMessage(error)
      this.logger.error(`profile scan failed: ${errorMessage(error)}`)
    } finally {
      this.scanBusy = false
    }
  }

  /** 配置里没给版本时，沿用它上次在 UI 里选过的那组。 */
  private get resolvedVersions(): string[] {
    return this.matrixVersions.length ? this.matrixVersions : [DEFAULT_DESKTOP_VERSION]
  }

  /**
   * 拉取 npm 上所有已发布的 DSH 版本，供矩阵页展示未测试的灰色列。
   * 读缓存优先；缓存超过 24h 或不存在时后台刷新，不阻塞体检。
   */
  private async loadVersions(): Promise<void> {
    // 每次都用「这一次拿到的列表」替换，而不是并进历史累积。
    // 之前用 Set 累积，旧缓存里的 0.0.1-rc.1 之类会永远留在下拉里，
    // 智能补测还会去测这些早就没意义的版本。
    const merge = (versions: unknown) => {
      if (!Array.isArray(versions)) return
      const out: string[] = []
      for (const value of versions) {
        if (typeof value === 'string' && /^[0-9]/.test(value) && !out.includes(value)) {
          out.push(value)
        }
      }
      if (out.length) this.availableVersions = out
    }

    try {
      const cached = JSON.parse(await readFile(this.versionsFile, 'utf8')) as {
        at?: number
        versions?: string[]
      }
      if (
        Array.isArray(cached.versions) &&
        cached.versions.length &&
        typeof cached.at === 'number' &&
        Date.now() - cached.at < 24 * 3600 * 1000
      ) {
        merge(cached.versions)
        return
      }
    } catch {
      // 没有缓存时继续联网拉取
    }

    try {
      const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      const result = await execa(npm, ['view', '@deepseek-ai/dsh', 'versions', '--json'], {
        reject: false,
        timeout: 30_000,
        windowsHide: true,
        shell: process.platform === 'win32',
      })
      if (result.exitCode !== 0) return
      const parsed = JSON.parse(result.stdout) as unknown
      merge(parsed)
      await mkdir(path.dirname(this.versionsFile), { recursive: true })
      await writeFile(
        this.versionsFile,
        JSON.stringify({ at: Date.now(), versions: this.availableVersions }),
        'utf8',
      )
    } catch {
      // 离线时继续用已有缓存（可能为空）
    }
  }

  private async loadCache(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.cacheFile, 'utf8')) as Partial<CacheFile>
      if (raw.version !== 1 || raw.runtime !== this.runtime) return
      if (raw.profileDir) this.profileDir = raw.profileDir
      if (!this.versionsConfigured && Array.isArray(raw.matrixVersions)) {
        const versions = normalizeVersions(raw.matrixVersions)
        if (versions.length) this.matrixVersions = versions
      }
      if (raw.entries && typeof raw.entries === 'object') {
        let latest = 0
        for (const [name, entry] of Object.entries(raw.entries)) {
          if (!entry?.report || typeof entry.fingerprint !== 'string') continue
          // 插件目录可能已经被卸载/删除（例如 `file:` 依赖的源 tarball 没了）。
          // 缓存里的旧报告不能继续当成"这个插件的现状"展示。
          const dir = entry.report.plugin?.path
          if (dir && !existsSync(dir)) continue
          this.entries.set(name, entry)
          if (!this.order.includes(name)) this.order.push(name)
          const ranAt = Date.parse(entry.ranAt)
          if (Number.isFinite(ranAt) && ranAt > latest) latest = ranAt
        }
        if (latest) this.lastRunAt = new Date(latest).toISOString()
      }
      if (Array.isArray(raw.history)) {
        this.history = raw.history
          .filter(
            (item): item is HistoryEntry =>
              Boolean(
                item &&
                  typeof item.at === 'string' &&
                  typeof item.plugin === 'string' &&
                  typeof item.score === 'number',
              ),
          )
          .slice(-2000)
      }
      if (!this.history.length) {
        for (const entry of this.entries.values()) {
          this.recordHistory(entry.report, entry.ranAt)
        }
        this.history.sort((a, b) => a.at.localeCompare(b.at))
      }
    } catch {
      // 没有缓存或缓存损坏时从零开始
    }
  }

  private persist(): Promise<void> {
    const snapshot: CacheFile = {
      version: 1,
      profile: this.profile,
      profileDir: this.profileDir,
      runtime: this.runtime,
      matrixVersions: this.resolvedVersions,
      entries: Object.fromEntries(this.entries),
      history: this.history.slice(-2000),
    }
    this.persistChain = this.persistChain
      .then(async () => {
        const dir = path.dirname(this.cacheFile)
        await mkdir(dir, { recursive: true })
        const temp = `${this.cacheFile}.${process.pid}.tmp`
        await writeFile(temp, JSON.stringify(snapshot), 'utf8')
        await rename(temp, this.cacheFile)
      })
      .catch(() => {
        // 缓存写失败不能影响体检
      })
    return this.persistChain
  }
}