import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  CompositionReportSchema,
  QMARK_DATA_URI,
  ReportSchema,
  renderBadge,
  renderComposeBadge,
  type CompositionReport,
  type Report,
} from '@dshq/core'
import { AuthService, type OidcConfig, type Role, type User } from './auth.js'
import {
  DEFAULT_POLICY,
  evaluatePolicy,
  normalizePolicy,
  type Policy,
  type PolicyAction,
} from './policy.js'
import { createStore, type Store, type StoredReport } from './store.js'

const LOG_FILE =
  process.env.DSHQ_LOG_FILE ??
  path.join(path.dirname(process.env.DSHQ_REGISTRY_FILE ?? 'data/reports.json'), 'registry.log')
const LOG_MAX_BYTES = Number(process.env.DSHQ_LOG_MAX_BYTES ?? 5 * 1024 * 1024) || 5 * 1024 * 1024
const LOG_MAX_FILES = Math.max(1, Number(process.env.DSHQ_LOG_MAX_FILES ?? 3) || 3)

function rotateLog(): void {
  try {
    if (!existsSync(LOG_FILE) || statSync(LOG_FILE).size < LOG_MAX_BYTES) return
    const oldest = `${LOG_FILE}.${LOG_MAX_FILES}`
    if (existsSync(oldest)) unlinkSync(oldest)
    for (let index = LOG_MAX_FILES - 1; index >= 1; index -= 1) {
      const from = `${LOG_FILE}.${index}`
      if (existsSync(from)) renameSync(from, `${LOG_FILE}.${index + 1}`)
    }
    renameSync(LOG_FILE, `${LOG_FILE}.1`)
  } catch {
    // 轮转失败继续写
  }
}

function log(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  const line = `${new Date().toISOString()} [registry] ${level} ${message}\n`
  if (level === 'INFO') console.log(message)
  else console.error(message)
  try {
    mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    rotateLog()
    appendFileSync(LOG_FILE, line, 'utf8')
  } catch {
    // 日志写失败不影响服务
  }
}

interface AuditEntry {
  at: string
  action: string
  plugin?: string
  version?: string
  score?: number
  badge?: string
  environment?: string
  allowed: boolean
  reason?: string
  actor?: string
}

const PORT = Number(process.env.PORT ?? 4323)
const HOST = process.env.DSHQ_REGISTRY_HOST ?? '127.0.0.1'
const LEGACY_TOKEN = process.env.DSHQ_REGISTRY_TOKEN


const TOKENS: Partial<Record<Role, string>> = (() => {
  const out: Partial<Record<Role, string>> = {}
  if (LEGACY_TOKEN) out.admin = LEGACY_TOKEN
  const raw = process.env.DSHQ_REGISTRY_TOKENS
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      for (const role of ['read', 'publish', 'admin'] as const) {
        if (typeof parsed[role] === 'string' && parsed[role]) {
          out[role] = parsed[role] as string
        }
      }
    } catch {
      log('WARN', 'DSHQ_REGISTRY_TOKENS 不是合法 JSON；只使用 DSHQ_REGISTRY_TOKEN')
    }
  }
  return out
})()
const AUTH_ENABLED = Boolean(TOKENS.read || TOKENS.publish || TOKENS.admin)

function parseRoleMap(raw: string | undefined): Record<string, Role> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, Role> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === 'read' || value === 'publish' || value === 'admin') out[key] = value
    }
    return out
  } catch {
    log('WARN', 'DSHQ_OIDC_ROLE_MAP 不是合法 JSON，已忽略')
    return {}
  }
}

