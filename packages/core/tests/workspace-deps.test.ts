import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  findWorkspaceRoot,
  readWorkspacePackages,
  workspaceSiblingDeps,
  writeProfileOverrides,
} from '../src/dsh-adapter.js'

const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dshq-ws-'))
  tempDirs.push(dir)
  return dir
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeWorkspace(): Promise<string> {
  const root = await tempDir()
  await writeJson(path.join(root, 'package.json'), {
    name: 'root',
    private: true,
    workspaces: ['packages/*'],
  })
  await writeJson(path.join(root, 'packages/lib/package.json'), {
    name: '@w/lib',
    version: '0.2.0',
    dependencies: { '@w/base': '0.2.0' },
  })
  await writeJson(path.join(root, 'packages/base/package.json'), {
    name: '@w/base',
    version: '0.2.0',
  })
  await writeJson(path.join(root, 'packages/other/package.json'), {
    name: '@w/other',
    version: '1.0.0',
  })
  await writeJson(path.join(root, 'packages/plugin/package.json'), {
    name: '@w/plugin',
    version: '0.2.0',
    dependencies: { '@w/lib': '^0.2.0', '@w/other': '^2.0.0' },
  })
  return root
}

describe('workspace dependency overrides', () => {
  it('finds the workspace root from a nested package', async () => {
    const root = await makeWorkspace()
    const workspace = await findWorkspaceRoot(path.join(root, 'packages/plugin'))
    expect(workspace?.root).toBe(root)
    expect(workspace?.patterns).toEqual(['packages/*'])
  })

  it('collects sibling deps that satisfy the declared range, including transitive ones', async () => {
    const root = await makeWorkspace()
    const workspace = await findWorkspaceRoot(path.join(root, 'packages/plugin'))
    const siblings = await readWorkspacePackages(workspace!.root, workspace!.patterns)
    const deps = workspaceSiblingDeps(
      '@w/plugin',
      { '@w/lib': '^0.2.0', '@w/other': '^2.0.0' },
      siblings,
    )
    // @w/other 的本地版本 1.0.0 不满足 ^2.0.0，不能接管（应去 registry 报真实错误）。
    expect(deps.map((dep) => dep.name).sort()).toEqual(['@w/base', '@w/lib'])
  })

  it('ignores non-semver specs so pnpm can resolve them', async () => {
    const root = await makeWorkspace()
    const workspace = await findWorkspaceRoot(path.join(root, 'packages/plugin'))
    const siblings = await readWorkspacePackages(workspace!.root, workspace!.patterns)
    const deps = workspaceSiblingDeps('@w/plugin', { '@w/lib': 'workspace:*' }, siblings)
    expect(deps).toEqual([])
  })

  it('writes profile overrides relative to the profile directory', async () => {
    const root = await tempDir()
    const home = path.join(root, 'home')
    const profileDir = path.join(home, 'profiles', 'default')
    await writeJson(path.join(profileDir, 'package.json'), {
      name: 'dsh-profile',
      private: true,
      pnpm: { overrides: { 'left-pad': '1.3.0' } },
    })
    const tarball = path.join(root, 'pack', 'w-lib-0.2.0.tgz')
    await mkdir(path.dirname(tarball), { recursive: true })
    await writeFile(tarball, '', 'utf8')

    await writeProfileOverrides(
      home,
      'default',
      new Map([['@w/lib', tarball]]),
      (value) => value,
      false,
    )
    const manifest = JSON.parse(
      await readFile(path.join(profileDir, 'package.json'), 'utf8'),
    ) as { name: string; pnpm: { overrides: Record<string, string> } }
    expect(manifest.name).toBe('dsh-profile')
    expect(manifest.pnpm.overrides['left-pad']).toBe('1.3.0')
    expect(manifest.pnpm.overrides['@w/lib']).toBe('file:../../../pack/w-lib-0.2.0.tgz')
  })

  it('uses sandbox-inner paths when staging maps them', async () => {
    const root = await tempDir()
    const home = path.join(root, 'home')
    const profileDir = path.join(home, 'profiles', 'default')
    await writeJson(path.join(profileDir, 'package.json'), { name: 'p', private: true })
    const tarball = path.join(root, 'pack', 'w-lib-0.2.0.tgz')
    await mkdir(path.dirname(tarball), { recursive: true })
    await writeFile(tarball, '', 'utf8')

    const toInner = (value: string) => `/work${value.slice(root.length).replace(/\\/g, '/')}`
    await writeProfileOverrides(home, 'default', new Map([['@w/lib', tarball]]), toInner, true)
    const manifest = JSON.parse(
      await readFile(path.join(profileDir, 'package.json'), 'utf8'),
    ) as { pnpm: { overrides: Record<string, string> } }
    expect(manifest.pnpm.overrides['@w/lib']).toBe('file:../../../pack/w-lib-0.2.0.tgz')
  })
})
