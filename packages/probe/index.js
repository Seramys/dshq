import { appendFileSync } from 'node:fs'

export const name = 'dshq-probe'
export const inject = ['tools']

const STATE_NAMES = ['pending', 'loading', 'active', 'failed', 'unloading', 'disposed']

/**
 * A tiny Cordis plugin that records real DSH plugin lifecycle into a JSONL file.
 *
 * Environment:
 *   DSHQ_EVENT_LOG      absolute path of the JSONL output
 *   DSHQ_TARGET_PLUGIN  optional plugin name filter
 */
export function apply(ctx) {
  const file = process.env.DSHQ_EVENT_LOG
  if (!file) return
  // 允许传多个候选名（插件导出名 / 包名 / 包名末段），用 | 分隔。
  const targets = (process.env.DSHQ_TARGET_PLUGIN ?? '')
    .split('|')
    .map((value) => value.trim())
    .filter(Boolean)
  const matchesTarget = (name) =>
    Boolean(
      name &&
        (targets.includes(name) ||
          targets.includes(name.split('/').pop()) ||
          targets.some((value) => value.split('/').pop() === name)),
    )
  let last = null

  const write = (type, data = {}) => {
    try {
      appendFileSync(
        file,
        `${JSON.stringify({ type, t: Date.now(), pid: process.pid, data })}\n`,
        'utf8',
      )
    } catch {
      // A probe must never break the host.
    }
  }

  const snapshot = (fiber) => {
    let pluginName = ''
    try {
      pluginName = fiber?.name ?? ''
    } catch {
      pluginName = ''
    }
    let effects = []
    try {
      effects = fiber?.getEffects?.()?.map((effect) => effect.label) ?? []
    } catch {
      effects = []
    }
    return {
      name: pluginName,
      state: STATE_NAMES[fiber?.state] ?? String(fiber?.state ?? ''),
      effects,
    }
  }

  let hmrAttempted = false
  let hmrPending = null
  let lastFiber = null
  let scenarioAttempted = false
  let explicitRan = false
  const fibers = new Set()
  /** 没匹配上目标的 fiber 名字（例如入口没导出 name 时 Cordis 叫它 root）。 */
  const seenNames = []

  let scenarioEvents = []
  try {
    const parsed = JSON.parse(process.env.DSHQ_SCENARIO_EVENTS ?? '[]')
    if (Array.isArray(parsed)) {
      scenarioEvents = parsed.filter((event) => typeof event === 'string')
    }
  } catch {
    scenarioEvents = []
  }

  let scenarioTools = []
  try {
    const parsed = JSON.parse(process.env.DSHQ_SCENARIO_TOOLS ?? '[]')
    if (Array.isArray(parsed)) {
      scenarioTools = parsed.filter((call) => call && typeof call.name === 'string')
    }
  } catch {
    scenarioTools = []
  }

  // 显式场景：每个场景单独执行、单独记录结果。
  let scenarioSpec = []
  try {
    const parsed = JSON.parse(process.env.DSHQ_SCENARIO_SPEC ?? '[]')
    if (Array.isArray(parsed)) {
      scenarioSpec = parsed.filter((scenario) => scenario && typeof scenario.id === 'string')
    }
  } catch {
    scenarioSpec = []
  }

  const toSafe = (value) => {
    try {
      const json = JSON.stringify(value)
      if (json === undefined) return String(value)
      return json.length > 2000 ? `${json.slice(0, 2000)}…` : JSON.parse(json)
    } catch {
      return String(value)
    }
  }

  const fileHmrFile = process.env.DSHQ_HMR_FILE
  const fileHmr = process.env.DSHQ_HMR_MODE === 'file' && Boolean(fileHmrFile)

  const collectEffectLabels = () => {
    const labels = new Set()
    const collect = (fiber) => {
      try {
        for (const effect of fiber?.getEffects?.() ?? []) {
          if (effect?.label) labels.add(effect.label)
        }
      } catch {
        // fiber may be unloading
      }
    }
    if (lastFiber) collect(lastFiber)
    for (const fiber of fibers) {
      if (!lastFiber || fiber === lastFiber) continue
      let current = fiber.parent
      let under = false
      let guard = 0
      while (current && guard++ < 30) {
        if (current.fiber === lastFiber) {
          under = true
          break
        }
        current = current.fiber?.parent
      }
      if (under) collect(fiber)
    }
    return labels
  }

  /**
   * 双参数 / 需要真实上下文的会话事件：探针没法伪造一个可信的 session。
   *
   * 伪造 `{}` 当 session、`undefined` 当 event 会让监听器崩在读 `event.seq` 上，
   * 于是「探针不会构造这个事件」被记成插件缺陷。真实宿主发的是完整 session
   * 与带 seq/type/time/data 的事件，探针做不到同等保真，所以直接跳过，
   * 并在结果里说明跳过了哪些，不静默吞掉。
   */
  const SKIP_EVENTS = new Set(['session/event', 'session/created', 'session/disposed'])

  /** 按真实签名构造 emit 参数；未知事件沿用单参数空 payload。 */
  const scenarioPayload = (event) => {
    if (SKIP_EVENTS.has(event)) return []
    return [{}]
  }

  const runScenarioEvents = async (fiber) => {
    if (scenarioAttempted) return
    const allEffects = collectEffectLabels()
    const dynamicEvents = []
    for (const label of allEffects) {
      const match = /^ctx\.(?:on|once)\(["']([^"']+)["']\)/.exec(label)
      if (match?.[1]) dynamicEvents.push(match[1])
    }
    const eventsToEmit = [...new Set([...scenarioEvents, ...dynamicEvents])].filter(
      (event) => !event.startsWith('internal/') && event !== 'dispose',
    )
    if (!eventsToEmit.length && !scenarioTools.length && process.env.DSHQ_SCENARIOS !== '1') {
      return
    }
    scenarioAttempted = true
    const startedAt = Date.now()
    const errors = []
    const toolResults = []
    const emitted = new Set()
    const skipped = []
    const emitEvent = async (event) => {
      if (emitted.has(event)) return
      emitted.add(event)
      if (SKIP_EVENTS.has(event)) {
        skipped.push(event)
        return
      }
      try {
        // 有些事件不是单参数：`session/event` 的监听器签名是 `(session, event)`，
        // 只发 `{}` 会让监听器读到 `undefined.seq`，把正常插件误判成有缺陷。
        // 这类事件要么按真实签名构造 payload，要么直接跳过（见 SKIP_EVENTS）。
        const result = ctx.emit?.(event, ...scenarioPayload(event))
        if (result && typeof result.then === 'function') await result
      } catch (error) {
        errors.push(`${event}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    for (const event of eventsToEmit) await emitEvent(event)
    // 事件回调里可能才挂载子插件；再扫一次子 fiber 的事件并发射（最多两轮）。
    for (let round = 0; round < 2; round += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      const extra = []
      for (const label of collectEffectLabels()) {
        const match = /^ctx\.(?:on|once)\(["']([^"']+)["']\)/.exec(label)
        if (!match?.[1] || emitted.has(match[1])) continue
        if (match[1].startsWith('internal/') || match[1] === 'dispose') continue
        extra.push(match[1])
      }
      if (!extra.length) break
      for (const event of extra) await emitEvent(event)
    }
    const finalEffects = collectEffectLabels()

    // ctx.get 在 inactive 上下文会抛「cannot get required service」；
    // 探针不能因此让宿主崩溃。
    let tools
    try {
      tools = ctx.tools ?? ctx.get?.('tools')
    } catch {
      tools = undefined
    }
    for (const call of scenarioTools) {
      try {
        const definition = tools?.get?.(call.name)
        if (!definition || typeof definition.execute !== 'function') {
          toolResults.push({ name: call.name, status: 'missing' })
          continue
        }
        const result = await Promise.race([
          Promise.resolve(definition.execute(call.args ?? {}, ctx)),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('tool timeout')), 5000),
          ),
        ])
        toolResults.push({ name: call.name, status: 'ok', result: toSafe(result) })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        toolResults.push({ name: call.name, status: 'error', error: message })
        errors.push(`tool ${call.name}: ${message}`)
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 300))
    write('scenario/result', {
      events: [...emitted].filter((event) => !SKIP_EVENTS.has(event)),
      skipped,
      tools: toolResults,
      errors,
      effects: [...finalEffects],
      durationMs: Date.now() - startedAt,
    })
  }

  /** 逐个执行显式场景：每个场景发自己的事件/工具，并记录 pass/fail。 */
  const runExplicitScenarios = async () => {
    if (process.env.DSHQ_SCENARIOS !== '1' || !scenarioSpec.length) return
    if (explicitRan) return
    explicitRan = true
    // ctx.get 在 inactive 上下文会抛「cannot get required service」；
    // 探针不能因此让宿主崩溃。
    let tools
    try {
      tools = ctx.tools ?? ctx.get?.('tools')
    } catch {
      tools = undefined
    }
    for (const scenario of scenarioSpec) {
      const startedAt = Date.now()
      const steps = []
      const errors = []
      for (const call of scenario.steps ?? []) {
        const stepStarted = Date.now()
        try {
          if (call.type === 'event') {
            const result = ctx.emit?.(call.name, call.args ?? {})
            if (result && typeof result.then === 'function') await result
            steps.push({ name: call.name, status: 'ok' })
            steps[steps.length - 1].durationMs = Date.now() - stepStarted
            continue
          }
          const definition = tools?.get?.(call.name)
          if (!definition || typeof definition.execute !== 'function') {
            steps.push({ name: call.name, status: 'missing' })
            steps[steps.length - 1].durationMs = Date.now() - stepStarted
            continue
          }
          const result = await Promise.race([
            Promise.resolve(definition.execute(call.args ?? {}, ctx)),
            new Promise((_, reject) => setTimeout(() => reject(new Error('tool timeout')), 5000)),
          ])
          steps.push({ name: call.name, status: 'ok', result: toSafe(result) })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          steps.push({ name: call.name, status: 'error', error: message })
          errors.push(`${call.name}: ${message}`)
        }
        steps[steps.length - 1].durationMs = Date.now() - stepStarted
      }
      write('scenario/explicit', {
        id: scenario.id,
        name: scenario.name,
        steps,
        errors,
        durationMs: Date.now() - startedAt,
      })
    }
  }

  // 临时 profile 没有桌面壳提供的 webServer；补一个最小桩，让依赖它的插件
  // 能走完 active（否则会一直 pending 到 60s 超时）。桩只记录路由，不监听端口，
  // 报告里会注明“注入了 webServer 桩”，避免把测试环境差异当成插件缺陷。
  const stubbedServices = []
  try {
    if (
      process.env.DSHQ_STUB_SERVICES === '1' &&
      !ctx.get?.('webServer') &&
      typeof ctx.provide === 'function'
    ) {
      const routes = []
      ctx.provide('webServer', {
        protocol: 'http:',
        register(options) {
          routes.push(options)
          return {
            dispose() {
              const index = routes.indexOf(options)
              if (index >= 0) routes.splice(index, 1)
            },
          }
        },
      })
      stubbedServices.push('webServer')
    }
  } catch {
    // 宿主已经有 webServer，或当前 Cordis 不支持 provide：保持原样
  }
  if (stubbedServices.length) write('probe/stub', { services: stubbedServices })

  // 业务状态快照契约：插件可以 `ctx.provide('dshq:state', { snapshot() { ... } })`。
  // 没有实现契约时返回 supported:false，报告里如实写“未验证业务状态”，不假装通过。
  const readPluginState = () => {
    let provider
    try {
      provider = ctx.get?.('dshq:state') ?? ctx['dshq:state']
    } catch {
      // 未提供这个服务时 ctx.get 会抛错；这是“没有契约”，不是“状态为空”。
      return { supported: false }
    }
    if (!provider) return { supported: false }
    try {
      const value =
        typeof provider.snapshot === 'function' ? provider.snapshot() : provider
      return { supported: true, value: toSafe(value) }
    } catch (error) {
      return {
        supported: true,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  let hmrBeforeState
  const stateComparison = () => {
    if (!hmrBeforeState?.supported) return {}
    const after = readPluginState()
    if (!after.supported) return { statePreserved: false, stateError: '重载后快照提供者消失' }
    const before = JSON.stringify(hmrBeforeState.value ?? null)
    const current = JSON.stringify(after.value ?? null)
    return {
      statePreserved: before === current,
      stateBefore: hmrBeforeState.value,
      stateAfter: after.value,
      ...(after.error ? { stateError: after.error } : {}),
    }
  }

  const finishFileHmr = (ok, extra = {}) => {
    if (!hmrPending) return
    clearTimeout(hmrPending.timer)
    hmrPending = null
    write('hmr/result', { ok, mode: 'file', ...extra, ...stateComparison() })
    void runScenarioEvents(lastFiber)
  }

  const maybeHmr = (fiber, value) => {
    if (process.env.DSHQ_HMR !== '1' || hmrAttempted) return
    if (!matchesTarget(value.name)) return
    if (value.state !== 'active') return
    hmrAttempted = true
    setTimeout(async () => {
      write('hmr/start', {
        name: value.name,
        mode: fileHmr ? 'file' : 'restart',
        file: fileHmr ? fileHmrFile : undefined,
      })
      if (fileHmr) {
        hmrBeforeState = readPluginState()
        try {
          appendFileSync(fileHmrFile, `\n// dshq-hmr ${Date.now()}\n`, 'utf8')
        } catch (error) {
          write('hmr/result', {
            ok: false,
            mode: 'file',
            error: error instanceof Error ? error.message : String(error),
          })
          return
        }
        hmrPending = {
          startedAt: Date.now(),
          name: value.name,
          timer: setTimeout(() => finishFileHmr(false, { state: 'timeout' }), 25_000),
        }
        hmrPending.timer.unref?.()
        return
      }
      hmrBeforeState = readPluginState()
      try {
        if (typeof fiber.restart !== 'function') {
          throw new Error('fiber.restart is unavailable')
        }
        await fiber.restart()
        const after = snapshot(fiber)
        write('hmr/result', {
          ok: after.state === 'active',
          state: after.state,
          mode: 'restart',
          ...stateComparison(),
        })
      } catch (error) {
        write('hmr/result', {
          ok: false,
          mode: 'restart',
          error: error instanceof Error ? error.message : String(error),
        })
      }
      void runScenarioEvents(lastFiber)
      void runExplicitScenarios()
    }, 500)
  }

  /**
   * loader entry 声明的包名（`options.name`），比 fiber 名可靠得多。
   *
   * Cordis 用插件导出的 `name` 给 fiber 命名；插件没导出时 fiber 叫 `root`
   * （`get name()` 沿祖先链回退）。但 loader entry 自己带着 `options.name`，
   * 也就是 package.json 的包名——这是安装事实，不依赖插件怎么写入口。
   * 按它识别，缺 `name` 导出的插件也能被正常观测到。
   */
  const entryName = (fiber) => {
    try {
      const entry = fiber?.ctx?.fiber?.entry ?? fiber?.entry
      const name = entry?.options?.name
      return typeof name === 'string' ? name : undefined
    } catch {
      return undefined
    }
  }

  const remember = (fiber) => {
    const value = snapshot(fiber)
    fibers.add(fiber)
    const declared = entryName(fiber)
    // 先看 loader entry 的包名（可靠），再退回 fiber 名（插件导出的 name）。
    if (!(declared && matchesTarget(declared)) && !matchesTarget(value.name)) {
      // 名字匹配不上的 fiber 也记一笔：插件可能加载了，只是入口没导出 `name`，
      // Cordis 于是把 fiber 叫成 `root`。只记录名字匹配的那些，会让这种情况
      // 变成「探针什么都没看到」，作者根本无从排查。
      if (!seenNames.includes(value.name) && seenNames.length < 40) {
        seenNames.push(value.name)
        write('plugin/unmatched', { name: value.name, state: value.state, entry: declared })
      }
      return
    }
    // 记录这个 fiber 是靠 entry 名匹配上的：说明入口没有（或没有正确的）name 导出。
    //
    // 关键：把 snapshot 的 name 写成 entry 包名，并保留 fiber 名。Cordis 会用
    // 祖先 fiber 的名字（glassbox 实测是 `Include`）而不是 `root`，任何按 fiber
    // 名匹配的消费方都会漏掉这个插件。写 entry 名之后，adapter 侧所有按名字
    // 匹配的逻辑都不用改，插件也能被正常判定为 active。
    if (declared && matchesTarget(declared) && !matchesTarget(value.name)) {
      write('plugin/name-mismatch', { entry: declared, fiber: value.name })
      value.fiberName = value.name
      value.name = declared
      value.matchedBy = 'entry'
      value.entryName = declared
    }
    last = value
    lastFiber = fiber
    write('plugin/snapshot', value)
    maybeHmr(fiber, value)
    if (
      hmrPending &&
      value.state === 'active' &&
      Date.now() >= hmrPending.startedAt + 200
    ) {
      finishFileHmr(true, { state: 'active' })
    }
    // 没有启用 HMR 时，active 后直接跑真实事件冒烟。
    if (process.env.DSHQ_HMR !== '1' && value.state === 'active' && !scenarioAttempted) {
      setTimeout(() => void runScenarioEvents(fiber), 600)
    }
    if (value.state === 'active' && !explicitRan) {
      setTimeout(() => void runExplicitScenarios(), 900)
    }
  }

  write('probe/load', {
    target: targets.join('|'),
    hmr: process.env.DSHQ_HMR,
    hmrMode: process.env.DSHQ_HMR_MODE,
    hmrFile: Boolean(process.env.DSHQ_HMR_FILE),
  })
  ctx.on('internal/plugin', remember)
  ctx.on('internal/status', remember)

  // 没有 inject 的插件可能在探针注册监听之前就加载完成——Cordis 并行加载 entry，
  // 谁先跑完不确定。错过 `internal/plugin` 就永远看不到它，最后 60 秒超时误判
  // broken（真实案例：无 inject 的插件在真实模式里全被判「没加载」）。
  // 所以先补一遍已经存在的目标 fiber，稍后再补一遍，覆盖探针加载期间的竞争。
  const adoptExisting = () => {
    try {
      const loader = ctx.get?.('loader')
      for (const entry of loader?.entries?.() ?? []) {
        const fiber = entry?.fiber
        if (!fiber || fibers.has(fiber)) continue
        if (!matchesTarget(entry?.options?.name) && !matchesTarget(fiber.name)) continue
        remember(fiber)
      }
    } catch {
      // loader 不可用时不影响主流程
    }
  }
  adoptExisting()
  const adoptTimer = setTimeout(adoptExisting, 1000)
  adoptTimer.unref?.()
  // 目标一直没 active 时，最想知道的是 loader 里到底有没有这一行。
  // 2 秒后记一次目标 entry 的状态，超时信息据此区分「没装进来」和「装进来了没跑」。
  const entrySnapshot = setTimeout(() => {
    try {
      const loader = ctx.get?.('loader')
      const entries = loader?.entries?.() ?? []
      const rows = []
      for (const entry of entries) {
        const name = entry?.options?.name
        if (!matchesTarget(name)) continue
        rows.push({
          id: entry.id,
          name,
          disabled: Boolean(entry.disabled),
          fiberState: entry.fiber?.state,
        })
      }
      write('probe/entries', { entries: rows })
    } catch {
      // loader 不可用时不影响主流程
    }
  }, 2000)
  entrySnapshot.unref?.()
  // DSH 的 HMR 在模块替换完成后会广播 hmr/reload；这是文件级 HMR 的直接证据。
  try {
    ctx.on('hmr/reload', () => {
      if (hmrPending) finishFileHmr(true, { event: 'hmr/reload' })
    })
  } catch {
    // 没启用 dsh-hmr 时没有这个事件
  }
  ctx.on('dispose', () => write('probe/dispose', { last }))
  // 服务就绪盘点：等插件树 settle 后，逐个检查插件 inject 的服务是否真的可用。
  // 闭包只说明「应该有提供者」，这里证明「提供者真的激活了」。
  const wantedServices = (process.env.DSHQ_WANTED_SERVICES ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (wantedServices.length) {
    setTimeout(() => {
      const services = wantedServices.map((name) => {
        let available = false
        try {
          available = Boolean(ctx.get?.(name))
        } catch {
          available = false
        }
        return { name, available }
      })
      write('probe/services', { services })
    }, 1500)
  }

  process.on('exit', () => write('process/exit', { last }))
}