const ROLE_MAP = parseRoleMap(process.env.DSHQ_OIDC_ROLE_MAP)
const OIDC: OidcConfig | undefined = process.env.DSHQ_OIDC_ISSUER
  ? {
      issuer: process.env.DSHQ_OIDC_ISSUER,
      clientId: process.env.DSHQ_OIDC_CLIENT_ID ?? '',
      clientSecret: process.env.DSHQ_OIDC_CLIENT_SECRET,
      redirectUri:
        process.env.DSHQ_OIDC_REDIRECT_URI ??
        `http://${HOST}:${PORT}/api/auth/callback`,
      scope: process.env.DSHQ_OIDC_SCOPE ?? 'openid profile email',
      sessionTtl: Number(process.env.DSHQ_SESSION_TTL ?? 8 * 3600) || 8 * 3600,
      roleOf: (claims) => {
        const groups = Array.isArray(claims.groups) ? claims.groups.map(String) : []
        for (const group of groups) {
          if (ROLE_MAP[`group:${group}`]) return ROLE_MAP[`group:${group}`]!
        }
        const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : ''
        if (email && ROLE_MAP[`email:${email}`]) return ROLE_MAP[`email:${email}`]!
        const domain = email.includes('@') ? email.split('@')[1] : ''
        if (domain && ROLE_MAP[`domain:${domain}`]) return ROLE_MAP[`domain:${domain}`]!
        return ROLE_MAP.default ?? (AUTH_ENABLED ? null : 'admin')
      },
    }
  : undefined

const AUTH = new AuthService({
  oidc: OIDC,
  sessionSecret: process.env.DSHQ_SESSION_SECRET,
})

function userOf(req: http.IncomingMessage): User | null {
  const session = AUTH.userFromRequest(req)
  if (session) return session
  const role = tokenRole(req)
  return role ? { sub: `token:${role}`, role, via: 'token' } : null
}

function tokenRole(req: http.IncomingMessage): Role | null {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return null
  if (TOKENS.admin && token === TOKENS.admin) return 'admin'
  if (TOKENS.publish && token === TOKENS.publish) return 'publish'
  if (TOKENS.read && token === TOKENS.read) return 'read'
  return null
}

const ANY_AUTH = AUTH_ENABLED || Boolean(OIDC)
const REQUIRE_READ = process.env.DSHQ_REGISTRY_REQUIRE_READ === '1'
const AUDIT_MAX = Math.max(50, Number(process.env.DSHQ_REGISTRY_AUDIT_MAX ?? 1000) || 1000)
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])
if (!LOCAL_HOSTS.has(HOST) && !AUTH_ENABLED) {
  throw new Error(
    `拒绝在 ${HOST} 上无 token 启动注册表：远程监听必须设置 DSHQ_REGISTRY_TOKENS（或 DSHQ_REGISTRY_TOKEN）`,
  )
}

const STORE_FILE = path.resolve(process.env.DSHQ_REGISTRY_FILE ?? 'data/reports.json')
const STORE = createStore({
  file: STORE_FILE,
  connectionString: process.env.DSHQ_DATABASE_URL,
  kind:
    process.env.DSHQ_STORE === 'postgres' || process.env.DSHQ_STORE === 'file'
      ? process.env.DSHQ_STORE
      : undefined,
})
const loadStore = (): Promise<Store> => STORE.load()
const saveStore = (store: Store): Promise<void> => STORE.save(store)

interface StoredCompose {
  id: string
  report: CompositionReport
  receivedAt: string
}
type ComposeIndex = Record<string, StoredCompose>
const loadComposeIndex = (): Promise<ComposeIndex> => STORE.readJson('compose', {})
const saveComposeIndex = (index: ComposeIndex): Promise<void> => STORE.writeJson('compose', index)
const DATA_DIR = path.dirname(STORE_FILE)
const POLICY_FILE = path.join(DATA_DIR, 'policy.json')
const AUDIT_FILE = path.join(DATA_DIR, 'audit.json')
async function loadPolicy(): Promise<Policy> {
  try {
    return normalizePolicy(JSON.parse(await readFile(POLICY_FILE, 'utf8')))
  } catch {
    return normalizePolicy(DEFAULT_POLICY)
  }
}

async function savePolicy(policy: Policy): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true })
  const temp = `${POLICY_FILE}.tmp`
  await writeFile(temp, `${JSON.stringify(policy, null, 2)}\n`, 'utf8')
  await rename(temp, POLICY_FILE)
}

