import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CompositionPlugin, CompositionReport } from './types.js'

export interface ComposeCacheEntry {
  key: string
  plugin: string
  version?: string
  createdAt: string
  /** 缓存的单插件结论（来自一次真实组合运行）。 */
  result: {
    applied: boolean
    blocked: boolean
    blockedReason?: string
    error?: string
    records: number
    leaked: number
    capabilities: CompositionPlugin['capabilities']
  }
  /** 这次结论来自哪个 DSH 版本 / 模式 / 隔离后端。 */
  context: { mode: string; dshVersion?: string; isolation?: string }
  /** 整份组合报告；命中时直接复用，保证与首次运行完全一致。 */
  report?: CompositionReport
}

export function defaultComposeCacheDir(): string {
  return path.join(os.homedir(), '.dshq', 'cache', 'compose')
}

/** 目录内容摘要：路径 + 大小 + 内容，跳过 node_modules/.git。 */
export async function digestPluginDir(dir: string): Promise<string> {
  const hash = createHash('sha256')
  const files: string[] = []
  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 8) return
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.dshq') continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else files.push(full)
    }
  }
  await walk(dir, 0)
  for (const file of files.slice(0, 400)) {
    try {
      const info = await stat(file)
      hash.update(path.relative(dir, file).split(path.sep).join('/'))
      hash.update(String(info.size))
      hash.update(await readFile(file))
    } catch {
      // 读不到就跳过
    }
  }
  return hash.digest('hex')
}

/**
 * 缓存 key = 插件内容摘要 × 模式 × DSH 版本 × 隔离后端。
 *
 * 任何一个变化都必须失效：内容变了结论会变；DSH 版本变了运行时行为会变；
 * 隔离后端变了「能不能跑」也可能变。
 */
export function composeCacheKey(options: {
  digest: string
  mode: string
  dshVersion?: string
  isolation?: string
}): string {
  const raw = [
    options.digest,
    options.mode,
    options.dshVersion ?? '-',
    options.isolation ?? '-',
  ].join('|')
  return createHash('sha256').update(raw).digest('hex')
}

function entryFile(dir: string, key: string): string {
  return path.join(dir, `${key}.json`)
}

export async function readComposeCache(
  dir: string,
  key: string,
): Promise<ComposeCacheEntry | undefined> {
  try {
    return JSON.parse(await readFile(entryFile(dir, key), 'utf8')) as ComposeCacheEntry
  } catch {
    return undefined
  }
}

export async function writeComposeCache(
  dir: string,
  entry: ComposeCacheEntry,
): Promise<void> {
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(entryFile(dir, entry.key), `${JSON.stringify(entry, null, 2)}\n`, 'utf8')
  } catch {
    // 缓存写失败不影响结果
  }
}

/** 清空缓存目录；返回删掉的条目数。 */
export async function clearComposeCache(dir = defaultComposeCacheDir()): Promise<number> {
  if (!existsSync(dir)) return 0
  let count = 0
  try {
    for (const name of await readdir(dir)) {
      if (name.endsWith('.json')) count += 1
    }
    await rm(dir, { recursive: true, force: true })
  } catch {
    // 删不掉就报告 0
  }
  return count
}
