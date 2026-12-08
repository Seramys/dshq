/**
 * 声明式豁免（accept）。
 *
 * 静态规则只能看形状，分不清「这段 spawn 是设计的一部分」和「这段 spawn 是
 * 疏漏」。与其让作者习惯性忽略告警，不如让他们显式声明：规则、位置、理由、
 * 到期时间。声明会进版本库，能在 PR diff 里看见。
 *
 * 文件位置（先找到哪个用哪个）：
 *   - `<plugin>/dshq.config.json`
 *   - `<plugin>/package.json` 的 `dshq` 字段
 *
 * 形状：
 * {
 *   "accept": [
 *     {
 *       "rule": "security/no-unsafe-spawn",
 *       "target": "lib/agy.js",          // 必填；与 finding.target 匹配
 *       "reason": "有意启动外部 CLI",     // 必填，缺失即报错
 *       "expires": "2027-06-01"           // 可选，过期后恢复为普通告警
 *     }
 *   ]
 * }
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Finding } from './types.js'
import { fileExists, toPosix } from './utils.js'

export interface AcceptEntry {
  rule: string
  /** 文件路径（相对插件根）或 finding.target 的精确值。 */
  target?: string
  reason: string
  /** ISO 日期；过了这一天声明失效，发现重新变成普通告警。 */
  expires?: string
}

export interface AcceptLoadResult {
  entries: AcceptEntry[]
  /** 声明文件本身的错误（缺 reason、日期非法等）。这些会作为 error 出现在报告里。 */
  problems: Finding[]
  /** 声明来源，写进报告便于追溯。 */
  source?: string
}

const FILE_NAME = 'dshq.config.json'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseEntries(raw: unknown): { entries: AcceptEntry[]; problems: Finding[] } {
  const entries: AcceptEntry[] = []
  const problems: Finding[] = []
  if (raw === undefined) return { entries, problems }
  if (!Array.isArray(raw)) {
    problems.push(problem('accept 必须是数组'))
    return { entries, problems }
  }
  raw.forEach((item, index) => {
    if (!isObject(item)) {
      problems.push(problem(`accept[${index}] 必须是对象`))
      return
    }
    const rule = typeof item.rule === 'string' ? item.rule.trim() : ''
    const reason = typeof item.reason === 'string' ? item.reason.trim() : ''
    const target = typeof item.target === 'string' ? item.target.trim() : undefined
    const expires = typeof item.expires === 'string' ? item.expires.trim() : undefined

    if (!rule) {
      problems.push(problem(`accept[${index}] 缺少 rule`, target))
      return
    }
    // 对齐 CodeQL：dismiss 必须给理由。没有理由的豁免等于静音，不接受。
    if (!reason) {
      problems.push(problem(`accept[${index}]（${rule}）缺少 reason`, target))
      return
    }
    if (expires && Number.isNaN(Date.parse(expires))) {
      problems.push(problem(`accept[${index}]（${rule}）的 expires 不是合法日期`, target))
      return
    }
    entries.push({ rule, target, reason, expires })
  })
  return { entries, problems }
}

function problem(message: string, target?: string): Finding {
  return {
    ruleId: 'accept/invalid',
    severity: 'error',
    evidenceStrength: 'observed',
    message,
    target,
    fix: `修正 ${FILE_NAME} 里的 accept 条目：每条必须有 rule 和 reason，expires 必须是合法日期。`,
  }
}

export async function loadAccept(pluginDir: string): Promise<AcceptLoadResult> {
  const configPath = path.join(pluginDir, FILE_NAME)
  if (fileExists(configPath)) {
    try {
      const parsed = JSON.parse(await readFile(configPath, 'utf8'))
      if (!isObject(parsed)) {
        return { entries: [], problems: [problem(`${FILE_NAME} 顶层必须是对象`)], source: FILE_NAME }
      }
      const { entries, problems } = parseEntries(parsed.accept)
      return { entries, problems, source: FILE_NAME }
    } catch (error) {
      return {
        entries: [],
        problems: [
          problem(`${FILE_NAME} 解析失败：${error instanceof Error ? error.message : String(error)}`),
        ],
        source: FILE_NAME,
      }
    }
  }

  // 退回 package.json 的 dshq 字段。
  const pkgPath = path.join(pluginDir, 'package.json')
  if (!fileExists(pkgPath)) return { entries: [], problems: [] }
  try {
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
    if (!isObject(pkg) || pkg.dshq === undefined) return { entries: [], problems: [] }
    const { entries, problems } = parseEntries(isObject(pkg.dshq) ? pkg.dshq.accept : undefined)
    return { entries, problems, source: 'package.json#dshq' }
  } catch {
    return { entries: [], problems: [] }
  }
}

/** 命令行 `--accept rule:target` 解析；与文件声明同一套匹配逻辑。 */
export function parseCliAccept(values: string[] | undefined): AcceptEntry[] {
  const entries: AcceptEntry[] = []
  for (const value of values ?? []) {
    const [rule, target] = value.split(':')
    if (!rule?.trim()) continue
    entries.push({
      rule: rule.trim(),
      target: target?.trim() || undefined,
      reason: '命令行 --accept',
    })
  }
  return entries
}

function targetMatches(entry: AcceptEntry, finding: Finding, pluginDir: string): boolean {
  if (entry.rule !== finding.ruleId) return false
  if (!entry.target) return true
  const candidates = [finding.target, finding.file]
    .filter(Boolean)
    .map((value) => toPosix(String(value)))
  const wanted = toPosix(entry.target.replace(/^\.\//, ''))
  if (candidates.includes(wanted)) return true
  // 允许写绝对路径或带插件根的相对路径。
  const absolute = toPosix(path.resolve(pluginDir, entry.target))
  return candidates.some((candidate) => candidate === absolute)
}

export interface ApplyAcceptResult {
  findings: Finding[]
  accepted: Finding[]
  /** 声明了但当前没有任何发现命中——提示作者可以删掉。 */
  stale: AcceptEntry[]
  problems: Finding[]
}

/**
 * 把命中的发现从 findings 里移到 accepted，并返回失效的声明。
 *
 * 失效声明只做提示（info），不扣分：规则可能在某个 DSH 版本下才触发，
 * 强行报错会让作者在升级前后反复改配置。
 */
export function applyAccept(
  findings: Finding[],
  entries: AcceptEntry[],
  options: { pluginDir: string; now?: Date },
): ApplyAcceptResult {
  if (!entries.length) {
    return { findings, accepted: [], stale: [], problems: [] }
  }
  const now = options.now ?? new Date()
  const used = new Set<number>()
  const kept: Finding[] = []
  const accepted: Finding[] = []

  for (const finding of findings) {
    const index = entries.findIndex((entry, i) => {
      // 带 target 的声明只抵消一条；不带 target 的声明抵消整条规则。
      if (entry.target && used.has(i)) return false
      if (entry.expires && Date.parse(entry.expires) < now.getTime()) return false
      return targetMatches(entry, finding, options.pluginDir)
    })
    if (index === -1) {
      kept.push(finding)
      continue
    }
    used.add(index)
    accepted.push({
      ...finding,
      message: `${finding.message}（已声明：${entries[index].reason}）`,
    })
  }

  const stale = entries.filter((entry, i) => {
    if (used.has(i)) return false
    // 过期的声明不算失效，单独由过期逻辑处理。
    return !(entry.expires && Date.parse(entry.expires) < now.getTime())
  })

  return { findings: kept, accepted, stale, problems: [] }
}
