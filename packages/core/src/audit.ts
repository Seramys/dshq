import { appendFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CompositionReport } from './types.js'
import type { PolicyViolation } from './policy.js'

export interface ComposeAuditEntry {
  at: string
  user: string
  cwd: string
  mode: CompositionReport['mode']
  /** 输入来源与内容摘要。 */
  sources: Array<{ spec: string; digest: string; trust?: string }>
  dshVersions: Array<{ requested: string; dshVersion: string }>
  verdict: CompositionReport['verdict']
  trust?: string
  isolation?: string
  policyViolations: PolicyViolation[]
  durationMs: number
}

export function defaultAuditFile(): string {
  return path.join(os.homedir(), '.dshq', 'audit', 'compose.jsonl')
}

/** 追加一条组合审计记录；失败不阻断任务（审计是旁路）。 */
export async function appendComposeAudit(
  entry: Omit<ComposeAuditEntry, 'at' | 'user' | 'cwd'>,
  file = defaultAuditFile(),
): Promise<void> {
  try {
    await mkdir(path.dirname(file), { recursive: true })
    const record: ComposeAuditEntry = {
      at: new Date().toISOString(),
      user: os.userInfo().username,
      cwd: process.cwd(),
      ...entry,
    }
    await appendFile(file, `${JSON.stringify(record)}\n`, 'utf8')
  } catch {
    // 审计写失败不影响组合结果
  }
}
