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
import {
  installCapabilityHooks,
  mergeCapabilities,
  type Capability,
  type CapabilityKind,
} from './capabilities.js'
import { hash } from './utils.js'

export interface SimulationResult {
  ledger: EffectLedger
  applied: boolean
  error?: string
  /** apply() 期间观测到的 fs / 网络 / 子进程访问（观测，不是拦截）。 */
  capabilities: Capability[]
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
  /** 当前正在执行的插件；组合模拟时会在 apply 之间切换，记录仍按插件归属。 */
  pluginId: string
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

  /**
   * 按真实 Cordis 的 effect 语义执行一个回调，返回它的 disposer。
   *
   * Cordis 会把回调的返回值统一当 effect 处理：函数是 disposer；生成器要
   * 执行到底并收集每个 yield 的 disposer（`ctx.effect(function* () { yield … })`
   * 是 DSH 里的常见写法）；Promise 会被等待，失败计入 ledger 而不是变成
   * 未处理的 rejection。错误只记录、不冒泡——一个插件失败不能打断其余插件。
   */
  private runEffect(fn: () => unknown, label: string): (() => void) | undefined {
    try {
      const result = fn()
      if (typeof result === 'function') return result as () => void
      if (result && typeof result === 'object') {
        if (typeof (result as PromiseLike<unknown>).then === 'function') {
          ;(result as Promise<unknown>).catch((error) => {
            this.errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`)
          })
          return undefined
        }
        if (Symbol.iterator in result) {
          const disposers: Array<() => void> = []
          const iter = (result as Iterable<unknown>)[Symbol.iterator]()
          while (true) {
            const step = iter.next()
            if (step.done) break
            if (typeof step.value === 'function') disposers.push(step.value as () => void)
          }
          return () => {
            for (const dispose of disposers.reverse()) {
              try {
                dispose()
              } catch (error) {
                this.errors.push(
                  `dispose ${label}: ${error instanceof Error ? error.message : String(error)}`,
                )
              }
            }
          }
        }
      }
    } catch (error) {
      this.errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`)
    }
    return undefined
  }

  effect(fn: () => unknown): () => void {
    let inner: (() => void) | undefined
    const record = this.add('config', `effect:${this.seq++}`, () => inner?.())
    inner = this.runEffect(fn, 'effect')
    return record
  }

  plugin(name: string, apply?: (ctx: unknown) => unknown): () => void {
    let inner: (() => void) | undefined
    const dispose = this.add('plugin', name, () => inner?.())
    if (typeof apply === 'function') {
      inner = this.runEffect(() => apply(this.facade()), `child plugin ${name}`)
    }
    return dispose
  }

  inject(deps: string[] | string, fn: (scoped: unknown) => unknown): () => void {
    const list = Array.isArray(deps) ? deps : [deps]
    const available = list.every((dep) => this.has(dep))
    let inner: (() => void) | undefined
    if (available) {
      this.activated.push(list.join(','))
      // 真实 Cordis 的 `inject(deps, cb)` 会把**子 context** 传给回调
      // （cordis 内部是 `runtime.callback(this.ctx, config)`）。插件里最常见的
      // 写法 `ctx.inject(deps, (scoped) => scoped.effect(...))` 依赖这个参数；
      // 之前这里调的是 `fn()`，参数是 undefined，标准写法会在 mock 里崩成
      // `Cannot read properties of undefined (reading 'effect')`，把正常插件
      // 误判成 broken。宿主服务（web/slots/settings…）按 DSH profile 提供处理，
      // 和 `has()`/`get()` 保持一致。
      inner = this.runEffect(() => fn(this.facade()), `inject(${list.join(',')})`)
    }
    return () => {
      inner?.()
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
      // DSH 自己的插件普遍写成 `slots.inject(name, function* () { yield slots.register(…) })`：
      // 回调是个生成器，必须执行到底才能观测到 register；返回值里的 disposer 也归
      // 这个 inject。
      const inner = this.runEffect(fn, 'slot inject')
      return () => inner?.()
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

export interface MultiSimulationResult {
  ledger: EffectLedger
  perPlugin: Array<{
    name: string
    applied: boolean
    error?: string
    loadTimeMs: number
  }>
  /** 每个插件在 apply() 期间观测到的能力访问。 */
  capabilities: Record<string, Capability[]>
}

/**
 * 在一个共享的模拟 Cordis 上下文里依次执行多个插件的 apply()。
 *
 * 与逐个 `simulatePlugin` 再合并相比，共享上下文能观测到**跨插件**的注册冲突
 * （同一个 tool/service/command/ui 名被两个插件注册），这正是 compose 的核心。
 * 注意：mock 只覆盖注册面，不覆盖真实 fiber 生命周期与版本行为——最终判定
 * 仍以 real 模式为准（外部 runner 是法官）。
 */
export async function simulatePlugins(
  analyses: PluginAnalysis[],
  options: { config?: unknown } = {},
): Promise<MultiSimulationResult> {
  const ctx = new MockContext('compose')
  const perPlugin: MultiSimulationResult['perPlugin'] = []
  const capabilities: Record<string, Capability[]> = {}
  const aliases = buildHostAliases(hostRoots())
  const totalStart = performance.now()

  // 观测钩子覆盖所有插件的 apply()；按当前执行的插件归属。
  let current: { name: string; entries: Array<[CapabilityKind, string]> } | undefined
  const restoreCapabilities = installCapabilityHooks((kind, target) => {
    current?.entries.push([kind, target])
  })

  try {
    for (const analysis of analyses) {
      const name = analysis.manifest.name
      if (!analysis.entry) {
        perPlugin.push({ name, applied: false, error: 'no entry file', loadTimeMs: 0 })
        capabilities[name] = []
        continue
      }

      ctx.pluginId = name
      current = { name, entries: [] }
      const start = performance.now()
      let applied = false
      let error: string | undefined
      const hooks = registerHostHooks(aliases)
      try {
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

      perPlugin.push({
        name,
        applied,
        ...(error ? { error } : {}),
        loadTimeMs: performance.now() - start,
      })
      capabilities[name] = mergeCapabilities(current.entries)
      current = undefined
    }

    const loadTimeMs = performance.now() - totalStart
    const unloadStart = performance.now()
    ctx.disposeAll()
    const unloadTimeMs = performance.now() - unloadStart

    return {
      ledger: ctx.ledger(loadTimeMs, unloadTimeMs),
      perPlugin,
      capabilities,
    }
  } finally {
    restoreCapabilities()
  }
}

export async function simulatePlugin(
  analysis: PluginAnalysis,
  options: { config?: unknown } = {},
): Promise<SimulationResult> {
  if (!analysis.entry) {
    return { applied: false, error: 'no entry file', ledger: emptyLedger(), capabilities: [] }
  }

  const ctx = new MockContext(analysis.manifest.name)
  const start = performance.now()
  let applied = false
  let error: string | undefined
  const capabilityEntries: Array<[CapabilityKind, string]> = []
  const restoreCapabilities = installCapabilityHooks((kind, target) => {
    capabilityEntries.push([kind, target])
  })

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
  try {
    ctx.disposeAll()
  } finally {
    restoreCapabilities()
  }
  const unloadTimeMs = performance.now() - unloadStart

  return {
    applied,
    error,
    ledger: ctx.ledger(loadTimeMs, unloadTimeMs),
    capabilities: mergeCapabilities(capabilityEntries),
  }
}
