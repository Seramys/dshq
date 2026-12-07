/**
 * 界面文案表。
 *
 * 原则：
 * 1. 界面文案使用中文。
 * 2. 产品名与协议字段（DSH、Cordis、profile、rule id）保留原文。
 * 3. 报告里的标识符（规则 ID、文件路径、effect 目标）保持原样，不做翻译。
 */

export const BADGE_LABEL: Record<string, string> = {
  clean: '健康',
  warning: '待改进',
  broken: '有问题',
}

export const BADGE_HINT: Record<string, string> = {
  clean: '没有发现错误，分数达标',
  warning: '没有错误，但有需要关注的警告',
  broken: '存在错误，或分数低于 70',
}

export const SEVERITY_LABEL: Record<string, string> = {
  error: '错误',
  warn: '警告',
  info: '提示',
}

/** 维度名称，权重来自 schema v1 */
export const DIMENSION_LABEL: Record<string, string> = {
  correctness: '正确性',
  compatibility: '兼容性',
  performance: '性能',
  security: '安全',
}

export const DIMENSION_WEIGHT: Record<string, number> = {
  correctness: 50,
  compatibility: 20,
  performance: 15,
  security: 15,
}

/** 副作用类型（界面统一中文，原始 kind 在报告里保留） */
export const EFFECT_KIND_LABEL: Record<string, string> = {
  service: '服务',
  tool: '工具',
  event: '事件',
  command: '命令',
  listener: '监听器',
  config: '配置 / 全局状态',
  ui: '界面',
  plugin: '插件',
}

export const EFFECT_KIND_SHORT: Record<string, string> = {
  service: '服务',
  tool: '工具',
  event: '事件',
  command: '命令',
  listener: '监听器',
  config: '全局状态',
  ui: '界面',
  plugin: '插件',
}

export const EFFECT_STATUS_LABEL: Record<string, string> = {
  reverted: '已回收',
  leaked: '泄漏',
  live: '仍存活',
}

/** 依赖图节点类型 */
export const NODE_KIND_LABEL: Record<string, string> = {
  plugin: '插件',
  service: '服务',
  tool: '工具',
  event: '事件',
  command: '命令',
  ui: '界面',
  scenario: '场景',
}

/** 依赖图连线类型 */
export const EDGE_KIND_LABEL: Record<string, string> = {
  dependsOn: '依赖',
  provides: '提供',
  registers: '注册',
  subscribes: '订阅',
  patches: '补丁',
}

export const RUNTIME_LABEL: Record<string, string> = {
  dsh: '真实 DSH',
  mock: '模拟运行时',
}

export const ISOLATION_LABEL: Record<string, string> = {
  'best-effort': '尽力隔离',
  sandbox: '沙箱隔离',
}

export const COVERAGE_LABEL: Record<string, string> = {
  tested: '已测试',
  untested: '未测试',
}

export const TRACE_KIND_LABEL: Record<string, string> = {
  agent: '智能体',
  llm: '模型调用',
  tool: '工具调用',
  plugin: '插件',
  session: '会话',
  scenario: '场景',
}

/** 场景断言类型 */
export const ASSERTION_LABEL: Record<string, string> = {
  toolCalled: '调用了指定工具',
  toolNotCalled: '没有调用指定工具',
  outputContains: '输出包含指定文本',
  noError: '没有报错',
  custom: '自定义断言',
}

/** 规则 ID → 中文说明（报告里仍保留原始 ID） */
export const RULE_LABEL: Record<string, string> = {
  'graph/no-cycles': '依赖关系存在环',
  'graph/missing-service': '依赖的服务不存在',
  'graph/unused-dependency': '声明了依赖但没使用',
  'effects/no-leak-on-unload': '卸载后仍有残留',
  'effects/no-duplicate-registration': '重复注册',
  'lifecycle/order': '卸载顺序异常',
  'coeffects/activate-on-provide': '依赖出现时未激活',
  'coeffects/deactivate-on-remove': '依赖移除时未停用',
  'hmr/preserve-state': '热重载检查',
  'compat/dsh-version': 'DSH 版本兼容性',
  'perf/load-time-budget': '加载耗时超标',
  'perf/effect-count-budget': '注册数量超标',
  'security/no-unsafe-spawn': '启动了外部进程',
  'manifest/dsh-field': '缺少 dsh 元数据',
  'manifest/entry': '缺少入口文件',
  'manifest/warning': '清单提示',
  'runtime/load': '运行时加载失败',
  'runtime/dsh': '真实 DSH 运行失败',
  'runtime/dshq': '体检执行失败',
}

export function ruleLabel(ruleId: string): string {
  return RULE_LABEL[ruleId] ?? ruleId
}

export function effectKindLabel(kind: string): string {
  return EFFECT_KIND_LABEL[kind] ?? kind
}

export function effectKindShort(kind: string): string {
  return EFFECT_KIND_SHORT[kind] ?? kind
}

export function nodeKindLabel(kind: string): string {
  return NODE_KIND_LABEL[kind] ?? kind
}

export function edgeKindLabel(kind: string): string {
  return EDGE_KIND_LABEL[kind] ?? kind
}

export function badgeLabel(badge: string): string {
  return BADGE_LABEL[badge] ?? badge
}

export function severityLabel(severity: string): string {
  return SEVERITY_LABEL[severity] ?? severity
}

export function traceKindLabel(kind: string): string {
  return TRACE_KIND_LABEL[kind] ?? kind
}

export function assertionLabel(kind: string): string {
  return ASSERTION_LABEL[kind] ?? kind
}
