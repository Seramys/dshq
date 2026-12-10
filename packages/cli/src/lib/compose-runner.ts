import { randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cleanupSources,
  compose,
  isIsolationRefused,
  IsolationRefusedError,
  resolvePluginSources,
  scanProfile,
  type CompositionReport,
  type ComposeOptions,
} from '@dshq/core'

export type ComposeJobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface ComposeJobLog {
  at: string
  phase: string
  detail: string
}

export interface ComposeJob {
  id: string
  state: ComposeJobState
  createdAt: string
  startedAt?: string
  finishedAt?: string
  /** 用户请求的原样参数，回显用。 */
  request: ComposeRequest
  logs: ComposeJobLog[]
  /** 解析后的精确 DSH 版本（矩阵模式下逐个回显）。 */
  versions: Array<{ requested: string; dshVersion: string }>
  report?: CompositionReport
  error?: string
  /** 安全拒绝时给出明确原因，前端据此提示。 */
  refused?: boolean
}

export interface ComposeRequest {
  /** 插件源：本地目录、npm:pkg@ver、gh:owner/repo、.tgz。 */
  sources?: string[]
  /** 从本机 profile 取第三方插件。 */
  fromProfile?: string
  home?: string
  includeCore?: boolean
  mode?: 'static' | 'mock' | 'real'
  /** 要测试的 DSH 版本（用户显式选择）。 */
  dshVersions?: string[]
  isolation?: 'auto' | 'docker' | 'wsl' | 'best-effort' | 'none'
  allowNetwork?: boolean
  /** 远程源在宿主执行（需要用户明确确认）。 */
  allowDegraded?: boolean
  /** 复用缓存的组合结论（默认开启）。 */
  cache?: boolean
  minimize?: boolean
  grow?: boolean
  timeoutMs?: number
}

/** 定位 CLI 入口：优先本文件所在包，退回 DSHQ_CLI。 */
function resolveCliEntry(): string {
  if (process.env.DSHQ_CLI) return process.env.DSHQ_CLI
  const here = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [path.join(here, '..', 'index.js'), path.join(here, 'index.js')]
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]
}

const MAX_LOG = 400

/**
 * 组合任务队列。
 *
 * 关键约束：**控制台进程里不执行任何插件代码**。每个任务都 spawn 独立的
 * `dshq compose` 子进程（见 CLI 的 `--json` 输出），这里只负责排队、记录日志、
 * 保存报告。即使插件把子进程搞崩，控制台和 DSH 宿主都不受影响。
 */
export class ComposeRunner {
  private readonly jobs = new Map<string, ComposeJob>()
  private readonly order: string[] = []
  private current?: { id: string; cancelled: boolean; child?: ChildProcess }
  private queue: string[] = []

  private historyFile: string | undefined
  private loaded = false

  constructor(
    private readonly options: {
      /** 任务执行函数；默认走 CLI 子进程，测试时可注入。 */
      execute?: (request: ComposeRequest, job: ComposeJob) => Promise<CompositionReport>
      logger?: (message: string) => void
      maxJobs?: number
      /** 历史文件；默认 ~/.dshq/compose/history.json，传空字符串关闭持久化。 */
      historyFile?: string
    } = {},
  ) {
    this.historyFile =
      options.historyFile === undefined
        ? path.join(os.homedir(), '.dshq', 'compose', 'history.json')
        : options.historyFile || undefined
  }

