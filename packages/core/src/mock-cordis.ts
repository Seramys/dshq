import { createJiti } from 'jiti'
import type {
  EffectKind,
  EffectLedger,
  EffectRecord,
  PluginAnalysis,
} from './types.js'
import { hash } from './utils.js'

export interface SimulationResult {
  ledger: EffectLedger
  applied: boolean
  error?: string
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

  /** Read a service the way Cordis exposes it; unknown names read as undefined. */
  get(name: string): unknown {
    if (this.live.has(this.key('service', name))) return { name }
    return undefined
  }

  has(name: string): boolean {
    return this.live.has(this.key('service', name))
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
    const jiti = createJiti(import.meta.url, {
      interopDefault: true,
      moduleCache: false,
      fsCache: false,
    })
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
      await apply(ctx, options.config)
      applied = true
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
