import { createRequire } from 'node:module'

export type CapabilityKind = 'fs' | 'net' | 'process'

export interface Capability {
  kind: CapabilityKind
  target: string
  count: number
}

export type CapabilityRecorder = (kind: CapabilityKind, target: string) => void

type AnyFn = (...args: unknown[]) => unknown
type AnyModule = Record<string, unknown>

function text(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 160)
  if (value instanceof URL) return value.toString().slice(0, 160)
  if (Buffer.isBuffer(value)) return value.toString('utf8', 0, 80)
  return String(value).slice(0, 160)
}

function hostOf(options: unknown, fallbackPort?: unknown): string {
  if (options && typeof options === 'object') {
    const record = options as Record<string, unknown>
    const host = record.hostname ?? record.host ?? record.path ?? 'unknown'
    const port = record.port ?? ''
    return port ? `${String(host)}:${String(port)}` : String(host)
  }
  return fallbackPort === undefined ? text(options) : `${text(options)}:${text(fallbackPort)}`
}

/**
 * 在 mock 模拟期间给 Node 内置模块打观测钩子：
 * 记录插件执行期间对 fs / 网络 / 子进程的访问。
 *
 * 这是**观测**，不是沙箱，也不是拦截：它回答「插件碰了什么」，不保证安全。
 * 只覆盖通过 Node 内置模块发生的访问；原生插件、动态 eval、混淆代码可以绕过。
 */
export function installCapabilityHooks(record: CapabilityRecorder): () => void {
  const require = createRequire(import.meta.url)
  const restores: Array<() => void> = []

  const patch = (
    target: AnyModule | undefined,
    key: string,
    kind: CapabilityKind,
    describe: (...args: unknown[]) => string,
  ): void => {
    if (!target) return
    const original = target[key]
    if (typeof original !== 'function') return
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      try {
        record(kind, describe(...args))
      } catch {
        // 观测失败不能影响插件执行
      }
      return (original as AnyFn).apply(this, args)
    }
    try {
      target[key] = wrapped
      restores.push(() => {
        target[key] = original
      })
    } catch {
      // 某些内置属性不可写：跳过，不影响主流程
    }
  }

  const fs = require('node:fs') as AnyModule
  for (const key of ['readFile', 'readFileSync', 'createReadStream']) {
    patch(fs, key, 'fs', (...args) => `read:${text(args[0])}`)
  }
  for (const key of ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream']) {
    patch(fs, key, 'fs', (...args) => `write:${text(args[0])}`)
  }
  for (const key of ['readdir', 'readdirSync', 'opendir', 'opendirSync']) {
    patch(fs, key, 'fs', (...args) => `list:${text(args[0])}`)
  }
  for (const key of ['mkdir', 'mkdirSync']) {
    patch(fs, key, 'fs', (...args) => `mkdir:${text(args[0])}`)
  }
  for (const key of ['rm', 'rmSync', 'unlink', 'unlinkSync']) {
    patch(fs, key, 'fs', (...args) => `delete:${text(args[0])}`)
  }
  for (const key of ['rename', 'renameSync', 'copyFile', 'copyFileSync']) {
    patch(fs, key, 'fs', (...args) => `write:${text(args[1] ?? args[0])}`)
  }

  const child = require('node:child_process') as AnyModule
  for (const key of ['exec', 'execSync', 'spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) {
    patch(child, key, 'process', (...args) => text(args[0] ?? 'child_process'))
  }

  const net = require('node:net') as AnyModule
  for (const key of ['connect', 'createConnection']) {
    patch(net, key, 'net', (...args) => hostOf(args[0], args[1]))
  }

  const http = require('node:http') as AnyModule
  const https = require('node:https') as AnyModule
  for (const mod of [http, https]) {
    for (const key of ['request', 'get']) {
      patch(mod, key, 'net', (...args) => hostOf(args[0], args[1]))
    }
  }

  const originalFetch = globalThis.fetch
  if (typeof originalFetch === 'function') {
    try {
      globalThis.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
        try {
          record('net', `fetch:${text(input)}`)
        } catch {
          // ignore
        }
        return originalFetch(input, init)
      } as typeof fetch
      restores.push(() => {
        globalThis.fetch = originalFetch
      })
    } catch {
      // ignore
    }
  }

  return () => {
    for (const restore of restores.reverse()) {
      try {
        restore()
      } catch {
        // ignore
      }
    }
  }
}

/** 把 `kind:target` 计数合并成稳定排序的能力列表。 */
export function mergeCapabilities(entries: Iterable<[CapabilityKind, string]>): Capability[] {
  const counts = new Map<string, Capability>()
  for (const [kind, target] of entries) {
    const key = `${kind}\u0000${target}`
    const existing = counts.get(key)
    if (existing) existing.count += 1
    else counts.set(key, { kind, target, count: 1 })
  }
  return [...counts.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.target.localeCompare(b.target),
  )
}
