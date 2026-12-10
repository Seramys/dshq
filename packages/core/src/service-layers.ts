import type { BundleIndex, BundleInfo } from './bundle-index.js'
import type { ServiceClosure, ServiceIndex } from './service-index.js'

/**
 * 补齐宿主服务的四层阶梯。**从上到下，能用上层就不用下层。**
 *
 *  L1 底座已有   —— 选定的模板/bundle 已经提供，什么都不用加。
 *  L2 单包 provider —— 一个包就提供该服务（如 webServer ← dsh-host-webserver）。
 *  L3 最小 bundle —— 单包闭包不成立时，选「含该服务且最轻」的官方 bundle。
 *  L4 fake       —— 没有真实提供者，用测试服务插件兜底（报告标 fake）。
 *
 * 为什么是这个顺序：
 *  - L2 是上游唯一「按服务」的粒度；实测 `dsh-host-webserver` 只依赖
 *    cordis/compression，单包就能给 webServer，不必拉 web-app 的 100 个包。
 *  - L3 的存在是因为有些服务的提供者自己有 inject，单包装进来会缺依赖；
 *    这时只能退回 bundle —— 但选**行数最少**的那个，而不是随便一个模板。
 *  - L4 只用于确实没有 host provider 的服务，且必须在报告里说清楚。
 */
export type ServiceLayer = 'L1-base' | 'L2-package' | 'L3-bundle' | 'L4-fake' | 'missing'

export interface LayerDecision {
  service: string
  layer: ServiceLayer
  /** L2 的包名，或 L3 的 bundle 名。 */
  chosen?: string
  /** 为什么选这一层，写进报告。 */
  reason: string
  /** 备选（同层里其他可选 provider/bundle），便于排查。 */
  alternatives?: string[]
}

export interface LayeredResolution {
  decisions: LayerDecision[]
  /** 需要额外加载的单包（L2）。 */
  packages: string[]
  /** 需要额外加载的 bundle（L3）。 */
  bundles: string[]
  /** 需要 fake 的服务（L4）。 */
  fake: string[]
  /** 完全没有提供者。 */
  missing: string[]
  notes: string[]
}

const SCOPE = '@deepseek-ai'

/** 服务名 → 包名的规范化，用于「定义包优先」打分。 */
function kebab(service: string): string {
  return service.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
}

function packageScore(service: string, pkg: string, requires: number): number {
  const short = pkg.replace(`${SCOPE}/dsh-`, '')
  const normalized = kebab(service)
  let value = 0
  if (short === normalized) value -= 100
  if (short.endsWith(normalized)) value -= 40
  if (/-controller$|-api-|^api-/.test(short)) value += 60
  return value + requires
}

/**
 * 判断一个单包 provider 的闭包能不能只靠「底座 + 已选单包」满足。
 *
 * 这里只看它自己的 `requires` 是否都能在 base 或已选包里找到；
 * 找不到就说明这个 provider 单独装进来会缺依赖，必须退回 bundle。
 */
function packageSelfContained(
  requires: string[],
  baseServices: Set<string>,
  providedByChosen: Set<string>,
): boolean {
  return requires.every(
    (requirement) => baseServices.has(requirement) || providedByChosen.has(requirement),
  )
}

/** 在 bundle 索引里找「包含某个服务提供者」的最轻 bundle。 */
function lightestBundlesFor(
  bundles: BundleIndex,
  servicePackages: Set<string>,
): BundleInfo[] {
  if (!servicePackages.size) return []
  return bundles.bundles
    .filter((bundle) => bundle.packages.some((pkg) => servicePackages.has(pkg)))
    .sort((a, b) => a.rowCount - b.rowCount || a.name.localeCompare(b.name))
}

