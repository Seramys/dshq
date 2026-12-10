import { randomUUID } from 'node:crypto'
import {
  cleanupSources,
  compose,
  isIsolationRefused,
  isPolicyRefused,
  loadPolicyChain,
  resolvePluginSources,
  scanProfile,
  type CompositionReport,
  type ComposeOptions,
} from '@dshq/core'

export interface WorkerRequest {
  sources?: string[]
  fromProfile?: string
  home?: string
  includeCore?: boolean
  mode?: 'static' | 'mock' | 'real'
  dshVersions?: string[]
  isolation?: 'auto' | 'docker' | 'wsl' | 'best-effort' | 'none'
  allowNetwork?: boolean
  allowDegraded?: boolean
  cache?: boolean
  concurrency?: number
  chunk?: number
  policyPreset?: string
  policyFile?: string
  minimize?: boolean
  grow?: boolean
  timeoutMs?: number
}

type Outgoing =
  | { type: 'log'; phase: string; detail: string }
  | { type: 'version'; requested: string; dshVersion: string; index: number; total: number }
  | { type: 'report'; report: CompositionReport }
  | { type: 'refused'; message: string }
  | { type: 'error'; message: string }

function send(message: Outgoing): void {
  try {
    process.stdout.write(`${JSON.stringify(message)}\n`)
  } catch {
    // 父进程已退出
  }
}

/**
 * 组合任务的子进程入口。
 *
 * 控制台不直接跑插件代码：每个任务 spawn 一个 `dshq compose-worker`，
 * 通过 stdout 的 JSONL 汇报进度。取消时父进程直接 kill，插件代码随之结束。
 */
export async function runComposeWorker(request: WorkerRequest): Promise<void> {
  const specs = [...(request.sources ?? [])]
  try {
    if (request.fromProfile) {
      const scan = await scanProfile({
        home: request.home,
        profile: request.fromProfile,
        includeCore: request.includeCore,
      })
      specs.push(...scan.plugins.map((plugin) => plugin.dir))
      send({
        type: 'log',
        phase: 'scan',
        detail: `profile ${scan.profile} · ${scan.plugins.length} 个第三方插件`,
      })
    }
    if (!specs.length) throw new Error('没有选择任何插件')

    const resolved = await resolvePluginSources(specs)
    try {
      const remote = resolved.filter((source) => source.kind !== 'dir')
      const mode = request.mode ?? (remote.length ? 'static' : 'mock')
      send({
        type: 'log',
        phase: 'sources',
        detail: `${resolved.length} 个插件（远程 ${remote.length} 个）· 模式 ${mode}`,
      })

      const options: ComposeOptions = {
        mode,
        trust: remote.length ? 'remote' : 'local',
        allowDegraded: request.allowDegraded === true,
        cache: request.cache,
        concurrency: request.concurrency,
        chunk: request.chunk,
        ...(request.policyPreset || request.policyFile
          ? {
              preflightPolicy: (
                await loadPolicyChain({
                  ...(request.policyPreset ? { preset: request.policyPreset } : {}),
                  ...(request.policyFile ? { projectFile: request.policyFile } : {}),
                })
              ).policy,
            }
          : {}),
        minimize: request.minimize,
        grow: request.grow,
        timeoutMs: request.timeoutMs,
        ...(request.dshVersions?.length ? { dshVersions: request.dshVersions } : {}),
        dsh: {
          isolation: request.isolation ?? 'auto',
          allowNetwork: request.allowNetwork,
        },
        onStep: (info) => send({ type: 'log', phase: info.phase, detail: info.detail }),
        onVersion: (info) =>
          send({
            type: 'version',
            requested: info.requested,
            dshVersion: info.dshVersion,
            index: info.index,
            total: info.total,
          }),
      }

      const result = await compose(
        resolved.map((source) => source.dir),
        options,
      )
      send({ type: 'report', report: result.report })
    } finally {
      await cleanupSources(resolved)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (isIsolationRefused(error) || isPolicyRefused(error)) send({ type: 'refused', message })
    else send({ type: 'error', message })
    process.exitCode = isIsolationRefused(error) || isPolicyRefused(error) ? 3 : 2
  }
}

export function newJobId(): string {
  return randomUUID()
}
