import semver from 'semver'
import { analyzePlugin } from './analyze.js'
import { runRealDsh } from './dsh-adapter.js'
import { emptyLedger, simulatePlugin } from './mock-cordis.js'
import { buildReport } from './report.js'
import { runRules } from './rules.js'
import { runScenarios } from './scenario.js'
import type {
  DoctorOptions,
  DoctorResult,
  EffectLedger,
  Finding,
  MatrixEntry,
  PluginAnalysis,
  ScenarioResult,
} from './types.js'
import { nodeVersion, osName } from './utils.js'

function engineOk(analysis: PluginAnalysis, version: string): { ok: boolean; range?: string } {
  const range = analysis.manifest.engines?.dsh
  if (!range) return { ok: true }
  try {
    // DSH 的版本号都是预发布版（0.2.2-rc.5 等），semver 默认不会把预发布版
    // 算进普通范围（>=0.1.0-rc.2 <0.3.0-0），必须显式 includePrerelease，
    // 否则会把本来兼容的插件误判成“不满足 engines”。
    return { ok: semver.satisfies(version, range, { includePrerelease: true }), range }
  } catch {
    return { ok: true, range }
  }
}

export async function runMatrix(
  analysis: PluginAnalysis,
  options: DoctorOptions,
): Promise<MatrixEntry[]> {
  const versions = options.matrixVersions ?? []
  const entries: MatrixEntry[] = []
  for (const [index, version] of versions.entries()) {
    if (options.onMatrixVersion?.({ dshVersion: version, index, total: versions.length }) === false) {
      break
    }
    const testedAt = new Date().toISOString()
    const engine = engineOk(analysis, version)
    if (!engine.ok) {
      entries.push({
        dshVersion: version,
        node: nodeVersion(),
        os: osName(),
        testedAt,
        loaded: false,
        findings: [
          {
            ruleId: 'compat/dsh-version',
            severity: 'error',
            evidenceStrength: 'observed',
            message: `DSH ${version} 不满足 engines.dsh "${engine.range}"`,
            target: version,
            fix: '放宽 engines 范围，或适配目标版本。',
          },
        ],
        error: `engine range ${engine.range}`,
      })
      continue
    }
    if (options.runtime === 'dsh') {
      try {
        const real = await runRealDsh(analysis, { ...options, dshVersion: version })
        const blocked = real.ledger.errors.some((message) =>
          /waiting for service|did not activate/i.test(message),
        )
        const loaded =
          !blocked && real.ledger.activated.length > 0 && real.ledger.errors.length === 0
        entries.push({
          dshVersion: version,
          node: nodeVersion(),
          os: osName(),
          testedAt,
          loaded,
          ...(blocked ? { blocked: true } : {}),
          findings: real.ledger.errors.map((message) => ({
            ruleId: 'compat/dsh-version',
            severity: 'error' as const,
            evidenceStrength: 'observed' as const,
            message: `DSH ${version}: ${message}`,
            target: version,
            evidence: message,
          })),
          error: real.ledger.errors[0],
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        entries.push({
          dshVersion: version,
          node: nodeVersion(),
          os: osName(),
          testedAt,
          loaded: false,
          findings: [
            {
              ruleId: 'compat/dsh-version',
              severity: 'error',
              evidenceStrength: 'observed',
              message: `DSH ${version} 真实运行失败：${message}`,
              target: version,
              evidence: message,
            },
          ],
          error: message,
        })
      }
      continue
    }
    if (options.skipRuntime) {
      entries.push({
        dshVersion: version,
        node: nodeVersion(),
        os: osName(),
        testedAt,
        loaded: true,
        findings: [],
      })
      continue
    }
    const simulation = await simulatePlugin(analysis)
    const disposeErrors = simulation.ledger.errors
    const loaded = simulation.applied && !simulation.error && disposeErrors.length === 0
    entries.push({
      dshVersion: version,
      node: nodeVersion(),
      os: osName(),
      testedAt,
      loaded,
      findings: [
        ...(simulation.error
          ? [
              {
                ruleId: 'compat/dsh-version',
                severity: 'error' as const,
                evidenceStrength: 'observed' as const,
                message: `DSH ${version} 加载失败：${simulation.error}`,
                target: version,
                evidence: simulation.error,
              },
            ]
          : []),
        ...disposeErrors.map((message) => ({
          ruleId: 'compat/dsh-version',
          severity: 'error' as const,
          evidenceStrength: 'observed' as const,
          message: `DSH ${version} 卸载失败：${message}`,
          target: version,
          evidence: message,
        })),
      ],
      error: simulation.error ?? disposeErrors[0],
    })
  }
  return entries
}

export async function doctor(options: DoctorOptions): Promise<DoctorResult> {
  const analysis = await analyzePlugin(options.pluginDir)
  const findings: Finding[] = []
  let effectiveOptions: DoctorOptions = { ...options }
  let simulation: { applied: boolean; ledger: EffectLedger; error?: string } = {
    applied: false,
    ledger: emptyLedger(),
    error: undefined,
  }
  let real = false
  let realScenarios: ScenarioResult[] = []

  if (options.runtime === 'dsh' || options.runtime === 'auto') {
    try {
      const result = await runRealDsh(analysis, options)
      if (result.sandboxFallback) {
        // --sandbox 但没有任何隔离后端：退回尽力隔离，但必须让用户看见。
        findings.push({
          ruleId: 'runtime/sandbox',
          severity: 'warn',
          evidenceStrength: 'observed',
          message: `--sandbox 已降级为尽力隔离：${result.sandboxFallback}`,
          target: 'runtime',
          fix: '启动 Docker Desktop，或在 WSL 里安装 bubblewrap / 确认 Node 24。',
        })
      }
      // 缺少宿主服务导致没激活：这不是插件的错误，从 ledger.errors 里移出，
      // 只保留一条说明，避免被“卸载出错/加载失败”规则重复计分。
      const hostServiceErrors = result.ledger.errors.filter((message) =>
        /waiting for service/i.test(message),
      )
      if (hostServiceErrors.length) {
        result.ledger.errors = result.ledger.errors.filter(
          (message) => !hostServiceErrors.includes(message),
        )
        result.ledger.blocked = true
        result.ledger.blockedReason = hostServiceErrors[0]
      }
      simulation = { applied: true, ledger: result.ledger, error: undefined }
      realScenarios = result.explicitScenarios.length
        ? result.explicitScenarios
        : result.scenarios
      real = true
      effectiveOptions = { ...options, dshVersion: result.dshVersion }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      findings.push({
        ruleId: 'runtime/dsh',
        severity: options.runtime === 'dsh' ? 'error' : 'warn',
        evidenceStrength: 'observed',
        message: `真实 DSH 运行失败：${message}`,
        target: 'runtime',
        fix: '确认 Node >= 24.9、插件有已构建的 JS 入口，并检查 DSH profile 的安装权限。',
      })
    }
  }

  if (!real) {
    if (options.skipRuntime || options.runtime === 'dsh') {
      // `--real` 是明确要求真机数据：真实运行失败时不偷偷用 mock 数据充数，
      // 只留下空 ledger 和上面的 runtime/dsh error finding。
      simulation = { applied: false, ledger: emptyLedger(), error: undefined }
    } else {
      simulation = await simulatePlugin(analysis)

      // A cheap HMR smoke test: load the plugin again in a fresh context.
      // It cannot prove state preservation, but it catches "reload crashes".
      const reload = await simulatePlugin(analysis)
      simulation.ledger.hmrPassed =
        reload.applied &&
        !reload.error &&
        reload.ledger.duplicateRegistrations.length === 0 &&
        reload.ledger.errors.length === 0
    }
  }

  // Static leak risks become inferred ledger entries so the effect table and
  // stats show them, while the scoring engine still treats them as non-errors.
  analysis.leakRisks.forEach((risk, index) => {
    const id = `fx_inferred_${index}`
    if (simulation.ledger.records.some((record) => record.id === id)) return
    simulation.ledger.records.push({
      id,
      pluginId: analysis.manifest.name,
      kind: 'config',
      target: `${risk.kind}:${risk.file}:${risk.line}`,
      createdAt: Date.now(),
      leaked: true,
      evidenceStrength: 'inferred',
      file: risk.file,
      line: risk.line,
      snippet: risk.snippet,
    })
  })

  const scenarios = real
    ? realScenarios
    : options.scenarios?.length
      ? runScenarios(analysis, options.scenarios)
      : []
  const matrix =
    options.matrixVersions?.length && options.matrixVersions.length > 0
      ? await runMatrix(analysis, options)
      : undefined

  findings.push(
    ...runRules({
      analysis,
      ledger: simulation.ledger,
      scenarios,
      matrix,
      options: {
        strict: options.strict,
        allowNetwork: options.allowNetwork,
      },
    }),
  )

  if (simulation.error) {
    findings.push({
      ruleId: 'runtime/load',
      severity: 'warn',
      evidenceStrength: 'observed',
      message: `运行时加载失败：${simulation.error}`,
      target: 'runtime',
      fix: '安装插件依赖，确认模块导出 apply(ctx)，并检查 apply 是否抛错。',
    })
  }

  if (real) {
    for (const error of simulation.ledger.errors) {
      findings.push({
        ruleId: 'runtime/dsh',
        severity: 'error',
        evidenceStrength: 'observed',
        message: `真实 DSH：${error}`,
        target: 'runtime',
        evidence: error,
        fix: '检查插件入口、依赖和 DSH profile 的安装结果。',
      })
    }
    if (simulation.ledger.blocked) {
      const service = /waiting for service:\s*([A-Za-z0-9_:.-]+)/.exec(
        simulation.ledger.blockedReason ?? '',
      )?.[1]
      findings.push({
        ruleId: 'runtime/host-service',
        severity: 'info',
        evidenceStrength: 'observed',
        message: service
          ? `测试 profile 没有提供宿主服务「${service}」，插件停在 pending；未计入错误。`
          : '测试 profile 缺少插件依赖的宿主服务，插件停在 pending；未计入错误。',
        target: 'runtime',
        fix: '在真实桌面 profile 中验证该插件，或为测试 profile 提供对应服务。',
      })
    }
  }

  for (const warning of analysis.warnings) {
    findings.push({
      ruleId: 'manifest/warning',
      severity: 'info',
      evidenceStrength: 'observed',
      message: warning,
      target: 'manifest',
    })
  }

  const report = buildReport({
    analysis,
    ledger: simulation.ledger,
    findings,
    scenarios,
    matrix,
    options: effectiveOptions,
  })

  return {
    analysis,
    ledger: simulation.ledger,
    findings,
    report,
  }
}
