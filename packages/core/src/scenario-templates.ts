import type { Scenario } from './types.js'

export interface ScenarioSource {
  plugin: string
  /** 插件实际注册的工具名。 */
  tools: string[]
  /** 插件实际订阅的事件名。 */
  events: string[]
  profile?: string
}

/**
 * 通用场景模板。
 *
 * 场景本身必须针对具体插件才有意义（“查询天气”只对天气插件成立），所以这里
 * 根据插件的注册面自动生成通用场景：每个工具一个调用场景、每个订阅事件一个
 * 事件场景。生成的场景是真实执行的，不是模拟；也意味着刚接进来的插件无需
 * 手写 YAML 就能跑。
 */
export function buildDefaultScenarios(source: ScenarioSource): Scenario[] {
  const scenarios: Scenario[] = []
  const profile = source.profile ?? 'web'

  for (const tool of source.tools) {
    scenarios.push({
      id: `auto/tool/${tool}`,
      name: `调用工具 ${tool}`,
      profile,
      input: `调用 ${tool}`,
      steps: [{ type: 'tool', name: tool, args: {} }],
      assertions: [
        { kind: 'toolCalled', value: tool },
        { kind: 'noError' },
      ],
      timeoutMs: 30_000,
    })
  }

  for (const event of source.events) {
    if (event.startsWith('internal/') || event === 'dispose') continue
    scenarios.push({
      id: `auto/event/${event}`,
      name: `发射事件 ${event}`,
      profile,
      input: `emit ${event}`,
      steps: [{ type: 'event', name: event }],
      assertions: [{ kind: 'noError' }],
      timeoutMs: 30_000,
    })
  }

  if (!scenarios.length) {
    scenarios.push({
      id: `auto/load/${source.plugin}`,
      name: '加载与卸载',
      profile,
      input: 'load and unload',
      steps: [],
      assertions: [{ kind: 'noError' }],
      timeoutMs: 30_000,
    })
  }

  return scenarios
}
