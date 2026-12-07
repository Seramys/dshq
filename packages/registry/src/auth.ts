import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'

export type Role = 'read' | 'publish' | 'admin'

export interface User {
  sub: string
  name?: string
  email?: string
  role: Role
  via: 'oidc' | 'token' | 'open'
  exp?: number
}

export interface OidcConfig {
  issuer: string
  clientId: string
  clientSecret?: string
  redirectUri: string
  /** 默认 openid profile email。 */
  scope: string
  /** 默认按邮箱/组映射角色；返回 null 表示拒绝登录。 */
  roleOf: (claims: Record<string, unknown>) => Role | null
  /** 会话有效期（秒），默认 8 小时。 */
  sessionTtl: number
}

interface Discovery {
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri?: string
  issuer: string
}

interface PendingLogin {
  state: string
  nonce: string
  codeVerifier: string
  createdAt: number
}

const SESSION_COOKIE = 'dshq_session'
const STATE_COOKIE = 'dshq_state'
const LOGIN_TTL_MS = 10 * 60 * 1000

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

export class AuthService {
  readonly oidc?: OidcConfig
  private readonly sessionSecret: string
  private readonly pending = new Map<string, PendingLogin>()
  private discovery?: Discovery
  private jwks?: { keys: Array<Record<string, unknown>> }

  constructor(options: {
    oidc?: OidcConfig
    sessionSecret?: string
  }) {
    this.oidc = options.oidc
    this.sessionSecret =
      options.sessionSecret ?? randomBytes(32).toString('hex')
  }

  get oidcEnabled(): boolean {
    return Boolean(this.oidc)
  }

  private async loadDiscovery(): Promise<Discovery> {
    if (this.discovery) return this.discovery
    const config = this.oidc
    if (!config) throw new Error('OIDC is not configured')
    const url = `${config.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`
    const response = await fetch(url)
    if (!response.ok) throw new Error(`OIDC discovery failed: ${response.status}`)
    const data = (await response.json()) as Discovery
    if (!data.authorization_endpoint || !data.token_endpoint) {
      throw new Error('OIDC discovery response is missing endpoints')
    }
    this.discovery = data
    return data
  }

