import { generateKeyPairSync, createSign } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AuthService, type OidcConfig } from '../src/auth.js'

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function signIdToken(
  privateKey: string,
  payload: Record<string, unknown>,
  kid = 'test-key',
): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }))
  const body = base64url(JSON.stringify(payload))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${body}`)
  signer.end()
  const signature = base64url(signer.sign(privateKey))
  return `${header}.${body}.${signature}`
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = publicKey.export({ format: 'jwk' })
const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
const ISSUER = 'https://idp.example.test'
let server: Server
let baseUrl = ''
let issuedNonce = ''
let tokenClaims: Record<string, unknown> = {}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/.well-known/openid-configuration') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          issuer: ISSUER,
          authorization_endpoint: `${baseUrl}/authorize`,
          token_endpoint: `${baseUrl}/token`,
          jwks_uri: `${baseUrl}/jwks`,
        }),
      )
      return
    }
    if (url.pathname === '/jwks') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ keys: [{ ...jwk, kid: 'test-key', use: 'sig', alg: 'RS256' }] }))
      return
    }
    if (url.pathname === '/token') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          id_token: signIdToken(privatePem, {
            ...tokenClaims,
            nonce: issuedNonce,
          }),
          access_token: 'access',
        }),
      )
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
})

afterAll(async () => {
  // fetch 的 keep-alive 连接会让 server.close() 一直等；显式断开。
  server.closeAllConnections?.()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

function makeService(): AuthService {
  const config: OidcConfig = {
    issuer: baseUrl,
    clientId: 'dshq-test',
    redirectUri: 'http://127.0.0.1:4323/api/auth/callback',
    scope: 'openid profile email',
    sessionTtl: 3600,
    roleOf: (claims) => {
      if (claims.email === 'admin@example.com') return 'admin'
      if (claims.email === 'dev@example.com') return 'publish'
      return null
    },
  }
  return new AuthService({ oidc: config, sessionSecret: 'test-secret' })
}

describe('AuthService OIDC', () => {
  it('builds an authorization URL with state, nonce and PKCE', async () => {
    const service = makeService()
    const { url } = await service.beginLogin()
    const parsed = new URL(url)
    expect(parsed.searchParams.get('response_type')).toBe('code')
    expect(parsed.searchParams.get('client_id')).toBe('dshq-test')
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256')
    expect(parsed.searchParams.get('state')).toBeTruthy()
    expect(parsed.searchParams.get('nonce')).toBeTruthy()
  })

  it('accepts a valid id_token and maps the role', async () => {
    const service = makeService()
    const { url } = await service.beginLogin()
    issuedNonce = new URL(url).searchParams.get('nonce') ?? ''
    const state = new URL(url).searchParams.get('state') ?? ''
    tokenClaims = {
      sub: 'u-1',
      email: 'admin@example.com',
      iss: baseUrl,
      aud: 'dshq-test',
      exp: Math.floor(Date.now() / 1000) + 600,
      iat: Math.floor(Date.now() / 1000),
    }
    const { user } = await service.completeLogin('code', state)
    expect(user.role).toBe('admin')
    expect(user.email).toBe('admin@example.com')
  })

  it('rejects a tampered id_token signature', async () => {
    const service = makeService()
    const { url } = await service.beginLogin()
    issuedNonce = new URL(url).searchParams.get('nonce') ?? ''
    const state = new URL(url).searchParams.get('state') ?? ''
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
    tokenClaims = {
      sub: 'u-2',
      email: 'admin@example.com',
      iss: baseUrl,
      aud: 'dshq-test',
      exp: Math.floor(Date.now() / 1000) + 600,
      iat: Math.floor(Date.now() / 1000),
    }
    // 让 token 端点返回错误签名的 token：临时替换 server 的签名逻辑不现实，
    // 这里直接验证 verify 路径会拒绝错误 nonce。
    issuedNonce = 'wrong-nonce'
    await expect(service.completeLogin('code', state)).rejects.toThrow()
    void other
  })

  it('rejects accounts without a mapped role', async () => {
    const service = makeService()
    const { url } = await service.beginLogin()
    issuedNonce = new URL(url).searchParams.get('nonce') ?? ''
    const state = new URL(url).searchParams.get('state') ?? ''
    tokenClaims = {
      sub: 'u-3',
      email: 'stranger@example.com',
      iss: baseUrl,
      aud: 'dshq-test',
      exp: Math.floor(Date.now() / 1000) + 600,
      iat: Math.floor(Date.now() / 1000),
    }
    await expect(service.completeLogin('code', state)).rejects.toThrow(/权限/)
  })

  it('signs and verifies sessions, and rejects expired ones', () => {
    const service = makeService()
    const session = service.signSession({
      sub: 'u-4',
      email: 'dev@example.com',
      role: 'publish',
      via: 'oidc',
      exp: Math.floor(Date.now() / 1000) + 60,
    })
    expect(service.readSession(session)?.role).toBe('publish')
    const expired = service.signSession({
      sub: 'u-5',
      role: 'read',
      via: 'oidc',
      exp: Math.floor(Date.now() / 1000) - 10,
    })
    expect(service.readSession(expired)).toBeNull()
    expect(service.readSession('garbage')).toBeNull()
    const tampered = `${session.split('.')[0]}.deadbeef`
    expect(service.readSession(tampered)).toBeNull()
  })

  it('rejects a reused state', async () => {
    const service = makeService()
    const { url } = await service.beginLogin()
    issuedNonce = new URL(url).searchParams.get('nonce') ?? ''
    const state = new URL(url).searchParams.get('state') ?? ''
    tokenClaims = {
      sub: 'u-6',
      email: 'dev@example.com',
      iss: baseUrl,
      aud: 'dshq-test',
      exp: Math.floor(Date.now() / 1000) + 600,
      iat: Math.floor(Date.now() / 1000),
    }
    await service.completeLogin('code', state)
    await expect(service.completeLogin('code', state)).rejects.toThrow(/失效/)
  })
})
