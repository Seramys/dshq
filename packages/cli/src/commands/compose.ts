import { createInterface } from 'node:readline/promises'
import { createPrivateKey, sign as signPayload } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import pc from 'picocolors'
import path from 'node:path'
import {
  appendComposeAudit,
  classifySourceTrust,
  cleanupSources,
  compose,
  evaluatePolicy,
  loadPolicy,
  loadTrustStore,
  renderPolicyEvaluation,
  IsolationRefusedError,
  isIsolationRefused,
  attachHash,
  compareFingerprints,
  estimateDuration,
  environmentFingerprint,
  isPolicyRefused,
  loadPolicyChain,
  loadReportFile,
  readReproduce,
  renderComposeBadge,
  resolvePluginSources,
  scanProfile,
  type CompositionReport,
} from '@dshq/core'
import { resolveIsolation } from '../lib/isolation.js'
import { printCompose, printError } from '../lib/output.js'
import { saveJson, saveText } from '../lib/report.js'

export interface ComposeCliOptions {
  dryRun?: boolean
  mode?: 'static' | 'mock' | 'real'
  json?: boolean
  out?: string
  minimize?: boolean
  grow?: boolean
  timeout?: string
  dshBin?: string
  dshCommand?: string
  dshCache?: string
  keepTemp?: boolean
  sandbox?: boolean
  isolation?: string
  dshVersion?: string
  /** 多版本矩阵（用户显式选择）；tag/range 会先解析成精确版本。 */
  dsh?: string
  maxVersions?: string
  allowNetwork?: boolean
  allowDegraded?: boolean
  yesIUnderstand?: boolean
  outDir?: string
  badge?: boolean
  check?: boolean
  policy?: string
  policyPreset?: string
  trustFile?: string
  reproduce?: string
  chunk?: string
  profileScan?: boolean
  dryRunTime?: boolean
  audit?: boolean
  sign?: string
  publish?: string
  registryToken?: string
  cache?: boolean
  cacheDir?: string
  concurrency?: string
  since?: string
  fromProfile?: string
  home?: string
  includeCore?: boolean
}

async function confirmDegraded(): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  try {
    const answer = await rl.question(
      '远程插件将在本机以你的用户权限执行。输入 run-untrusted 继续：',
    )
    return answer.trim() === 'run-untrusted'
  } finally {
    rl.close()
  }
}

/** CI 摘要：Markdown 表格，可直接贴 PR 评论。 */
function renderComposeCheckSummary(report: CompositionReport): string {
  const lines: string[] = []
  const verdict = report.verdict
  const policyFailed = report.policy?.passed === false
  lines.push(
    `## dshq compose: ${
      verdict === 'pass' && !policyFailed ? '✅ pass' : policyFailed ? '❌ policy failed' : `❌ ${verdict}`
    }`,
  )
  lines.push('')
  if (report.versions?.length) {
    lines.push('| DSH 版本 | 结论 | Node | 耗时 |')
    lines.push('|---|---|---|---|')
    for (const version of report.versions) {
      const cell = version.incompatible ? '声明不兼容' : version.verdict
      lines.push(
        `| ${version.dshVersion} | ${cell} | ${version.node ?? '—'} | ${
          version.durationMs ? `${(version.durationMs / 1000).toFixed(1)}s` : '—'
        } |`,
      )
    }
    lines.push('')
  }
  if (report.conflicts?.length) {
    lines.push(`**冲突 ${report.conflicts.length}**`)
    for (const conflict of report.conflicts.slice(0, 10)) {
      lines.push(`- \`${conflict.kind}:${conflict.target}\` ← ${conflict.plugins.join(', ')}`)
    }
    lines.push('')
  }
  if (report.failures?.length) {
    lines.push(`**失败 ${report.failures.length}**`)
    for (const failure of report.failures.slice(0, 10)) {
      lines.push(`- ${failure.plugin}: ${failure.message.split(String.fromCharCode(10))[0]}`)
    }
    lines.push('')
  }
  if (report.minimalFailing?.length) {
    lines.push(`最小失败集：\`${report.minimalFailing.join(', ')}\``)
    lines.push('')
  }
  if (report.trust) {
    lines.push(
      `信任 ${report.trust}${report.trustGrade ? ` (${report.trustGrade})` : ''}${report.assurance ? ` · 隔离 ${report.assurance.isolation}` : ''}`,
    )
  }
  if (report.policy && !report.policy.passed) {
    lines.push('')
    lines.push('**策略违规**')
    for (const violation of report.policy.violations) {
      lines.push(`- ${violation.rule}: ${violation.message}`)
    }
  }
  return lines.join(String.fromCharCode(10))
}

