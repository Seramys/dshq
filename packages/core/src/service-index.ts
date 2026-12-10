import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export type ServiceSide = 'host' | 'client' | 'both'

export interface ServiceProvider {
  /** 服务名。 */
  service: string
  /** 提供它的包（@deepseek-ai/...）。 */
  package: string
  /** 该包自己 inject 的服务（闭包用）。 */
  requires: string[]
  /** host 侧服务才能作为测试 profile 的提供者。 */
  side: ServiceSide
  /** launcher / boot 注入，不是普通插件行。 */
  launcher?: boolean
}

export interface ServiceIndex {
  dshVersion: string
  generatedAt: string
  providers: ServiceProvider[]
}

export function defaultServiceIndexDir(): string {
  return path.join(os.homedir(), '.dshq', 'cache', 'service-index')
}

export function serviceIndexFile(version: string): string {
  return path.join(defaultServiceIndexDir(), `service-index.${version}.json`)
}

const SCOPE = '@deepseek-ai'

/** launcher / boot 注入、不需要插件行就能用的服务。 */
const LAUNCHER_SERVICES = new Set([
  'profileContext',
  'launchEnvironment',
  'pluginPackages',
  'cmdlineArgs',
  'appExit',
  'appReady',
  'dshHomePath',
])

/** client 半区专用：不能作为 host provider。 */
const CLIENT_ONLY_PACKAGE = /-client-|-ui-|client-ui|client-modules|client-locale|client-resources|client-shortcuts|client-connection|client-file-upload|client-hmr|client-product-analytics/

