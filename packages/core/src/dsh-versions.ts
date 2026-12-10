import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execa } from 'execa'
import semver from 'semver'

export interface DshVersionCatalog {
  fetchedAt: number
  versions: string[]
  distTags: Record<string, string>
}

export interface ResolvedDshVersion {
  /** 用户输入的原始 spec（tag / range / exact）。 */
  requested: string
  /** 解析后的精确版本。 */
  version: string
  source: 'exact' | 'tag' | 'range' | 'current'
}

export function defaultVersionCacheFile(): string {
  return path.join(os.homedir(), '.dshq', 'cache', 'dsh-versions.json')
}

function npmCommand(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm'
}

/** 把 `<0.3.0` / `>=0.2.0` 这类裸版本边界收紧到预发布边界，避免带进下一个 minor 的 alpha。 */
export function normalizePrereleaseRange(range: string): string {
  return range
    .replace(/(>=?\s*\d+\.\d+\.\d+)(?![\w.-])/g, '$1-0')
    .replace(/(<\s*\d+\.\d+\.\d+)(?![\w.-])/g, '$1-0')
}

export async function fetchDshVersionCatalog(options: {
  cacheFile?: string
  maxAgeMs?: number
  force?: boolean
} = {}): Promise<DshVersionCatalog> {
  const cacheFile = options.cacheFile ?? defaultVersionCacheFile()
  const maxAge = options.maxAgeMs ?? 60 * 60 * 1000
  if (!options.force) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8')) as DshVersionCatalog
      if (
        Array.isArray(cached.versions) &&
        cached.versions.length &&
        Date.now() - cached.fetchedAt < maxAge
      ) {
        return cached
      }
    } catch {
      // cache miss
    }
  }

  const versionsResult = await execa(
    npmCommand(),
    ['view', '@deepseek-ai/dsh', 'versions', '--json'],
    { reject: false, timeout: 120_000, windowsHide: true, shell: process.platform === 'win32' },
  )
  if (versionsResult.exitCode !== 0) {
    throw new Error(
      `无法读取 @deepseek-ai/dsh 版本列表：${(versionsResult.stderr || versionsResult.stdout).slice(-800)}`,
    )
  }
  const versions = JSON.parse(versionsResult.stdout || '[]') as string[]
  if (!Array.isArray(versions) || !versions.length) {
    throw new Error('@deepseek-ai/dsh 版本列表为空')
  }

  const tagsResult = await execa(
    npmCommand(),
    ['view', '@deepseek-ai/dsh', 'dist-tags', '--json'],
    { reject: false, timeout: 120_000, windowsHide: true, shell: process.platform === 'win32' },
  )
  const distTags =
    tagsResult.exitCode === 0
      ? (JSON.parse(tagsResult.stdout || '{}') as Record<string, string>)
      : {}

  const catalog: DshVersionCatalog = {
    fetchedAt: Date.now(),
    versions: [...new Set(versions)],
    distTags,
  }
  await mkdir(path.dirname(cacheFile), { recursive: true })
  await writeFile(cacheFile, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
  return catalog
}

export function sortVersionsDesc(versions: string[]): string[] {
  return [...new Set(versions)].sort((a, b) => semver.rcompare(a, b))
}

/**
 * 把一个 spec 解析成精确版本列表。
 *
 * DSH 50 个版本全是预发布，semver 默认范围匹配不到 alpha；这里统一
 * `includePrerelease: true`，并在本地过滤（`npm view <range>` 对预发布
 * 会 E404）。
 */
export function resolveDshVersionSpec(
  spec: string,
  catalog: DshVersionCatalog,
): ResolvedDshVersion[] {
  const raw = spec.trim()
  if (!raw) return []

  if (catalog.distTags[raw]) {
    return [{ requested: raw, version: catalog.distTags[raw], source: 'tag' }]
  }
  if (semver.valid(raw)) {
    return [{ requested: raw, version: raw, source: 'exact' }]
  }
  const range = semver.validRange(raw)
  if (range) {
    const matches = catalog.versions
      .filter((version) =>
        semver.satisfies(version, normalizePrereleaseRange(range), {
          includePrerelease: true,
        }),
      )
      .sort((a, b) => semver.rcompare(a, b))
    if (!matches.length) {
      throw new Error(
        `没有版本匹配 "${raw}"。可用标签：${Object.entries(catalog.distTags)
          .map(([tag, version]) => `${tag}=${version}`)
          .join('、')}`,
      )
    }
    return matches.map((version) => ({
      requested: raw,
      version,
      source: 'range' as const,
    }))
  }
  throw new Error(
    `无法解析 DSH 版本 "${raw}"：只接受精确版本、dist-tag（latest/next/alpha）或 semver 范围`,
  )
}

