import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execa } from 'execa'

export type PluginSourceKind = 'dir' | 'npm' | 'git' | 'tarball'

export interface ResolvedSource {
  /** 用户输入的原始 spec。 */
  spec: string
  kind: PluginSourceKind
  /** 已解析到本地的插件目录（沙箱临时目录，不是用户的 profile）。 */
  dir: string
  note?: string
  /** tarball 来源的本地归档路径；信任摘要按文件内容计算。 */
  archive?: string
  cleanup: () => Promise<void>
}

const NPM_SPEC = /^npm:(.+)$/
const GIT_SPEC = /^(?:git|gh):(.+)$/
const URL_SPEC = /^https?:\/\//i
const TARBALL_SPEC = /\.(tgz|tar\.gz)$/i

/** 是否是一个需要下载的远程源（而不是本地目录）。 */
export function isRemoteSpec(spec: string): boolean {
  return NPM_SPEC.test(spec) || GIT_SPEC.test(spec) || URL_SPEC.test(spec) || TARBALL_SPEC.test(spec)
}

async function onlyChild(dir: string): Promise<string> {
  const entries = (await readdir(dir, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && entry.name !== 'node_modules',
  )
  if (entries.length === 1) return path.join(dir, entries[0].name)
  return dir
}

/** `@scope/name@1.2.3` → `@scope/name`；`name@1.2.3` → `name`。 */
function npmPackageName(spec: string): string {
  const body = spec.replace(/^npm:/, '')
  const at = body.lastIndexOf('@')
  if (at > 0 && !body.startsWith('@')) return body.slice(0, at)
  if (body.startsWith('@')) {
    const slash = body.indexOf('/')
    const secondAt = body.lastIndexOf('@')
    return secondAt > slash ? body.slice(0, secondAt) : body
  }
  return body
}

async function resolveNpm(spec: string, workDir: string): Promise<ResolvedSource> {
  const target = spec.replace(/^npm:/, '')
  const result = await execa(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['install', '--prefix', workDir, '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', target],
    { reject: false, timeout: 300_000, windowsHide: true, shell: process.platform === 'win32' },
  )
  if (result.exitCode !== 0) {
    throw new Error(`npm install ${target} failed:\n${(result.stderr || result.stdout).slice(-1500)}`)
  }
  const pkgName = npmPackageName(target)
  const dir = path.join(workDir, 'node_modules', ...pkgName.split('/'))
  if (!existsSync(path.join(dir, 'package.json'))) {
    throw new Error(`npm install ${target} finished but ${dir} is missing`)
  }
  return {
    spec,
    kind: 'npm',
    dir,
    note: 'npm install --ignore-scripts：postinstall 没有执行，需要构建的插件请改用目录或 tarball',
    cleanup: async () => {
      await rm(path.dirname(workDir), { recursive: true, force: true }).catch(() => {})
    },
  }
}

async function resolveGit(spec: string, workDir: string): Promise<ResolvedSource> {
  const body = spec.replace(/^(?:git|gh):/, '')
  const [repo, ref = 'HEAD'] = body.split('#')
  const url = `https://codeload.github.com/${repo}/tar.gz/${ref}`
  // 用 codeload 的 tarball，而不是 `git clone`：不依赖本机 git 配置（镜像 /
  // insteadOf 规则），也更快。解压后同样是单根目录。
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`download ${repo}#${ref} failed: HTTP ${response.status}（${url}）`)
  }
  await writeFile(path.join(workDir, 'plugin.tgz'), Buffer.from(await response.arrayBuffer()))
  const extractDir = path.join(workDir, 'extract')
  await mkdir(extractDir, { recursive: true })
  const result = await execa('tar', ['-xzf', 'plugin.tgz', '-C', 'extract'], {
    cwd: workDir,
    reject: false,
    timeout: 120_000,
    windowsHide: true,
  })
  if (result.exitCode !== 0) {
    throw new Error(`extract ${repo}#${ref} failed:\n${(result.stderr || result.stdout).slice(-1000)}`)
  }
  return {
    spec,
    kind: 'git',
    dir: await onlyChild(extractDir),
    note: 'GitHub tarball：仓库若未构建（TS 源码），real 模式会拒绝；mock 可尝试直接运行',
    cleanup: async () => {
      await rm(path.dirname(workDir), { recursive: true, force: true }).catch(() => {})
    },
  }
}

async function resolveTarball(spec: string, workDir: string): Promise<ResolvedSource> {
  const archive = path.join(workDir, 'plugin.tgz')
  if (URL_SPEC.test(spec)) {
    const response = await fetch(spec)
    if (!response.ok) throw new Error(`download ${spec} failed: HTTP ${response.status}`)
    await writeFile(archive, Buffer.from(await response.arrayBuffer()))
  } else {
    await copyFile(spec, archive)
  }
  const extractDir = path.join(workDir, 'extract')
  await mkdir(extractDir, { recursive: true })
  // Windows 的 tar 会把带盘符的绝对路径当远程主机（C:），用相对路径 + cwd。
  const result = await execa('tar', ['-xzf', 'plugin.tgz', '-C', 'extract'], {
    cwd: workDir,
    reject: false,
    timeout: 120_000,
    windowsHide: true,
  })
  if (result.exitCode !== 0) {
    throw new Error(`extract ${spec} failed:\n${(result.stderr || result.stdout).slice(-1000)}`)
  }
  const dir = await onlyChild(extractDir)
  return {
    spec,
    kind: 'tarball',
    dir,
    archive,
    cleanup: async () => {
      await rm(path.dirname(workDir), { recursive: true, force: true }).catch(() => {})
    },
  }
}

/**
 * 把 compose 的输入解析成一组本地目录。
 *
 * 远程源（npm: / gh: / tarball URL）会被下载到**独立的临时沙箱目录**，
 * 不碰用户的 DSH profile 和 home；调用方用完必须执行 cleanup。
 */
export async function resolvePluginSources(
  specs: string[],
  options: { workDir?: string } = {},
): Promise<ResolvedSource[]> {
  const resolved: ResolvedSource[] = []
  let root = options.workDir
  let nextIndex = 0

  const makeWorkDir = async (): Promise<string> => {
    root ??= await mkdtemp(path.join(os.tmpdir(), 'dshq-sources-'))
    const dir = path.join(root, `src-${nextIndex++}`)
    await mkdir(dir, { recursive: true })
    return dir
  }

  for (const spec of specs) {
    if (TARBALL_SPEC.test(spec)) {
      resolved.push(await resolveTarball(spec, await makeWorkDir()))
      continue
    }
    if (NPM_SPEC.test(spec)) {
      resolved.push(await resolveNpm(spec, await makeWorkDir()))
      continue
    }
    if (GIT_SPEC.test(spec)) {
      resolved.push(await resolveGit(spec, await makeWorkDir()))
      continue
    }
    if (URL_SPEC.test(spec)) {
      resolved.push(await resolveTarball(spec, await makeWorkDir()))
      continue
    }
    const absolute = path.resolve(spec)
    const info = await stat(absolute).catch(() => undefined)
    if (!info?.isDirectory()) {
      throw new Error(
        `plugin source not found: ${spec}（支持本地目录、npm:pkg@ver、gh:owner/repo#ref、.tgz/.tar.gz）`,
      )
    }
    resolved.push({ spec, kind: 'dir', dir: absolute, cleanup: async () => {} })
  }

  return resolved
}

export async function cleanupSources(sources: ResolvedSource[]): Promise<void> {
  await Promise.all(sources.map((source) => source.cleanup()))
}