  /** 生成授权跳转地址，并把 state/nonce/PKCE 暂存在内存里。 */
  async beginLogin(): Promise<{ url: string; stateCookie: string }> {
    const config = this.oidc
    if (!config) throw new Error('OIDC is not configured')
    const discovery = await this.loadDiscovery()
    const state = base64url(randomBytes(16))
    const nonce = base64url(randomBytes(16))
    const codeVerifier = base64url(randomBytes(32))
    const challenge = base64url(createHash('sha256').update(codeVerifier).digest())
    this.pending.set(state, { state, nonce, codeVerifier, createdAt: Date.now() })
    for (const [key, value] of this.pending) {
      if (Date.now() - value.createdAt > LOGIN_TTL_MS) this.pending.delete(key)
    }
    const url = new URL(discovery.authorization_endpoint)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', config.clientId)
    url.searchParams.set('redirect_uri', config.redirectUri)
    url.searchParams.set('scope', config.scope)
    url.searchParams.set('state', state)
    url.searchParams.set('nonce', nonce)
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    return {
      url: url.toString(),
      stateCookie: `${STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
    }
  }

  private async verifyIdToken(idToken: string, expectedNonce: string): Promise<Record<string, unknown>> {
    const parts = idToken.split('.')
    if (parts.length !== 3) throw new Error('id_token 格式错误')
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string]
    const header = JSON.parse(fromBase64url(headerPart).toString('utf8')) as {
      alg?: string
      kid?: string
    }
    const claims = JSON.parse(fromBase64url(payloadPart).toString('utf8')) as Record<string, unknown>

    if (header.alg !== 'RS256') throw new Error(`不支持的 id_token 算法：${header.alg}`)
    const discovery = await this.loadDiscovery()
    if (!discovery.jwks_uri) throw new Error('OIDC 未提供 jwks_uri')
    if (!this.jwks) {
      const response = await fetch(discovery.jwks_uri)
      if (!response.ok) throw new Error(`获取 JWKS 失败：${response.status}`)
      this.jwks = (await response.json()) as { keys: Array<Record<string, unknown>> }
    }
    const key = this.jwks.keys.find((item) => item.kid === header.kid) ?? this.jwks.keys[0]
    if (!key?.n || !key?.e) throw new Error('JWKS 中没有可用的签名密钥')

    const { createPublicKey, verify } = await import('node:crypto')
    const publicKey = createPublicKey({ key: key as never, format: 'jwk' })
    const valid = verify(
      'RSA-SHA256',
      Buffer.from(`${headerPart}.${payloadPart}`),
      publicKey,
      fromBase64url(signaturePart),
    )
    if (!valid) throw new Error('id_token 签名校验失败')

    const now = Math.floor(Date.now() / 1000)
    if (typeof claims.exp === 'number' && claims.exp < now - 60) throw new Error('id_token 已过期')
    if (typeof claims.iat === 'number' && claims.iat > now + 300) throw new Error('id_token 时间异常')
    if (this.oidc && claims.iss !== this.oidc.issuer.replace(/\/$/, '')) {
      throw new Error(`id_token issuer 不匹配：${String(claims.iss)}`)
    }
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (this.oidc && !audience.includes(this.oidc.clientId)) {
      throw new Error('id_token audience 不匹配')
    }
    if (expectedNonce && claims.nonce !== expectedNonce) throw new Error('id_token nonce 不匹配')
    return claims
  }

  /** 用授权码换会话；返回 Set-Cookie 的会话值。 */
  async completeLogin(
    code: string,
    state: string,
  ): Promise<{ session: string; user: User }> {
    const config = this.oidc
    if (!config) throw new Error('OIDC is not configured')
    const pending = this.pending.get(state)
    if (!pending) throw new Error('登录状态已失效，请重新登录')
    this.pending.delete(state)
    const discovery = await this.loadDiscovery()

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      code_verifier: pending.codeVerifier,
    })
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' }
    if (config.clientSecret) {
      headers.Authorization = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`
    }
    const response = await fetch(discovery.token_endpoint, {
      method: 'POST',
      headers,
      body: body.toString(),
    })
    const payload = (await response.json().catch(() => ({}))) as {
      id_token?: string
      access_token?: string
      error?: string
      error_description?: string
    }
    if (!response.ok) {
      throw new Error(payload.error_description ?? payload.error ?? `token 交换失败：${response.status}`)
    }

    let claims: Record<string, unknown> = {}
    if (payload.id_token) {
      claims = await this.verifyIdToken(payload.id_token, pending.nonce)
    } else if (payload.access_token) {
      // 没有 id_token 时退回 userinfo。
      const infoUrl = new URL('/userinfo', discovery.issuer)
      const info = await fetch(infoUrl, {
        headers: { Authorization: `Bearer ${payload.access_token}` },
      })
      if (!info.ok) throw new Error('userinfo 请求失败')
      claims = (await info.json()) as Record<string, unknown>
    } else {
      throw new Error('token 响应里没有 id_token 或 access_token')
    }

    const role = config.roleOf(claims)
    if (!role) throw new Error('该账户没有 dshq 访问权限')
    const user: User = {
      sub: String(claims.sub ?? claims.email ?? 'unknown'),
      name: typeof claims.name === 'string' ? claims.name : undefined,
      email: typeof claims.email === 'string' ? claims.email : undefined,
      role,
      via: 'oidc',
      exp: Math.floor(Date.now() / 1000) + config.sessionTtl,
    }
    return { session: this.signSession(user), user }
  }

  private sign(payload: string): string {
    return base64url(createHmac('sha256', this.sessionSecret).update(payload).digest())
  }

  signSession(user: User): string {
    const payload = base64url(JSON.stringify(user))
    return `${payload}.${this.sign(payload)}`
  }

  readSession(value: string | undefined): User | null {
    if (!value) return null
    const [payload, signature] = value.split('.')
    if (!payload || !signature) return null
    const expected = this.sign(payload)
    const a = Buffer.from(signature)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    try {
      const user = JSON.parse(fromBase64url(payload).toString('utf8')) as User
      if (user.exp && user.exp < Math.floor(Date.now() / 1000)) return null
      return user
    } catch {
      return null
    }
  }

  sessionCookie(user: User): string {
    return `${SESSION_COOKIE}=${this.signSession(user)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${this.oidc?.sessionTtl ?? 28800}`
  }

  logoutCookie(): string {
    return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
  }

  readCookie(req: http.IncomingMessage, name: string): string | undefined {
    const header = req.headers.cookie
    if (!header) return undefined
    for (const part of header.split(';')) {
      const [key, ...rest] = part.trim().split('=')
      if (key === name) return rest.join('=')
    }
    return undefined
  }

  readStateCookie(req: http.IncomingMessage): string | undefined {
    return this.readCookie(req, STATE_COOKIE)
  }

  stateCookieValue(): string {
    return STATE_COOKIE
  }

  userFromRequest(req: http.IncomingMessage): User | null {
    return this.readSession(this.readCookie(req, SESSION_COOKIE))
  }
}
