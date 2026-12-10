import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  generateServiceIndex,
  resolveServiceClosure,
  type ServiceIndex,
} from '../src/service-index.js'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function fakeInstall(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'dshq-service-index-'))
  dirs.push(root)
  const packages = path.join(root, 'node_modules', '@deepseek-ai')
  await mkdir(packages, { recursive: true })

  const write = async (name: string, source: string, main = 'lib/index.js') => {
    const dir = path.join(packages, name)
    await mkdir(path.join(dir, 'lib'), { recursive: true })
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: `@deepseek-ai/${name}`, main }),
      'utf8',
    )
    await writeFile(path.join(dir, main), source, 'utf8')
  }

  await write(
    'dsh-session',
    `class SessionStore extends Service { constructor(ctx) { super(ctx, "sessions") } }`,
  )
  await write(
    'dsh-host-webserver',
    `class WebServer extends Service { constructor(ctx) { super(ctx, "webServer") } }`,
  )
  await write(
    'dsh-api-session-controller',
    `const inject = ["sessions"]; class Controller { constructor(ctx) { ctx.provide("sessionController", {}) } }`,
  )
  await write('dsh-client-ui-session', `ctx.provide("sessionToolResults", {})`)
  await write(
    'dsh-web-app',
    `ctx.provide("webApp", {}); ctx.provide("webStartup", {})`,
  )
  return root
}

describe('service index', () => {
  it('maps services to provider packages from the installed tree', async () => {
    const root = await fakeInstall()
    const index = await generateServiceIndex({ dshVersion: '0.0.0-test', installRoot: root, force: true })
    const sessions = index.providers.filter((provider) => provider.service === 'sessions')
    expect(sessions.map((provider) => provider.package)).toContain('@deepseek-ai/dsh-session')
    expect(
      index.providers.find((provider) => provider.service === 'webServer')?.package,
    ).toBe('@deepseek-ai/dsh-host-webserver')
  })

  it('prefers the definition package over a controller', async () => {
    const root = await fakeInstall()
    const index = await generateServiceIndex({ dshVersion: '0.0.1-test', installRoot: root, force: true })
    const closure = resolveServiceClosure(['sessions'], index)
    expect(closure.resolved).toEqual([
      { service: 'sessions', provider: '@deepseek-ai/dsh-session' },
    ])
    expect(closure.packages).toEqual(['@deepseek-ai/dsh-session'])
  })

  it('skips services already provided by the base template', async () => {
    const root = await fakeInstall()
    const index = await generateServiceIndex({ dshVersion: '0.0.2-test', installRoot: root, force: true })
    const closure = resolveServiceClosure(['sessions', 'webApp'], index, {
      baseServices: ['webApp'],
    })
    expect(closure.alreadyProvided).toContain('webApp')
    expect(closure.packages).not.toContain('@deepseek-ai/dsh-web-app')
  })

  it('never uses a client-only package as a host provider', async () => {
    const index: ServiceIndex = {
      dshVersion: '0.0.3-test',
      generatedAt: new Date().toISOString(),
      providers: [
        {
          service: 'sessionToolResults',
          package: '@deepseek-ai/dsh-client-ui-trajectory',
          requires: [],
          side: 'client',
        },
      ],
    }
    const closure = resolveServiceClosure(['sessionToolResults'], index)
    expect(closure.missing).toEqual(['sessionToolResults'])
    expect(closure.packages).toEqual([])
  })

  it('reports services with no host provider as missing', async () => {
    const index: ServiceIndex = {
      dshVersion: '0.0.4-test',
      generatedAt: new Date().toISOString(),
      providers: [],
    }
    const closure = resolveServiceClosure(['unknownService'], index)
    expect(closure.missing).toEqual(['unknownService'])
    expect(closure.packages).toEqual([])
  })
})
