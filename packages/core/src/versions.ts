/**
 * 版本选择。
 *
 * **默认行为：用户选哪个版本，就装哪个版本。** 组合测试的目的是回答
 * 「我准备装到 DSH X 上，这组插件行不行」，所以版本必须由用户显式指定
 * （`--dsh-version 0.2.2-rc.5` / `--dsh 0.2.2-rc.5,0.2.3-alpha.4`）。
 *
 * 本文件的 `selectSmartVersions` 只作为**没有指定版本时的提示/兜底**：
 * 它不会悄悄替用户跑一堆版本，只用于 UI 展示「可选的代表性版本」。
 *
 * 注意：DSH 目前 50 个版本全是预发布，没有稳定版；`latest` 不等于稳定版，
 * 所以这里的「稳定版优先」逻辑在 DSH 上会自然退化为「按版本号排序」。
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
 * 智能补测：**最新版本 + 它前后各 N 个版本**，只补还没测过的。
 *
 * 依据是版本相邻性：DSH 的破坏性变更通常发生在相邻 minor/预发布之间，
 * 所以「最新 + 前后几个」最能覆盖回归区间。选中的每个版本仍会按精确版本
 * 在沙箱里下载对应 DSH 执行——不是拿一个版本冒充。
 *
 * `current`（已测过的版本）会被排除，返回的 `versions` 就是「补测清单」。
 */
export function selectBackfillVersions(
  available: string[],
  options: { tested?: string[]; around?: number } = {},
): SmartVersionSelection {
  const around = Math.max(1, options.around ?? 2)
  const tested = new Set(options.tested ?? [])
  const sorted = [...new Set(available)]
    .filter((version) => parseVersion(version))
    .sort((a, b) => compareVersions(b, a))
  if (!sorted.length) return { versions: [], reason: '没有可解析的版本信息。' }

  const latest = sorted[0]
  const latestIndex = 0
  const window = sorted.slice(
    Math.max(0, latestIndex - around),
    latestIndex + around + 1,
  )
  const picked = window.filter((version) => !tested.has(version))
  const skipped = window.length - picked.length

  return {
    versions: picked,
    reason:
      `以最新版本 ${latest} 为中心，取前后各 ${around} 个版本` +
      (skipped ? `（其中 ${skipped} 个已测，跳过）` : '') +
      `：${picked.join('、') || '无'}。每个版本都会按精确版本下载对应 DSH 执行。`,
  }
}

/**
 * 智能选版（旧接口，保留兼容）：当前版本 + 最新稳定版 + 最近 N 个预发布版。
 * 新代码请用 `selectBackfillVersions`；用户显式选择永远优先于它。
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
  // 智能补测只看「最近的一批版本」：DSH 有 50 个版本，全量列表里既有
  // 0.0.1-rc.1 也有最新 alpha。只取前 limit×3 个作为候选池，避免把
  // 早就没意义的远古版本当成"补测目标"。
  const recentWindow = sorted.slice(0, Math.max(limit * 3, 6))
  const stable = recentWindow.filter((version) => !parseVersion(version)!.prerelease.length)
  const prerelease = recentWindow.filter(
    (version) => parseVersion(version)!.prerelease.length,
  )

  const picked: string[] = []
  const push = (version: string | undefined) => {
    if (!version || picked.includes(version) || picked.length >= limit) return
    picked.push(version)
  }

  for (const version of current) push(version)
  push(stable[0])
  for (const version of prerelease.slice(0, Math.max(1, limit - picked.length))) push(version)

  // 候选池不够时用最近的版本补齐（仍然只从 recentWindow 里取）。
  for (const version of recentWindow) push(version)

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
