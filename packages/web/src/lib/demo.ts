import type {
  EffectRecord,
  Finding,
  GraphEdge,
  GraphNode,
  MatrixEntry,
  Report,
  ScenarioResult,
  TraceSpan,
} from '@dshq/core'

const T0 = Date.now() - 1000 * 60 * 7

const node = (kind: GraphNode['kind'], name: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id: `${kind}:${name}`,
  kind,
  name,
  ...extra,
})

const edge = (from: string, to: string, kind: GraphEdge['kind']): GraphEdge => ({
  id: `${kind}:${from}->${to}`,
  from,
  to,
  kind,
})

function effect(
  id: string,
  kind: EffectRecord['kind'],
  target: string,
  options: { leaked?: boolean; reverted?: boolean; at?: number } = {},
): EffectRecord {
  const createdAt = T0 + (options.at ?? 0)
  return {
    id,
    pluginId: 'plugin',
    kind,
    target,
    createdAt,
    revertedAt: options.reverted === false ? undefined : createdAt + 80,
    leaked: options.leaked ?? false,
    evidenceStrength: 'observed',
  }
}

const finding = (
  ruleId: string,
  severity: Finding['severity'],
  message: string,
  extra: Partial<Finding> = {},
): Finding => ({
  ruleId,
  severity,
  evidenceStrength: 'observed',
  message,
  ...extra,
})

function span(
  id: string,
  name: string,
  kind: TraceSpan['kind'],
  offset: number,
  duration: number,
  parentId?: string,
  status: 'ok' | 'error' = 'ok',
  attributes: Record<string, string | number | boolean> = {},
): TraceSpan {
  return {
    id,
    parentId,
    name,
    kind,
    start: T0 + offset,
    end: T0 + offset + duration,
    durationMs: duration,
    status,
    attributes,
    error: status === 'error' ? 'step failed' : undefined,
  }
}

const scenario = (
  id: string,
  name: string,
  passed: boolean,
  trace: TraceSpan[],
  output: string,
  durationMs: number,
): ScenarioResult => ({
  id,
  name,
  passed,
  durationMs,
  output,
  trace,
  assertions: [
    { kind: 'toolCalled', passed, message: passed ? '调用了预期工具' : '没有调用预期工具' },
    { kind: 'noError', passed, message: passed ? '没有错误' : '执行过程中出现错误' },
  ],
})

const cleanGraph: { nodes: GraphNode[]; edges: GraphEdge[] } = {
  nodes: [
    node('plugin', 'dsh-weather-clean', { plugin: 'dsh-weather-clean', meta: { version: '1.2.0' } }),
    node('tool', 'get_weather', { plugin: 'dsh-weather-clean' }),
    node('service', 'weatherService', { plugin: 'dsh-weather-clean' }),
    node('event', 'weather/refresh', { plugin: 'dsh-weather-clean' }),
    node('command', 'weather', { plugin: 'dsh-weather-clean' }),
    node('ui', 'client', { plugin: 'dsh-weather-clean' }),
  ],
  edges: [
    edge('plugin:dsh-weather-clean', 'tool:get_weather', 'registers'),
    edge('plugin:dsh-weather-clean', 'service:weatherService', 'provides'),
    edge('plugin:dsh-weather-clean', 'event:weather/refresh', 'subscribes'),
    edge('plugin:dsh-weather-clean', 'command:weather', 'registers'),
    edge('plugin:dsh-weather-clean', 'ui:client', 'registers'),
  ],
}

