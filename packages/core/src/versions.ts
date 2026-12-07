/**
 * 版本选择。
 *
 * 版本矩阵的真实成本是“每个版本都要装一遍 DSH 并启动”，所以默认不追全量，
 * 而是选一组有代表性的版本：当前在用的、最新稳定版、最新的几个预发布版。
 * 这样 50 个可用版本不会被一次性全部安装，同时又能覆盖回归最可能出现的区间。
 */

function parseVersion(version: string): {
  major: number
  minor: number
  patch: number
  prerelease: string[]
} | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function comparePrerelease(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 0
  if (!a.length) return 1
  if (!b.length) return -1
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index]
    const right = b[index]
    if (left === undefined) return -1
    if (right === undefined) return 1
    const leftNumber = /^\d+$/.test(left) ? Number(left) : NaN
    const rightNumber = /^\d+$/.test(right) ? Number(right) : NaN
    if (!Number.isNaN(leftNumber) && !Number.isNaN(rightNumber)) {
      if (leftNumber !== rightNumber) return leftNumber - rightNumber
      continue
    }
    if (left !== right) return left < right ? -1 : 1
  }
  return 0
}

/** 语义化比较；无法解析的版本排到最前（保持传入顺序稳定由调用方处理）。 */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return 0
  if (left.major !== right.major) return left.major - right.major
  if (left.minor !== right.minor) return left.minor - right.minor
  if (left.patch !== right.patch) return left.patch - right.patch
  return comparePrerelease(left.prerelease, right.prerelease)
}

export interface SmartVersionSelection {
  /** 选中要测的版本，按从新到旧。 */
  versions: string[]
  /** 为什么选中它们，UI 直接展示。 */
  reason: string
}

/**
 * 智能选版：当前版本 + 最新稳定版 + 最近 N 个预发布版，去重后封顶。
 * `available` 不需要有序。
 */
export function selectSmartVersions(
  available: string[],
  options: { current?: string[]; limit?: number } = {},
): SmartVersionSelection {
  const limit = Math.max(1, options.limit ?? 5)
  const current = (options.current ?? []).filter((v) => available.includes(v))
  const sorted = [...new Set(available)]
    .filter((version) => parseVersion(version))
    .sort((a, b) => compareVersions(b, a))
  const stable = sorted.filter((version) => !parseVersion(version)!.prerelease.length)
  const prerelease = sorted.filter((version) => parseVersion(version)!.prerelease.length)

  const picked: string[] = []
  const push = (version: string | undefined) => {
    if (!version || picked.includes(version) || picked.length >= limit) return
    picked.push(version)
  }

  for (const version of current) push(version)
  push(stable[0])
  for (const version of prerelease.slice(0, Math.max(1, limit - picked.length))) push(version)

  // 稳定版很少时（例如整个包只有 rc），用剩余的已排序版本补齐。
  for (const version of sorted) push(version)

  const parts: string[] = []
  if (current.length) parts.push(`当前在用的 ${current.join(', ')}`)
  if (stable[0] && !current.includes(stable[0])) parts.push(`最新稳定版 ${stable[0]}`)
  const extraPrerelease = picked.filter(
    (version) =>
      !current.includes(version) &&
      version !== stable[0] &&
      parseVersion(version)!.prerelease.length > 0,
  )
  if (extraPrerelease.length) parts.push(`最近的预发布版 ${extraPrerelease.join(', ')}`)

  return {
    versions: picked,
    reason: parts.length
      ? `${parts.join('；')}。其余版本可按需在矩阵页手动补测。`
      : '没有可解析的版本信息。',
  }
}