async function loadAudit(): Promise<AuditEntry[]> {
  try {
    return JSON.parse(await readFile(AUDIT_FILE, 'utf8')) as AuditEntry[]
  } catch {
    return []
  }
}

async function appendAudit(entry: AuditEntry): Promise<void> {
  const audit = await loadAudit()
  audit.push(entry)
  await mkdir(DATA_DIR, { recursive: true })
  const temp = `${AUDIT_FILE}.tmp`
  await writeFile(temp, `${JSON.stringify(audit.slice(-AUDIT_MAX), null, 2)}\n`, 'utf8')
  await rename(temp, AUDIT_FILE)
}

function headerOf(req: http.IncomingMessage, name: string): string | null {
  const value = req.headers[name]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function roleOf(req: http.IncomingMessage): Role | null {
  return userOf(req)?.role ?? null
}

function canWrite(req: http.IncomingMessage): boolean {
  if (!ANY_AUTH) return true
  const role = roleOf(req)
  return role === 'publish' || role === 'admin'
}

function canAdmin(req: http.IncomingMessage): boolean {
  if (!ANY_AUTH) return true
  return roleOf(req) === 'admin'
}

function canRead(req: http.IncomingMessage): boolean {
  if (!ANY_AUTH || !REQUIRE_READ) return true
  return roleOf(req) !== null
}

function latest(store: Store, plugin: string): StoredReport | undefined {
  const versions = store[plugin]
  if (!versions) return undefined
  return Object.values(versions).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0]
}

function listPlugins(store: Store, query = ''): Array<Record<string, unknown>> {
  const items = Object.entries(store).map(([name, versions]) => {
    const entry = latest(store, name)!
    return {
      name,
      version: entry.report.plugin.version,
      description: entry.report.plugin.description,
      score: entry.report.score,
      badge: entry.report.badge,
      findings: entry.report.findings.length,
      updatedAt: entry.receivedAt,
      badgeUrl: `/badge/${encodeURIComponent(name)}.svg`,
    }
  })
  const q = query.toLowerCase()
  return items
    .filter((item) => !q || String(item.name).toLowerCase().includes(q))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

async function readBody(req: http.IncomingMessage, limit = 5 * 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limit) throw new Error('payload too large')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}

const cors: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
}

/** OIDC 用 cookie 会话，跨源时不能再用 `*`，要回显来源并允许凭据。 */
function corsFor(req: http.IncomingMessage): Record<string, string> {
  const origin = req.headers.origin
  if (!origin) return cors
  return {
    ...cors,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  }
}

