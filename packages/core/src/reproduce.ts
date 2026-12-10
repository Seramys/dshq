import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { ComposePolicy } from './policy.js'
import type { CompositionReport } from './types.js'

export interface ComposeSourceSnapshot {
  spec: string
  kind: 'dir' | 'npm' | 'git' | 'tarball'
  /** 内容摘要（sha256:...），用于确认重跑时拿到的是同一份代码。 */
  digest: string
  trust?: string
}

export interface ComposeEnvironmentFingerprint {
  os: string
  arch: string
  node: string
  dshq: string
  dshVersions: string[]
  isolation?: string
  /** 容器镜像 digest（用 Docker/WSL 时才有）。 */
  imageDigest?: string
}

/**
 * 可复现清单：把「跑出这份结论」所需的全部输入写进报告。
 *
 * 目标是让另一台机器能按同样的输入重跑，并且能判断两次运行的环境是否可比。
 */
export interface ComposeReproduce {
  dshqVersion: string
  sources: ComposeSourceSnapshot[]
  dshVersions: string[]
  mode: string
  isolation?: string
  allowNetwork?: boolean
  policy?: ComposePolicy
  environment: ComposeEnvironmentFingerprint
  /** 生成这份报告时的命令行（不含 token）。 */
  command: string
}

export function readDshqVersion(): string {
  try {
    const require = createRequire(import.meta.url)
    const pkg = require('../../package.json') as { version?: string }
    if (pkg?.version) return pkg.version
  } catch {
    // 打包后路径不同
  }
  return '0.0.0'
}

export function environmentFingerprint(options: {
  dshVersions: string[]
  isolation?: string
  imageDigest?: string
}): ComposeEnvironmentFingerprint {
  return {
    os: os.platform(),
    arch: os.arch(),
    node: process.version.replace(/^v/, ''),
    dshq: readDshqVersion(),
    dshVersions: options.dshVersions,
    ...(options.isolation ? { isolation: options.isolation } : {}),
    ...(options.imageDigest ? { imageDigest: options.imageDigest } : {}),
  }
}

/** 报告内容哈希：对去掉 hash 字段后的 JSON 做 sha256。 */
export function reportHash(report: CompositionReport): string {
  const clone = { ...report } as Record<string, unknown>
  delete clone.hash
  return `sha256:${createHash('sha256').update(stableStringify(clone)).digest('hex')}`
}

/** 稳定序列化：对象键排序，数组保持顺序。 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
}

export function attachHash(report: CompositionReport): CompositionReport {
  return { ...report, hash: reportHash(report) }
}

export interface VerifyReportResult {
  hashValid: boolean
  storedHash?: string
  computedHash: string
}

/** 校验报告未被篡改。 */
export function verifyReportHash(report: CompositionReport): VerifyReportResult {
  const stored = report.hash
  const computed = reportHash(report)
  return {
    hashValid: Boolean(stored) && stored === computed,
    ...(stored ? { storedHash: stored } : {}),
    computedHash: computed,
  }
}

export interface FingerprintComparison {
  comparable: boolean
  differences: string[]
}

/** 比较两次运行的环境指纹；不同则结论不可直接比较。 */
export function compareFingerprints(
  a: ComposeEnvironmentFingerprint | undefined,
  b: ComposeEnvironmentFingerprint | undefined,
): FingerprintComparison {
  if (!a || !b) return { comparable: false, differences: ['缺少环境指纹'] }
  const differences: string[] = []
  const check = (label: string, left: unknown, right: unknown): void => {
    if (String(left ?? '') !== String(right ?? '')) {
      differences.push(`${label}: ${String(left ?? '—')} → ${String(right ?? '—')}`)
    }
  }
  check('os', a.os, b.os)
  check('arch', a.arch, b.arch)
  check('node', a.node, b.node)
  check('isolation', a.isolation, b.isolation)
  check('imageDigest', a.imageDigest, b.imageDigest)
  check('dshVersions', a.dshVersions.join(','), b.dshVersions.join(','))
  return { comparable: differences.length === 0, differences }
}

/** 从报告里取出可复现清单（没有则返回 undefined）。 */
export function readReproduce(report: CompositionReport): ComposeReproduce | undefined {
  return report.reproduce as ComposeReproduce | undefined
}

export async function loadReportFile(file: string): Promise<CompositionReport> {
  return JSON.parse(await readFile(path.resolve(file), 'utf8')) as CompositionReport
}

export async function saveReportFile(file: string, report: CompositionReport): Promise<string> {
  const absolute = path.resolve(file)
  await writeFile(absolute, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  return absolute
}
