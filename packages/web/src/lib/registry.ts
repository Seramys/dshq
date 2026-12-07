const URL_KEY = 'dshq.registryUrl'
const TOKEN_KEY = 'dshq.registryToken'
export const DEFAULT_REGISTRY_URL = 'http://127.0.0.1:4323'

export function getRegistryUrl(): string {
  try {
    return localStorage.getItem(URL_KEY)?.trim() || DEFAULT_REGISTRY_URL
  } catch {
    return DEFAULT_REGISTRY_URL
  }
}

export function getRegistryToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY)?.trim() || ''
  } catch {
    return ''
  }
}

export function setRegistryConfig(url: string, token: string): void {
  const cleanUrl = url.trim().replace(/\/$/, '') || DEFAULT_REGISTRY_URL
  const cleanToken = token.trim()
  try {
    localStorage.setItem(URL_KEY, cleanUrl)
    if (cleanToken) localStorage.setItem(TOKEN_KEY, cleanToken)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // localStorage 不可用时仍发送本次请求
  }
  window.dispatchEvent(new CustomEvent('dshq:registry-config'))
}

/** 所有注册表请求统一走这里：带配置的 URL + Bearer token + OIDC cookie。 */
export function registryFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getRegistryUrl().replace(/\/$/, '')
  const token = getRegistryToken()
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
    ...init,
    headers,
    credentials: 'include',
  })
}

export interface RegistryUser {
  sub: string
  name?: string
  email?: string
  role: 'read' | 'publish' | 'admin'
  via: 'oidc' | 'token' | 'open'
}

export interface RegistryAuthState {
  oidc: boolean
  authEnabled: boolean
  user: RegistryUser | null
}

export async function fetchRegistryAuth(): Promise<RegistryAuthState | null> {
  try {
    const response = await registryFetch('/api/auth/me', { cache: 'no-store' })
    if (!response.ok) return null
    return (await response.json()) as RegistryAuthState
  } catch {
    return null
  }
}

/** 跳转到 IdP 登录；回到当前页面。 */
export function registryLoginUrl(): string {
  const base = getRegistryUrl().replace(/\/$/, '')
  const redirect = encodeURIComponent(window.location.origin + window.location.pathname)
  return `${base}/api/auth/login?redirect=${redirect}`
}

export async function registryLogout(): Promise<void> {
  try {
    await registryFetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // 登出失败不影响本地状态
  }
}
