import type { MatrixEntry } from '@dshq/core'

export type MatrixState = 'pass' | 'fail' | 'blocked' | 'incompatible' | 'untested'

export function matrixState(entry: MatrixEntry | undefined): MatrixState {
  if (!entry) return 'untested'
  if (entry.loaded) return 'pass'
  // 插件声明面就排除了这个版本（engines.dsh 不满足）：没有尝试加载，
  // 不是兼容性缺陷，单独标成 incompatible，不参与通过率。
  if (entry.incompatible) return 'incompatible'
  if (entry.blocked) return 'blocked'
  // 测试 profile 缺少宿主服务导致的未激活，不是插件本身的兼容性缺陷，
  // 单独标成 blocked（黄），避免和真正的加载失败（红）混为一谈。
  // 旧报告没有 incompatible 字段，只能从错误文本判断。
  const raw = `${entry.error ?? ''} ${entry.findings?.[0]?.message ?? ''}`
  if (/engine range|engines\.dsh/i.test(raw)) return 'incompatible'
  return /waiting for service|did not activate/i.test(raw) ? 'blocked' : 'fail'
}

/** 把矩阵里的原始错误翻译成一句人话。 */
export function explainMatrixError(entry: MatrixEntry | undefined): string | undefined {
  if (!entry) return undefined
  const raw = entry.error ?? entry.findings?.[0]?.message
  if (!raw) return undefined
  if (/engine range|engines\.dsh/i.test(raw)) {
    return `插件 package.json 里的 engines.dsh 不包含 DSH ${entry.dshVersion}，所以没有真正加载。`
  }
  if (/did not reach active|did not activate|waiting for service/i.test(raw)) {
    const service = /waiting for service:\s*([A-Za-z0-9_:.-]+)/.exec(raw)?.[1]
    return service
      ? `插件在 60 秒内没有进入 active：它在等待宿主服务「${service}」，而测试 profile 没有提供。`
      : '插件在 60 秒内没有进入 active，通常是在等待某个宿主服务或初始化未完成。'
  }
  if (/timeout/i.test(raw)) {
    return '启动超时：测试 profile 在限定时间内没有等到插件进入 active。'
  }
  if (/not found|cannot find module|ERR_MODULE_NOT_FOUND/i.test(raw)) {
    return '加载失败：找不到入口文件或依赖，检查 package.json 的 main/exports 与依赖是否完整。'
  }
  return raw.split('\n')[0]
}

export function matrixStateLabel(entry: MatrixEntry | undefined): string {
  const state = matrixState(entry)
  if (state === 'pass') return '加载成功'
  if (state === 'fail') return '加载失败'
  if (state === 'blocked') return '环境不满足'
  if (state === 'incompatible') return '声明不兼容'
  return '未测试'
}

export function formatTestedAt(iso: string | undefined): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}
