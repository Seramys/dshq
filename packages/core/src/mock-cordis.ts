import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createJiti } from 'jiti'
import type {
  EffectKind,
  EffectLedger,
  EffectRecord,
  PluginAnalysis,
} from './types.js'
import { DSH_SERVICES } from './dsh-services.js'
import { hash } from './utils.js'

export interface SimulationResult {
  ledger: EffectLedger
  applied: boolean
  error?: string
}

/**
 * 宿主包（`@deepseek-ai/*`）不在插件自己的 node_modules 里，而是由 DSH 运行时提供。
 * mock 运行时直接 import 插件入口时，Node 解析不到它们，会把正常插件误判成
 * `runtime/load` 失败（69 / broken）。这里找出可用的宿主包根目录，交给 jiti 的
 * alias 解析，让插件像在真实 DSH 里一样拿到这些模块。
 */
function hostRoots(): string[] {
  const roots: string[] = []
  const push = (root: string | undefined) => {
    if (!root) return
    try {
      const resolved = realpathSync(root)
      if (existsSync(path.join(resolved, '@deepseek-ai')) && !roots.includes(resolved)) {
        roots.push(resolved)
      }
    } catch {
      // 目录不存在或不可读：跳过。
    }
  }

  // 1. dshq 自己安装的依赖（开发仓库、全局 CLI、插件包都可能带一份）。
  try {
    const require = createRequire(import.meta.url)
    push(path.dirname(require.resolve('@dshq/core/package.json')).replace(/[\\/]@dshq[\\/]core$/, ''))
  } catch {
    // 没有 @dshq/core 的解析路径时继续。
  }
  push(path.join(process.cwd(), 'node_modules'))
  push(path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules'))

  // 2. 本机已有的 DSH 安装（dshq 缓存、桌面版、全局 npm）。
  const caches = [
    process.env.DSHQ_DSH_CACHE,
    path.join(os.homedir(), '.dshq', 'dsh-cache'),
  ].filter(Boolean) as string[]
  for (const cache of caches) {
    try {
      for (const entry of readdirSync(cache)) {
        push(path.join(cache, entry, 'node_modules'))
      }
    } catch {
      // 缓存目录不存在。
    }
  }

  return roots
}

/** `@deepseek-ai/x` → 第一个能找到它的宿主 node_modules 里的绝对路径。 */
function buildHostAliases(roots: string[]): Record<string, string> {
  const aliases: Record<string, string> = {}
  for (const root of roots) {
    const scope = path.join(root, '@deepseek-ai')
    let names: string[] = []
    try {
      names = readdirSync(scope)
    } catch {
      continue
    }
    for (const name of names) {
      const specifier = `@deepseek-ai/${name}`
      if (aliases[specifier]) continue
      const dir = path.join(scope, name)
      try {
        // 让 jiti 走包自己的 exports/main，而不是猜文件。
        const require = createRequire(path.join(dir, 'package.json'))
        aliases[specifier] = require.resolve(dir)
      } catch {
        if (existsSync(path.join(dir, 'package.json'))) aliases[specifier] = dir
      }
    }
  }
  return aliases
}

/**
 * jiti 的 `alias` 只覆盖它自己转译的静态 import；插件里的动态 `import()`
 * 会走 Node 原生解析，仍然找不到宿主包。用 `module.registerHooks`（Node 22.15+）
 * 在模拟期间把 `@deepseek-ai/*` 指到宿主安装里的真实文件，结束后注销。
 */
function registerHostHooks(aliases: Record<string, string>): { deregister: () => void } | undefined {
  if (!Object.keys(aliases).length || typeof registerHooks !== 'function') return undefined
  try {
    return registerHooks({
      resolve(specifier, context, nextResolve) {
        const direct = aliases[specifier]
        if (direct) {
          return { url: pathToFileURL(direct).href, shortCircuit: true }
        }
        const slash = specifier.indexOf('/')
        if (specifier.startsWith('@')) {
          const second = specifier.indexOf('/', slash + 1)
          if (second > 0) {
            const pack = specifier.slice(0, second)
            const entry = aliases[pack]
            if (entry) {
              const rest = specifier.slice(second + 1)
              return {
                url: pathToFileURL(path.join(path.dirname(entry), rest)).href,
                shortCircuit: true,
              }
            }
          }
        }
        return nextResolve(specifier, context)
      },
    })
  } catch {
    return undefined
  }
}

/** 只有这些注册项重复才是错误；事件/config/子插件允许多份。 */
const DUPLICATE_KINDS: ReadonlySet<EffectKind> = new Set(['tool', 'service', 'command', 'ui'])

interface Registration {
  id: string
  kind: EffectKind
  target: string
  dispose: () => void
  reverted: boolean
}

class MockContext {
  readonly pluginId: string
  private seq = 0
  private registrations: Registration[] = []
  private live = new Map<string, Set<string>>()
  private stubs = new Set<string>()
  private records: EffectRecord[] = []
  private loadOrder: string[] = []
  private unloadOrder: string[] = []
  private duplicates: string[] = []
  private activated: string[] = []
  private deactivated: string[] = []
  private errors: string[] = []

  constructor(pluginId: string) {
    this.pluginId = pluginId
  }

  private key(kind: EffectKind, target: string): string {
    return `${kind}:${target}`
  }

  private add(kind: EffectKind, target: string, dispose: () => void): () => void {
    const key = this.key(kind, target)
    const set = this.live.get(key) ?? new Set<string>()
    if (set.has(target) && DUPLICATE_KINDS.has(kind)) this.duplicates.push(key)
    set.add(target)
    this.live.set(key, set)

    const id = `fx_${hash(`${this.pluginId}:${kind}:${target}:${this.seq++}`)}`
    const record: EffectRecord = {
      id,
      pluginId: this.pluginId,
      kind,
      target,
      createdAt: Date.now(),
      leaked: false,
      evidenceStrength: 'observed',
    }
    this.records.push(record)
    this.loadOrder.push(key)

    let reverted = false
    const wrapped = () => {
      if (reverted) return
      reverted = true
      try {
        dispose()
      } catch (error) {
        this.errors.push(`dispose ${key}: ${error instanceof Error ? error.message : String(error)}`)
      }
      set.delete(target)
      if (!set.size) this.live.delete(key)
      record.revertedAt = Date.now()
      this.unloadOrder.push(key)
    }
    this.registrations.push({ id, kind, target, dispose: wrapped, reverted: false })
    return wrapped
  }

  /* ---------------- context surface ---------------- */

  on(event: string, _handler: unknown): () => void {
    return this.add('event', event, () => {})
  }

  once(event: string, _handler: unknown): () => void {
    return this.add('event', event, () => {})
  }

  set(name: string, _value: unknown): () => void {
    return this.add('service', name, () => {})
  }

  provide(name: string, _value: unknown): () => void {
    return this.add('service', name, () => {})
  }

  /**
   * 宿主服务（`web`、`settings` 等）由 DSH 提供，插件会直接 `ctx.web.xxx()`。
   * mock 运行时不实现它们，但也不能返回 undefined——否则正常插件会在加载期
   * 崩掉，被误判成 broken。这里返回一个宽松的桩：任意属性都是可调用的 no-op。
   * 用到的桩会记进 ledger.stubs，由 `runtime/stub-services` 规则如实提示。
   */
  private hostStub(name: string): unknown {
    this.stubs.add(name)
    const fn = function () {} as unknown as Record<PropertyKey, unknown>
    const stub: Record<PropertyKey, unknown> = new Proxy(fn, {
      get: (target, prop) => {
        if (prop === 'then') return undefined
        if (prop === Symbol.toPrimitive || prop === 'toString' || prop === 'valueOf') {
          return () => `[dshq host stub: ${name}]`
        }
        if (prop in target) return Reflect.get(target, prop)
        return stub
      },
      apply: () => stub,
      construct: () => stub,
    })
    return stub
  }

  /** Read a service the way Cordis exposes it; unknown names read as undefined. */
  get(name: string): unknown {
    if (this.live.has(this.key('service', name))) return { name }
    if (DSH_SERVICES.has(name)) return this.hostStub(name)
    return undefined
  }

  has(name: string): boolean {
    if (this.live.has(this.key('service', name))) return true
    if (DSH_SERVICES.has(name)) {
      this.stubs.add(name)
      return true
    }
    return false
  }

  access(_name: string): unknown {
    return undefined
  }

  effect(fn: () => unknown): () => void {
    let inner: (() => void) | undefined
    const record = this.add('config', `effect:${this.seq++}`, () => inner?.())
    try {
      const result = fn()
      if (typeof result === 'function') inner = result as () => void
    } catch (error) {
      this.errors.push(`effect: ${error instanceof Error ? error.message : String(error)}`)
    }
    return record
  }

  plugin(name: string, apply?: (ctx: unknown) => unknown): () => void {
    const dispose = this.add('plugin', name, () => {})
    if (typeof apply === 'function') {
      try {
        apply(this)
      } catch (error) {
        this.errors.push(`child plugin ${name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    return dispose
  }

  inject(deps: string[] | string, fn: () => unknown): () => void {
    const list = Array.isArray(deps) ? deps : [deps]
    const available = list.every((dep) => this.live.has(this.key('service', dep)))
    if (available) {
      this.activated.push(list.join(','))
      try {
        fn()
      } catch (error) {
        this.errors.push(`inject: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    return () => {
      this.deactivated.push(list.join(','))
    }
  }

  command(name: string, _def?: unknown): () => void {
    return this.add('command', name, () => {})
  }

  readonly commands = {
    register: (def: { name?: string }) => this.add('command', def?.name ?? 'anonymous', () => {}),
  }

  readonly tools = {
    register: (def: { name?: string }) => this.add('tool', def?.name ?? 'anonymous', () => {}),
  }

  readonly slots = {
    inject: (_name: string, fn: () => unknown) => {
      try {
        fn()
      } catch (error) {
        this.errors.push(`slot inject: ${error instanceof Error ? error.message : String(error)}`)
      }
      return () => {}
    },
    register: (def: { name?: string }, _component?: unknown) =>
      this.add('ui', def?.name ?? 'anonymous', () => {}),
  }

  readonly logger = {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  }

  /* ---------------- lifecycle ---------------- */

  disposeAll(): void {
    for (const registration of [...this.registrations].reverse()) {
      if (registration.reverted) continue
      registration.dispose()
      registration.reverted = true
    }
    for (const record of this.records) {
      if (!record.revertedAt) record.leaked = true
    }
  }

  snapshot(): Record<string, string[]> {
    const out: Record<string, string[]> = {}
    for (const [key, set] of this.live) out[key] = Array.from(set).sort()
    return out
  }

  /** 插件通过属性访问服务（`ctx.web`、`ctx.settings`），这里把宿主服务接上桩。 */
  facade(): this {
    return new Proxy(this, {
      get: (target, prop, receiver) => {
        if (prop in target) return Reflect.get(target, prop, receiver)
        if (typeof prop === 'string' && DSH_SERVICES.has(prop)) return target.hostStub(prop)
        return undefined
      },
      has: (target, prop) => {
        if (prop in target) return true
        return typeof prop === 'string' && DSH_SERVICES.has(prop)
      },
    })
  }

  ledger(loadTimeMs: number, unloadTimeMs: number): EffectLedger {
    return {
      records: this.records,
      loadOrder: this.loadOrder,
      unloadOrder: this.unloadOrder,
      duplicateRegistrations: this.duplicates,
      loadTimeMs,
      unloadTimeMs,
      activated: this.activated,
      deactivated: this.deactivated,
      errors: this.errors,
      ...(this.stubs.size ? { stubs: [...this.stubs].sort() } : {}),
    }
  }
}

export function emptyLedger(): EffectLedger {
  return {
    records: [],
    loadOrder: [],
    unloadOrder: [],
    duplicateRegistrations: [],
    loadTimeMs: 0,
    unloadTimeMs: 0,
    activated: [],
    deactivated: [],
    errors: [],
  }
}

export async function simulatePlugin(
  analysis: PluginAnalysis,
  options: { config?: unknown } = {},
): Promise<SimulationResult> {
  if (!analysis.entry) {
    return { applied: false, error: 'no entry file', ledger: emptyLedger() }
  }

  const ctx = new MockContext(analysis.manifest.name)
  const start = performance.now()
  let applied = false
  let error: string | undefined

  try {
    const aliases = buildHostAliases(hostRoots())
    const hooks = registerHostHooks(aliases)
    const jiti = createJiti(import.meta.url, {
      interopDefault: true,
      moduleCache: false,
      fsCache: false,
      ...(Object.keys(aliases).length ? { alias: aliases } : {}),
    })
    try {
      const mod = (await jiti.import(analysis.entry)) as Record<string, unknown>
      const apply =
        typeof mod.apply === 'function'
          ? mod.apply
          : typeof (mod.default as Record<string, unknown> | undefined)?.apply === 'function'
            ? ((mod.default as Record<string, unknown>).apply as (...args: unknown[]) => unknown)
            : typeof mod.default === 'function'
              ? (mod.default as (...args: unknown[]) => unknown)
              : undefined

      if (!apply) {
        error = 'module does not export apply()'
      } else {
        await apply(ctx.facade(), options.config)
        applied = true
      }
    } finally {
      hooks?.deregister()
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err)
  }

  const loadTimeMs = performance.now() - start
  const unloadStart = performance.now()
  ctx.disposeAll()
  const unloadTimeMs = performance.now() - unloadStart

  return {
    applied,
    error,
    ledger: ctx.ledger(loadTimeMs, unloadTimeMs),
  }
}
