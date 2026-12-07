import { printError } from '../lib/output.js'
import { loadReport } from '../lib/report.js'

export interface RegistryPublishOptions {
  report?: string
  url?: string
  token?: string
}

export async function registryPublishCommand(options: RegistryPublishOptions): Promise<void> {
  try {
    if (!options.report) throw new Error('missing --report <file>')
    const report = await loadReport(options.report)
    const base = (options.url ?? process.env.DSHQ_REGISTRY_URL ?? 'http://127.0.0.1:4323').replace(
      /\/$/,
      '',
    )
    const token =
      options.token ?? process.env.DSHQ_REGISTRY_PUBLISH_TOKEN ?? process.env.DSHQ_REGISTRY_TOKEN
    const response = await fetch(`${base}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(report),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(`registry returned ${response.status}: ${JSON.stringify(body)}`)
    console.log(`published ${report.plugin.name}@${report.plugin.version} (${report.score})`)
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

export interface RegistryListOptions {
  url?: string
  json?: boolean
}

export async function registryListCommand(options: RegistryListOptions): Promise<void> {
  try {
    const base = (options.url ?? process.env.DSHQ_REGISTRY_URL ?? 'http://127.0.0.1:4323').replace(
      /\/$/,
      '',
    )
    const token = process.env.DSHQ_REGISTRY_READ_TOKEN ?? process.env.DSHQ_REGISTRY_TOKEN
    const response = await fetch(`${base}/api/plugins`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    if (!response.ok) throw new Error(`registry returned ${response.status}`)
    const plugins = (await response.json()) as Array<{
      name: string
      version: string
      score: number
      badge: string
    }>
    if (options.json) {
      console.log(JSON.stringify(plugins, null, 2))
      return
    }
    console.log('')
    for (const plugin of plugins) {
      console.log(`  ${plugin.name.padEnd(28)} ${plugin.version.padEnd(10)} ${String(plugin.score).padStart(3)}  ${plugin.badge}`)
    }
    console.log('')
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}

export interface RegistryAuthorizeOptions {
  action?: string
  environment?: string
  plugin?: string
  score?: string
  badge?: string
  url?: string
  token?: string
  json?: boolean
}

/**
 * 场景级授权检查：CI 在“部署到某环境”“跑真实 DSH”之前先问注册表。
 * 退出码 0 = 放行，3 = 策略拒绝，2 = 调用失败。
 */
export async function registryAuthorizeCommand(
  options: RegistryAuthorizeOptions,
): Promise<void> {
  try {
    const action = options.action ?? 'deploy'
    if (!['publish', 'deploy', 'run-real'].includes(action)) {
      throw new Error('--action 只支持 publish / deploy / run-real')
    }
    const base = (options.url ?? process.env.DSHQ_REGISTRY_URL ?? 'http://127.0.0.1:4323').replace(
      /\/$/,
      '',
    )
    const token =
      options.token ??
      process.env.DSHQ_REGISTRY_PUBLISH_TOKEN ??
      process.env.DSHQ_REGISTRY_TOKEN ??
      process.env.DSHQ_REGISTRY_READ_TOKEN
    const body = {
      action,
      environment: options.environment,
      plugin: options.plugin,
      score: options.score !== undefined ? Number(options.score) : undefined,
      badge: options.badge,
    }
    const response = await fetch(`${base}/api/enterprise/authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
    const decision = (await response.json().catch(() => ({}))) as {
      allowed?: boolean
      reason?: string
      environment?: string
    }
    if (options.json) {
      console.log(JSON.stringify(decision, null, 2))
    } else if (decision.allowed) {
      console.log(
        `allowed${decision.environment ? ` · ${decision.environment}` : ''}${options.plugin ? ` · ${options.plugin}` : ''}`,
      )
    } else {
      console.error(`denied: ${decision.reason ?? `HTTP ${response.status}`}`)
    }
    if (!response.ok || !decision.allowed) process.exitCode = 3
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
  }
}
