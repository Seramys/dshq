import semver from 'semver'
import { applyAccept, loadAccept, parseCliAccept } from './accept.js'
import { analyzePlugin } from './analyze.js'
import { runRealDsh } from './dsh-adapter.js'
import { emptyLedger, simulatePlugin } from './mock-cordis.js'
import { buildReport } from './report.js'
import { runRules } from './rules.js'
import { runScenarios } from './scenario.js'
import type {
  CapabilityInfo,
  DoctorOptions,
  DoctorResult,
  EffectLedger,
  Finding,
  MatrixEntry,
  PluginAnalysis,
  ScenarioResult,
} from './types.js'
import { nodeVersion, osName } from './utils.js'

/**
 * DSH 自身装坏/起不来（而非插件缺陷）的典型错误。
 *
 * 「在沙箱里装 DSH 运行时失败/超时」也归这里：那是 dshq 自己的测试环境
 * （首次要下载约 790MB），和被测插件的质量无关。以前它会变成
 * `runtime/dsh` + `compat/dsh-version` 两条 error，把插件打到 59 分 broken。
 */
function dshEnvironmentFailure(message: string): boolean {
  return /does not provide an export|SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_REQUIRE_ESM|dump-config failed|沙箱准备失败|ERR_PNPM_PEER_DEP_ISSUES|unmet peer|peer dep|ERESOLVE|allow-version|peerDependencies|沙箱.*安装.*(超时|失败)|sandbox: .*(安装|timed out|install)|自身无法启动/i.test(
    message,
  )
}