function json(
  req: http.IncomingMessage | undefined,
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): void {
  // 跨源请求必须回显 Origin：星号通配与 credentials 不兼容，浏览器会拒绝带 cookie 的响应。
  res.writeHead(status, {
    ...(req ? corsFor(req) : cors),
    ...extra,
    'Content-Type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(body))
}


function htmlIndex(items: Array<Record<string, unknown>>): string {
  const rows = items
    .map(
      (item) => `<tr>
        <td><a href="/api/reports/${encodeURIComponent(String(item.name))}">${item.name}</a></td>
        <td class="mono">${item.version}</td>
        <td><span class="pill ${item.badge}">${item.score} · ${item.badge}</span></td>
        <td class="muted">${item.findings} findings</td>
        <td><img src="${item.badgeUrl}" alt="badge"/></td>
      </tr>`,
    )
    .join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><link rel="icon" href="${QMARK_DATA_URI}"/><title>dshq registry</title>
  <style>
  body{margin:0;background:#f5f6fa;font-family:Inter,"Segoe UI","PingFang SC",sans-serif;color:#17181c}
  body:before{content:"";position:fixed;inset:0;pointer-events:none;background-image:repeating-linear-gradient(45deg,rgba(20,27,52,.04) 0,rgba(20,27,52,.04) 1px,transparent 1px,transparent 6px)}
  .page{position:relative;max-width:980px;margin:0 auto;padding:40px 24px}
  .brand{display:flex;align-items:center;gap:10px;margin-bottom:24px}.logo{width:30px;height:30px;border-radius:9px;object-fit:contain;display:block}
  h1{font-size:16px;margin:0}.sub{font-size:12px;color:#98a2b3}
  .card{background:#fff;border:1px solid #ecedf2;border-radius:14px;padding:8px 8px;box-shadow:0 1px 3px rgba(16,24,40,.05)}
  table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:#98a2b3;font-weight:500;padding:10px 14px;border-bottom:1px solid #ecedf2}
  td{padding:12px 14px;border-bottom:1px solid #f0f1f6}tr:last-child td{border-bottom:0}
  a{color:#17181c;text-decoration:none;font-weight:600}a:hover{color:#635BFF}
  .mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;color:#667085}
  .muted{color:#98a2b3;font-size:12px}
  .pill{display:inline-block;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:600}
  .pill.clean{background:#D1FADF;color:#027A48}.pill.warning{background:#FEF0C7;color:#B54708}.pill.broken{background:#FEE4E9;color:#C01048}
  </style></head><body><div class="page">
  <div class="brand"><img class="logo" src="${QMARK_DATA_URI}" alt=""/><h1>dshq registry</h1><span class="sub">plugin quality reports</span></div>
  <div class="card"><table><thead><tr><th>Plugin</th><th>Version</th><th>Score</th><th>Findings</th><th>Badge</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="5" class="muted">还没有发布任何报告</td></tr>'}</tbody></table></div>
  </div></body></html>`
}

function htmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderComposeSharePage(item: StoredCompose): string {
  const report = item.report
  const verdictColor =
    report.verdict === 'pass' ? '#12B76A' : report.verdict === 'degraded' ? '#F79009' : '#E65A7E'
  const versionRows = (report.versions ?? [])
    .map(
      (version) =>
        `<tr><td class="mono">${htmlEscape(version.dshVersion)}</td><td>${htmlEscape(
          version.incompatible ? 'incompatible' : version.verdict,
        )}</td><td class="mono">${htmlEscape(version.node ?? '—')}</td><td>${htmlEscape(
          version.durationMs ? `${(version.durationMs / 1000).toFixed(1)}s` : '—',
        )}</td></tr>`,
    )
    .join('')
  const pluginRows = (report.plugins ?? [])
    .map(
      (plugin) =>
        `<tr><td>${htmlEscape(plugin.name)}</td><td>${htmlEscape(
          plugin.blocked ? 'blocked' : plugin.applied ? 'ok' : 'failed',
        )}</td><td>${plugin.records}</td><td>${plugin.leaked}</td></tr>`,
    )
    .join('')
  const conflictRows = (report.conflicts ?? [])
    .map(
      (conflict) =>
        `<li><code>${htmlEscape(conflict.kind)}:${htmlEscape(conflict.target)}</code> ← ${htmlEscape(
          conflict.plugins.join(', '),
        )}</li>`,
    )
    .join('')
  const notes = (report.notes ?? []).map((note) => `<li>${htmlEscape(note)}</li>`).join('')
  const advice = report.advice
  const adviceBlock = advice
    ? `<div class="card"><h2>冲突图建议</h2>${
        advice.edges?.length
          ? `<ul>${advice.edges
              .map(
                (edge) =>
                  `<li><code>${htmlEscape(edge.a)}</code> ↔ <code>${htmlEscape(edge.b)}</code> <span class="muted">${htmlEscape(edge.kind)}:${htmlEscape(edge.target)}</span></li>`,
              )
              .join('')}</ul>`
          : '<p class="muted">没有冲突，整组可以共存。</p>'
      }<p><b>保留</b>：${htmlEscape((advice.keep ?? []).join(', ') || '—')}</p>${
        advice.drop?.length
          ? `<p><b>建议去掉</b>：<span style="color:#C01048">${htmlEscape(advice.drop.join(', '))}</span></p>`
          : ''
      }</div>`
    : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>dshq compose ${htmlEscape(report.verdict)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{font-family:Inter,"Segoe UI",sans-serif;background:#f5f6fa;color:#17181c;margin:0;padding:40px 20px}
.page{max-width:900px;margin:0 auto}
.card{background:#fff;border:1px solid #ecedf2;border-radius:14px;padding:20px 24px;margin-bottom:16px;box-shadow:0 1px 3px rgba(16,24,40,.05)}
h1{font-size:18px;margin:0 0 6px}h2{font-size:14px;margin:0 0 10px}
.muted{color:#98a2b3;font-size:12px}
.pill{display:inline-block;padding:4px 12px;border-radius:999px;color:#fff;font-weight:600;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:#98a2b3;font-weight:500;padding:8px 10px;border-bottom:1px solid #ecedf2}
td{padding:9px 10px;border-bottom:1px solid #f0f1f6}.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}
code{background:#f5f6fa;border:1px solid #ecedf2;border-radius:5px;padding:1px 5px;font-size:12px}
ul{margin:6px 0 0;padding-left:18px;font-size:13px;line-height:1.7}
</style></head><body><div class="page">
<div class="card">
  <h1>dshq 组合报告</h1>
  <p class="muted">模式 ${htmlEscape(report.mode)} · 信任 ${htmlEscape(
    report.trust ?? '—',
  )} · ${htmlEscape(new Date(item.receivedAt).toLocaleString())}</p>
  <p><span class="pill" style="background:${verdictColor}">${htmlEscape(report.verdict)}</span></p>
  <p class="muted">报告 ID ${htmlEscape(item.id)} · 徽章 <code>/badge/compose/${htmlEscape(
    item.id,
  )}.svg</code></p>
</div>
${versionRows ? `<div class="card"><h2>版本矩阵</h2><table><thead><tr><th>DSH 版本</th><th>结论</th><th>Node</th><th>耗时</th></tr></thead><tbody>${versionRows}</tbody></table></div>` : ''}
<div class="card"><h2>插件</h2><table><thead><tr><th>插件</th><th>状态</th><th>effects</th><th>leaked</th></tr></thead><tbody>${
    pluginRows || '<tr><td colspan="4" class="muted">没有插件</td></tr>'
  }</tbody></table></div>
${conflictRows ? `<div class="card"><h2>冲突</h2><ul>${conflictRows}</ul></div>` : ''}
${adviceBlock}
${notes ? `<div class="card"><h2>说明</h2><ul>${notes}</ul></div>` : ''}
</div></body></html>`
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsFor(req))
    res.end()
    return
  }

  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`)
  const store = await loadStore()

  if (url.pathname === '/api/auth/login') {
    if (!AUTH.oidcEnabled) {
      json(req, res, 404, { error: 'OIDC 未启用' })
      return
    }
    try {
      const { url: target, stateCookie } = await AUTH.beginLogin()
      res.writeHead(302, { ...corsFor(req), Location: target, 'Set-Cookie': stateCookie })
      res.end()
    } catch (error) {
      log('ERROR', `OIDC login failed: ${error instanceof Error ? error.message : String(error)}`)
      json(req, res, 502, { error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (url.pathname === '/api/auth/callback') {
    if (!AUTH.oidcEnabled) {
      json(req, res, 404, { error: 'OIDC 未启用' })
      return
    }
    const code = url.searchParams.get('code') ?? ''
    const state = url.searchParams.get('state') ?? ''
    const expectedState = AUTH.readStateCookie(req)
    if (!code || !state || state !== expectedState) {
      json(req, res, 400, { error: '登录回调缺少 code 或 state 不匹配' })
      return
    }
    try {
      const { user } = await AUTH.completeLogin(code, state)
      log('INFO', `login ${user.email ?? user.sub} role=${user.role}`)
      await appendAudit({
        at: new Date().toISOString(),
        action: 'auth.login',
        allowed: true,
        actor: user.email ?? user.sub,
      })
      res.writeHead(302, {
        ...corsFor(req),
        Location: url.searchParams.get('redirect') ?? '/',
        'Set-Cookie': AUTH.sessionCookie(user),
      })
      res.end()
    } catch (error) {
      log('WARN', `OIDC callback rejected: ${error instanceof Error ? error.message : String(error)}`)
      json(req, res, 401, { error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (url.pathname === '/api/auth/logout') {
    res.writeHead(204, { ...corsFor(req), 'Set-Cookie': AUTH.logoutCookie() })
    res.end()
    return
  }

  if (url.pathname === '/api/auth/me') {
    const user = userOf(req)
    json(req, res, 200, {
      oidc: AUTH.oidcEnabled,
      authEnabled: ANY_AUTH,
      user: user
        ? { sub: user.sub, name: user.name, email: user.email, role: user.role, via: user.via }
        : null,
    })
    return
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    json(req, res, 200, { ok: true, plugins: Object.keys(store).length })
    return
  }

  // ---- composition reports ----
  if (req.method === 'POST' && url.pathname === '/api/compose') {
    if (!canWrite(req)) {
      json(req, res, 401, { error: 'unauthorized: publish token required' })
      return
    }
    try {
      const body = await readBody(req)
      const report = CompositionReportSchema.parse(JSON.parse(body))
      const index = await loadComposeIndex()
      const id = randomUUID()
      index[id] = { id, report, receivedAt: new Date().toISOString() }
      await saveComposeIndex(index)
      await appendAudit({
        at: new Date().toISOString(),
        action: 'compose-publish',
        plugin: (report.plugins ?? []).map((plugin) => plugin.name).join(','),
        score: report.verdict === 'pass' ? 100 : 0,
        badge: report.verdict,
        allowed: true,
        actor: userOf(req)?.email ?? roleOf(req) ?? 'open',
      })
      json(req, res, 201, {
        ok: true,
        id,
        url: `/compose/${id}`,
        badge: `/badge/compose/${id}.svg`,
      })
    } catch (error) {
      json(req, res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/compose') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const raw = url.searchParams.get('plugins') ?? url.searchParams.get('plugin') ?? ''
    const wanted = raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    const index = await loadComposeIndex()
    const items = Object.values(index)
      .filter((item) => {
        if (!wanted.length) return true
        const names = new Set((item.report.plugins ?? []).map((plugin) => plugin.name))
        return wanted.every((name) => names.has(name))
      })
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 50)
      .map((item) => ({
        id: item.id,
        receivedAt: item.receivedAt,
        verdict: item.report.verdict,
        mode: item.report.mode,
        trust: item.report.trust,
        plugins: (item.report.plugins ?? []).map((plugin) => plugin.name),
        dshVersions: (item.report.versions ?? []).map((version) => version.dshVersion),
      }))
    json(req, res, 200, items)
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/compose/verify') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const wanted = (url.searchParams.get('plugins') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    const dsh = url.searchParams.get('dsh')?.trim()
    if (!wanted.length) {
      json(req, res, 400, { error: 'plugins query parameter is required' })
      return
    }
    const index = await loadComposeIndex()
    const candidates = Object.values(index).filter((item) => {
      const names = new Set((item.report.plugins ?? []).map((plugin) => plugin.name))
      if (!wanted.every((name) => names.has(name))) return false
      if (!dsh) return true
      return (item.report.versions ?? []).some((version) => version.dshVersion === dsh)
    })
    // 优先精确集合（插件数相同），再按 pass 和最新时间。
    candidates.sort((a, b) => {
      const exactA = (a.report.plugins ?? []).length === wanted.length ? 0 : 1
      const exactB = (b.report.plugins ?? []).length === wanted.length ? 0 : 1
      if (exactA !== exactB) return exactA - exactB
      const passA = a.report.verdict === 'pass' ? 0 : 1
      const passB = b.report.verdict === 'pass' ? 0 : 1
      if (passA !== passB) return passA - passB
      return b.receivedAt.localeCompare(a.receivedAt)
    })
    const best = candidates[0]
    if (!best) {
      json(req, res, 200, {
        status: 'unknown',
        reason: 'registry 里没有包含这组插件的组合报告',
      })
      return
    }
    const exact = (best.report.plugins ?? []).length === wanted.length
    json(req, res, 200, {
      status: !exact ? 'partial' : best.report.verdict === 'pass' ? 'pass' : 'conflict',
      verdict: best.report.verdict,
      id: best.id,
      url: `/compose/${best.id}`,
      badge: `/badge/compose/${best.id}.svg`,
      plugins: (best.report.plugins ?? []).map((plugin) => plugin.name),
      dshVersions: (best.report.versions ?? []).map((version) => version.dshVersion),
      receivedAt: best.receivedAt,
      exact,
    })
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/compose/')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const id = decodeURIComponent(url.pathname.slice('/api/compose/'.length))
    const item = (await loadComposeIndex())[id]
    if (!item) {
      json(req, res, 404, { error: 'not found' })
      return
    }
    json(req, res, 200, item)
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/badge/compose/')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const id = decodeURIComponent(
      url.pathname.replace(/^\/badge\/compose\//, '').replace(/\.svg$/, ''),
    )
    const item = (await loadComposeIndex())[id]
    if (!item) {
      res.writeHead(404, corsFor(req))
      res.end('not found')
      return
    }
    res.writeHead(200, {
      ...corsFor(req),
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'no-store',
    })
    res.end(renderComposeBadge(item.report))
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/compose/')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const id = decodeURIComponent(url.pathname.slice('/compose/'.length))
    const item = (await loadComposeIndex())[id]
    if (!item) {
      res.writeHead(404, { ...corsFor(req), 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    res.writeHead(200, { ...corsFor(req), 'Content-Type': 'text/html; charset=utf-8' })
    res.end(renderComposeSharePage(item))
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/reports') {
    if (!canWrite(req)) {
      json(req, res, 401, { error: 'unauthorized: publish token required' })
      return
    }
    try {
      const body = await readBody(req)
      const report = ReportSchema.parse(JSON.parse(body))
      const policy = await loadPolicy()
      const environment = headerOf(req, 'x-dshq-environment') ?? undefined
      const decision = evaluatePolicy(policy, {
        action: 'publish',
        environment,
        role: roleOf(req) ?? (ANY_AUTH ? null : 'open'),
        plugin: report.plugin.name,
        score: report.score,
        badge: report.badge,
      })

      await appendAudit({
        at: new Date().toISOString(),
        action: 'publish',
        plugin: report.plugin.name,
        version: report.plugin.version,
        score: report.score,
        badge: report.badge,
        environment: decision.environment,
        allowed: decision.allowed,
        reason: decision.reason,
        actor: userOf(req)?.email ?? roleOf(req) ?? 'open',
      })

      if (!decision.allowed) {
        json(req, res, 403, { error: decision.reason })
        return
      }

      store[report.plugin.name] ??= {}
      store[report.plugin.name]![report.plugin.version] = {
        report,
        receivedAt: new Date().toISOString(),
      }
      await saveStore(store)
      json(req, res, 201, { ok: true, plugin: report.plugin.name, version: report.plugin.version })
    } catch (error) {
      json(req, res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/plugins') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    json(req, res, 200, listPlugins(store, url.searchParams.get('q') ?? ''))
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/reports/')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const parts = url.pathname.split('/').filter(Boolean)
    const plugin = decodeURIComponent(parts[2] ?? '')
    const version = parts[3] ? decodeURIComponent(parts[3]) : undefined
    const entry = version ? store[plugin]?.[version] : latest(store, plugin)
    if (!entry) {
      json(req, res, 404, { error: 'not found' })
      return
    }
    json(req, res, 200, entry.report)
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/badge/')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const plugin = decodeURIComponent(url.pathname.replace(/^\/badge\//, '').replace(/\.svg$/, ''))
    const entry = latest(store, plugin)
    if (!entry) {
      res.writeHead(404, cors)
      res.end('not found')
      return
    }
    res.writeHead(200, { ...cors, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' })
    res.end(renderBadge(entry.report))
    return
  }

  if (url.pathname === '/api/enterprise/policy') {
    if (req.method === 'GET') {
      if (!canRead(req)) {
        json(req, res, 401, { error: 'unauthorized: read token required' })
        return
      }
      json(req, res, 200, await loadPolicy())
      return
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      if (!canAdmin(req)) {
        json(req, res, 401, { error: 'unauthorized: admin token required' })
        return
      }
      try {
        const body = await readBody(req)
        const policy = normalizePolicy(JSON.parse(body))
        await savePolicy(policy)
        await appendAudit({
          at: new Date().toISOString(),
          action: 'policy.update',
          allowed: true,
          actor: userOf(req)?.email ?? roleOf(req) ?? 'open',
        })
        json(req, res, 200, policy)
      } catch (error) {
        json(req, res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
  }

  // 场景级授权检查：CLI/CI 在“部署到某环境”“跑真实 DSH”之前调用，
  // 返回决策并写入审计，避免每个工具各自实现一套判断。
  if (req.method === 'POST' && url.pathname === '/api/enterprise/authorize') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    try {
      const body = await readBody(req)
      const parsed = JSON.parse(body) as {
        action?: PolicyAction
        environment?: string
        plugin?: string
        score?: number
        badge?: string
      }
      const action = parsed.action
      if (action !== 'publish' && action !== 'deploy' && action !== 'run-real') {
        json(req, res, 400, { error: 'action must be publish, deploy or run-real' })
        return
      }
      const policy = await loadPolicy()
      // 本地开放模式（没有任何 token/OIDC）没有“角色”，按 open 处理：
      // 仍受分数/徽章/白名单约束，但不做角色限制。
      const decision = evaluatePolicy(policy, {
        action,
        environment: parsed.environment,
        role: roleOf(req) ?? (ANY_AUTH ? null : 'open'),
        plugin: typeof parsed.plugin === 'string' ? parsed.plugin : undefined,
        score: typeof parsed.score === 'number' ? parsed.score : undefined,
        badge: typeof parsed.badge === 'string' ? parsed.badge : undefined,
      })
      await appendAudit({
        at: new Date().toISOString(),
        action:
          action === 'deploy' ? 'deploy' : action === 'run-real' ? 'run-real' : 'publish.check',
        plugin: parsed.plugin,
        score: parsed.score,
        badge: parsed.badge,
        environment: decision.environment,
        allowed: decision.allowed,
        reason: decision.reason,
        actor: userOf(req)?.email ?? roleOf(req) ?? 'open',
      })
      json(req, res, decision.allowed ? 200 : 403, decision)
    } catch (error) {
      json(req, res, 400, { error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/enterprise/audit') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const audit = await loadAudit()
    json(req, res, 200, audit.slice(-100).reverse())
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/enterprise/status') {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    const [policy, audit] = await Promise.all([loadPolicy(), loadAudit()])
    const lastPublish = [...audit].reverse().find((entry) => entry.action === 'publish')
    json(req, res, 200, {
      policy,
      plugins: Object.keys(store).length,
      auditEntries: audit.length,
      lastPublish,
    })
    return
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    if (!canRead(req)) {
      json(req, res, 401, { error: 'unauthorized: read token required' })
      return
    }
    res.writeHead(200, { ...cors, 'Content-Type': 'text/html; charset=utf-8' })
    res.end(htmlIndex(listPlugins(store)))
    return
  }

  json(req, res, 404, { error: 'not found' })
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    log('INFO', `收到 ${signal}，正在关闭`)
    void STORE.close().finally(() => process.exit(0))
  })
}

server.listen(PORT, HOST, () => {
  log('INFO', `dshq registry → http://${HOST}:${PORT}`)
  log('INFO', `store → ${STORE.kind === 'postgres' ? 'postgres' : STORE_FILE}`)
  log('INFO', `logs → ${LOG_FILE}`)
  if (AUTH_ENABLED) {
    log(
      'INFO',
      `auth → ${Object.keys(TOKENS).join(', ')} token(s)${REQUIRE_READ ? ' · read requires token' : ''}`,
    )
  } else {
    log('INFO', 'auth → open (local only)')
  }
})
