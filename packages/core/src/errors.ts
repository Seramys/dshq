/**
 * 安全策略拒绝了执行（例如远程插件没有可用的隔离后端）。
 *
 * 与普通配置错误区分：CLI 用退出码 3 表示「拒绝执行」，
 * 让 CI 能和「组合不通过（1）」「配置/安装失败（2）」区分开。
 */
export class IsolationRefusedError extends Error {
  readonly code = 'ISOLATION_REFUSED' as const

  constructor(message: string) {
    super(message)
    this.name = 'IsolationRefusedError'
  }
}

export function isIsolationRefused(error: unknown): error is IsolationRefusedError {
  return (
    error instanceof IsolationRefusedError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { code?: unknown }).code === 'ISOLATION_REFUSED')
  )
}

/**
 * 策略在执行前拒绝了这组插件（例如声明了被禁止的能力）。
 * 与 IsolationRefusedError 分开：这是策略判定，不是环境缺失。
 */
export class PolicyRefusedError extends Error {
  readonly code = 'POLICY_REFUSED' as const

  constructor(message: string) {
    super(message)
    this.name = 'PolicyRefusedError'
  }
}

export function isPolicyRefused(error: unknown): error is PolicyRefusedError {
  return (
    error instanceof PolicyRefusedError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { code?: unknown }).code === 'POLICY_REFUSED')
  )
}