export function resolveDshVersionSpecs(
  specs: string[],
  catalog: DshVersionCatalog,
  options: { max?: number } = {},
): ResolvedDshVersion[] {
  const resolved: ResolvedDshVersion[] = []
  const seen = new Set<string>()
  for (const spec of specs) {
    for (const item of resolveDshVersionSpec(spec, catalog)) {
      if (seen.has(item.version)) continue
      seen.add(item.version)
      resolved.push(item)
    }
  }
  const sorted = resolved.sort((a, b) => semver.rcompare(a.version, b.version))
  return options.max ? sorted.slice(0, options.max) : sorted
}

/** 从已安装的 DSH 读 engines.node；没有安装时返回 undefined。 */
export async function readDshEnginesNode(
  version: string,
  cacheRoot?: string,
): Promise<string | undefined> {
  const root =
    cacheRoot ??
    process.env.DSHQ_DSH_CACHE ??
    path.join(os.homedir(), '.dshq', 'dsh-cache')
  const pkg = path.join(
    root,
    `dsh-${version}`,
    'node_modules',
    '@deepseek-ai',
    'dsh',
    'package.json',
  )
  try {
    const manifest = JSON.parse(await readFile(pkg, 'utf8')) as {
      engines?: { node?: string }
    }
    return manifest.engines?.node
  } catch {
    return undefined
  }
}

/** 宿主没装该版本时，直接向 npm 查询 engines.node（带内存缓存）。 */
const enginesNodeCache = new Map<string, string | undefined>()

export async function fetchDshEnginesNode(version: string): Promise<string | undefined> {
  if (enginesNodeCache.has(version)) return enginesNodeCache.get(version)
  const result = await execa(
    npmCommand(),
    ['view', `@deepseek-ai/dsh@${version}`, 'engines', '--json'],
    { reject: false, timeout: 120_000, windowsHide: true, shell: process.platform === 'win32' },
  )
  let range: string | undefined
  if (result.exitCode === 0) {
    try {
      const parsed = JSON.parse(result.stdout || '{}') as { node?: string }
      range = parsed.node
    } catch {
      range = undefined
    }
  }
  enginesNodeCache.set(version, range)
  return range
}

const nodeRangeCache = new Map<string, string>()

/** 从 Node 范围里取一个主版本，用于 `npx node@<major>`。 */
export function pickNodeMajor(range: string | undefined): number | undefined {
  const match = /(\d+)/.exec(range ?? '')
  return match ? Number(match[1]) : undefined
}

/**
 * 按 DSH 版本声明的 engines.node 选择 Node。
 *
 * 不能全局缓存一个 Node：0.2.2-rc.5 要 >=24.9，0.2.3-alpha.4 要
 * ^24.22.3 || >=26.13.1，矩阵里不同版本可能落在不同 Node 上。
 */
export async function resolveNodeForRange(
  range: string | undefined,
  options: { allowCurrent?: boolean } = {},
): Promise<{ bin: string; version: string; source: 'current' | 'env' | 'npx' }> {
  const required = range?.trim() || '>=24.9.0'
  const cacheKey = `${required}:${process.execPath}`
  const cached = nodeRangeCache.get(cacheKey)
  if (cached) return { bin: cached, version: '', source: 'npx' }

  const satisfies = (version: string): boolean => {
    try {
      return semver.satisfies(version, normalizePrereleaseRange(required), {
        includePrerelease: true,
      })
    } catch {
      return false
    }
  }

  if (options.allowCurrent !== false && satisfies(process.versions.node)) {
    return { bin: process.execPath, version: process.versions.node, source: 'current' }
  }
  const configured = process.env.DSHQ_NODE_BIN
  if (configured && existsSync(configured)) {
    const probe = await execa(configured, ['-p', 'process.version'], {
      reject: false,
      timeout: 30_000,
      windowsHide: true,
    })
    const version = probe.stdout.trim().replace(/^v/, '')
    if (probe.exitCode === 0 && satisfies(version)) {
      return { bin: configured, version, source: 'env' }
    }
  }

  const major = pickNodeMajor(required) ?? 24
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const result = await execa(npx, ['-y', `node@${major}`, '-p', 'process.execPath'], {
    reject: false,
    timeout: 180_000,
    all: true,
    windowsHide: true,
  })
  if (result.exitCode !== 0) {
    throw new Error(
      `无法解析满足 ${required} 的 Node：${(result.all ?? '').slice(-500)}。请安装 Node ${major}，或设置 DSHQ_NODE_BIN。`,
    )
  }
  const bin = result.stdout.trim()
  if (!bin || !existsSync(bin)) {
    throw new Error(`npx node@${major} 没有返回可执行文件；请设置 DSHQ_NODE_BIN。`)
  }
  const probe = await execa(bin, ['-p', 'process.version'], {
    reject: false,
    timeout: 30_000,
    windowsHide: true,
  })
  const version = probe.stdout.trim().replace(/^v/, '')
  if (probe.exitCode !== 0 || !satisfies(version)) {
    throw new Error(
      `npx node@${major} 得到 Node ${version || 'unknown'}，不满足 DSH 要求 ${required}。`,
    )
  }
  nodeRangeCache.set(cacheKey, bin)
  return { bin, version, source: 'npx' }
}