/**
 * `dshq compose <dirs...>`：把一组插件放在一起测。
 *
 * 三层阶梯：
 *  - `--dry-run` / `--mode static`：只比声明面，毫秒级，适合 CI。
 *  - `--mode mock`（默认）：共享模拟上下文里执行 apply()，秒级，覆盖注册面。
 *  - `--mode real`：真实 DSH 进程加载整组，证据等级 observed，分钟级。
 */
export async function composeCommand(
  inputDirs: string[],
  options: ComposeCliOptions,
): Promise<void> {
  try {
    const timeout = options.timeout ? Number(options.timeout) : undefined
    let dirs = [...inputDirs]

    // --reproduce：读回报告里的可复现清单，按原输入重跑。
    let reproduced: Awaited<ReturnType<typeof loadReportFile>> | undefined
    if (options.reproduce) {
      reproduced = await loadReportFile(options.reproduce)
      const plan = readReproduce(reproduced)
      if (!plan) throw new Error(`报告里没有可复现清单：${options.reproduce}`)
      const comparison = compareFingerprints(
        plan.environment,
        environmentFingerprint({
          dshVersions: plan.dshVersions,
          ...(plan.isolation ? { isolation: plan.isolation } : {}),
        }),
      )
      if (!options.json) {
        console.log(pc.dim(`reproduce: ${plan.sources.map((item) => item.spec).join(', ')}`))
        if (!comparison.comparable) {
          console.log(pc.yellow('环境不同，结论不可直接比较：'))
          for (const difference of comparison.differences) {
            console.log(pc.yellow(`  · ${difference}`))
          }
        }
      }
      // 用报告里的原始输入覆盖本次参数。
      dirs = plan.sources.map((item) => item.spec)
      options.mode = plan.mode as typeof options.mode
      options.dsh = plan.dshVersions.join(',')
      if (plan.isolation) options.isolation = plan.isolation
      if (plan.allowNetwork !== undefined) options.allowNetwork = plan.allowNetwork
    }

    const specs = [...dirs]

    if (options.profileScan && !options.fromProfile) {
      options.fromProfile = 'web'
    }
    if (options.fromProfile) {
      const scan = await scanProfile({
        home: options.home,
        profile: options.fromProfile,
        includeCore: options.includeCore,
      })
      specs.push(...scan.plugins.map((plugin) => plugin.dir))
      if (!specs.length) {
        throw new Error(
          `no plugins found in profile "${options.fromProfile}" (home: ${scan.profileDir})`,
        )
      }
      if (!options.json) {
        console.error(
          pc.dim(
            `dshq compose: profile ${scan.profile} · ${scan.plugins.length} third-party plugins`,
          ),
        )
      }
    }
    if (!specs.length) {
      throw new Error(
        'missing plugin sources: pass directories, npm:pkg@ver, gh:owner/repo#ref, .tgz, or --from-profile <name>',
      )
    }

    // 远程源下载到独立的临时沙箱目录，不碰用户的 DSH profile / home。
    const resolved = await resolvePluginSources(specs)
    try {
      const remote = resolved.filter((source) => source.kind !== 'dir')
      // 远程插件的默认模式是 static：不执行陌生代码。mock/real 必须显式指定。
      const mode = options.dryRun
        ? 'static'
        : (options.mode ?? (remote.length ? 'static' : 'mock'))
      const trust = remote.length ? ('remote' as const) : ('local' as const)
      // 信任分级：本地 T0；远程按 spec+内容摘要匹配信任库，匹配为 T1，否则 T2。
      const trustStore = await loadTrustStore(options.trustFile)
      const sourceTrust = await Promise.all(
        resolved.map((source) =>
          classifySourceTrust({
            spec: source.spec,
            kind: source.kind,
            dir: source.dir,
            archive: source.archive,
            store: trustStore,
          }),
        ),
      )
      const rank = { T0: 0, T1: 1, T2: 2 } as const
      const trustGrade = sourceTrust.reduce<'T0' | 'T1' | 'T2'>(
        (worst, item) => (rank[item.level] > rank[worst] ? item.level : worst),
        'T0',
      )
      if (!options.json) {
        for (const source of remote) {
          console.error(pc.dim(`source ${source.spec} → ${source.dir}（${source.note ?? ''}）`))
        }
      }
      if (remote.length && mode !== 'static') {
        if (options.allowDegraded) {
          const interactive = Boolean(process.stdin.isTTY) && !options.json
          if (!interactive && !options.yesIUnderstand) {
            throw new IsolationRefusedError(
              '非交互环境拒绝 --allow-degraded。如确需在 CI 中放行，请加 --yes-i-understand。',
            )
          }
          if (interactive && !(await confirmDegraded())) {
            throw new IsolationRefusedError('已取消：未输入 run-untrusted。')
          }
          console.error(
            pc.red('warning: 已允许远程插件在宿主执行（--allow-degraded）；这不再是隔离环境。'),
          )
        } else if (!options.json) {
          console.error(
            pc.yellow('远程插件默认必须沙箱；没有可用后端会拒绝执行（exit 3）。'),
          )
        }
      }

      if (!options.json) {
        for (const item of sourceTrust) {
          if (item.level !== 'T0') {
            console.error(pc.dim(`trust ${item.level} · ${item.spec} · ${item.reason}`))
          }
        }
      }

      if (!options.json) {
        const estimate = estimateDuration({
          plugins: resolved.length,
          versions: options.dsh ? options.dsh.split(',').filter(Boolean).length : 1,
          mode,
        })
        if (estimate.seconds > 120) {
          console.error(
            pc.yellow(
              `预计 ${estimate.label}（${resolved.length} 个插件 × ${options.dsh || '本机版本'}）。可用 --chunk 分批或 --no-cache 之外的方式缩短。`,
            ),
          )
        }
      }

      const result = await compose(
        resolved.map((source) => source.dir),
        {
          mode,
          trust,
          sourceSnapshots: sourceTrust.map((item) => ({
            spec: item.spec,
            kind: item.kind,
            digest: item.digest,
            trust: item.level,
          })),
          commandLine: `dshq compose ${resolved.map((source) => source.spec).join(' ')} --mode ${mode}`,
          allowDegraded: options.allowDegraded === true,
          ...(options.dsh
            ? {
                dshVersions: options.dsh
                  .split(',')
                  .map((value) => value.trim())
                  .filter(Boolean),
              }
            : {}),
          minimize: options.minimize,
          grow: options.grow,
          cache: options.cache,
          cacheDir: options.cacheDir,
          chunk: options.chunk ? Number(options.chunk) : undefined,
          ...(options.policy || options.policyPreset
            ? {
                preflightPolicy: (
                  await loadPolicyChain({
                    ...(options.policyPreset ? { preset: options.policyPreset } : {}),
                    ...(options.policy ? { projectFile: options.policy } : {}),
                  })
                ).policy,
              }
            : {}),
          concurrency: options.concurrency ? Number(options.concurrency) : undefined,
          timeoutMs: Number.isFinite(timeout) ? timeout : undefined,
          dsh: {
            dshBin: options.dshBin,
            dshCommand: options.dshCommand,
            dshCacheDir: options.dshCache,
            keepTemp: options.keepTemp,
            allowNetwork: options.allowNetwork,
            isolation: resolveIsolation(options),
            dshVersion: options.dshVersion,
          },
          onStep: (info) => {
            if (!options.json) {
              console.error(pc.dim(`dshq compose: ${info.phase} · ${info.detail}`))
            }
          },
          onVersion: (info) => {
            if (!options.json) {
              console.error(
                pc.dim(
                  `dshq compose: 版本 ${info.index + 1}/${info.total} · ${info.requested} → ${info.dshVersion}`,
                ),
              )
            }
          },
        },
      )

      result.report.trustGrade = trustGrade

      // 企业策略（可选）：compose 自身 verdict 不变，策略违规影响退出码与审计。
      const chain = await loadPolicyChain({
        ...(options.policyPreset ? { preset: options.policyPreset } : {}),
        ...(options.policy ? { projectFile: options.policy } : {}),
      })
      const policy = Object.keys(chain.policy).length ? chain.policy : undefined
      if (options.policy && !policy) {
        throw new Error(`策略文件为空或无法读取：${options.policy}`)
      }
      const evaluation = policy ? evaluatePolicy(result.report, policy) : undefined
      if (evaluation) {
        result.report.policy = {
          passed: evaluation.passed,
          passRate: evaluation.passRate,
          violations: evaluation.violations,
        }
      }

      // 报告在 compose 之后还会被补上 trustGrade / policy；哈希必须最后算，
      // 否则第三方校验永远失败。
      result.report = attachHash(result.report)

      if (options.json) {
        console.log(JSON.stringify(result.report, null, 2))
      } else {
        printCompose(result.report)
        if (evaluation && evaluation.violations.length) {
          console.error(pc.red('策略违规：'))
          console.error(renderPolicyEvaluation(evaluation))
        }
      }
      if (options.out) {
        const file = await saveJson(options.out, result.report)
        if (!options.json) console.log(`report → ${file}`)
        if (options.sign) {
          // Ed25519 签名：对报告 JSON 的字节签名，registry 可校验来源。
          const key = createPrivateKey(await readFile(path.resolve(options.sign), 'utf8'))
          // 签的是落盘后的文件字节，校验方直接读文件即可。
          const signature = signPayload(null, await readFile(file), key)
          const sigFile = await saveText(`${file}.sig`, signature.toString('base64'))
          if (!options.json) console.log(`signature → ${sigFile}`)
        }
      }
      if (options.outDir) {
        const dir = path.resolve(options.outDir)
        const written: string[] = []
        if (result.report.versions?.length) {
          for (const version of result.report.versions) {
            written.push(
              await saveJson(path.join(dir, `${version.dshVersion}.json`), version),
            )
          }
        }
        written.push(await saveJson(path.join(dir, 'compose.json'), result.report))
        if (!options.json) {
          for (const file of written) console.log(`report → ${file}`)
        }
      }
      if (options.publish) {
        const base = options.publish.replace(/\/+$/, '')
        const token = options.registryToken ?? process.env.DSHQ_REGISTRY_TOKEN
        const response = await fetch(`${base}/api/compose`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(result.report),
        })
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string }
          throw new Error(`发布组合报告失败：${body.error ?? `HTTP ${response.status}`}`)
        }
        const published = (await response.json()) as { id: string; url: string; badge: string }
        if (!options.json) {
          console.log(`compose → ${base}${published.url}`)
          console.log(`badge   → ${base}${published.badge}`)
        }
      }
      if (options.badge) {
        const hasFake = result.report.notes.some((note) => note.includes('fake'))
        const svg = renderComposeBadge(result.report, { hasFakeServices: hasFake })
        const base = options.out ? path.dirname(path.resolve(options.out)) : process.cwd()
        const file = await saveText(path.join(base, 'compose-badge.svg'), svg)
        if (!options.json) console.log(`badge → ${file}`)
      }
      if (options.audit !== false) {
        await appendComposeAudit({
          mode: result.report.mode,
          sources: sourceTrust.map((item) => ({
            spec: item.spec,
            digest: item.digest,
            trust: item.level,
          })),
          dshVersions: (result.report.versions ?? []).map((version) => ({
            requested: version.requested,
            dshVersion: version.dshVersion,
          })),
          verdict: result.report.verdict,
          trust: result.report.trust,
          isolation: result.report.assurance?.isolation,
          policyViolations: evaluation?.violations ?? [],
          durationMs: result.report.durationMs,
        })
      }

      if (options.check) {
        // CI 门禁：输出 Markdown 摘要（可贴 PR 评论），并按结论设置退出码。
        const failed =
          result.report.verdict !== 'pass' || result.report.policy?.passed === false
        if (!options.json) {
          console.log(renderComposeCheckSummary(result.report))
        }
        process.exitCode = failed ? 1 : 0
        return
      }
      if (result.report.policy?.passed === false) process.exitCode = 1
      const aggregate = result.report.aggregate
      if (aggregate && aggregate.tested > 0 && aggregate.passed === 0 && aggregate.failed === 0) {
        // 全部版本都是 incompatible / 没有有效结论：与「真的坏了」区分开。
        process.exitCode = 4
      } else if (result.report.verdict !== 'pass') {
        process.exitCode = 1
      }
    } finally {
      await cleanupSources(resolved)
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error))
    process.exitCode = isIsolationRefused(error) ? 3 : isPolicyRefused(error) ? 3 : 2
  }
}
