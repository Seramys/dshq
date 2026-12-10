/**
 * DSH profile 模板能提供哪些宿主服务。
 *
 * 为什么需要这张表：真实模式的测试 profile 是用 `dsh --from-default-profile
 * <name>` 建的，模板决定装哪些官方 bundle，进而决定插件能拿到哪些服务。
 * 插件 `inject` 了模板里没有的服务，就会永远停在 pending——看起来像插件坏了，
 * 其实是测试环境不全。
 *
 * 数据来源：`@deepseek-ai/dsh-official-bundles` 的 `PROFILE_TEMPLATES`，
 * 加上每个 bundle 的 `cordis.patch.yml` 实际装了哪些插件。DSH 升级后这张表
 * 可能过时，所以它只用于「挑一个更合适的模板」和「解释为什么缺」，
 * 不用于判定插件对错。
 */
import type { ProfileTemplate } from './types.js'

/** 每个模板额外装了哪个 app bundle（`dsh-base` 五个模板都有）。 */
const TEMPLATE_BUNDLE: Record<ProfileTemplate, string | undefined> = {
  web: '@deepseek-ai/dsh-web-app',
  headless: '@deepseek-ai/dsh-headless',
  acp: '@deepseek-ai/dsh-acp-app',
  sdk: '@deepseek-ai/dsh-sdk-app',
  'sdk-minimal': undefined,
}

/**
 * 各模板独有的启动服务。`dsh-base` 提供的服务（sessions、tools、llm 等）
 * 五个模板都有，不在表里——它们不需要用来选模板。
 */
const TEMPLATE_ONLY_SERVICES: Record<ProfileTemplate, string[]> = {
  web: [
    'webApp',
    'webServer',
    'webStartup',
    'webServerController',
    'clientModules',
    'clientConnection',
    'slots',
    'layout',
    'approval',
    'attachments',
    'commands',
    'jobs',
    'mcpManager',
    'mcpResources',
    'permissionPresets',
    'sessionTitle',
    'skills',
    'workspaceFiles',
    'workspaceRegistry',
    'workspaces',
    'directoryPicker',
    'fileUploads',
    'fileReferences',
    'shortcuts',
    'locale',
    'agentPresets',
    'agentTeams',
    'agents',
    'compaction',
    'deliverables',
    'goals',
    'messageFeedback',
    'models',
    'otel',
    'speechToText',
    'translator',
    'workflowEngine',
    'workingDirectory',
    'workspaceChanges',
  ],
  headless: ['headlessStartup'],
  acp: ['acpAppStartup'],
  sdk: ['sdkAppStartup'],
  'sdk-minimal': [],
}

/**
 * 由 `dsh-base` 提供、五个模板都有的服务。这些不需要拿来选模板，
 * 但必须列出来，否则「不在任何模板独有列表里」会被误判成已覆盖——
 * 插件自己 provide 的服务（例如 `costMeter`）就会漏报。
 */
const BASE_SERVICES: ReadonlySet<string> = new Set([
  'actionCards',
  'agentLoop',
  'appExit',
  'appReady',
  'authorization',
  'cmdlineArgs',
  'connection',
  'cordisInspect',
  'credentials',
  'credentialsController',
  'dshHomePath',
  'dynamicCordisRunner',
  'forge',
  'forgePanel',
  'forgeSession',
  'fs',
  'hmr',
  'inspector',
  'jobController',
  'liveshareShares',
  'llm',
  'loader',
  'modules',
  'officeKit',
  'profileContext',
  'sandbox',
  'sessions',
  'sessionPersistence',
  'sessionQuery',
  'settings',
  'settingsController',
  'shell',
  'shellEnv',
  'speechController',
  'spillStore',
  'storage',
  'systemPrompt',
  'tools',
  'typert',
  'typertGateway',
  'userQuestions',
  'web',
  'workflowEngine',
  'workingDirectory',
  'workspaceChanges',
  'workspaceController',
  'workspaceFiles',
  'workspaceRegistry',
  'worktrees',
])

/**
 * 不在任何官方模板里的服务。
 *
 * 这些来自官方仓库里可选 / 按需 / 扩展 bundle（`OPTIONAL_BUNDLES`、
 * `ON_DEMAND_BUNDLES`、`MORE_BUNDLES`、`EXTENSION_BUNDLES`），用户要自己在
 * profile 里额外装。测试 profile 给不了它们，也不该假装给得了。
 */