export function resolveServiceLayers(options: {
  wanted: string[]
  serviceIndex: ServiceIndex
  bundleIndex: BundleIndex
  /** 底座（选定模板/bundle）已经提供的服务。 */
  baseServices?: Iterable<string>
  /** 底座里已经加载的包（避免重复加载）。 */
  basePackages?: Iterable<string>
}): LayeredResolution {
  const baseServices = new Set(options.baseServices ?? [])
  const basePackages = new Set(options.basePackages ?? [])
  const wanted = [...new Set(options.wanted)]

  // service → 提供它的包
  const serviceToPackages = new Map<string, Set<string>>()
  const packagesByService = new Map<
    string,
    Array<{ pkg: string; requires: string[]; side: string }>
  >()
  for (const provider of options.serviceIndex.providers) {
    const set = serviceToPackages.get(provider.service) ?? new Set<string>()
    set.add(provider.package)
    serviceToPackages.set(provider.service, set)
    const list = packagesByService.get(provider.service) ?? []
    list.push({ pkg: provider.package, requires: provider.requires, side: provider.side })
    packagesByService.set(provider.service, list)
  }

  const decisions: LayerDecision[] = []
  const packages: string[] = []
  const bundles: string[] = []
  const fake: string[] = []
  const missing: string[] = []
  const notes: string[] = []
  const chosen = new Set<string>()
  const providedByChosen = new Set<string>(baseServices)

  const queue = [...wanted]
  const visited = new Set<string>()
  // 每个服务最多延迟一次：互相依赖（A 需要 B、B 需要 A）时否则会无限回访。
  const deferrals = new Map<string, number>()

  while (queue.length) {
    const service = queue.shift()!
    if (visited.has(service)) continue
    visited.add(service)

    // L1：底座已有
    if (baseServices.has(service)) {
      decisions.push({ service, layer: 'L1-base', reason: '底座模板已提供' })
      continue
    }
    if (providedByChosen.has(service) && !baseServices.has(service)) {
      // 已经被前面选中的单包/bundle 覆盖
      decisions.push({ service, layer: 'L2-package', reason: '由已选 provider 提供' })
      continue
    }

    const candidates = (packagesByService.get(service) ?? [])
      .filter((candidate) => candidate.side === 'host' || candidate.side === 'both')
      .sort(
        (a, b) =>
          packageScore(service, a.pkg, a.requires.length) -
          packageScore(service, b.pkg, b.requires.length),
      )

    if (!candidates.length) {
      const clientOnly = (packagesByService.get(service) ?? []).some(
        (candidate) => candidate.side === 'client',
      )
      // L4：没有 host provider → fake
      fake.push(service)
      decisions.push({
        service,
        layer: 'L4-fake',
        reason: clientOnly
          ? '只有 client 侧提供者，测试服务插件兜底'
          : `DSH ${options.serviceIndex.dshVersion} 里没有 host provider，测试服务插件兜底`,
      })
      notes.push(
        clientOnly
          ? `${service} 只有 client 侧提供者；fake 只能证明能激活，不能证明行为正确。`
          : `${service} 没有 host provider；fake 只能证明能激活。`,
      )
      continue
    }

    // L2：单包 provider。
    // 依赖还没满足时不能直接判死：先把依赖排进队列，等它们各自补齐后再回头
    // 判断这个包是否自足（例如 agents → sessionProjections，后者也能单包装）。
    const selfContained = candidates.find((candidate) =>
      packageSelfContained(candidate.requires, baseServices, providedByChosen),
    )
    if (selfContained) {
      if (!chosen.has(selfContained.pkg) && !basePackages.has(selfContained.pkg)) {
        chosen.add(selfContained.pkg)
        packages.push(selfContained.pkg)
        for (const provider of options.serviceIndex.providers) {
          if (provider.package === selfContained.pkg) providedByChosen.add(provider.service)
        }
      }
      decisions.push({
        service,
        layer: 'L2-package',
        chosen: selfContained.pkg,
        reason: `单包提供，依赖已满足（${selfContained.requires.join(', ') || '无'}）`,
        alternatives: candidates
          .filter((candidate) => candidate.pkg !== selfContained.pkg)
          .map((candidate) => candidate.pkg),
      })
      continue
    }

    // 依赖尚未满足：先把缺的依赖排进队列，等它们补齐后再回来选这个包。
    // 用一个 pending 列表记住待回访的服务，避免无限循环。
    const missingDeps = candidates[0].requires.filter(
      (requirement) => !baseServices.has(requirement) && !providedByChosen.has(requirement),
    )
    const deferralCount = deferrals.get(service) ?? 0
    // 只有「这个依赖本身有 host provider」时才值得等它；否则等也等不到，
    // 应该直接走 L3 bundle / missing，而不是被跳过。
    const pendingDeps = missingDeps.filter(
      (dep) =>
        !providedByChosen.has(dep) &&
        (packagesByService.get(dep) ?? []).some(
          (candidate) => candidate.side === 'host' || candidate.side === 'both',
        ),
    )
    if (deferralCount < 1 && pendingDeps.length) {
      deferrals.set(service, deferralCount + 1)
      visited.delete(service)
      // 先处理依赖，再把本服务排到队尾重新评估。
      for (const dep of pendingDeps) {
        visited.delete(dep)
        queue.push(dep)
      }
      queue.push(service)
      continue
    }

    // L3：单包闭包不成立 → 最轻的 bundle
    const servicePackages = new Set(candidates.map((candidate) => candidate.pkg))
    const lightest = lightestBundlesFor(options.bundleIndex, servicePackages)
    if (lightest.length) {
      const bundle = lightest[0]
      if (!bundles.includes(bundle.name)) bundles.push(bundle.name)
      for (const pkg of bundle.packages) {
        for (const provider of options.serviceIndex.providers) {
          if (provider.package === pkg) providedByChosen.add(provider.service)
        }
      }
      decisions.push({
        service,
        layer: 'L3-bundle',
        chosen: bundle.name,
        reason: `单包 provider 依赖不完整，退回最轻 bundle（${bundle.rowCount} 行）`,
        alternatives: lightest.slice(1, 4).map((item) => `${item.name}(${item.rowCount} 行)`),
      })
      notes.push(
        `${service}：单包 ${candidates[0].pkg} 需要 ${candidates[0].requires.join(', ')}，底座没有；改用 ${bundle.name}。`,
      )
      continue
    }

    // 既没有可自足的单包，也没有 bundle：归 missing
    missing.push(service)
    decisions.push({
      service,
      layer: 'missing',
      reason: '有单包 provider 但依赖不完整，且没有任何 bundle 包含它',
    })
  }

  return { decisions, packages, bundles, fake, missing, notes }
}

/** 把分层结果转成现有的 ServiceClosure 形状，方便复用 profile 组装逻辑。 */
export function layeredToClosure(resolution: LayeredResolution): ServiceClosure {
  return {
    packages: resolution.packages,
    resolved: resolution.decisions
      .filter((decision) => decision.chosen)
      .map((decision) => ({ service: decision.service, provider: decision.chosen! })),
    missing: [...resolution.missing, ...resolution.fake],
    alreadyProvided: resolution.decisions
      .filter((decision) => decision.layer === 'L1-base')
      .map((decision) => decision.service),
    notes: [...resolution.notes, ...resolution.bundles.map((bundle) => `需要 bundle ${bundle}`)],
  }
}
