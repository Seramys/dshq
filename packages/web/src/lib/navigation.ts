export type ViewKind =
  | 'overview'
  | 'plugins'
  | 'matrix'
  | 'compose'
  | 'registry'
  | 'enterprise'
  | 'settings'
  | 'feedback'

export interface View {
  kind: ViewKind
  pluginId?: string
}

export function breadcrumb(view: View, pluginName?: string): string {
  if (view.kind === 'overview') return '观测 / 概览'
  if (view.kind === 'plugins') return '观测 / 插件'
  if (view.kind === 'matrix') return '观测 / 版本矩阵'
  if (view.kind === 'compose') return '观测 / 组合测试'
  if (view.kind === 'registry') return '治理 / 注册表'
  if (view.kind === 'enterprise') return '治理 / 企业策略'
  if (view.kind === 'settings') return '治理 / 设置'
  if (view.kind === 'feedback') return '支持 / 反馈'
  return pluginName ? `观测 / 插件 / ${pluginName}` : '观测 / 插件'
}