  /** 首次访问时从磁盘恢复历史（控制台重启后仍能看到）。 */
  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    if (!this.historyFile) return
    try {
      const raw = JSON.parse(await readFile(this.historyFile, 'utf8')) as ComposeJob[]
      if (!Array.isArray(raw)) return
      for (const job of raw.slice(-(this.options.maxJobs ?? 20))) {
        if (!job?.id || this.jobs.has(job.id)) continue
        this.jobs.set(job.id, job)
        this.order.push(job.id)
      }
    } catch {
      // 没有历史或格式损坏：从空开始
    }
  }

  private persistPromise: Promise<void> = Promise.resolve()

  private async persist(): Promise<void> {
    if (!this.historyFile) return
    try {
      const jobs = this.order
        .map((id) => this.jobs.get(id))
        .filter((job): job is ComposeJob => Boolean(job))
      await mkdir(path.dirname(this.historyFile), { recursive: true })
      await writeFile(this.historyFile, `${JSON.stringify(jobs, null, 2)}
`, 'utf8')
    } catch {
      // 持久化失败不影响本次任务
    }
  }

  private log(job: ComposeJob, phase: string, detail: string): void {
    job.logs.push({ at: new Date().toISOString(), phase, detail })
    if (job.logs.length > MAX_LOG) job.logs.splice(0, job.logs.length - MAX_LOG)
    this.options.logger?.(`[compose ${job.id}] ${phase}: ${detail}`)
  }

  async listAsync(): Promise<ComposeJob[]> {
    await this.ensureLoaded()
    return this.list()
  }

  async getAsync(id: string): Promise<ComposeJob | undefined> {
    await this.ensureLoaded()
    // 状态刚变 done 时持久化可能还在写；等它落盘再返回，避免读到半成品历史。
    await this.persistPromise
    return this.get(id)
  }

  list(): ComposeJob[] {
    return this.order
      .map((id) => this.jobs.get(id))
      .filter((job): job is ComposeJob => Boolean(job))
      .reverse()
  }

  get(id: string): ComposeJob | undefined {
    return this.jobs.get(id)
  }

  cancel(id: string): ComposeJob | undefined {
    const job = this.jobs.get(id)
    if (!job) return undefined
    if (job.state === 'queued') {
      this.queue = this.queue.filter((item) => item !== id)
      job.state = 'cancelled'
      job.finishedAt = new Date().toISOString()
      this.log(job, 'cancel', '排队中已取消')
      return job
    }
    if (job.state === 'running' && this.current?.id === id) {
      this.current.cancelled = true
      this.log(job, 'cancel', '正在取消…')
      const child = this.current.child
      if (child && child.exitCode === null) {
        try {
          // 子进程跑的是插件代码；直接杀掉，别等它自己收尾。
          child.kill('SIGTERM')
          setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL')
          }, 3000).unref?.()
        } catch {
          // 已经退出
        }
      }
    }
    return job
  }

  submit(request: ComposeRequest): ComposeJob {
    const job: ComposeJob = {
      id: randomUUID(),
      state: 'queued',
      createdAt: new Date().toISOString(),
      request,
      logs: [],
      versions: [],
    }
    this.jobs.set(job.id, job)
    this.order.push(job.id)
    this.queue.push(job.id)
    const max = this.options.maxJobs ?? 20
    while (this.order.length > max) {
      const removed = this.order.shift()!
      this.jobs.delete(removed)
    }
    this.log(job, 'queued', '任务已排队')
    this.persistPromise = this.persist()
    void this.drain()
    return job
  }

  private async drain(): Promise<void> {
    if (this.current) return
    const id = this.queue.shift()
    if (!id) return
    const job = this.jobs.get(id)
    if (!job || job.state !== 'queued') {
      void this.drain()
      return
    }

    this.current = { id, cancelled: false }
    job.state = 'running'
    job.startedAt = new Date().toISOString()
    this.log(job, 'start', `模式 ${job.request.mode ?? 'mock'}`)

    try {
      const report = await this.runJob(job)
      if (this.current.cancelled) {
        job.state = 'cancelled'
        this.log(job, 'cancel', '已取消')
      } else {
        job.report = report
        job.state = 'done'
        this.log(job, 'done', `verdict ${report.verdict}`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (isIsolationRefused(error)) {
        job.refused = true
        job.state = 'failed'
        this.log(job, 'refused', message)
      } else if (this.current.cancelled) {
        job.state = 'cancelled'
        this.log(job, 'cancel', '已取消')
      } else {
        job.state = 'failed'
        this.log(job, 'error', message)
      }
      job.error = message
    } finally {
      job.finishedAt = new Date().toISOString()
      this.current = undefined
      this.persistPromise = this.persist()
      await this.persistPromise
      void this.drain()
    }
  }

  private async runJob(job: ComposeJob): Promise<CompositionReport> {
    if (this.options.execute) {
      return this.options.execute(job.request, job)
    }
    return this.runInWorker(job)
  }

  /** 通过 `dshq compose-worker` 子进程执行，实时转发 JSONL 进度。 */
  private async runInWorker(job: ComposeJob): Promise<CompositionReport> {
    const cli = resolveCliEntry()
    const child = spawn(process.execPath, [cli, 'compose-worker', JSON.stringify(job.request)], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    })
    if (this.current) this.current.child = child

    let report: CompositionReport | undefined
    let refused: string | undefined
    let failure: string | undefined
    let stderr = ''

    const rl = createInterface({ input: child.stdout! })
    rl.on('line', (line) => {
      const text = line.trim()
      if (!text) return
      let message: { type?: string; [key: string]: unknown }
      try {
        message = JSON.parse(text) as typeof message
      } catch {
        return
      }
      if (message.type === 'log') {
        this.log(job, String(message.phase ?? 'step'), String(message.detail ?? ''))
      } else if (message.type === 'version') {
        job.versions.push({
          requested: String(message.requested ?? ''),
          dshVersion: String(message.dshVersion ?? ''),
        })
        this.log(
          job,
          'version',
          `${Number(message.index) + 1}/${Number(message.total)} ${message.requested} → ${message.dshVersion}`,
        )
      } else if (message.type === 'report') {
        report = message.report as CompositionReport
      } else if (message.type === 'refused') {
        refused = String(message.message ?? '拒绝执行')
      } else if (message.type === 'error') {
        failure = String(message.message ?? '未知错误')
      }
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000)
    })

    const code = await new Promise<number>((resolve) => {
      child.once('error', () => resolve(1))
      child.once('close', (value) => resolve(value ?? 1))
    })
    rl.close()
    if (this.current) this.current.child = undefined

    if (this.current?.cancelled) {
      throw new Error('cancelled')
    }
    if (refused) throw new IsolationRefusedError(refused)
    if (report) return report
    throw new Error(failure ?? stderr.trim().split(/\r?\n/).slice(-5).join('\n') ?? `worker 退出码 ${code}`)
  }

  /** 旧的进程内执行路径，保留给注入 execute 的场景。 */
  private async runInProcess(job: ComposeJob): Promise<CompositionReport> {
    const request = job.request
    const specs = [...(request.sources ?? [])]
    if (request.fromProfile) {
      const scan = await scanProfile({
        home: request.home,
        profile: request.fromProfile,
        includeCore: request.includeCore,
      })
      specs.push(...scan.plugins.map((plugin) => plugin.dir))
      this.log(job, 'scan', `profile ${scan.profile} · ${scan.plugins.length} 个第三方插件`)
    }
    if (!specs.length) throw new Error('没有选择任何插件')

    const resolved = await resolvePluginSources(specs)
    try {
      const remote = resolved.filter((source) => source.kind !== 'dir')
      const mode = request.mode ?? (remote.length ? 'static' : 'mock')
      this.log(
        job,
        'sources',
        `${resolved.length} 个插件（远程 ${remote.length} 个）· 模式 ${mode}`,
      )

      const composeOptions: ComposeOptions = {
        mode,
        trust: remote.length ? 'remote' : 'local',
        allowDegraded: request.allowDegraded === true,
        cache: request.cache,
        minimize: request.minimize,
        grow: request.grow,
        timeoutMs: request.timeoutMs,
        ...(request.dshVersions?.length ? { dshVersions: request.dshVersions } : {}),
        dsh: {
          isolation: request.isolation ?? 'auto',
          allowNetwork: request.allowNetwork,
        },
        onStep: (info) => this.log(job, info.phase, info.detail),
        onVersion: (info) => {
          job.versions.push({ requested: info.requested, dshVersion: info.dshVersion })
          this.log(job, 'version', `${info.index + 1}/${info.total} ${info.requested} → ${info.dshVersion}`)
        },
      }

      const result = await compose(
        resolved.map((source) => source.dir),
        composeOptions,
      )
      return result.report
    } finally {
      await cleanupSources(resolved)
    }
  }
}