const cleanReport: Report = {
  schemaVersion: 1,
  id: 'rep_clean_demo',
  plugin: {
    name: 'dsh-weather-clean',
    version: '1.2.0',
    path: 'examples/clean-plugin',
    description: 'A clean DSH weather plugin used as a dshq example.',
  },
  environment: { dshVersion: '0.3.1', node: '22.23.2', os: 'win32-x64' },
  isolation: 'best-effort',
  runtime: 'mock',
  score: 94,
  badge: 'clean',
  coverage: { correctness: 'tested', compatibility: 'tested', performance: 'tested', security: 'tested' },
  dimensions: { correctness: 96, compatibility: 100, performance: 88, security: 92 },
  graph: cleanGraph,
  effects: [
    effect('fx_1', 'tool', 'get_weather', { at: 20 }),
    effect('fx_2', 'service', 'weatherService', { at: 40 }),
    effect('fx_3', 'event', 'weather/refresh', { at: 60 }),
    effect('fx_4', 'command', 'weather', { at: 70 }),
    effect('fx_5', 'config', 'effect:0', { at: 10 }),
  ],
  scenarios: [
    scenario(
      'weather-001',
      '查询天气',
      true,
      [
        span('s0', '查询天气', 'agent', 0, 620, undefined, 'ok', { scenario: 'weather-001' }),
        span('s1', 'plan', 'llm', 10, 160, 's0', 'ok', { tokens: 700, cost: 0.0007 }),
        span('s2', 'get_weather', 'tool', 180, 180, 's0', 'ok', { tokens: 0, cost: 0 }),
        span('s3', 'answer', 'llm', 370, 240, 's0', 'ok', { tokens: 420, cost: 0.0004 }),
      ],
      '北京今天 22°C，晴。',
      620,
    ),
  ],
  matrix: [
    { dshVersion: '0.2.3', node: '22.23.2', os: 'win32-x64', loaded: true, findings: [] },
    { dshVersion: '0.3.0', node: '22.23.2', os: 'win32-x64', loaded: true, findings: [] },
    { dshVersion: '0.3.1', node: '22.23.2', os: 'win32-x64', loaded: true, findings: [] },
  ],
  findings: [
    finding('hmr/preserve-state', 'info', '热重载冒烟通过（未验证状态保留）', {
      evidenceStrength: 'inferred',
    }),
    finding('coeffects/deactivate-on-remove', 'info', '没有观察到依赖移除时的停用记录', {
      evidenceStrength: 'inferred',
    }),
    finding('perf/load-time-budget', 'warn', '加载耗时 412ms，接近预算 500ms', {
      evidenceStrength: 'observed',
      target: 'load',
    }),
  ],
  stats: { files: 3, nodes: 6, edges: 5, effects: 5, leaked: 0, loadTimeMs: 412, unloadTimeMs: 18 },
  generatedAt: new Date().toISOString(),
}

const leakyReport: Report = {
  schemaVersion: 1,
  id: 'rep_leaky_demo',
  plugin: {
    name: 'dsh-weather-leaky',
    version: '0.9.0',
    path: 'examples/leaky-plugin',
    description: 'A deliberately leaky DSH plugin used by dshq tests.',
  },
  environment: { dshVersion: '0.3.0', node: '22.23.2', os: 'win32-x64' },
  isolation: 'best-effort',
  runtime: 'mock',
  score: 61,
  badge: 'broken',
  coverage: { correctness: 'tested', compatibility: 'tested', performance: 'tested', security: 'tested' },
  dimensions: { correctness: 52, compatibility: 50, performance: 80, security: 70 },
  graph: {
    nodes: [
      node('plugin', 'dsh-weather-leaky', { plugin: 'dsh-weather-leaky', meta: { version: '0.9.0' } }),
      node('tool', 'leaky_weather', { plugin: 'dsh-weather-leaky', file: 'src/index.ts', line: 8 }),
      node('event', 'weather/refresh', { plugin: 'dsh-weather-leaky', file: 'src/index.ts', line: 14 }),
      node('service', 'missingService', { meta: { external: true } }),
    ],
    edges: [
      edge('plugin:dsh-weather-leaky', 'tool:leaky_weather', 'registers'),
      edge('plugin:dsh-weather-leaky', 'event:weather/refresh', 'subscribes'),
      edge('plugin:dsh-weather-leaky', 'service:missingService', 'dependsOn'),
    ],
  },
  effects: [
    effect('fx_l1', 'tool', 'leaky_weather', { at: 12 }),
    effect('fx_l2', 'event', 'weather/refresh', { at: 20 }),
    effect('fx_l3', 'config', 'timer:setInterval', { at: 28, leaked: true, reverted: false }),
    effect('fx_l4', 'config', 'global:__dshqLeak', { at: 30, leaked: true, reverted: false }),
  ],
  scenarios: [
    scenario(
      'weather-002',
      '泄漏插件场景',
      true,
      [
        span('l0', '泄漏插件场景', 'agent', 0, 210, undefined, 'ok', { scenario: 'weather-002' }),
        span('l1', 'leaky_weather', 'tool', 10, 200, 'l0', 'ok', { tokens: 0, cost: 0 }),
      ],
      '{"tempC":21,"condition":"cloudy"}',
      210,
    ),
  ],
  matrix: [
    { dshVersion: '0.2.3', node: '22.23.2', os: 'win32-x64', loaded: false, findings: [], error: 'engine range >=0.3.0' },
    { dshVersion: '0.3.0', node: '22.23.2', os: 'win32-x64', loaded: true, findings: [] },
  ],
  findings: [
    finding('graph/missing-service', 'error', '依赖的服务 "missingService" 没有被任何插件提供', {
      target: 'missingService',
      fix: '声明一个提供 "missingService" 的插件，或从 inject 中移除它。',
    }),
    finding('effects/no-leak-on-unload', 'error', '卸载后残留 config "timer:setInterval"', {
      target: 'timer:setInterval',
      file: 'src/index.ts',
      line: 20,
      fix: '用 ctx.effect 的返回值清理 timer。',
    }),
    finding('effects/no-leak-on-unload', 'warn', '可能的泄漏点：global', {
      target: 'src/index.ts:22',
      evidenceStrength: 'inferred',
      file: 'src/index.ts',
      line: 22,
    }),
    finding('effects/no-leak-on-unload', 'warn', '可能的泄漏点：listener', {
      target: 'src/index.ts:23',
      evidenceStrength: 'inferred',
      file: 'src/index.ts',
      line: 23,
    }),
    finding('perf/load-time-budget', 'warn', '加载耗时 640ms，超过预算 500ms', { target: 'load' }),
  ],
  stats: { files: 2, nodes: 4, edges: 3, effects: 4, leaked: 2, loadTimeMs: 640, unloadTimeMs: 31 },
  generatedAt: new Date(Date.now() - 1000 * 60 * 26).toISOString(),
}