const NON_TEMPLATE_SERVICES: ReadonlySet<string> = new Set([
  'computerUse',
  'cuaAccess',
  'personalizedRecommendations',
  'sessionSearch',
  'ralph',
  'badgeSkill',
  'voiceInput',
  'cotTranslation',
  'inspectorProfile',
  'pluginMarket',
  'autoReview',
  'subagentClaudeCode',
  'subagentCodex',
])

export interface TemplateFit {
  /** 选中的模板。 */
  template: ProfileTemplate
  /** 这个模板给不了、但插件 inject 了的服务。 */
  missing: string[]
  /**
   * 缺的服务里，哪些「换模板也解决不了」——要么不在任何官方模板里，
   * 要么是别的插件提供的。这些要写进报告，而不是让插件默默 pending。
   */
  unavailable: string[]
  /** 为什么选这个模板，写进报告用。 */
  reason: string
}

/**
 * 根据插件 inject 的服务挑一个能覆盖最多的模板。
 *
 * 只在 `web` / `headless` / `acp` / `sdk` 之间挑；`sdk-minimal` 只在插件
 * 优先 `sdk`：它用 stdio，stdin 一关就退出，能观测到卸载快照——这是 dshq
 * 的核心主张（能启动 ≠ 能卸载）必须有的东西。而且它装得少，启动快。
 * 只有当 `sdk` 覆盖不了插件 inject 的服务时，才换到能覆盖的那个模板；
 * 换成常驻服务的模板后卸载快照会变成「不可观测」，报告里会说明。
 */
export function chooseProfileTemplate(
  injections: string[],
  requested?: ProfileTemplate,
): TemplateFit {
  const wanted = [...new Set(injections.map(String))].filter(Boolean)
  if (requested) {
    const missing = wanted.filter((service) => !covers(requested, service))
    return {
      template: requested,
      missing,
      unavailable: missing.filter((service) => !isInAnyTemplate(service) && !isBaseService(service)),
      reason: `显式指定模板 ${requested}`,
    }
  }

  if (!wanted.length) {
    return {
      template: 'sdk',
      missing: [],
      unavailable: [],
      reason: '插件没有 inject 任何服务；用 sdk 模板，能观测到卸载快照',
    }
  }

  // sdk 优先：满足就用它，卸载可观测。
  if (wanted.every((service) => covers('sdk', service))) {
    return {
      template: 'sdk',
      missing: [],
      unavailable: [],
      reason: `sdk 模板覆盖了插件 inject 的全部 ${wanted.length} 个服务，且卸载可观测`,
    }
  }

  // sdk 覆盖不了，按覆盖度挑其余模板；同分时偏好 web（最接近桌面版）。
  const candidates: ProfileTemplate[] = ['web', 'headless', 'acp']
  let best: { template: ProfileTemplate; missing: string[] } | undefined
  for (const template of candidates) {
    const missing = wanted.filter((service) => !covers(template, service))
    if (!best || missing.length < best.missing.length) best = { template, missing }
    if (missing.length === 0) break
  }

  const chosen = best ?? { template: 'web' as ProfileTemplate, missing: wanted }
  const unavailable = chosen.missing.filter(
    (service) => !isInAnyTemplate(service) && !isBaseService(service),
  )
  const reason =
    chosen.missing.length === 0
      ? `sdk 模板缺 ${wanted.filter((service) => !covers('sdk', service)).join('、')}，改用 ${chosen.template} 模板（卸载快照不可观测）`
      : `所有模板都覆盖不全；${chosen.template} 缺得最少（${chosen.missing.length} 个）${
          unavailable.length ? `，其中 ${unavailable.length} 个不在任何官方模板里` : ''
        }`
  return { template: chosen.template, missing: chosen.missing, unavailable, reason }
}

/** `dsh-base` 提供的服务：五个模板都有，不需要拿来选模板。 */
function isBaseService(service: string): boolean {
  return BASE_SERVICES.has(service)
}

function isInAnyTemplate(service: string): boolean {
  return (Object.keys(TEMPLATE_ONLY_SERVICES) as ProfileTemplate[]).some((template) =>
    TEMPLATE_ONLY_SERVICES[template].includes(service),
  )
}

function covers(template: ProfileTemplate, service: string): boolean {
  if (NON_TEMPLATE_SERVICES.has(service)) return false
  if (TEMPLATE_ONLY_SERVICES[template].includes(service)) return true
  // base 服务五个模板都有；其余（插件自己 provide 的）任何模板都给不了。
  return BASE_SERVICES.has(service)
}

/** 模板 → 额外 bundle，报告里展示用。 */
export function templateBundle(template: ProfileTemplate): string | undefined {
  return TEMPLATE_BUNDLE[template]
}