function engineOk(analysis: PluginAnalysis, version: string): { ok: boolean; range?: string } {
  // 版本范围可能写在顶层 `engines.dsh`，也可能写在 DSH 自己的 `dsh.engines.dsh`
  // （dsh plugin add 认的是后者）。只读顶层会漏判，把明确不兼容的插件放行，
  // 最后被 DSH 自己的 allow-version 拦下，报成“运行失败”而不是“不满足范围”。
  const manifest = analysis.manifest as Record<string, any>
  const range =
    manifest.engines?.dsh ??
    (manifest.dsh && typeof manifest.dsh === 'object' ? manifest.dsh.engines?.dsh : undefined)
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
    if (
      options.onMatrixVersion?.({
        dshVersion: version,
        index,
        total: versions.length,
        stage: 'prepare',
      }) === false
    ) {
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
        // 声明面不兼容：插件自己就没打算在这个版本上跑，根本没尝试加载。
        // 记成 error 会把它当“加载失败”扣兼容性分，和 compose 的 incompatible 也不一致。
        incompatible: true,
        engineRange: engine.range,
        findings: [
          {
            ruleId: 'compat/dsh-version',
            severity: 'info',
            evidenceStrength: 'inferred',
            message: `DSH ${version} 不在插件声明的 engines.dsh "${engine.range}" 内，未尝试加载`,
            target: version,
            fix: '放宽 engines 范围，或适配目标版本。',
          },
        ],
        error: `engine range ${engine.range}`,
      })
      continue
    }
    if (options.runtime === 'dsh') {
      const versionStartedAt = Date.now()
      try {
        const real = await runRealDsh(analysis, {
          ...options,
          dshVersion: version,
          // 安装运行时与装测试 profile 这两步最慢，必须把进度和已用时间透出去，
          // 否则界面几分钟没有变化，用户会以为卡死。
          onMatrixVersion: options.onMatrixVersion
            ? (info) =>
                options.onMatrixVersion?.({
                  ...info,
                  index,
                  total: versions.length,
                  dshVersion: info.dshVersion || version,
                  elapsedSeconds: Math.round((Date.now() - versionStartedAt) / 1000),
                }) ?? undefined
            : undefined,
        })
        const environmentFailure =
          real.ledger.errors.length > 0 && real.ledger.errors.every(dshEnvironmentFailure)
        const blocked =
          environmentFailure ||
          real.ledger.errors.some((message) => /waiting for service|did not activate/i.test(message))
        const loaded =
          !blocked && real.ledger.activated.length > 0 && real.ledger.errors.length === 0
        entries.push({
          dshVersion: version,
          // 沙箱里跑的就是沙箱环境，报告不能写宿主的 node/os。
          node: real.sandboxNode ?? nodeVersion(),
          os: real.isolationBackend && real.isolationBackend !== 'best-effort' ? 'linux' : osName(),
          testedAt,
          loaded,
          ...(blocked ? { blocked: true } : {}),
          findings: environmentFailure
            ? []
            : real.ledger.errors.map((message) => ({
                ruleId: 'compat/dsh-version',
                severity: 'error' as const,
                evidenceStrength: 'observed' as const,
                message: `DSH ${version}: ${message}`,
                target: version,
                evidence: message,
              })),
          error: environmentFailure
            ? `DSH ${version} 自身无法启动：${real.ledger.errors[0]}`
            : real.ledger.errors[0],
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // DSH 自己装坏了/起不来（例如 0.2.3-alpha.1 的 dsh-app-boot 引用了
        // cordis-plugin-loader 1.1.0 里不存在的导出）不是插件的兼容性缺陷，
        // 不能记成 compat error 把插件分数压下来——标 blocked，排除出分母。
        if (dshEnvironmentFailure(message)) {
          entries.push({
            dshVersion: version,
            node: nodeVersion(),
            os: osName(),
            testedAt,
            loaded: false,
            blocked: true,
            findings: [],
            error: /安装|timed out|install/i.test(message)
              ? `DSH ${version} 的沙箱运行时没能装好（dshq 测试环境问题，不计入插件缺陷）：${message}`
              : `DSH ${version} 自身无法启动：${message}`,
          })
          continue
        }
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
  let simulation: {
    applied: boolean
    ledger: EffectLedger
    error?: string
    capabilities: CapabilityInfo[]
  } = {
    applied: false,
    ledger: emptyLedger(),
    error: undefined,
    capabilities: [],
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
      simulation = {
        applied: true,
        ledger: result.ledger,
        error: undefined,
        capabilities: [],
      }
      realScenarios = result.explicitScenarios.length
        ? result.explicitScenarios
        : result.scenarios
      real = true
      effectiveOptions = {
        ...options,
        dshVersion: result.dshVersion,
        isolationBackend: result.isolationBackend,
      }
      // 降级必须显式可见：报告里只写 isolation: sandbox 会让人以为跑的是 Docker。
      if (result.isolationDowngrade) {
        findings.push({
          ruleId: 'runtime/sandbox-fallback',
          severity: 'warn',
          evidenceStrength: 'observed',
          message: `请求了沙箱隔离，实际使用 ${result.isolationBackend ?? 'best-effort'}：${result.isolationDowngrade}`,
          target: 'runtime',
          fix: '启动 Docker（或安装 WSL2）后重跑；不同后端的结果不能互相替代。',
        })
      }
      // 测试 profile 的模板给不了插件 inject 的服务时，明说缺哪个、为什么，
      // 而不是让插件默默停在 pending。
      if (result.templateFit && result.templateFit.missing.length) {
        const { template, missing, unavailable } = result.templateFit
        const explain = unavailable.length
          ? `${unavailable.join('、')} 不在任何官方 profile 模板里，需要用户在自己的 profile 中额外安装对应 bundle`
          : '换用别的模板也无法提供'
        findings.push({
          ruleId: 'runtime/template-missing-service',
          severity: 'info',
          evidenceStrength: 'observed',
          message: `测试 profile（${template} 模板）没有提供插件 inject 的服务：${missing.join('、')}。${explain}。`,
          target: 'runtime',
          fix: '在真实桌面 profile 中验证该插件；或用 --profile-template 指定一个覆盖这些服务的模板。',
        })
      }
      // 依赖指向本地 workspace 构建：这不是用户从 npm 安装时会走的路径，
      // 报告里说明清楚，别把这次结果当成发布后的验证。
      if (result.workspaceDeps?.length) {
        findings.push({
          ruleId: 'runtime/workspace-deps',
          severity: 'info',
          evidenceStrength: 'observed',
          message: `依赖从本地 workspace 构建安装：${result.workspaceDeps.join('、')}。这些版本可能还没发布，用户实际安装到的版本可能不同。`,
          target: 'runtime',
          fix: '依赖发布到 registry 后重跑一次，才算验证了用户实际安装的组合。',
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      findings.push({
        ruleId: 'runtime/dsh',
        // 环境装不上（peer 冲突、DSH 自身起不来）不是插件的质量缺陷：
        // 记成 warn 并单独说明，避免把「测不了」算成「插件坏」。
        severity:
          options.runtime === 'dsh' && !dshEnvironmentFailure(message) ? 'error' : 'warn',
        evidenceStrength: 'observed',
        message: dshEnvironmentFailure(message)
          ? `真实 DSH 环境无法加载该插件（不计为插件缺陷）：${message}`
          : `真实 DSH 运行失败：${message}`,
        target: 'runtime',
        fix: dshEnvironmentFailure(message)
          ? '测试环境与插件的 peerDependencies 不匹配；换一个 DSH 版本，或让插件放宽 peer 范围。'
          : '确认 Node >= 24.9、插件有已构建的 JS 入口，并检查 DSH profile 的安装权限。',
      })
    }
  }

  if (!real) {
    if (options.skipRuntime || options.runtime === 'dsh') {
      // `--real` 是明确要求真机数据：真实运行失败时不偷偷用 mock 数据充数，
      // 只留下空 ledger 和上面的 runtime/dsh error finding。
      simulation = {
        applied: false,
        ledger: emptyLedger(),
        error: undefined,
        capabilities: [],
      }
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

  // mock 运行时观测到的真实行为：启动外部进程 / 联网。
  // 这是「观测」不是「判定恶意」：能看到插件碰了什么，不保证覆盖全部路径。
  for (const capability of simulation.capabilities) {
    if (capability.kind === 'process') {
      findings.push({
        ruleId: 'security/observed-spawn',
        severity: options.allowNetwork ? 'info' : 'warn',
        evidenceStrength: 'observed',
        message: `运行时观测到启动外部进程：${capability.target}`,
        target: capability.target,
        evidence: `apply() 期间 ${capability.count} 次`,
        fix: '确认这是插件必需能力；不可信插件请在 sandbox 中运行。',
      })
    } else if (capability.kind === 'net') {
      findings.push({
        ruleId: 'security/observed-network',
        severity: options.allowNetwork ? 'info' : 'warn',
        evidenceStrength: 'observed',
        message: `运行时观测到网络访问：${capability.target}`,
        target: capability.target,
        evidence: `apply() 期间 ${capability.count} 次`,
      })
    }
  }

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

  // 声明式豁免：命中的发现移出计分，单独列在报告的 accepted 里。
  // 声明文件本身写错（缺 reason、日期非法）是真错误，直接进 findings。
  const declared = await loadAccept(options.pluginDir)
  const cliAccept = parseCliAccept(options.accept)
  const acceptResult = applyAccept(findings, [...declared.entries, ...cliAccept], {
    pluginDir: options.pluginDir,
  })
  const acceptedFindings = acceptResult.accepted
  const scoredFindings = [...acceptResult.findings, ...declared.problems]
  const acceptProblems = declared.problems
  if (acceptResult.stale.length) {
    acceptProblems.push({
      ruleId: 'accept/stale',
      severity: 'info',
      evidenceStrength: 'observed',
      message: `有 ${acceptResult.stale.length} 条豁免没有命中任何发现，可以删掉：${acceptResult.stale
        .map((entry) => `${entry.rule}${entry.target ? ` (${entry.target})` : ''}`)
        .join('、')}`,
      target: declared.source ?? 'dshq.config.json',
    })
  }
  const expired = [...declared.entries, ...cliAccept].filter(
    (entry) => entry.expires && Date.parse(entry.expires) < Date.now(),
  )
  if (expired.length) {
    acceptProblems.push({
      ruleId: 'accept/expired',
      severity: 'warn',
      evidenceStrength: 'observed',
      message: `有 ${expired.length} 条豁免已过期，对应告警已恢复：${expired
        .map((entry) => `${entry.rule}${entry.target ? ` (${entry.target})` : ''}`)
        .join('、')}`,
      target: declared.source ?? 'dshq.config.json',
      fix: '续期（改 expires）或修掉问题后删除该条豁免。',
    })
  }

  const report = buildReport({
    analysis,
    ledger: simulation.ledger,
    findings: [...scoredFindings, ...acceptProblems],
    accepted: acceptedFindings,
    acceptSource: declared.source,
    scenarios,
    matrix,
    options: effectiveOptions,
  })

  return {
    analysis,
    ledger: simulation.ledger,
    findings: [...scoredFindings, ...acceptProblems],
    accepted: acceptedFindings,
    report,
  }
}
