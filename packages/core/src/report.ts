import { QMARK_DATA_URI } from './brand.js'
import { graphStats } from './graph.js'
import { scoreFindings } from './score.js'
import type {
  DoctorOptions,
  EffectLedger,
  Finding,
  MatrixEntry,
  PluginAnalysis,
  Report,
  ScenarioResult,
} from './types.js'
import { hash, nodeVersion, nowIso, osName } from './utils.js'

export interface BuildReportInput {
  analysis: PluginAnalysis
  ledger: EffectLedger
  findings: Finding[]
  scenarios: ScenarioResult[]
  matrix?: MatrixEntry[]
  /** 被声明掉的发现，不计分但保留。 */
  accepted?: Finding[]
  acceptSource?: string
  options: DoctorOptions
}

export function buildReport(input: BuildReportInput): Report {
  const { analysis, ledger, findings, scenarios, matrix, options } = input
  // 报告里的 isolation 只说明「有没有隔离」；具体是哪一层看 isolationBackend。
  // 选项里的 auto/docker/wsl 是「请求哪个后端」，不能直接写进报告。
  const isolation = options.isolationBackend
    ? options.isolationBackend === 'best-effort'
      ? 'best-effort'
      : 'sandbox'
    : options.isolation === 'sandbox'
      ? 'sandbox'
      : 'best-effort'
  const scored = scoreFindings(findings, matrix, { allowUntested: options.allowUntested })
  const observedScored = scoreFindings(
    findings.filter((finding) => finding.evidenceStrength !== 'inferred'),
    matrix,
    { allowUntested: options.allowUntested },
  )
  const stats = graphStats(analysis.graph)

  return {
    schemaVersion: 1,
    id: `rep_${hash(`${analysis.manifest.name}:${analysis.manifest.version}:${Date.now()}`)}`,
    plugin: {
      name: analysis.manifest.name,
      version: analysis.manifest.version,
      path: analysis.manifest.path,
      description: analysis.manifest.description,
    },
    environment: {
      dshVersion: options.dshVersion ?? 'unknown',
      node: nodeVersion(),
      os: osName(),
      cwd: process.cwd(),
    },
    isolation,
    ...(options.isolationBackend ? { isolationBackend: options.isolationBackend } : {}),
    runtime: options.runtime === 'dsh' || options.runtime === 'auto' ? 'dsh' : 'mock',
    score: scored.score,
    badge: scored.badge,
    observedScore: observedScored.score,
    observedBadge: observedScored.badge,
    coverage: scored.coverage,
    dimensions: scored.dimensions,
    graph: analysis.graph,
    effects: ledger.records,
    scenarios,
    matrix,
    findings,
    ...(input.accepted?.length ? { accepted: input.accepted } : {}),
    ...(input.acceptSource ? { acceptSource: input.acceptSource } : {}),
    stats: {
      files: analysis.files.length,
      nodes: stats.nodes,
      edges: stats.edges,
      effects: ledger.records.filter((record) => record.evidenceStrength === 'observed').length,
      inferredEffects: ledger.records.filter((record) => record.evidenceStrength !== 'observed')
        .length,
      leaked: ledger.records.filter(
        (record) => record.leaked && record.evidenceStrength === 'observed',
      ).length,
      inferredLeaks: ledger.records.filter(
        (record) => record.leaked && record.evidenceStrength !== 'observed',
      ).length,
      loadTimeMs: ledger.loadTimeMs,
      unloadTimeMs: ledger.unloadTimeMs,
    },
    generatedAt: nowIso(),
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const BADGE_COLORS: Record<Report['badge'], string> = {
  clean: '#12B76A',
  warning: '#F79009',
  broken: '#E65A7E',
}

export function renderBadge(report: Report): string {
  const color = BADGE_COLORS[report.badge]
  const label = `dshq ${report.score}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="188" height="28" role="img" aria-label="dshq: ${escapeHtml(label)}">
  <rect width="188" height="28" rx="6" fill="#17181c"/>
  <rect x="0" y="0" width="56" height="28" rx="6" fill="#635BFF"/>
  <rect x="48" y="0" width="8" height="28" fill="#635BFF"/>
  <text x="28" y="18.5" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="12" font-weight="600" fill="#fff">dshq</text>
  <circle cx="72" cy="14" r="4" fill="${color}"/>
  <text x="84" y="18.5" font-family="Inter,Segoe UI,sans-serif" font-size="12" font-weight="600" fill="#fff">${escapeHtml(label)}</text>
  <text x="176" y="18.5" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10" fill="#98A2B3">${escapeHtml(report.badge)}</text>
</svg>`
}

export function renderHtml(report: Report): string {
  const score = report.score
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - score / 100)
  const color = BADGE_COLORS[report.badge]
  const errors = report.findings.filter((f) => f.severity === 'error')
  const warnings = report.findings.filter((f) => f.severity === 'warn')
  const infos = report.findings.filter((f) => f.severity === 'info')
  const dims = report.dimensions ?? {
    correctness: 0,
    compatibility: 0,
    performance: 0,
    security: 0,
  }
  const dimRows = (
    [
      ['correctness', '正确性', 0.5],
      ['compatibility', '兼容性', 0.2],
      ['performance', '性能', 0.15],
      ['security', '安全', 0.15],
    ] as const
  )
    .map(
      ([key, label, weight]) => `
      <div class="dim">
        <div class="dim-head"><span>${label}</span><span>${Math.round(dims[key])}<small> · ${Math.round(weight * 100)}%</small></span></div>
        <div class="bar"><i style="width:${Math.max(2, Math.round(dims[key]))}%;background:${color}"></i></div>
      </div>`,
    )
    .join('')

  const findingRows = report.findings
    .slice()
    .sort((a, b) => ['error', 'warn', 'info'].indexOf(a.severity) - ['error', 'warn', 'info'].indexOf(b.severity))
    .map(
      (f) => `<tr>
        <td><span class="pill ${f.severity}">${f.severity}</span></td>
        <td class="mono">${escapeHtml(f.ruleId)}</td>
        <td>${escapeHtml(f.message)}${f.file ? `<div class="muted mono">${escapeHtml(f.file)}:${f.line ?? 0}</div>` : ''}</td>
        <td class="muted">${escapeHtml(f.evidenceStrength)}</td>
      </tr>`,
    )
    .join('')

  const effectRows = report.effects
    .slice(0, 80)
    .map(
      (e) => `<tr class="${e.leaked ? 'leaked' : ''}">
        <td><span class="pill ${e.leaked ? 'error' : 'ok'}">${e.leaked ? 'leaked' : 'clean'}</span></td>
        <td class="mono">${escapeHtml(e.kind)}</td>
        <td class="mono">${escapeHtml(e.target)}</td>
        <td class="muted">${e.revertedAt ? 'reverted' : 'live'}</td>
      </tr>`,
    )
    .join('')

  const scenarioRows = report.scenarios
    .map(
      (s) => `<tr>
        <td><span class="pill ${s.passed ? 'ok' : 'error'}">${s.passed ? 'pass' : 'fail'}</span></td>
        <td>${escapeHtml(s.name)}</td>
        <td class="muted mono">${s.durationMs}ms</td>
        <td class="muted">${s.assertions.filter((a) => a.passed).length}/${s.assertions.length}</td>
      </tr>`,
    )
    .join('')

  const matrixRows = (report.matrix ?? [])
    .map((m) => {
      const state = m.loaded
        ? ['ok', 'loaded']
        : m.incompatible
          ? ['warn', 'skipped']
          : m.blocked
            ? ['warn', 'blocked']
            : ['error', 'failed']
      return `<tr>
        <td class="mono">${escapeHtml(m.dshVersion)}</td>
        <td><span class="pill ${state[0]}">${state[1]}</span></td>
        <td class="muted mono">${escapeHtml(m.node)} / ${escapeHtml(m.os)}</td>
      </tr>`
    })
    .join('')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<link rel="icon" href="${QMARK_DATA_URI}"/>
<title>dshq · ${escapeHtml(report.plugin.name)}</title>
<style>
  :root{--surface:#fff;--surface-muted:#f5f6fa;--surface-subtle:#fafafc;--border:#ecedf2;--border-strong:#e9eaf0;--text:#17181c;--text-2:#667085;--text-3:#98a2b3;--brand:#635BFF;--brand-2:#8B7BFF;--radius:12px}
  *{box-sizing:border-box}
  body{margin:0;background:var(--surface-muted);color:var(--text);font-family:Inter,"Segoe UI",system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
  body:before{content:"";position:fixed;inset:0;pointer-events:none;background-image:repeating-linear-gradient(45deg,rgba(20,27,52,.04) 0,rgba(20,27,52,.04) 1px,transparent 1px,transparent 6px)}
  .page{position:relative;max-width:1120px;margin:0 auto;padding:28px 24px 64px}
  .brand{display:flex;align-items:center;gap:10px;margin-bottom:24px}
  .logo{width:30px;height:30px;border-radius:9px;object-fit:contain;display:block}
  .brand h1{font-size:16px;margin:0;letter-spacing:-.02em}.brand span{font-size:12px;color:var(--text-3)}
  .hero{display:grid;grid-template-columns:1.1fr .9fr;gap:18px;margin-bottom:18px}
  .card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 1px 3px rgba(16,24,40,.05)}
  .hero-main{padding:26px;display:flex;align-items:center;gap:26px}
  .ring{position:relative;width:132px;height:132px;flex:none}
  .ring svg{transform:rotate(-90deg)}
  .ring .value{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
  .ring .value b{font-size:34px;line-height:1;letter-spacing:-.04em}.ring .value span{font-size:11px;color:var(--text-3);margin-top:5px;text-transform:uppercase;letter-spacing:.08em}
  .hero h2{font-size:22px;margin:0 0 6px;letter-spacing:-.03em}.hero p{margin:0;color:var(--text-2);font-size:13px;line-height:1.6}
  .badge{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:5px 10px;border-radius:999px;background:${color}14;color:${color};font-size:12px;font-weight:600}
  .dot{width:6px;height:6px;border-radius:50%;background:${color}}
  .stats{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
  .stat{padding:16px;border-radius:10px;background:var(--surface-subtle);border:1px solid var(--border)}
  .stat b{display:block;font-size:22px;letter-spacing:-.03em}.stat span{font-size:11px;color:var(--text-3)}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-bottom:18px}
  .section{padding:20px}.section h3{margin:0 0 14px;font-size:13px;letter-spacing:-.01em}
  .dim{margin-bottom:12px}.dim-head{display:flex;justify-content:space-between;font-size:12px;color:var(--text-2);margin-bottom:6px}.dim-head small{color:var(--text-3)}
  .bar{height:6px;border-radius:999px;background:#eef0f6;overflow:hidden}.bar i{display:block;height:100%;border-radius:999px}
  table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;color:var(--text-3);font-weight:500;padding:8px 10px;border-bottom:1px solid var(--border)}td{padding:9px 10px;border-bottom:1px solid var(--border-subtle,#f0f1f6);vertical-align:top}
  tr:last-child td{border-bottom:0}.muted{color:var(--text-3)}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
  .pill{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
  .pill.error{background:#FEE4E9;color:#C01048}.pill.warn{background:#FEF0C7;color:#B54708}.pill.info{background:#EEF2FF;color:#3538CD}.pill.ok{background:#D1FADF;color:#027A48}
  .leaked{background:#FFF5F7}
  .empty{padding:24px;text-align:center;color:var(--text-3);font-size:12px}
  .footer{margin-top:28px;text-align:center;color:var(--text-3);font-size:11px}
  @media(max-width:820px){.hero,.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="page">
  <div class="brand"><img class="logo" src="${QMARK_DATA_URI}" alt=""/><h1>dshq</h1><span>DSH plugin quality report</span></div>
  <div class="hero">
    <div class="card hero-main">
      <div class="ring">
        <svg width="132" height="132" viewBox="0 0 132 132">
          <circle cx="66" cy="66" r="${radius}" fill="none" stroke="#eef0f6" stroke-width="10"/>
          <circle cx="66" cy="66" r="${radius}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
        </svg>
        <div class="value"><b>${score}</b><span>score</span></div>
      </div>
      <div>
        <h2>${escapeHtml(report.plugin.name)}</h2>
        <p>v${escapeHtml(report.plugin.version)} · DSH ${escapeHtml(report.environment.dshVersion)} · ${escapeHtml(report.environment.os)}<br/>${escapeHtml(report.generatedAt)}</p>
        <div class="badge"><span class="dot"></span>${escapeHtml(report.badge)} · ${report.isolation}</div>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><b>${report.stats?.nodes ?? report.graph.nodes.length}</b><span>graph nodes</span></div>
      <div class="stat"><b>${report.stats?.effects ?? report.effects.length}</b><span>effects tracked</span></div>
      <div class="stat"><b style="color:${errors.length ? '#C01048' : 'inherit'}">${errors.length}</b><span>errors</span></div>
      <div class="stat"><b>${warnings.length}</b><span>warnings</span></div>
    </div>
  </div>

  <div class="grid">
    <div class="card section"><h3>维度得分</h3>${dimRows}</div>
    <div class="card section"><h3>场景与矩阵</h3>
      <table><thead><tr><th>场景</th><th>耗时</th><th>断言</th></tr></thead><tbody>${scenarioRows || '<tr><td colspan="3" class="empty">没有场景</td></tr>'}</tbody></table>
      <table style="margin-top:12px"><thead><tr><th>DSH</th><th>状态</th><th>环境</th></tr></thead><tbody>${matrixRows || '<tr><td colspan="3" class="empty">未跑版本矩阵</td></tr>'}</tbody></table>
    </div>
  </div>

  <div class="card section" style="margin-bottom:18px"><h3>Findings · ${report.findings.length}</h3>
    <table><thead><tr><th>级别</th><th>规则</th><th>说明</th><th>证据</th></tr></thead><tbody>${findingRows || '<tr><td colspan="4" class="empty">没有发现问题</td></tr>'}</tbody></table>
  </div>

  <div class="card section"><h3>Effect ledger · ${report.effects.length}</h3>
    <table><thead><tr><th>状态</th><th>类型</th><th>目标</th><th>生命周期</th></tr></thead><tbody>${effectRows || '<tr><td colspan="4" class="empty">没有 effect 记录</td></tr>'}</tbody></table>
  </div>

  <div class="footer">dshq · schema v1 · ${escapeHtml(report.id)} · ${infos.length} info</div>
</div>
</body>
</html>`
}