const brokenReport: Report = {
  schemaVersion: 1,
  id: 'rep_broken_demo',
  plugin: {
    name: 'dsh-broken-plugin',
    version: '0.1.0',
    path: 'examples/broken-plugin',
    description: 'A deliberately broken DSH plugin: missing service, cycle, unsafe spawn.',
  },
  environment: { dshVersion: '0.3.0', node: '22.23.2', os: 'win32-x64' },
  isolation: 'best-effort',
  runtime: 'mock',
  score: 38,
  badge: 'broken',
  coverage: { correctness: 'tested', compatibility: 'tested', performance: 'tested', security: 'tested' },
  dimensions: { correctness: 30, compatibility: 0, performance: 72, security: 60 },
  graph: {
    nodes: [
      node('plugin', 'dsh-broken-plugin', { plugin: 'dsh-broken-plugin', meta: { version: '0.1.0' } }),
      node('tool', 'broken_tool', { plugin: 'dsh-broken-plugin', file: 'src/index.ts', line: 12 }),
      node('service', 'databaseService', { meta: { external: true } }),
    ],
    edges: [
      edge('plugin:dsh-broken-plugin', 'tool:broken_tool', 'registers'),
      edge('plugin:dsh-broken-plugin', 'service:databaseService', 'dependsOn'),
      edge('plugin:dsh-broken-plugin', 'plugin:dsh-broken-plugin', 'dependsOn'),
    ],
  },
  effects: [
    effect('fx_b1', 'tool', 'broken_tool', { at: 10, leaked: true, reverted: false }),
    effect('fx_b2', 'config', 'effect:0', { at: 14, leaked: true, reverted: false }),
  ],
  scenarios: [
    scenario(
      'broken-001',
      '失败场景',
      false,
      [
        span('b0', '失败场景', 'agent', 0, 150, undefined, 'error', { scenario: 'broken-001' }),
        span('b1', 'broken_tool', 'tool', 10, 120, 'b0', 'error', { tokens: 0, cost: 0 }),
      ],
      '',
      150,
    ),
  ],
  matrix: [
    { dshVersion: '0.2.3', node: '22.23.2', os: 'win32-x64', loaded: false, findings: [], error: 'engine range >=0.3.0' },
    { dshVersion: '0.3.0', node: '22.23.2', os: 'win32-x64', loaded: false, findings: [], error: 'dispose boom' },
  ],
  findings: [
    finding('graph/no-cycles', 'error', '发现 1 个依赖环', {
      target: 'plugin:dsh-broken-plugin → plugin:dsh-broken-plugin',
      fix: '打破循环依赖，或把共享逻辑下沉到独立服务。',
    }),
    finding('graph/missing-service', 'error', '依赖的服务 "databaseService" 没有被任何插件提供', {
      target: 'databaseService',
    }),
    finding('effects/no-leak-on-unload', 'error', '卸载过程中出错：dispose boom', {
      target: 'dispose',
      evidence: 'dispose boom',
    }),
    finding('security/no-unsafe-spawn', 'warn', '插件启动外部进程', {
      target: 'src/index.ts:20',
      file: 'src/index.ts',
      line: 20,
      evidence: "exec('echo dshq')",
    }),
    finding('runtime/load', 'warn', '运行时加载失败：module does not export apply()', {
      target: 'runtime',
    }),
  ],
  stats: { files: 1, nodes: 3, edges: 3, effects: 2, leaked: 2, loadTimeMs: 220, unloadTimeMs: 8 },
  generatedAt: new Date(Date.now() - 1000 * 60 * 58).toISOString(),
}

export const demoReports: Report[] = [cleanReport, leakyReport, brokenReport]