function extractServices(source: string): string[] {
  const found = new Set<string>()
  for (const match of source.matchAll(/super\(\s*[\w$.]+\s*,\s*['"]([A-Za-z_$][\w$]*)['"]/g)) {
    found.add(match[1])
  }
  for (const match of source.matchAll(
    /\.provide\(\s*['"]([A-Za-z_$][\w$.]*)['"]/g,
  )) {
    found.add(match[1])
  }
  return [...found]
}

function extractInject(source: string): string[] {
  const out = new Set<string>()
  const arrayForms = [
    /(?:const|let|var)\s+inject\s*=\s*\[([^\]]*)\]/g,
    /static\s+inject\s*=\s*\[([^\]]*)\]/g,
  ]
  for (const re of arrayForms) {
    for (const match of source.matchAll(re)) {
      for (const item of match[1].split(',')) {
        const name = item.trim().replace(/^['"]|['"]$/g, '')
        if (/^[A-Za-z_$][\w$]*$/.test(name)) out.add(name)
      }
    }
  }
  return [...out]
}

async function listJsFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (current: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue
        await walk(full)
      } else if (/\.(js|mjs|cjs)$/.test(entry.name)) {
        out.push(full)
      }
    }
  }
  await walk(dir)
  return out
}

/**
 * 扫描一个已安装的 DSH，建立「服务 → 提供者包」索引。
 *
 * 数据来源是各包的实际产物（lib 下的 js 文件），不是手维护的表：
 * super(ctx, 'name') 与 ctx.provide('name') 是 Cordis 注册服务的两种写法。
 * 索引按 DSH 版本缓存，版本变化时重建，避免随上游升级漂移。
 */
export async function generateServiceIndex(options: {
  dshVersion: string
  /** DSH 安装根，例如 ~/.dshq/dsh-cache/dsh-0.2.2-rc.5 */
  installRoot: string
  /** 跳过缓存强制重建。 */
  force?: boolean
}): Promise<ServiceIndex> {
  const file = serviceIndexFile(options.dshVersion)
  if (!options.force && existsSync(file)) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8')) as ServiceIndex
      if (cached.dshVersion === options.dshVersion && cached.providers?.length) return cached
    } catch {
      // rebuild
    }
  }

  const packagesDir = path.join(options.installRoot, 'node_modules', SCOPE)
  let packageNames: string[] = []
  try {
    packageNames = (await readdir(packagesDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    throw new Error(`找不到 DSH 安装目录：${packagesDir}（先安装 @deepseek-ai/dsh@${options.dshVersion}）`)
  }

  const providers: ServiceProvider[] = []
  for (const name of packageNames) {
    const pkgDir = path.join(packagesDir, name)
    const fullName = `${SCOPE}/${name}`
    let main = 'lib/index.js'
    try {
      const manifest = JSON.parse(await readFile(path.join(pkgDir, 'package.json'), 'utf8')) as {
        main?: string
      }
      main = manifest.main ?? main
    } catch {
      // 没有 package.json：跳过
      continue
    }
    const entry = path.join(pkgDir, main)
    const files = existsSync(entry) ? [entry, ...(await listJsFiles(path.dirname(entry)))] : await listJsFiles(pkgDir)
    const sources: string[] = []
    for (const file of files.slice(0, 40)) {
      try {
        sources.push(await readFile(file, 'utf8'))
      } catch {
        // ignore
      }
    }
    const source = sources.join('\n')
    const services = extractServices(source)
    if (!services.length) continue
    const requires = extractInject(source)
    const clientOnly = CLIENT_ONLY_PACKAGE.test(name)
    for (const service of services) {
      providers.push({
        service,
        package: fullName,
        requires,
        side: clientOnly ? 'client' : 'host',
        ...(LAUNCHER_SERVICES.has(service) ? { launcher: true } : {}),
      })
    }
  }

  const index: ServiceIndex = {
    dshVersion: options.dshVersion,
    generatedAt: new Date().toISOString(),
    providers,
  }
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
  return index
}

export interface ServiceClosure {
  /** 需要额外加载的 provider 包（去重、按依赖顺序）。 */
  packages: string[]
  /** 每个服务由谁提供。 */
  resolved: Array<{ service: string; provider: string }>
  /** 没有任何 host provider 的服务。 */
  missing: string[]
  /** 由 launcher / 底座已提供，不需要额外加载。 */
  alreadyProvided: string[]
  notes: string[]
}

/**
 * 求服务闭包：从插件 inject 出发，补齐 provider 包及其自身 inject。
 *
 * 偏好顺序：launcher 已提供 > 底座（base）已提供 > 单服务包 > 其他。
 * 只使用 host 侧 provider；client-only 包不能冒充 host 服务。
 */
export function resolveServiceClosure(
  wanted: string[],
  index: ServiceIndex,
  options: { baseServices?: Iterable<string> } = {},
): ServiceClosure {
  const base = new Set(options.baseServices ?? [])
  const byService = new Map<string, ServiceProvider[]>()
  for (const provider of index.providers) {
    const list = byService.get(provider.service) ?? []
    list.push(provider)
    byService.set(provider.service, list)
  }

  const packages: string[] = []
  const resolved: Array<{ service: string; provider: string }> = []
  const missing: string[] = []
  const alreadyProvided: string[] = []
  const notes: string[] = []
  const seenPackages = new Set<string>()
  const visited = new Set<string>()

  const queue = [...new Set(wanted)]
  while (queue.length) {
    const service = queue.shift()!
    if (visited.has(service)) continue
    visited.add(service)

    if (LAUNCHER_SERVICES.has(service)) {
      alreadyProvided.push(service)
      continue
    }
    if (base.has(service)) {
      alreadyProvided.push(service)
      continue
    }

    const candidates = (byService.get(service) ?? [])
      .filter((provider) => provider.side === 'host' || provider.side === 'both')
      // 服务定义包优先：`dsh-session` 定义 sessions，`dsh-api-session-controller`
      // 只是消费/暴露它；包名以服务名结尾通常就是定义包。
      .sort((a, b) => {
        const score = (provider: ServiceProvider): number => {
          const short = provider.package.replace(`${SCOPE}/dsh-`, '')
          const normalized = service.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
          let value = 0
          if (short === normalized) value -= 100
          if (short.endsWith(normalized)) value -= 40
          if (/-controller$|-api-|^api-/.test(short)) value += 60
          return value + provider.requires.length
        }
        return score(a) - score(b) || a.package.localeCompare(b.package)
      })
    if (!candidates.length) {
      const clientOnly = (byService.get(service) ?? []).some(
        (provider) => provider.side === 'client',
      )
      missing.push(service)
      notes.push(
        clientOnly
          ? `${service} 只有 client 侧提供者，不能作为 host 服务补齐`
          : `${service} 在 DSH ${index.dshVersion} 里没有 host provider`,
      )
      continue
    }
    const picked = candidates[0]
    resolved.push({ service, provider: picked.package })
    if (!seenPackages.has(picked.package)) {
      seenPackages.add(picked.package)
      packages.push(picked.package)
    }
    for (const requirement of picked.requires) {
      if (!visited.has(requirement)) queue.push(requirement)
    }
  }

  return { packages, resolved, missing, alreadyProvided, notes }
}
