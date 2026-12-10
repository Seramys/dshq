import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'yaml'

export interface BundleInfo {
  /** bundle 包名（@deepseek-ai/dsh-web-app）。 */
  name: string
  /** bundle 的 patch 文件（相对包目录，按应用顺序）。 */
  patches: string[]
  /** patch 里 insert 的插件包名（去重，保持顺序）。 */
  packages: string[]
  /** 顶层行数（含覆盖行），用来衡量"这个 bundle 有多重"。 */
  rowCount: number
  /** 是否属于官方模板（PROFILE_TEMPLATES 用到的）。 */
  template?: string
  /** 官方 OPTIONAL_BUNDLES 列表里的 bundle。 */
  optional?: boolean
}

export interface BundleIndex {
  dshVersion: string
  generatedAt: string
  bundles: BundleInfo[]
}

const SCOPE = '@deepseek-ai'

export function defaultBundleIndexDir(): string {
  return path.join(os.homedir(), '.dshq', 'cache', 'bundle-index')
}

export function bundleIndexFile(version: string): string {
  return path.join(defaultBundleIndexDir(), `bundle-index.${version}.json`)
}

/**
 * DSH 的 patch 里有 `!!js "expr"` 自定义标签（运行时求值的表达式）。
 * 只解析结构时把它当普通字符串即可，否则 YAML 会报 unresolved tag 并丢行。
 */
const jsTag = {
  tag: 'tag:yaml.org,2002:js',
  resolve: (value: string) => value,
}

/** 从一份 cordis patch 里取出 insert 行引用的插件包名与总行数。 */
export function parsePatchRows(text: string): { packages: string[]; rowCount: number } {
  const packages: string[] = []
  let rowCount = 0
  let rows: unknown
  try {
    rows = parse(text, { customTags: [jsTag] })
  } catch {
    return { packages, rowCount }
  }
  if (!Array.isArray(rows)) return { packages, rowCount }
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    if (Array.isArray(record.insert)) {
      for (const entry of record.insert) {
        rowCount += 1
        if (entry && typeof entry === 'object') {
          const name = (entry as { name?: unknown }).name
          if (typeof name === 'string' && name.startsWith(`${SCOPE}/`)) packages.push(name)
        }
      }
      continue
    }
    rowCount += 1
    if (typeof record.name === 'string' && record.name.startsWith(`${SCOPE}/`)) {
      packages.push(record.name)
    }
  }
  return { packages: [...new Set(packages)], rowCount }
}

/** 读取 bundle 包声明的 patch 列表（字符串或数组）。 */
function declaredPatches(pkg: unknown): string[] {
  const dsh = (pkg as { dsh?: { bundle?: { patch?: unknown } } } | undefined)?.dsh
  const patch = dsh?.bundle?.patch
  if (typeof patch === 'string') return [patch]
  if (Array.isArray(patch)) return patch.filter((item): item is string => typeof item === 'string')
  return []
}

/**
 * 扫描已安装的 DSH，建立 bundle 索引。
 *
 * 数据来源是每个包自己的 `dsh.bundle.patch`（上游唯一定义），加上
 * `dsh-official-bundles` 里的模板与 optional 列表。这样"哪些 bundle 存在、
 * 各自装了什么、谁属于模板"都不需要手维护。
 */
export async function generateBundleIndex(options: {
  dshVersion: string
  installRoot: string
  force?: boolean
}): Promise<BundleIndex> {
  const file = bundleIndexFile(options.dshVersion)
  if (!options.force && existsSync(file)) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8')) as BundleIndex
      if (cached.dshVersion === options.dshVersion && cached.bundles?.length) return cached
    } catch {
      // 重建
    }
  }

  const packagesDir = path.join(options.installRoot, 'node_modules', SCOPE)
  const names = (await readdir(packagesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  // 先读官方元数据：模板与 optional 列表。
  const templateOf = new Map<string, string>()
  const optional = new Set<string>()
  try {
    const meta = await readFile(
      path.join(packagesDir, 'dsh-official-bundles', 'src', 'bundles.ts'),
      'utf8',
    )
    const templatesBlock = /PROFILE_TEMPLATES[\s\S]*?=\s*\{([\s\S]*?)\n\}/.exec(meta)?.[1] ?? ''
    for (const match of templatesBlock.matchAll(
      /['"]?([\w-]+)['"]?\s*:\s*\{\s*bundles:\s*\[([^\]]*)\]/g,
    )) {
      const template = match[1]
      for (const bundle of match[2].matchAll(/['"](@deepseek-ai\/[\w-]+)['"]/g)) {
        templateOf.set(bundle[1], template)
      }
    }
    const optionalBlock = /OPTIONAL_BUNDLES[\s\S]*?=\s*\[([\s\S]*?)\]/.exec(meta)?.[1] ?? ''
    for (const match of optionalBlock.matchAll(/['"](@deepseek-ai\/[\w-]+)['"]/g)) {
      optional.add(match[1])
    }
  } catch {
    // 没有 official-bundles：只靠包自己的 patch
  }

  const bundles: BundleInfo[] = []
  for (const name of names) {
    const dir = path.join(packagesDir, name)
    let pkg: unknown
    try {
      pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
    } catch {
      continue
    }
    const patches = declaredPatches(pkg)
    if (!patches.length) continue
    const packages: string[] = []
    let rowCount = 0
    for (const patch of patches) {
      try {
        const parsed = parsePatchRows(await readFile(path.join(dir, patch), 'utf8'))
        packages.push(...parsed.packages)
        rowCount += parsed.rowCount
      } catch {
        // patch 读不到就跳过
      }
    }
    const fullName = `${SCOPE}/${name}`
    bundles.push({
      name: fullName,
      patches,
      packages: [...new Set(packages)],
      rowCount,
      ...(templateOf.has(fullName) ? { template: templateOf.get(fullName) } : {}),
      ...(optional.has(fullName) ? { optional: true } : {}),
    })
  }

  const index: BundleIndex = {
    dshVersion: options.dshVersion,
    generatedAt: new Date().toISOString(),
    bundles: bundles.sort((a, b) => a.rowCount - b.rowCount || a.name.localeCompare(b.name)),
  }
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
  return index
}

/** 哪些 bundle 里含有提供某个服务的包（用于"要这个服务，最小装哪个 bundle"）。 */
export function bundlesProvidingService(
  index: BundleIndex,
  service: string,
  serviceToPackages: Map<string, Set<string>>,
): BundleInfo[] {
  const providers = serviceToPackages.get(service)
  if (!providers?.size) return []
  return index.bundles
    .filter((bundle) => bundle.packages.some((pkg) => providers.has(pkg)))
    .sort((a, b) => a.rowCount - b.rowCount || a.name.localeCompare(b.name))
}
