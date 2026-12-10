import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { PluginSourceKind } from './sources.js'

export type TrustGrade = 'T0' | 'T1' | 'T2'

export interface TrustEntry {
  /** 来源 spec，例如 npm:dsh-cost@0.1.0。 */
  spec: string
  /** 内容摘要，sha256:...。 */
  digest: string
  addedAt: string
  note?: string
}

export interface TrustStore {
  version: 1
  entries: TrustEntry[]
}

export function defaultTrustFile(): string {
  return path.join(os.homedir(), '.dshq', 'trust.json')
}

export async function loadTrustStore(file = defaultTrustFile()): Promise<TrustStore> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as TrustStore
    if (parsed?.version === 1 && Array.isArray(parsed.entries)) return parsed
  } catch {
    // 没有信任库：返回空
  }
  return { version: 1, entries: [] }
}

export async function saveTrustStore(store: TrustStore, file = defaultTrustFile()): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(store, null, 2)}\n`, 'utf8')
}

/** 对目录里的 package.json 与入口文件做内容摘要；不遍历 node_modules。 */
export async function digestSourceDir(dir: string): Promise<string> {
  const hash = createHash('sha256')
  const files: string[] = []
  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 6) return
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
      } else if (/\.(js|mjs|cjs|ts|json|yml|yaml)$/.test(entry.name)) {
        files.push(full)
      }
    }
  }
  await walk(dir, 0)
  for (const file of files.slice(0, 200)) {
    try {
      const info = await stat(file)
      hash.update(path.relative(dir, file).split(path.sep).join('/'))
      hash.update(String(info.size))
      hash.update(await readFile(file))
    } catch {
      // 读不到的文件跳过
    }
  }
  return `sha256:${hash.digest('hex')}`
}

/** 对 tarball 文件直接做摘要。 */
export async function digestSourceFile(file: string): Promise<string> {
  const hash = createHash('sha256')
  hash.update(await readFile(file))
  return `sha256:${hash.digest('hex')}`
}

export interface SourceTrust {
  spec: string
  kind: PluginSourceKind
  digest: string
  level: TrustGrade
  reason: string
}

/**
 * 判定一个来源的信任级别。
 *
 * - T0：本地目录。
 * - T1：远程源，且信任库里存在同 spec + 同 digest 的条目。
 * - T2：其他远程源（默认）。
 *
 * 摘要变化、spec 变化都会自动降回 T2——信任绑的是内容，不是包名。
 */
export async function classifySourceTrust(options: {
  spec: string
  kind: PluginSourceKind
  dir: string
  /** tarball 来源的归档路径；存在时按文件内容计算摘要。 */
  archive?: string
  store?: TrustStore
}): Promise<SourceTrust> {
  if (options.kind === 'dir') {
    return {
      spec: options.spec,
      kind: options.kind,
      digest: '',
      level: 'T0' as TrustGrade,
      reason: '本地目录',
    }
  }
  const digest =
    options.archive && options.kind === 'tarball'
      ? await digestSourceFile(options.archive)
      : await digestSourceDir(options.dir)
  const store = options.store ?? (await loadTrustStore())
  const entry = store.entries.find(
    (item) => item.spec === options.spec && item.digest === digest,
  )
  if (entry) {
    return {
      spec: options.spec,
      kind: options.kind,
      digest,
      level: 'T1' as TrustGrade,
      reason: `已审阅（${entry.addedAt.slice(0, 10)}）`,
    }
  }
  const sameSpec = store.entries.find((item) => item.spec === options.spec)
  return {
    spec: options.spec,
    kind: options.kind,
    digest,
    level: 'T2' as TrustGrade,
    reason: sameSpec
      ? '内容摘要与信任记录不一致，已降级'
      : '未审阅的远程来源',
  }
}

export function addTrustEntry(
  store: TrustStore,
  entry: Omit<TrustEntry, 'addedAt'>,
): TrustStore {
  return {
    version: 1,
    entries: [
      ...store.entries.filter((item) => item.spec !== entry.spec),
      { ...entry, addedAt: new Date().toISOString() },
    ],
  }
}

export function removeTrustEntry(store: TrustStore, spec: string): TrustStore {
  return { version: 1, entries: store.entries.filter((item) => item.spec !== spec) }
}

export function trustFileExists(file = defaultTrustFile()): boolean {
  return existsSync(file)
}
