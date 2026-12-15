import { execa, type ResultPromise } from 'execa'
import fg from 'fast-glob'
import semver from 'semver'
import { parse as parseYaml } from 'yaml'
import { existsSync } from 'node:fs'
import {
  cp,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  DoctorOptions,
  EffectKind,
  EffectLedger,
  EffectRecord,
  PluginAnalysis,
  ScenarioResult,
} from './types.js'
import {
  buildSandboxArgs,
  createStaging,
  describeSandbox,
  detectSandbox,
  ensureSandboxDsh,
  runInSandbox,
  type SandboxRuntime,
  type SandboxStaging,
} from './sandbox.js'
import { fetchDshEnginesNode, readDshEnginesNode, resolveNodeForRange } from './dsh-versions.js'
import { generateBundleIndex } from './bundle-index.js'
import {
  generateServiceIndex,
  resolveServiceClosure,
  type ServiceClosure,
} from './service-index.js'
import {
  layeredToClosure,
  resolveServiceLayers,
  type LayeredResolution,
} from './service-layers.js'
import { IsolationRefusedError } from './errors.js'
import { chooseProfileTemplate, type TemplateFit } from './profile-templates.js'
import type { ProfileTemplate } from './types.js'
import { fileExists, hash, sleep } from './utils.js'

/** 传给 docker/podman CLI 自身（而非容器）的变量，用于关闭路径转换。 */
const CONTAINER_ENV_VARS = { MSYS_NO_PATHCONV: '1' }

/**
 * `dsh plugin add` 是一次完整的 pnpm 安装：profile 冷装 700+ 个包、
 * 700MB 左右的 node_modules（沙箱里还要写 Windows bind mount），
 * 实测 10 分钟以上。用启动超时会把它拦腰截断，看起来像安装失败。
 */
const PLUGIN_ADD_TIMEOUT_MS = 15 * 60_000

export const DEFAULT_DESKTOP_VERSION = '0.2.2-rc.5'
export const DEFAULT_DSH_VERSION = DEFAULT_DESKTOP_VERSION

export interface DshCommand {
  command: string
  args: string[]
  version: string
  source: 'cache' | 'path' | 'custom' | 'desktop'
  /** 实际使用的 Node 版本与来源（矩阵里每个 DSH 版本可能不同）。 */
  nodeVersion?: string
  nodeSource?: 'current' | 'env' | 'npx' | 'sandbox'
  /** 该 DSH 版本声明的 engines.node。 */
  dshEnginesNode?: string
}

export interface DshEvent {
  type: string
  t: number
  pid?: number
  data?: {
    name?: string
    state?: string
    effects?: string[]
    target?: string
    last?: { name?: string; state?: string; effects?: string[] }
    /** 探针是靠 loader entry 的包名匹配上的（入口没导出可用的 name）。 */
    matchedBy?: 'entry' | string
    /** loader entry 声明的包名，匹配到目标时写入。 */
    entryName?: string
    /** 匹配到目标时 fiber 自己原来的名字（缺 name 导出时会是祖先 fiber 名）。 */
    fiberName?: string
    /** plugin/name-mismatch：entry 包名与 fiber 名不一致。 */
    entry?: string
    fiber?: string
    error?: string
    ok?: boolean
    mode?: string
    statePreserved?: boolean
    stateBefore?: unknown
    stateAfter?: unknown
    stateError?: string
    services?: string[]
    id?: string
    steps?: Array<{ name: string; status: string; error?: string; durationMs?: number }>
    events?: string[]
    /** 探针跳过的双参数事件（如 session/event）：它无法构造真实 session。 */
    skipped?: string[]
    errors?: string[]
    durationMs?: number
    tools?: Array<{ name: string; status: string; error?: string; result?: unknown }>
  }
}

export interface RealDshResult {
  ledger: EffectLedger
  /** 由插件真实订阅的事件自动生成的冒烟场景结果。 */
  scenarios: ScenarioResult[]
  /** 用户显式选择的场景的真实执行结果（来自 --scenario YAML）。 */
  explicitScenarios: ScenarioResult[]
  events: DshEvent[]
  stdout: string
  stderr: string
  dshVersion: string
  tempDir: string
  kept: boolean
  /** --sandbox 但没有任何隔离后端时，这里记录降级原因。 */
  sandboxFallback?: string
  /** 实际生效的隔离方式描述（例如 docker · node:22 · 只读挂载）。 */
  sandboxDescription?: string
  /** 实际生效的隔离后端；未使用沙箱时为 best-effort。 */
  isolationBackend?: 'docker' | 'podman' | 'wsl' | 'bwrap' | 'best-effort' | 'none'
  /** 沙箱内实际的 node 版本（best-effort 时与宿主一致）。 */
  sandboxNode?: string
  /** 想要的隔离后端与实际生效的不一致时，这里记录原因。 */
  isolationDowngrade?: string
  /** 测试 profile 用的模板，以及它给不了哪些 inject 的服务。 */
  templateFit?: TemplateFit
  /** 实际运行的 Node 版本与来源（矩阵里每个 DSH 版本可能不同）。 */
  nodeVersion?: string
  nodeSource?: 'current' | 'env' | 'npx' | 'sandbox'
  /** 该 DSH 版本声明的 engines.node。 */
  dshEnginesNode?: string
  /** 服务闭包：模板之外要追加的 provider 包。 */
  serviceClosure?: ServiceClosure
  /** 服务闭包失败原因（索引生成失败等）。 */
  serviceClosureNote?: string
  /**
   * 依赖里从本地 workspace 构建安装的包（同版本还没发到 npm）。
   *
   * 直接链接插件目录时，依赖由 profile 的 pnpm 从 registry 解析；发布前跑
   * 本地插件，`@dshq/core@0.2.0` 这种版本在 registry 上不存在，`pnpm add`
   * 会 404，插件根本装不上。这里记录哪些依赖被指到了本地 tarball。
   */
  workspaceDeps?: string[]
  /** probe 在插件树 settle 后检查到的服务可用性。 */
  serviceStates?: Array<{ name: string; available: boolean }>
  /** 四层阶梯的逐服务决策（L1 base / L2 单包 / L3 bundle / L4 fake）。 */
  serviceLayers?: LayeredResolution
  /** compose：整组运行时每个插件的独立台账（按 manifest name）。 */
  bundleLedgers?: Record<string, EffectLedger>
  /** compose：整组里加载失败或未进入 active 的插件。 */
  bundleFailures?: Array<{ plugin: string; message: string }>
}

let node24Cache: string | undefined

function requireFromHere(): NodeJS.Require {
  return createRequire(import.meta.url)
}

export function resolveProbeDir(): string {
  try {
    const require = requireFromHere()
    return path.dirname(require.resolve('@dshq/probe/package.json'))
  } catch {
    // fall through to the monorepo layout
  }
  const local = fileURLToPath(new URL('../../probe', import.meta.url))
  if (existsSync(path.join(local, 'package.json'))) return local
  throw new Error('@dshq/probe not found; install the workspace package or set DSHQ_PROBE_DIR')
}

export async function resolveNode24(): Promise<string> {
  if (node24Cache) return node24Cache
  const resolved = await resolveNodeForRange('>=24.9.0')
  node24Cache = resolved.bin
  return resolved.bin
}

async function probeDshCommand(command: string): Promise<DshCommand | undefined> {
  if (!existsSync(command)) return undefined
  const probe = await execa(command, ['--version'], {
    reject: false,
    timeout: 30_000,
    windowsHide: true,
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(command),
  })
  const reported = probe.stdout?.trim() ?? ''
  if (probe.exitCode !== 0 || !/\d+\.\d+/.test(reported)) return undefined
  return { command, args: [], version: reported, source: 'custom' }
}

/**
 * Best-effort discovery of the DeepSeek Harness desktop app's bundled `dsh`.
 * The desktop app ships `resources/runtime/cli/bin/dsh.cmd`, which runs the same
 * harness through its bundled Electron-as-Node runtime.
 */
export async function findDesktopDsh(): Promise<string | undefined> {
  const candidates: string[] = []
  const appData = process.env.APPDATA
  const localAppData = process.env.LOCALAPPDATA

  if (process.platform === 'win32') {
    // Resolve the Start Menu shortcut once; it points at "<install>/DeepSeek Harness.exe".
    const shortcut = appData
      ? path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'DeepSeek Harness.lnk')
      : undefined
    if (shortcut && existsSync(shortcut)) {
      const resolved = await execa(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$s=(New-Object -COM WScript.Shell).CreateShortcut('${shortcut.replace(/'/g, "''")}'); if ($s.TargetPath) { $s.TargetPath }`,
        ],
        { reject: false, timeout: 20_000, windowsHide: true },
      )
      const target = resolved.stdout?.trim()
      if (target) candidates.push(path.join(path.dirname(target), 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
    for (const root of [localAppData && path.join(localAppData, 'Programs'), 'C:\\Program Files', 'E:\\Harness', 'D:\\Harness']) {
      if (root) candidates.push(path.join(root, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
      if (root) candidates.push(path.join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

/**
 * 读取底座模板实际加载的插件包名集合（解析模板 bundle 的 cordis.patch.yml），
 * 用于过滤服务闭包——模板已有的包不能重复加载，否则 Cordis 抛重复注册。
 */
async function readBaseBundlePackages(
  template: ProfileTemplate,
  dshVersion: string,
  cacheRoot: string,
): Promise<Set<string>> {
  const out = new Set<string>()
  const bundlePackages = [dshBasePackageFor(template), ...(templateExtras(template) ?? [])]
  for (const bundle of bundlePackages) {
    const patchFile = path.join(
      cacheRoot,
      `dsh-${dshVersion}`,
      'node_modules',
      bundle,
      'cordis.patch.yml',
    )
    try {
      const text = await readFile(patchFile, 'utf8')
      for (const match of text.matchAll(/name:\s*['"]?(@deepseek-ai\/[\w-]+)['"]?/g)) {
        out.add(match[1])
      }
    } catch {
      // 解析不到就不过滤，让运行时自己报
    }
  }
  return out
}

function dshBasePackageFor(template: ProfileTemplate): string {
  return template === 'sdk-minimal'
    ? '@deepseek-ai/dsh-sdk-minimal'
    : '@deepseek-ai/dsh-base'
}

function templateExtras(template: ProfileTemplate): string[] {
  switch (template) {
    case 'web':
      return ['@deepseek-ai/dsh-web-app']
    case 'headless':
      return ['@deepseek-ai/dsh-headless']
    case 'acp':
      return ['@deepseek-ai/dsh-acp-app']
    case 'sdk':
      return ['@deepseek-ai/dsh-sdk-app']
    default:
      return []
  }
}

/**
 * 宿主实际生效的 npm registry。
 *
 * 沙箱里 `dsh plugin add` 是一次真实 pnpm 安装，容器默认走 registry.npmjs.org。
 * 国内网络对它经常 ERR_SOCKET_TIMEOUT，而用户本机通常已经配了镜像；
 * 让沙箱沿用同一份配置，既快也避免「本机能装、体检装不上」的假失败。
 */
async function readHostRegistry(): Promise<string | undefined> {
  if (process.env.DSHQ_NPM_REGISTRY) return process.env.DSHQ_NPM_REGISTRY
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  try {
    const result = await execa(npm, ['config', 'get', 'registry'], {
      reject: false,
      timeout: 20_000,
      windowsHide: true,
      shell: process.platform === 'win32',
    })
    const registry = (result.stdout ?? '').trim()
    return /^https?:\/\//.test(registry) ? registry : undefined
  } catch {
    return undefined
  }
}

async function readInstalledDshVersion(dshRoot: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(
      await readFile(
        path.join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
        'utf8',
      ),
    ) as { version?: string }
    return manifest.version
  } catch {
    return undefined
  }
}

async function resolveNodeForDshVersion(
  version: string,
  cacheRoot: string,
): Promise<{ bin: string; version: string; source: 'current' | 'env' | 'npx' }> {
  const range = await readDshEnginesNode(version, cacheRoot)
  return resolveNodeForRange(range)
}

export async function ensureDshCommand(options: DoctorOptions): Promise<DshCommand> {
  const version = options.dshVersion ?? process.env.DSHQ_DSH_VERSION ?? DEFAULT_DESKTOP_VERSION

  // 1. An explicitly named dsh executable (desktop app shim, PATH shim, ...).
  const explicitCommand = options.dshCommand ?? process.env.DSHQ_DSH_COMMAND
  if (explicitCommand) {
    const probed = await probeDshCommand(explicitCommand)
    if (!probed) throw new Error(`dsh command not found or not runnable: ${explicitCommand}`)
    return probed
  }

  // 2. A path to @deepseek-ai/dsh/lib/bin.js.
  if (options.dshBin) {
    const node = await resolveNode24()
    return { command: node, args: [options.dshBin], version, source: 'custom' }
  }

  // 3. An existing install in the dshq cache.
  const cacheRoot =
    options.dshCacheDir ??
    process.env.DSHQ_DSH_CACHE ??
    path.join(os.homedir(), '.dshq', 'dsh-cache')
  const dshRoot = path.join(cacheRoot, `dsh-${version}`)
  const bin = path.join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const marker = path.join(dshRoot, '.dshq-installed')
  if (existsSync(bin)) {
    const installed = await readInstalledDshVersion(dshRoot)
    if (!installed || installed === version) {
      const node = await resolveNodeForDshVersion(version, cacheRoot)
      const enginesNode = await readDshEnginesNode(version, cacheRoot)
      // 老缓存没有完成标记：版本匹配就补一个，避免下次半成品误用。
      if (!existsSync(marker)) await writeFile(marker, '', 'utf8').catch(() => {})
      return {
        command: node.bin,
        args: [bin],
        version,
        source: 'cache',
        nodeVersion: node.version,
        nodeSource: node.source,
        ...(enginesNode ? { dshEnginesNode: enginesNode } : {}),
      }
    }
    // 目录名与真实版本不一致：清掉重装，绝不静默用错版本。
    await rm(dshRoot, { recursive: true, force: true })
  }

  // 4. A real DSH already on the machine: PATH first, then the desktop app.
  const pathProbe = await probeDshCommand(process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
  if (pathProbe && (!options.dshVersion || pathProbe.version === options.dshVersion)) {
    return pathProbe
  }
  const desktop = await findDesktopDsh()
  if (desktop) {
    const probed = await probeDshCommand(desktop)
    if (probed && (!options.dshVersion || probed.version === options.dshVersion)) {
      return { ...probed, source: 'desktop' }
    }
  }

  // 5. `auto` never downloads; it explains how to point dshq at an existing DSH.
  if (options.runtime === 'auto') {
    throw new Error(
      'no real DSH found. Point dshq at one with --dsh-command <dsh.cmd>, set DSHQ_DSH_COMMAND, or use --real to install @deepseek-ai/dsh into the dshq cache.',
    )
  }

  // 6. `dsh` installs the requested version into the cache.
  await mkdir(cacheRoot, { recursive: true })
  // 目录级锁：并发矩阵腿只有一个在装，其余等待，避免写坏半成品。
  const lockFile = path.join(cacheRoot, `.dsh-${version}.lock`)
  const deadline = Date.now() + 15 * 60_000
  let lock: Awaited<ReturnType<typeof open>> | undefined
  while (!lock) {
    try {
      lock = await open(lockFile, 'wx')
    } catch {
      if (Date.now() > deadline) {
        throw new Error(`等待安装锁超时：${lockFile}（另一个 dshq 进程正在安装 ${version}）`)
      }
      await sleep(1000)
      if (existsSync(bin) && (await readInstalledDshVersion(dshRoot)) === version) {
        const node = await resolveNodeForDshVersion(version, cacheRoot)
        return {
          command: node.bin,
          args: [bin],
          version,
          source: 'cache',
          nodeVersion: node.version,
          nodeSource: node.source,
        }
      }
    }
  }

  let enginesNode: string | undefined
  try {
    // 半成品目录不能复用。
    await rm(dshRoot, { recursive: true, force: true })
    await mkdir(dshRoot, { recursive: true })
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const install = await execa(
      npm,
      ['install', '--prefix', dshRoot, '--no-audit', '--no-fund', `@deepseek-ai/dsh@${version}`],
      {
        reject: false,
        timeout: 900_000,
        all: true,
        windowsHide: true,
        env: { ...process.env, npm_config_engine_strict: 'false' },
      },
    )
    if (install.exitCode !== 0) {
      await rm(dshRoot, { recursive: true, force: true }).catch(() => {})
      throw new Error(
        `failed to install @deepseek-ai/dsh@${version}:\n${(install.all ?? '').slice(-2000)}`,
      )
    }
    if (!existsSync(bin)) {
      await rm(dshRoot, { recursive: true, force: true }).catch(() => {})
      throw new Error(`DSH install finished but ${bin} is missing`)
    }
    const installed = await readInstalledDshVersion(dshRoot)
    enginesNode = await readDshEnginesNode(version, cacheRoot)
    if (installed && installed !== version) {
      await rm(dshRoot, { recursive: true, force: true }).catch(() => {})
      throw new Error(`安装得到的版本是 ${installed}，与请求的 ${version} 不一致`)
    }
    await writeFile(marker, '', 'utf8')
    const node = await resolveNodeForDshVersion(version, cacheRoot)
    enginesNode = enginesNode ?? (await readDshEnginesNode(version, cacheRoot))
    return {
      command: node.bin,
      args: [bin],
      version,
      source: 'cache',
      nodeVersion: node.version,
      nodeSource: node.source,
      ...(enginesNode ? { dshEnginesNode: enginesNode } : {}),
    }
  } finally {
    await lock.close().catch(() => {})
    await unlink(lockFile).catch(() => {})
  }
}

async function runDshCli(
  command: DshCommand,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number },
): Promise<{ stdout: string; stderr: string }> {
  const result = await execa(command.command, [...command.args, ...args], {
    cwd: options.cwd,
    env: options.env,
    timeout: options.timeoutMs ?? 120_000,
    reject: false,
    all: true,
    windowsHide: true,
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(command.command),
  })
  if (result.exitCode !== 0) {
    const how = result.timedOut
      ? `timed out (${Math.round((options.timeoutMs ?? 120_000) / 1000)}s)`
      : `failed (${result.exitCode})`
    throw new Error(`dsh ${args.join(' ')} ${how}:\n${(result.all ?? '').slice(-2000)}`)
  }
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

/**
 * 把插件从 profile 的 `dsh.profile.bundles` 里移除，只保留 patch 的显式 insert。
 *
 * `dsh plugin add` 对声明了 `dsh.bundle` 的包会自动追加一条 bundle，导致插件
 * 在组合配置里出现两次；重复加载会让 HMR 重启失败。包本身仍留在
 * `node_modules`，所以 patch 里的 `name` 依然能解析。
 */
async function removeBundleFromProfile(
  home: string,
  profile: string,
  packageName: string,
): Promise<void> {
  const manifestPath = path.join(home, 'profiles', profile, 'package.json')
  try {
    const raw = await readFile(manifestPath, 'utf8')
    const manifest = JSON.parse(raw) as {
      dsh?: { profile?: { bundles?: string[] } }
    }
    const bundles = manifest.dsh?.profile?.bundles
    if (!Array.isArray(bundles) || !bundles.includes(packageName)) return
    manifest.dsh!.profile!.bundles = bundles.filter((name) => name !== packageName)
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  } catch {
    // profile 清单不可读或格式不同：交给 DSH 自己处理，不阻断体检。
  }
}

/**
 * pnpm 的进度行会淹没真正的错误（`Progress: resolved 639, …` 一次几百行，
 * 还有整行的 `++++` 进度条），截断后只剩进度看不出失败原因。
 * 先去掉进度/填充行，再从错误行和两个流的尾部拼出摘要。
 */
function summarizePnpmOutput(stderr: string, stdout: string): string {
  const clean = (text: string) =>
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .filter((line) => !/^(Progress:|Packages:|Scope:|Lockfile is up to date)/.test(line))
      .filter((line) => !/^[+\-=#·.\s]+$/.test(line))
  const interesting = (lines: string[]) =>
    lines.filter((line) => /error|failed|fatal|ERR_|EACCES|ENOENT|ELIFECYCLE|dsh:/i.test(line))
  const err = clean(stderr)
  const out = clean(stdout)
  const picked = [
    ...interesting(err).slice(-20),
    ...err.slice(-25),
    ...interesting(out).slice(-10),
    ...out.slice(-10),
  ]
  const text = [...new Set(picked)].join('\n')
  return (text || stderr || stdout).slice(-2000)
}

/**
 * 把目录打成 tarball（npm tarball 布局：package/）。
 *
 * 先试 `npm pack`（尊重 files 字段）；不行再自己复制+tar——`npm pack` 会跑
 * prepare（--ignore-scripts 拦不住它），已安装的包没有源码，prepare 里的
 * 构建必然失败。
 */
async function packDirectory(
  dir: string,
  name: string,
  version: string,
  outDir: string,
): Promise<string | undefined> {
  try {
    await mkdir(outDir, { recursive: true })
    const result = await execa(
      'npm',
      ['pack', '--pack-destination', outDir, '--json'],
      {
        cwd: dir,
        reject: false,
        timeout: 180_000,
        windowsHide: true,
        shell: process.platform === 'win32',
        env: { ...process.env, npm_config_ignore_scripts: 'true' },
      },
    )
    if (result.exitCode === 0) {
      const parsed = JSON.parse(result.stdout || '[]') as Array<{ filename?: string }>
      const filename = parsed[0]?.filename
      if (filename) {
        const tarball = path.join(outDir, filename)
        if (existsSync(tarball)) return tarball
      }
    }
  } catch {
    // 落到下面自己打包。
  }
  try {
    const stagingRoot = path.join(outDir, `stage-${hash(`${dir}:${Date.now()}`)}`)
    const packageDir = path.join(stagingRoot, 'package')
    await rm(stagingRoot, { recursive: true, force: true })
    await cp(dir, packageDir, {
      recursive: true,
      filter: (src) => {
        const base = path.basename(src)
        return base !== 'node_modules' && base !== '.git'
      },
    })
    const safeName = name.replace(/^@/, '').replace(/[/\\]/g, '-')
    const tarballName = `${safeName}-${version || '0.0.0'}.tgz`
    const tarball = path.join(outDir, tarballName)
    await execa('tar', ['-czf', tarballName, '-C', stagingRoot, 'package'], {
      cwd: outDir,
      reject: false,
      timeout: 180_000,
      windowsHide: true,
    })
    return existsSync(tarball) ? tarball : undefined
  } catch {
    return undefined
  }
}

interface WorkspacePackage {
  name: string
  version: string
  dir: string
  dependencies: Record<string, string>
}

/** 向上找 workspace 根；npm workspaces 和 pnpm-workspace.yaml 都认。 */
export async function findWorkspaceRoot(
  startDir: string,
): Promise<{ root: string; patterns: string[] } | undefined> {
  let dir = path.resolve(startDir)
  const stop = path.parse(dir).root
  for (;;) {
    const patterns: string[] = []
    try {
      const manifest = JSON.parse(
        await readFile(path.join(dir, 'package.json'), 'utf8'),
      ) as { workspaces?: string[] | { packages?: string[] } }
      if (Array.isArray(manifest.workspaces)) patterns.push(...manifest.workspaces)
      else if (Array.isArray(manifest.workspaces?.packages)) {
        patterns.push(...manifest.workspaces.packages)
      }
    } catch {
      // 没有 package.json 就继续向上。
    }
    try {
      const parsed = parseYaml(
        await readFile(path.join(dir, 'pnpm-workspace.yaml'), 'utf8'),
      ) as { packages?: unknown } | null
      if (Array.isArray(parsed?.packages)) {
        patterns.push(
          ...parsed.packages.filter((item): item is string => typeof item === 'string'),
        )
      }
    } catch {
      // 没有 pnpm-workspace.yaml。
    }
    if (patterns.length) return { root: dir, patterns }
    if (dir === stop) return undefined
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/** 展开 workspace 的所有包（名字 → 目录/版本/依赖）。 */
export async function readWorkspacePackages(
  root: string,
  patterns: string[],
): Promise<Map<string, WorkspacePackage>> {
  const packages = new Map<string, WorkspacePackage>()
  let dirs: string[] = []
  try {
    dirs = await fg(patterns.filter((item) => !item.includes('node_modules')), {
      cwd: root,
      absolute: true,
      onlyDirectories: true,
      ignore: ['**/node_modules/**'],
    })
  } catch {
    return packages
  }
  for (const dir of dirs) {
    try {
      const manifest = JSON.parse(
        await readFile(path.join(dir, 'package.json'), 'utf8'),
      ) as {
        name?: string
        version?: string
        dependencies?: Record<string, string>
        optionalDependencies?: Record<string, string>
      }
      if (!manifest.name) continue
      packages.set(manifest.name, {
        name: manifest.name,
        version: manifest.version ?? '0.0.0',
        dir,
        dependencies: {
          ...manifest.dependencies,
          ...manifest.optionalDependencies,
        },
      })
    } catch {
      // 不是包目录（例如空目录），跳过。
    }
  }
  return packages
}

/**
 * 插件依赖里能在本地 workspace 找到、且版本满足声明的包（含传递依赖）。
 *
 * 场景：发布前用本地插件跑真实模式。插件声明 `@dshq/core@0.2.0`，但 0.2.0
 * 还没发到 npm，profile 里的 pnpm 只会去 registry 解析，直接 404。这里把
 * 这些依赖指到本地构建出的 tarball（profile 的 pnpm.overrides），安装才成立。
 */
export function workspaceSiblingDeps(
  pluginName: string,
  dependencies: Record<string, string>,
  siblings: Map<string, WorkspacePackage>,
): WorkspacePackage[] {
  const result = new Map<string, WorkspacePackage>()
  const queue: Array<Record<string, string>> = [dependencies]
  while (queue.length) {
    const deps = queue.shift()!
    for (const [name, spec] of Object.entries(deps)) {
      if (result.has(name) || name === pluginName) continue
      const sibling = siblings.get(name)
      if (!sibling) continue
      // 只接管标准 semver 范围；file:/link:/workspace: 交给 pnpm 自己处理。
      if (!semver.validRange(spec, { includePrerelease: true })) continue
      if (!semver.satisfies(sibling.version, spec, { includePrerelease: true })) {
        continue
      }
      result.set(name, sibling)
      queue.push(sibling.dependencies)
    }
  }
  return [...result.values()]
}

/**
 * 把本地 workspace 依赖写进 profile 的 `pnpm.overrides`。
 *
 * pnpm 在 profile 目录里解析依赖，overrides 是它唯一认的全局改写点
 * （pnpm 9 从 profile 的 package.json 读；沙箱运行时用的就是 pnpm 9）。
 * 值用相对 profile 的 `file:` 路径，宿主和沙箱内两种路径都成立。
 */
export async function writeProfileOverrides(
  home: string,
  profile: string,
  overrides: Map<string, string>,
  toInner: (hostPath: string) => string,
  innerPaths: boolean,
): Promise<void> {
  if (!overrides.size) return
  const profileDir = path.join(home, 'profiles', profile)
  const innerProfile = toInner(profileDir).replace(/\\/g, '/')
  const manifestPath = path.join(profileDir, 'package.json')
  let manifest: Record<string, unknown> = {}
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
  } catch {
    await mkdir(profileDir, { recursive: true })
  }
  const pnpm =
    typeof manifest.pnpm === 'object' && manifest.pnpm
      ? (manifest.pnpm as Record<string, unknown>)
      : {}
  const existing =
    typeof pnpm.overrides === 'object' && pnpm.overrides
      ? (pnpm.overrides as Record<string, string>)
      : {}
  const values: Record<string, string> = { ...existing }
  for (const [name, tarball] of overrides) {
    const target = toInner(tarball).replace(/\\/g, '/')
    const relative = innerPaths
      ? path.posix.relative(innerProfile, target)
      : path.relative(profileDir, tarball)
    values[name] = `file:${relative.split(path.sep).join('/')}`
  }
  manifest.pnpm = { ...pnpm, overrides: values }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

/**
 * 把插件打成 tarball，供 `dsh plugin add <tarball>` 安装。
 *
 * 直接链接目录会让插件待在 profile 之外，`@deepseek-ai/*` 解析不到，
 * 真实模式就会误报 "did not reach active"。打 tarball 后 pnpm 把它装进
 * profile 的 node_modules，和用户从 npm 安装的解析路径一致。
 *
 * 顺带把依赖里未发布的 workspace 包也打出来（见 `workspaceSiblingDeps`）。
 * 打包失败（例如没有 npm、目录不可写）时退回原目录，让真实模式照常尝试。
 */
async function packPluginForInstall(
  analysis: PluginAnalysis,
  tempDir: string,
  cache?: Map<string, string>,
): Promise<{ arg: string; overrides: Map<string, string> }> {
  const pluginDir = analysis.manifest.path
  const outDir = path.join(tempDir, 'pack')
  const tarball = await packDirectory(
    pluginDir,
    analysis.manifest.name,
    analysis.manifest.version ?? '0.0.0',
    outDir,
  )
  const overrides = new Map<string, string>()
  try {
    const workspace = await findWorkspaceRoot(pluginDir)
    if (workspace) {
      const siblings = await readWorkspacePackages(workspace.root, workspace.patterns)
      let dependencies: Record<string, string> = {}
      try {
        const raw = JSON.parse(
          await readFile(path.join(pluginDir, 'package.json'), 'utf8'),
        ) as {
          dependencies?: Record<string, string>
          optionalDependencies?: Record<string, string>
        }
        dependencies = { ...raw.dependencies, ...raw.optionalDependencies }
      } catch {
        dependencies = analysis.manifest.dependencies ?? {}
      }
      for (const sibling of workspaceSiblingDeps(
        analysis.manifest.name,
        dependencies,
        siblings,
      )) {
        const key = `${sibling.dir}@${sibling.version}`
        let packed = cache?.get(key)
        if (!packed) {
          packed = await packDirectory(sibling.dir, sibling.name, sibling.version, outDir)
          if (packed && cache) cache.set(key, packed)
        }
        if (packed) overrides.set(sibling.name, packed)
      }
    }
  } catch {
    // workspace 探测失败不影响正常安装；依赖解析失败时报告里会看到真实错误。
  }
  return { arg: tarball ?? pluginDir, overrides }
}

function builtEntry(analysis: PluginAnalysis): string {
  const main = analysis.manifest.main ?? analysis.manifest.module
  if (!main) {
    throw new Error('real DSH requires package.json main/module pointing to a built JS entry')
  }
  const absolute = path.resolve(analysis.manifest.path, main)
  if (!fileExists(absolute)) {
    throw new Error(`real DSH entry not found: ${absolute}`)
  }
  if (!/\.(mjs|cjs|js)$/i.test(absolute)) {
    throw new Error(
      `real DSH requires a built JS entry, got ${absolute}. Build the plugin first (tsc/tsup/rollup).`,
    )
  }
  return absolute
}

function effectKind(label: string): EffectKind {
  if (label.includes('tools.register')) return 'tool'
  if (label.includes('ctx.on') || label.includes('ctx.once')) return 'event'
  if (label.includes('command')) return 'command'
  if (label.includes('provide') || label.includes('ctx.set')) return 'service'
  if (label.includes('slot')) return 'ui'
  if (label.includes('plugin')) return 'plugin'
  return 'config'
}

async function readEvents(file: string): Promise<DshEvent[]> {
  try {
    const raw = await readFile(file, 'utf8')
    const events: DshEvent[] = []
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        events.push(JSON.parse(line) as DshEvent)
      } catch {
        // A partially written line is expected while the process is alive.
      }
    }
    return events
  } catch {
    return []
  }
}

export function buildRealLedger(
  events: DshEvent[],
  target: string,
  killAt: number,
  stderr = '',
): EffectLedger {
  const snapshots = events.filter((event) => event.type === 'plugin/snapshot')
  const active = snapshots.find((event) => event.data?.state === 'active')
  const failed = snapshots.find((event) => event.data?.state === 'failed')
  const disposed = [...snapshots].reverse().find((event) => event.data?.state === 'disposed')
  // 插件自己开始加载的那一刻。probe/load 是探针启动时间，比目标插件 apply()
  // 早得多——用它会把这个插件的耗时算上整个宿主启动。
  const loading = snapshots.find((event) => event.data?.state === 'loading')
  const probeLoad = events.find((event) => event.type === 'probe/load')
  const processExit = [...events].reverse().find((event) => event.type === 'process/exit')

  const effects = active?.data?.effects ?? []
  const finalEffects = disposed?.data?.effects ?? []
  const activeAt = active?.t ?? 0
  const disposedAt = disposed?.t ?? 0

  const records: EffectRecord[] = effects.map((label, index) => ({
    id: `real_${hash(`${target}:${label}:${index}`)}`,
    pluginId: target,
    kind: effectKind(label),
    target: label,
    createdAt: activeAt,
    revertedAt: disposed && !finalEffects.includes(label) ? disposedAt : undefined,
    leaked: disposed ? finalEffects.includes(label) : false,
    evidenceStrength: 'observed',
  }))

  // 真实快照只有 effect 标签（`tools.register()`），没有注册参数：
  // 插件注册两个不同的工具会得到两个一模一样的标签，标签无法区分
  // 「重复注册」和「注册了两个东西」。真正的同名重复注册 DSH 自己会抛
  // "already registered" 并把插件打成 failed（上面的 errors 已覆盖），
  // 所以真实模式不做标签级重复判定，只保留能看到名字的 mock 模式的检测。
  const duplicateRegistrations: string[] = []

  // 运行过程中才注册、直到 dispose 仍然存在的 effect 也是真实泄漏；active
  // 快照里没有它们，不能只依赖静态扫描。
  const lateEffects = disposed
    ? finalEffects.filter((label) => !effects.includes(label))
    : []
  const lateRecords: EffectRecord[] = lateEffects.map((label, index) => ({
    id: `real_late_${hash(`${target}:${label}:${index}`)}`,
    pluginId: target,
    kind: effectKind(label),
    target: label,
    createdAt: disposedAt,
    leaked: true,
    evidenceStrength: 'observed',
  }))

  const errors: string[] = []
  if (failed && !active) {
    const detail = String(failed.data?.error ?? '').trim()
    // 失败快照经常没有 error 文本（cordis 只在 stderr 里打真实原因），
    // 用 stderr 里最能说明问题的一行补上，避免清一色 "unknown error"。
    const message =
      detail && detail !== 'unknown error' ? detail : stderrExcerpt(stderr) || 'unknown error'
    errors.push(`plugin failed to activate: ${message}`)
    if (stderr.trim()) errors.push(stderr.trim().split(/\r?\n/).slice(-5).join('\n'))
  }
  if (active && !disposed) errors.push('no dispose snapshot observed')

  // loadTimeMs 只统计「插件自己从 loading 到 active」这一段。
  //
  // 旧实现用 `active.t - probeLoad.t`，而 probe/load 写在探针启动时，于是这个
  // 数字包含了探针注入 → Cordis 启动 → 整棵宿主插件树加载 → 目标插件 apply。
  // 实测：costacean 报 4419ms，但同一份事件里 loading +1676ms、active +1689ms，
  // 插件自身只有 13ms。口径不对会让所有真实插件都超预算。
  const loadStart = loading?.t ?? probeLoad?.t
  const loadTimeMs = active && loadStart ? Math.max(0, active.t - loadStart) : 0
  // 没有 loading 快照时（老探针）退回旧口径，但标记出来，避免把宿主启动算成插件耗时。
  const loadTimeIncludesHostBoot = !loading && Boolean(active && probeLoad)

  // 探针看到 `root` fiber 却匹配不到目标：入口没有导出 `name`，Cordis 用 root
  // 命名。插件其实加载了，只是按名字找不到。
  //
  // 现在探针会读 loader entry 的包名（`options.name`）来识别目标，缺 `name`
  // 导出的插件也能正常观测到并判定为 active，所以这里不再靠「看到 root」推断。
  // 缺 `name` 导出改由静态规则 `lifecycle/missing-name-export` 单独报告。

  return {
    records: [...records, ...lateRecords],
    loadOrder: [...effects, ...lateEffects],
    unloadOrder: [...effects, ...lateEffects].reverse(),
    duplicateRegistrations,
    loadTimeMs,
    ...(loadTimeIncludesHostBoot ? { loadTimeIncludesHostBoot: true } : {}),
    unloadTimeMs: processExit && killAt ? Math.max(0, processExit.t - killAt) : 0,
    activated: active ? [target] : [],
    deactivated: disposed ? [target] : [],
    errors,
  }
}

/** 从 stderr 里挑最能说明问题的一行（优先 duplicate/already/error 关键词）。 */
function stderrExcerpt(text: string): string {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
  const hit = lines.find((line) =>
    /already|duplicate|conflict|registered|exists|waiting for service/i.test(line),
  )
  const errorLine = lines.find((line) => /\berror\b/i.test(line))
  const picked = [hit, errorLine].filter((line): line is string => Boolean(line))
  return (picked.length ? picked : lines.slice(-5)).slice(0, 4).join('\n')
}

/**
 * 把 compose 的每个插件台账合并成一份整组台账：只保留跨插件的重复注册
 * （同一 pluginId 自己重复是单插件问题，由 doctor 负责）。
 */
function mergeBundleLedgers(ledgers: Record<string, EffectLedger>): EffectLedger {
  const records = Object.values(ledgers).flatMap((ledger) => ledger.records)
  // 跨插件的「同名重复注册」只能靠注册参数判断；真实快照只有
  // `tools.register()` 这类标签，两个插件各注册一个工具就会误报。
  // 同名工具真正撞车时 DSH 会抛 already registered（激活失败），
  // 所以这里不按标签做跨插件判定。
  const duplicateRegistrations: string[] = []
  const all = Object.values(ledgers)
  return {
    records,
    loadOrder: all.flatMap((ledger) => ledger.loadOrder),
    unloadOrder: all.flatMap((ledger) => ledger.unloadOrder),
    duplicateRegistrations,
    loadTimeMs: Math.max(0, ...all.map((ledger) => ledger.loadTimeMs)),
    unloadTimeMs: Math.max(0, ...all.map((ledger) => ledger.unloadTimeMs)),
    activated: all.flatMap((ledger) => ledger.activated),
    deactivated: all.flatMap((ledger) => ledger.deactivated),
    errors: all.flatMap((ledger) => ledger.errors),
    ...(all.some((ledger) => ledger.stubs?.length)
      ? {
          stubs: [
            ...new Set(all.flatMap((ledger) => ledger.stubs ?? [])),
          ].sort(),
        }
      : {}),
  }
}

async function killTree(pid: number | undefined): Promise<void> {
  if (!pid) return
  if (process.platform === 'win32') {
    await execa('taskkill', ['/PID', String(pid), '/T', '/F'], {
      reject: false,
      timeout: 15_000,
      windowsHide: true,
    }).catch(() => {})
    return
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // already gone
    }
  }
  await sleep(1200)
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // already gone
  }
}

/**
 * A probe snapshot can carry the plugin's own name (`dshq`), the package name
 * (`@dshq/dsh-plugin`), or a scoped path. Accept any of them.
 */
function matchesTargetNames(analysis: PluginAnalysis): Set<string> {
  return new Set(
    [analysis.pluginName, analysis.manifest.name, analysis.manifest.name.split('/').pop()].filter(
      Boolean,
    ) as string[],
  )
}

function makeTargetMatcher(analysis: PluginAnalysis): (name: string | undefined) => boolean {
  const candidates = matchesTargetNames(analysis)
  return (name) => Boolean(name && candidates.has(name))
}

/** 超过一天的 dshq-real-* 调试目录顺手清掉；正在用的（新建）不受影响。 */
async function sweepStaleTempDirs(): Promise<void> {
  const root = os.tmpdir()
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  let names: string[] = []
  try {
    names = await readdir(root)
  } catch {
    return
  }
  for (const name of names) {
    if (!name.startsWith('dshq-real-')) continue
    const dir = path.join(root, name)
    try {
      const info = await stat(dir)
      if (!info.isDirectory() || info.mtimeMs >= cutoff) continue
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
    } catch {
      // 清不掉（被杀进程的句柄还没释放）就留到下一次
    }
  }
}

export async function runRealDsh(
  analysis: PluginAnalysis,
  options: DoctorOptions,
  bundle: PluginAnalysis[] = [],
): Promise<RealDshResult> {
  const analyses = bundle.length ? [analysis, ...bundle] : [analysis]
  const multi = analyses.length > 1
  for (const item of analyses) builtEntry(item)
  // Cordis labels the fiber with the plugin's exported `name`, which usually
  // differs from the package name. The probe filters on that label.
  const targetName = analysis.pluginName ?? analysis.manifest.name
  const matchesTarget = makeTargetMatcher(analysis)
  // 组合模式：任意一个目标插件的事件都算数；单插件时与 matchesTarget 等价。
  const bundleMatchers = analyses.map((item) => ({
    analysis: item,
    match: makeTargetMatcher(item),
    name: item.manifest.name,
  }))
  const matchesBundleTarget = (name: string | undefined): boolean =>
    bundleMatchers.some((entry) => entry.match(name))
  const scenarioEvents = multi
    ? []
    : [...new Set(analysis.registrations.events)].filter(
        (event) => !event.startsWith('internal/') && event !== 'dispose',
      )
  // 显式场景按 id 逐个执行，这样每个场景都能有自己的 trace 和断言结果。
  // 组合模式不做场景：场景绑定单个插件，组合只回答「一起装会不会打架」。
  const explicitScenarios = multi ? [] : (options.scenarios ?? [])
  const scenarioSpec = explicitScenarios.length
    ? explicitScenarios.map((scenario) => ({
        id: scenario.id,
        name: scenario.name ?? scenario.id,
        // 保留 tool/event 步骤：注册表里没识别到（例如运行期注册）时也要真实尝试，
        // 由执行结果决定是 missing 还是 ok，而不是静默过滤掉。
        steps: scenario.steps
          .filter((step) => step.type === 'tool' || step.type === 'event')
          .map((step) => ({
            type: step.type,
            name: step.name,
            args: step.args ?? {},
          })),
        assertions: scenario.assertions,
      }))
    : []
  const scenarioToolCalls = scenarioSpec.flatMap((scenario) =>
    scenario.steps.filter((step) => step.type !== 'event'),
  )
  // 执行环境：auto（默认）只在后端之间回退（Docker/Podman → WSL2+bwrap），
  // **绝不回退到宿主**；显式指定后端时缺后端直接报错；best-effort/none 表示
  // 用户明确接受不隔离。远程源由调用方设置 requireIsolation，没有后端就拒绝。
  const isolationMode = options.isolation ?? 'auto'
  let sandbox: SandboxRuntime | undefined
  let sandboxFallback: string | undefined =
    isolationMode === 'none'
      ? '用户显式选择不隔离（--isolation none）'
      : isolationMode === 'best-effort'
        ? '用户显式选择 best-effort（不隔离）'
        : undefined
  const wantsSandbox = isolationMode !== 'best-effort' && isolationMode !== 'none'
  if (wantsSandbox) {
    const explicit =
      isolationMode === 'docker' ? ('docker' as const) : isolationMode === 'wsl' ? ('wsl' as const) : undefined
    const availability = explicit
      ? await detectSandbox({ backend: explicit, timeoutMs: 20_000 })
      : await detectSandbox({ timeoutMs: 20_000 })
    if (availability.available && availability.backend) {
      sandbox = {
        backend: availability.backend,
        image: availability.image ?? 'node:22-bookworm-slim',
        workdir: '/work',
        distro: availability.distro,
        wslMode: availability.wslMode,
      }
    } else if (explicit) {
      const hint =
        explicit === 'docker'
          ? '请启动 Docker Desktop（或安装 Docker/Podman）后重试，也可以改用 WSL。'
          : '请确认已安装 WSL2、并在发行版里装好 bubblewrap 后重试，也可以改用 Docker。'
      throw new IsolationRefusedError(
        `隔离后端 ${explicit} 不可用：${availability.reason ?? '未检测到可用环境'}。${hint}`,
      )
    } else {
      sandboxFallback = availability.reason ?? '没有可用的隔离后端'
    }
  }

  // 远程不可信代码没有沙箱就不执行：拒绝比“尽力隔离”诚实。
  if (options.requireIsolation && !sandbox) {
    throw new IsolationRefusedError(
      `没有可用的隔离后端（Docker / Podman / WSL2+bwrap 均不可用）：${sandboxFallback ?? '未知原因'}。` +
        ' 远程插件会在本机以你的用户权限执行任意代码。请安装并启动 Docker Desktop，' +
        '或改用 --mode static 只做静态检查。',
    )
  }

  // 沙箱里自己装 DSH，宿主上的 ensureDshCommand 只会白装一份；这里只需要
  // 版本号，直接用请求的版本（没有就按桌面默认版本）。
  let command = sandbox
    ? {
        command: '',
        args: [] as string[],
        version:
          options.dshVersion ?? process.env.DSHQ_DSH_VERSION ?? DEFAULT_DESKTOP_VERSION,
        source: 'custom' as const,
        nodeSource: 'sandbox' as const,
      }
    : await ensureDshCommand(options)
  const timeoutMs = options.timeoutMs ?? 60_000
  const keep = options.keepTemp === true
  // --keep-temp 的目录和进程被强杀时留下的目录会一直堆在 tmp 里（每个几百 MB），
  // 每次开跑前顺手清掉超过 24 小时的，避免磁盘被历史调试目录吃满。
  await sweepStaleTempDirs()
  const tempDir = path.join(
    os.tmpdir(),
    `dshq-real-${hash(`${analyses.map((item) => item.manifest.path).join('|')}:${Date.now()}`)}`,
  )
  const home = path.join(tempDir, 'home')
  const eventFile = path.join(tempDir, 'events.jsonl')
  const patchFile = path.join(tempDir, 'dshq.patch.yml')
  const probeDir = path.join(tempDir, 'probe')
  const profile = `dshq-${hash(`${analyses.map((item) => item.manifest.name).join('|')}:${Date.now()}`)}`

  await mkdir(home, { recursive: true })
  await mkdir(probeDir, { recursive: true })
  const sourceProbe = resolveProbeDir()
  await writeFile(
    path.join(probeDir, 'package.json'),
    await readFile(path.join(sourceProbe, 'package.json'), 'utf8'),
    'utf8',
  )
  await writeFile(
    path.join(probeDir, 'index.js'),
    await readFile(path.join(sourceProbe, 'index.js'), 'utf8'),
    'utf8',
  )
  await writeFile(eventFile, '', 'utf8')

  // 沙箱内所有路径都挂在 job 目录下；WSL 用 tar 搬运，Docker 用 bind mount。
  let staging: SandboxStaging | undefined
  let innerHome = home
  let innerEventFile = eventFile
  let innerPatchFile = patchFile
  let innerProbeDir = probeDir
  if (sandbox) {
    staging = createStaging(sandbox, tempDir)
    // WSL 的 job 目录是 /tmp/dshq-job-xxx，Docker 是 /work；以 staging 为准。
    sandbox = { ...sandbox, workdir: staging.workdir }
    innerHome = staging.toInner(home)
    innerEventFile = staging.toInner(eventFile)
    innerPatchFile = staging.toInner(patchFile)
    innerProbeDir = staging.toInner(probeDir)
  }

  // 宿主配置的 npm registry。容器里默认走 registry.npmjs.org，国内网络常超时；
  // 用户本机配了镜像就应该沿用。DSHQ_NPM_REGISTRY 可显式覆盖。
  const hostRegistry = await readHostRegistry()
  const baseEnv = { ...process.env, DSH_HOME: innerHome }
  // 沙箱里不继承宿主环境：假 HOME、只带 locale/TZ，敏感变量（AWS_*、
  // GITHUB_TOKEN、SSH_AUTH_SOCK、npm token…）默认不可见。
  const sandboxEnv = {
    HOME: innerHome,
    DSH_HOME: innerHome,
    ...(process.env.LANG ? { LANG: process.env.LANG } : {}),
    ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
  }
  let templateFit: TemplateFit | undefined
  let serviceClosure: ServiceClosure | undefined
  let serviceLayers: LayeredResolution | undefined
  let serviceClosureNote: string | undefined
  let hmrFile: string | undefined
  let hmrOriginal: { content: string; atime: Date; mtime: Date } | undefined

  const restoreHmrFile = async () => {
    if (!hmrFile || !hmrOriginal) return
    const snapshot = hmrOriginal
    hmrOriginal = undefined
    try {
      await writeFile(hmrFile, snapshot.content, 'utf8')
      await utimes(hmrFile, snapshot.atime, snapshot.mtime)
    } catch {
      // 恢复失败不能影响体检结果
    }
  }

  // 沙箱内的 DSH 与宿主分开：bin.js 用沙箱内路径，profile 也在沙箱内创建。
  let sandboxDshBin: string | undefined
  let sandboxRuntimeNode: string | undefined
  let sandboxVolumes: string[] | undefined
  let sandboxCertsVolume: string | undefined
  let sandboxStoreVolume: string | undefined
  if (sandbox) {
    const runtime = await ensureSandboxDsh({
      runtime: sandbox,
      version: command.version,
      hostCacheDir: path.join(
        options.dshCacheDir ??
          process.env.DSHQ_DSH_CACHE ??
          path.join(os.homedir(), '.dshq', 'dsh-cache'),
        'sandbox-linux',
      ),
      // 首次要下载约 790MB，界面必须能看见这一步，否则看起来像卡死。
      log: (message) => {
        if (!/installing/i.test(message)) return
        options.onMatrixVersion?.({
          dshVersion: command.version,
          index: 0,
          total: 1,
          stage: 'install-runtime',
          detail: `正在下载 DSH ${command.version} 运行时（约 790MB，首次较慢）`,
        })
      },
      // 沿用宿主的 registry，避免容器里走 npmjs.org 超时。
      registry: await readHostRegistry(),
    })
    sandboxDshBin = runtime.binPath
    sandboxRuntimeNode = runtime.nodeVersion
    // 沙箱模式下 DSH 是在卷/发行版里装的，宿主的 dsh-<version> 缓存可能不存在；
    // 镜像里的 dsh 包也读不到。engines 用宿主缓存（若已装）或直接查 npm。
    const enginesRange =
      (await readDshEnginesNode(
        command.version,
        options.dshCacheDir ?? process.env.DSHQ_DSH_CACHE,
      )) ?? (await fetchDshEnginesNode(command.version))
    command = {
      ...command,
      ...(runtime.nodeVersion ? { nodeVersion: runtime.nodeVersion } : {}),
      ...(enginesRange ? { dshEnginesNode: enginesRange } : {}),
    }
    // Docker 用命名卷挂 DSH 运行时；WSL 直接读发行版内的缓存。
    sandboxVolumes = runtime.volume ? [runtime.volume] : undefined
    // slim 镜像缺 CA 证书，用单独的证书卷补到 /etc/ssl/certs。
    sandboxCertsVolume = runtime.certsVolume
    // pnpm store 复用同一个卷，避免每次体检都在 bind mount 上重新解包 700MB。
    sandboxStoreVolume = runtime.storeVolume
    // WSL 的缓存目录带版本，PATH / .npmrc 都跟着这一份走。
    if (runtime.cacheDir) sandbox = { ...sandbox, runtimeCacheDir: runtime.cacheDir }
  }

  /**
   * 依赖里从本地 workspace 构建安装的包（依赖名 → 本地 tarball 宿主路径）。
   *
   * 发布前跑本地插件时，插件声明的依赖版本在 registry 上还不存在；
   * pnpm 只认 profile package.json 里的 overrides，这里在每次
   * `plugin add` 前写进去（宿主和沙箱共用同一份 profile 目录）。
   */
  const profileOverrides = new Map<string, string>()
  const packedDeps = new Map<string, string>()

  /** 在沙箱或宿主上跑一次 DSH CLI。 */
  const dshCli = async (args: string[], timeout: number): Promise<void> => {
    // 沙箱内每次调用前重新同步：patch 文件、probe 都可能在上一次调用后才写入。
    if (staging) await staging.prepare()
    if (args[0] === 'plugin' && args.includes('add') && profileOverrides.size) {
      const toInner = (hostPath: string) => (staging ? staging!.toInner(hostPath) : hostPath)
      await writeProfileOverrides(
        home,
        profile,
        profileOverrides,
        toInner,
        Boolean(staging),
      ).catch(() => {})
    }
    if (!sandbox || !sandboxDshBin) {
      await runDshCli(command, args, { cwd: tempDir, env: baseEnv, timeoutMs: timeout })
      return
    }
    if (staging) {
      // pnpm 会读取 cwd 的 .npmrc；写在 job 目录里比环境变量更可靠。
      //
      // 必须带上宿主配置的 registry：容器里默认走 registry.npmjs.org，
      // 国内网络经常 ERR_SOCKET_TIMEOUT（实测装一个插件重试到超时），
      // 用户本机可能已经配了镜像（npmmirror 等），没有理由不用。
      if (args[0] === 'plugin' && args.includes('add')) {
        // 装测试 profile 是矩阵里最慢的一步之一（pnpm 装 700+ 个包，
        // Windows bind mount 上 3–10 分钟）。把阶段和已用时间透出去，
        // 界面据此显示「正在安装测试 profile · 已 3 分 20 秒」。
        options.onMatrixVersion?.({
          dshVersion: command.version,
          index: 0,
          total: 1,
          stage: 'install-profile',
          detail: `正在安装测试 profile（pnpm 装 700+ 个包，Windows 上需要几分钟）`,
        })
      }
      await writeFile(
        path.join(tempDir, '.npmrc'),
        [
          'ignore-workspace-root-check=true',
          'manage-package-manager-versions=false',
          ...(hostRegistry ? [`registry=${hostRegistry}`] : []),
        ].join('\n') + '\n',
        'utf8',
      ).catch(() => {})
    }
    // DSH 的 profile 会生成 pnpm-workspace.yaml（packages: [.]）；
    // 它会让 pnpm 把 link 依赖改写成 workspace 相对路径，导致
    // 插件装不上（Cannot find package）。执行前删掉。
    if (staging && args[0] === 'plugin' && args.includes('add')) {
      const profileDir = path.join(home, 'profiles', profile)
      await rm(path.join(profileDir, 'pnpm-workspace.yaml'), { force: true }).catch(() => {})
    }
    const inner = args.map((arg) => {
      if (arg === probeDir) return innerProbeDir
      if (analyses.some((item) => arg === item.manifest.path)) {
        // Docker 把插件目录单独挂到 /plugin；WSL 在 job 目录里。
        return staging ? staging.toInner(arg) : arg
      }
      if (arg === patchFile) return innerPatchFile
      return arg
    })
    const result = await runInSandbox({
      runtime: sandbox,
      tempDir,
      pluginDir: analysis.manifest.path,
      command: ['node', sandboxDshBin, ...inner],
      network: true,
      timeoutMs: timeout,
      volumes: sandboxVolumes,
      certsVolume: sandboxCertsVolume,
      storeVolume: sandboxStoreVolume,
      // DSH 默认找 ~/.dsh；沙箱里没有这个家目录，必须显式指定。
      // pnpm 在 /work 会误判成 workspace root，用 .npmrc 关掉这个检查。
      env: {
        DSH_HOME: innerHome,
        HOME: innerHome,
        npm_config_cache: `${innerHome}/.npm`,
        ...(sandboxStoreVolume ? { npm_config_store_dir: '/dsh-store/pnpm' } : {}),
        // pnpm 读 userconfig；写在卷里的 .npmrc 关掉 workspace-root 检查。
        NPM_CONFIG_USERCONFIG: sandbox?.backend === 'wsl'
          ? sandbox.runtimeCacheDir
            ? `${sandbox.runtimeCacheDir}/.npmrc`
            : `/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache/.npmrc`
          : '/dsh-config/.npmrc',
        npm_config_ignore_workspace_root_check: 'true',
        npm_config_manage_package_manager_versions: 'false',
      },
    })
    if (result.exitCode !== 0) {
      // 完整输出落盘：pnpm 的进度行会把有用的错误挤出摘要，留证据给人看。
      const logName = `dsh-${(args[0] ?? 'run').replace(/[^\w.-]+/g, '-')}`
      await writeFile(path.join(tempDir, `${logName}.stdout.log`), result.stdout ?? '').catch(
        () => {},
      )
      await writeFile(path.join(tempDir, `${logName}.stderr.log`), result.stderr ?? '').catch(
        () => {},
      )
      const how = result.timedOut
        ? `timed out in sandbox (${Math.round(timeout / 1000)}s)`
        : `failed in sandbox (${result.exitCode})`
      throw new Error(
        `dsh ${args.join(' ')} ${how}:
${summarizePnpmOutput(result.stderr ?? '', result.stdout ?? '')}`,
      )
    }
  }

  try {
    // 模板决定插件能拿到哪些宿主服务。`sdk` 只有 stdio JSON-RPC，插件 inject
    // 了 `webServer` 就会永远 pending，场景也跟着跑不了。按插件声明的 inject
    // 挑一个覆盖最多的模板，而不是写死一个。
    const injections = [...new Set(analyses.flatMap((item) => item.injections))]
    const fit = chooseProfileTemplate(injections, options.profileTemplate)
    // 开了服务闭包就用 sdk-minimal 作底座：它的 37 行最小树已经含
    // sessions/tools/agents/fs/llm 等基础服务，缺的由闭包按单包补。
    // 否则按 inject 选模板会直接落到 web（47 秒、整棵 UI 栈），闭包就没有意义了。
    const template =
      options.profileTemplate ?? (options.resolveServices ? 'sdk' : fit.template)
    templateFit = fit
    // 服务闭包：按插件 inject 补齐单包 provider（零安装，从 DSH 安装作用域解析）。
    if (options.serviceClosure) {
      serviceClosure = options.serviceClosure
    } else if (options.resolveServices) {
      try {
        const index = await generateServiceIndex({
          dshVersion: command.version,
          installRoot: path.join(
            options.dshCacheDir ??
              process.env.DSHQ_DSH_CACHE ??
              path.join(os.homedir(), '.dshq', 'dsh-cache'),
            `dsh-${command.version}`,
          ),
        })
        // 底座模板里已经有的包（比如 sdk-minimal 自带 dsh-session）不再追加，
        // 否则同一服务被注册两次，Cordis 抛错让整组起不来。
        const basePackages = await readBaseBundlePackages(
          template,
          command.version,
          options.dshCacheDir ??
            process.env.DSHQ_DSH_CACHE ??
            path.join(os.homedir(), '.dshq', 'dsh-cache'),
        )
        // 四层阶梯：底座已有 → 单包 provider → 最轻 bundle → fake。
        // 比"只选单包"多一层回退：provider 自己有 inject 时单包装进来会缺依赖，
        // 这时退到最轻的官方 bundle，而不是硬塞单包导致整树起不来。
        const bundleIndex = await generateBundleIndex({
          dshVersion: command.version,
          installRoot: path.join(
            options.dshCacheDir ??
              process.env.DSHQ_DSH_CACHE ??
              path.join(os.homedir(), '.dshq', 'dsh-cache'),
            `dsh-${command.version}`,
          ),
        })
        const layers = resolveServiceLayers({
          wanted: injections,
          serviceIndex: index,
          bundleIndex,
          basePackages,
        })
        serviceLayers = layers
        const closure = layeredToClosure(layers)
        const filteredPackages = closure.packages.filter(
          (pkg) => !basePackages.has(pkg),
        )
        const filteredResolved = closure.resolved.filter(
          (item) =>
            filteredPackages.includes(item.provider) ||
            basePackages.has(item.provider),
        )
        const filteredMissing = closure.missing.filter(
          (service) => !filteredResolved.some((item) => item.service === service),
        )
        serviceClosure = {
          ...closure,
          packages: filteredPackages,
          resolved: filteredResolved,
          missing: filteredMissing,
        }
      } catch (error) {
        serviceClosureNote = error instanceof Error ? error.message : String(error)
      }
    }
    // sdk/sdk-minimal 用 stdio，stdin 关闭就会退出，能观测到 dispose；
    // web/headless/acp 会起常驻服务，kill 之前拿不到卸载快照。
    const gracefulShutdown = template === 'sdk' || template === 'sdk-minimal'
    await dshCli(['--profile', profile, '--from-default-profile', template, '--dump-config'], 180_000)
    // 用 tarball 安装，而不是链接插件目录。
    //
    // 链接安装时插件留在 profile 之外，DSH 的 peer 拦截不会生效，插件里的
    // `import '@deepseek-ai/...'` 解析不到宿主包，会卡在 "did not reach active"。
    // 用户实际也是从 npm/tarball 安装，所以这里先 `npm pack` 再 `dsh plugin add`，
    // 让插件真正落进 profile 的 node_modules。
    if (multi) {
      // 组合模式：第一次沿用「探针 + 第一个插件」的已验证安装方式，
      // 之后逐个补装其余插件，这样单个插件安装失败时能定位到具体是哪一个。
      for (const [index, item] of analyses.entries()) {
        const packed = await packPluginForInstall(item, tempDir, packedDeps)
        for (const [name, tarball] of packed.overrides) profileOverrides.set(name, tarball)
        const innerArg = staging && packed.arg !== item.manifest.path
          ? staging.toInner(packed.arg)
          : packed.arg
        await dshCli(
          index === 0
            ? ['plugin', '--profile', profile, 'add', probeDir, innerArg]
            : ['plugin', '--profile', profile, 'add', innerArg],
          PLUGIN_ADD_TIMEOUT_MS,
        )
      }
    } else {
      const packed = await packPluginForInstall(analysis, tempDir, packedDeps)
      for (const [name, tarball] of packed.overrides) profileOverrides.set(name, tarball)
      const innerTarget = staging && packed.arg !== analysis.manifest.path
        ? staging.toInner(packed.arg)
        : packed.arg
      await dshCli(
        ['plugin', '--profile', profile, 'add', probeDir, innerTarget],
        PLUGIN_ADD_TIMEOUT_MS,
      )
    }
    // `dsh plugin add` 会把声明了 dsh.bundle 的包写进 dsh.profile.bundles，
    // 而下面的 patch 又 insert 一次同名插件 —— 同一个插件会被加载两遍，
    // 第二份创建 effect 时第一份的 context 已失效（HMR 重启必然报
    // "cannot create effect on inactive context"）。从 bundles 里移除，
    // 只保留 patch 里的显式 insert。
    for (const item of analyses) {
      await removeBundleFromProfile(home, profile, item.manifest.name)
    }

    // 组合模式不做 HMR：热重载绑定单个插件，且会显著拉长整组测试时间。
    const hmrEnabled = options.hmr !== false && !multi
    const main = analysis.manifest.main ?? analysis.manifest.module
    const installedPackage = path.join(
      home,
      'profiles',
      profile,
      'node_modules',
      analysis.manifest.name,
    )
    if (hmrEnabled && main && existsSync(installedPackage)) {
      try {
        const realPackage = await realpath(installedPackage)
        const candidate = path.join(realPackage, main)
        if (existsSync(candidate)) {
          const [content, info] = await Promise.all([readFile(candidate, 'utf8'), stat(candidate)])
          hmrFile = candidate
          hmrOriginal = { content, atime: info.atime, mtime: info.mtime }
        }
      } catch {
        // 拿不到可写入口时退回 fiber restart 模式
      }
    }
    const fileHmr = Boolean(hmrFile)
    const hmrPatch = hmrEnabled && fileHmr
      ? [
          '- id: hmr',
          '  disabled: false',
          '  config:',
          `    root: [${JSON.stringify(`./node_modules/${analysis.manifest.name}`)}]`,
          '    ignored: ["**/.*", "cache", "data"]',
        ]
      : []

    // 单插件保持原来的 id（dshq-target），组合模式按顺序生成 dshq-target-N，
    // 让 patch 里每个插件都有独立的插入行。
    const targetRows = analyses.flatMap((item, index) => [
      `    - id: ${multi ? `dshq-target-${index}` : 'dshq-target'}`,
      `      name: ${JSON.stringify(item.manifest.name)}`,
      '      config: {}',
    ])
    // 服务闭包：模板覆盖不到的服务，追加单包 provider 行（零安装）。
    const providerRows = (serviceClosure?.packages ?? []).flatMap((pkg, index) => {
      const rows = [`    - id: dshq-provider-${index}`, `      name: ${JSON.stringify(pkg)}`]
      // webServer 的 Config 要求必填 host/port；测试 profile 绑本机随机端口，
      // 不监听公网，也不和用户真实实例抢端口。
      if (pkg === '@deepseek-ai/dsh-host-webserver') {
        rows.push('      config:', '        host: "127.0.0.1"', '        port: 4399')
      }
      return rows
    })
    const patch = [
      ...hmrPatch,
      '- insert:',
      '    - id: dshq-probe',
      `      name: ${JSON.stringify('@dshq/probe')}`,
      ...providerRows,
      ...targetRows,
      '',
    ].join('\n')
    await writeFile(patchFile, patch, 'utf8')

    await dshCli(['--profile', profile, '--patch', innerPatchFile, '--dump-config'], 120_000)

    const childEnv = {
      ...(sandbox ? sandboxEnv : baseEnv),
      DSHQ_EVENT_LOG: innerEventFile,
      DSHQ_TARGET_PLUGIN: [
        ...new Set(
          analyses.flatMap((item) =>
            [item.pluginName, item.manifest.name, item.manifest.name.split('/').pop()].filter(
              Boolean,
            ),
          ),
        ),
      ].join('|'),
      DSHQ_HMR: hmrEnabled ? '1' : '0',
      DSHQ_HMR_MODE: fileHmr ? 'file' : 'restart',
      DSHQ_HMR_FILE: hmrFile ? (staging ? staging.toInner(hmrFile) : hmrFile) : '',
      DSHQ_SCENARIOS: '1',
      ...(injections.length ? { DSHQ_WANTED_SERVICES: injections.join(',') } : {}),
      ...(scenarioEvents.length
        ? { DSHQ_SCENARIO_EVENTS: JSON.stringify(scenarioEvents) }
        : {}),
      ...(scenarioSpec.length
        ? { DSHQ_SCENARIO_SPEC: JSON.stringify(scenarioSpec) }
        : scenarioToolCalls.length
          ? { DSHQ_SCENARIO_TOOLS: JSON.stringify(scenarioToolCalls) }
          : {}),
    }
    const childArgs = sandbox
      ? buildSandboxArgs({
          runtime: sandbox,
          pluginDir: analysis.manifest.path,
          tempDir,
          command: [
            'node',
            sandboxDshBin!,
            '--profile',
            profile,
            '--patch',
            innerPatchFile,
          ],
          network: options.allowNetwork === true,
          volumes: sandboxVolumes,
          certsVolume: sandboxCertsVolume,
          env: childEnv as Record<string, string>,
        })
      : [...command.args, '--profile', profile, '--patch', patchFile]
    const childCommand = sandbox ? sandbox.backend : command.command
    // 沙箱模式下探针的环境变量必须在 buildSandboxArgs 里以 -e 传入；
    // execa 的 env 只影响 docker CLI 自身，不会进入容器。
    const child: ResultPromise = execa(
      childCommand,
      childArgs,
      {
        cwd: tempDir,
        // 沙箱里用 -e 传参（见 buildSandboxArgs）；非沙箱才靠进程 env。
        env: sandbox ? { ...process.env, ...CONTAINER_ENV_VARS } : childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        reject: false,
        windowsHide: true,
        detached: !sandbox && process.platform !== 'win32',
        // A `.cmd` shim on Windows needs cmd.exe to resolve; execa handles the
        // quoting but the shim itself must be invoked through a shell.
        shell:
          !sandbox && process.platform === 'win32' && /\.(cmd|bat)$/i.test(command.command),
      },
    )

    // sdk / sdk-minimal 是 JSON-RPC 运行时：不完成 initialize 握手它会立即退出。
    // 目标插件 active 之前发一次握手并保持 stdin 打开，让它像常驻宿主一样跑完
    // 整个探测窗口。provider/model 只需能解析调用配置；没有凭据也不影响加载。
    if (template === 'sdk' || template === 'sdk-minimal') {
      const handshake = JSON.stringify({
        jsonrpc: '2.0',
        id: 'dshq-initialize',
        method: 'initialize',
        params: {
          cwd: tempDir,
          provider: process.env.DSHQ_SDK_PROVIDER ?? 'deepseek-official',
          model: process.env.DSHQ_SDK_MODEL ?? 'deepseek-chat',
        },
      })
      try {
        child.stdin?.write(`${handshake}
`)
      } catch {
        // stdin 已关闭：交给下面的超时路径
      }
    }

    let stdout = ''
    let stderr = ''
    let exited = false
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    const exitPromise = child.then(async () => {
      exited = true
      // 沙箱内产生的事件日志/报告需要先同步回宿主，后面的解析才能读到。
      if (staging) {
        try {
          await staging.collect()
        } catch {
          // 收集失败时按空结果处理，不掩盖主流程错误
        }
      }
    })

    const deadline = Date.now() + timeoutMs
    let snapshot: DshEvent | undefined
    const settled = new Map<string, DshEvent>()
    // 插件停在 pending 等宿主服务时，继续等到超时只是在浪费用户时间。
    // stderr 出现 "waiting for service" 且该插件已有 pending 快照时提前收敛。
    const blockedSettled = new Map<string, string>()
    const pendingSince = new Map<string, number>()
    // pending 只等一小段宽限期：正常插件激活是毫秒级，长期 pending 基本是
    // 在等测试 profile 没有的宿主服务。宽限期取超时的 1/4，夹在 5–15s。
    const pendingGraceMs = Math.max(5_000, Math.min(15_000, Math.floor(timeoutMs / 4)))
    let lastEventCount = -1
    let stableSince = Date.now()
    let stoppedEarly = false
    while (Date.now() < deadline) {
      const events = await readEvents(eventFile)
      if (events.length !== lastEventCount) {
        lastEventCount = events.length
        stableSince = Date.now()
      }
      if (multi) {
        const waitingMatch = /waiting for service:\s*([A-Za-z0-9_:.@/-]+)/i.exec(stderr)
        for (const entry of bundleMatchers) {
          if (settled.has(entry.name)) continue
          const hit = events.find(
            (event) =>
              event.type === 'plugin/snapshot' &&
              entry.match(event.data?.name) &&
              (event.data?.state === 'active' || event.data?.state === 'failed'),
          )
          if (hit) {
            settled.set(entry.name, hit)
            continue
          }
          const pending = events.find(
            (event) =>
              event.type === 'plugin/snapshot' &&
              entry.match(event.data?.name) &&
              event.data?.state === 'pending',
          )
          if (pending) {
            const first = pendingSince.get(entry.name) ?? Date.now()
            pendingSince.set(entry.name, first)
            const waited = Date.now() - first
            if (waitingMatch || waited >= pendingGraceMs) {
              settled.set(entry.name, pending)
              blockedSettled.set(
                entry.name,
                waitingMatch?.[1] ??
                  `pending ${Math.round(waited / 1000)}s 未激活（可能等待宿主服务）`,
              )
            }
          }
        }
        // 已经有目标收敛、但事件流长时间没有新增：剩余插件大概率根本没被
        // 加载（或永远等不到宿主服务），不再空等到超时。
        const stalled =
          settled.size > 0 && Date.now() - stableSince >= pendingGraceMs
        if (stalled) stoppedEarly = true
        if (settled.size === bundleMatchers.length || exited || stalled) break
      } else {
        snapshot = events.find(
          (event) =>
            event.type === 'plugin/snapshot' &&
            matchesTarget(event.data?.name) &&
            (event.data?.state === 'active' || event.data?.state === 'failed'),
        )
        if (snapshot || exited) break
      }
      await sleep(250)
    }

    // 真实热重载冒烟：探针在目标 active 后调用 fiber.restart()，这里等它完成。
    let hmrStarted = false
    let hmrResult: DshEvent | undefined
    if (hmrEnabled && snapshot?.data?.state === 'active') {
      const startDeadline = Date.now() + 5000
      while (Date.now() < startDeadline) {
        const events = await readEvents(eventFile)
        hmrStarted = events.some(
          (event) => event.type === 'hmr/start' && matchesTarget(event.data?.name),
        )
        hmrResult = events.find((event) => event.type === 'hmr/result')
        if (hmrStarted || hmrResult || exited) break
        await sleep(200)
      }
      if (hmrStarted && !hmrResult) {
        const resultDeadline = Date.now() + (fileHmr ? 25_000 : 12_000)
        while (Date.now() < resultDeadline) {
          const events = await readEvents(eventFile)
          hmrResult = events.find((event) => event.type === 'hmr/result')
          if (hmrResult || exited) break
          await sleep(200)
        }
      }
    }

    let explicitResults: DshEvent[] = []
    if (scenarioSpec.length) {
      const explicitDeadline = Date.now() + 20_000
      while (Date.now() < explicitDeadline) {
        const events = await readEvents(eventFile)
        explicitResults = events.filter((event) => event.type === 'scenario/explicit')
        if (explicitResults.length >= scenarioSpec.length || exited) break
        await sleep(250)
      }
    }

    let scenarioEvent: DshEvent | undefined
    {
      const scenarioDeadline = Date.now() + 10_000
      while (Date.now() < scenarioDeadline) {
        const events = await readEvents(eventFile)
        scenarioEvent = events.find((event) => event.type === 'scenario/result')
        if (scenarioEvent || exited) break
        await sleep(200)
      }
    }

    await sleep(300)
    const killAt = Date.now()

    // The SDK profile exits when its JSON-RPC stdin closes. Give it a chance to
    // unwind fibers so the probe can record a real dispose snapshot; force-kill
    // only when it does not cooperate.
    try {
      child.stdin?.end()
    } catch {
      // stdin may already be closed
    }
    const disposeDeadline = Date.now() + 3000
    while (Date.now() < disposeDeadline && !exited) {
      const events = await readEvents(eventFile)
      const disposed = multi
        ? bundleMatchers.every((entry) =>
            events.some(
              (event) =>
                event.type === 'plugin/snapshot' &&
                entry.match(event.data?.name) &&
                event.data?.state === 'disposed',
            ),
          )
        : events.some(
            (event) =>
              event.type === 'plugin/snapshot' &&
              matchesTarget(event.data?.name) &&
              event.data?.state === 'disposed',
          )
      if (disposed) break
      await sleep(150)
    }
    if (!exited) await killTree(child.pid)
    await Promise.race([exitPromise, sleep(5000)])
    await restoreHmrFile()
    if (staging && !keep) await staging.cleanup().catch(() => {})

    const events = await readEvents(eventFile)
    let ledger: EffectLedger
    let bundleLedgers: Record<string, EffectLedger> | undefined
    const bundleFailures: Array<{ plugin: string; message: string }> = []
    if (multi) {
      bundleLedgers = {}
      for (const entry of bundleMatchers) {
        const names = matchesTargetNames(entry.analysis)
        const filtered = events.filter(
          (event) =>
            event.type !== 'plugin/snapshot' || names.has(String(event.data?.name ?? '')),
        )
        bundleLedgers[entry.name] = buildRealLedger(
          filtered,
          entry.analysis.pluginName ?? entry.name,
          killAt,
          stderr,
        )
      }
      ledger = mergeBundleLedgers(bundleLedgers)
      const seenNames = [
        ...new Set(
          events
            .filter((event) => event.type === 'plugin/snapshot' && event.data?.name)
            .map((event) => String(event.data?.name)),
        ),
      ]
      // 一个插件在 apply 里抛错会让整个 profile 起不来（Cordis 的 app boot
      // 语义），所有插件都停在 pending。从 stderr 里找带 node_modules/<pkg>/
      // 的那一行，把根因归到具体插件，其余标成 collateral。
      const stderrRoots = analyses.filter((item) => {
        const pattern = new RegExp(
          `node_modules[/\\\\]${item.manifest.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[/\\\\]`,
        )
        return pattern.test(stderr)
      })
      const root = stderrRoots.length === 1 ? stderrRoots[0] : undefined
      for (const entry of bundleMatchers) {
        const itemLedger = bundleLedgers[entry.name]
        if (stoppedEarly || !gracefulShutdown) {
          // 提前结束、或模板本身不会优雅退出时，没等到 dispose 快照是预期
          // 行为，不能算插件失败（卸载干净与否在此模式下属未验证）。
          itemLedger.errors = itemLedger.errors.filter(
            (message) => !/no dispose snapshot observed/i.test(message),
          )
        }
        if (blockedSettled.has(entry.name)) {
          itemLedger.errors.push(
            `waiting for service: ${blockedSettled.get(entry.name)}（停留在 pending，未计入失败）`,
          )
        } else if (!settled.has(entry.name)) {
          if (root && root.manifest.name !== entry.name) {
            itemLedger.errors.push(
              `collateral: 整组未能启动（根因见 ${root.manifest.name}）`,
            )
          } else {
            const waiting = [...matchesTargetNames(entry.analysis)].join(' / ')
            const detail = seenNames.length
              ? `等待 fiber「${waiting}」，探针实际看到：${seenNames.slice(0, 8).join('、')}${
                  seenNames.length > 8 ? ` 等 ${seenNames.length} 个` : ''
                }`
              : `等待 fiber「${waiting}」，探针没有记录到任何插件快照（插件可能没被加载）`
            itemLedger.errors.push(
              `target plugin did not reach active within ${timeoutMs}ms（${detail}）${
                stderr.trim() ? `: ${stderrExcerpt(stderr)}` : ''
              }${stoppedEarly ? '（提前结束，未计入失败）' : ''}`,
            )
          }
        }
        for (const message of itemLedger.errors) {
          bundleFailures.push({ plugin: entry.name, message })
        }
      }
    } else {
      ledger = buildRealLedger(events, targetName, killAt, stderr)
      if (!gracefulShutdown) {
        ledger.errors = ledger.errors.filter(
          (message) => !/no dispose snapshot observed/i.test(message),
        )
        // 用非 sdk 模板时进程是常驻的，kill 之前拿不到卸载快照。这不是插件
        // 没卸载，是观测不到——必须明说，否则「0 残留」会被误读成已验证。
        ledger.unloadUnobservable = true
      }
    }
    const servicesEvent = events.find((event) => event.type === 'probe/services')
    const rawServices = servicesEvent?.data?.services
    const serviceStates: Array<{ name: string; available: boolean }> | undefined =
      Array.isArray(rawServices) && rawServices.every((item) => typeof item === 'object')
        ? (rawServices as Array<{ name: string; available: boolean }>)
        : undefined
    const stubEvent = events.find((event) => event.type === 'probe/stub')
    if (Array.isArray(stubEvent?.data?.services) && stubEvent.data.services.length) {
      ledger.stubs = stubEvent.data.services.map(String)
    }
    if (hmrResult) {
      ledger.hmrPassed = hmrResult.data?.ok === true
      // 文件变更后 watcher 没在窗口内触发重载，只能说明“没测到”，
      // 不能证明插件重载会崩。按未验证处理，避免误报 broken。
      if (hmrResult.data?.state === 'timeout') {
        ledger.hmrInconclusive = true
        ledger.hmrPassed = undefined
      }
      if (typeof hmrResult.data?.statePreserved === 'boolean') {
        ledger.hmrStatePreserved = hmrResult.data.statePreserved
      }
      ledger.hmrMode = hmrResult.data?.mode === 'file' ? 'file' : 'restart'
    } else if (hmrStarted) {
      // 开始重载但连结果都没写出来：同样只能算未验证。
      ledger.hmrInconclusive = true
      ledger.hmrMode = fileHmr ? 'file' : 'restart'
    }

    if (!multi && !snapshot) {
      // 只写“超时”没法排查：最常见的原因是 fiber 名字和我们在等的不一样。
      // 把等的是哪个名字、探针实际看到了哪些名字都写出来。
      const seen = [
        ...new Set(
          events
            .filter((event) => event.type === 'plugin/snapshot' && event.data?.name)
            .map((event) => String(event.data?.name)),
        ),
      ]
      // 探针另外记录了没匹配上的 fiber 名字：入口没导出可用 name 时 Cordis 会
      // 用祖先 fiber 的名字（不一定是 root，实测可能是 Include），插件其实加载了，
      // 只是按 fiber 名找不到它。
      const unmatched = [
        ...new Set(
          events
            .filter((event) => event.type === 'plugin/unmatched' && event.data?.name)
            .map((event) => String(event.data?.name)),
        ),
      ]
      const waiting = [...matchesTargetNames(analysis)].join(' / ')
      const unmatchedNote = unmatched.length
        ? `；未匹配的 fiber：${unmatched.slice(0, 8).join('、')}`
        : ''
      const detail = seen.length
        ? `等待 fiber「${waiting}」，探针实际看到：${seen.slice(0, 8).join('、')}${
            seen.length > 8 ? ` 等 ${seen.length} 个` : ''
          }${unmatchedNote}`
        : `等待 fiber「${waiting}」，探针没有记录到任何插件快照（插件可能没被加载）${unmatchedNote}`
      ledger.errors.push(
        `target plugin did not reach active within ${timeoutMs}ms（${detail}）${
          stderr.trim() ? `: ${stderrExcerpt(stderr)}` : ''
        }`,
      )
    }

    const scenarioErrors = scenarioEvent?.data?.errors ?? []
    const scenarioEventList = scenarioEvent?.data?.events ?? []
    const scenarioSkipped = scenarioEvent?.data?.skipped ?? []
    const scenarioToolResults = scenarioEvent?.data?.tools ?? []
    const scenarioDurationMs = Number(scenarioEvent?.data?.durationMs ?? 0)
    const scenarioStartedAt = Date.now() - scenarioDurationMs
    const scenarioName = scenarioToolCalls.length ? '真实事件/工具冒烟' : '真实事件冒烟'
    const spanCount = Math.max(1, scenarioEventList.length + scenarioToolResults.length)
    const scenarioSpanDuration = Math.max(1, Math.round(scenarioDurationMs / spanCount))

    const eventTrace = scenarioEventList.map((event, index) => {
      const start = scenarioStartedAt + scenarioSpanDuration * index
      const failed = scenarioErrors.some((error) => error.startsWith(`${event}:`))
      return {
        id: `auto/scenario:event:${index}`,
        parentId: 'auto/scenario',
        name: event,
        kind: 'plugin' as const,
        start,
        end: start + scenarioSpanDuration,
        durationMs: scenarioSpanDuration,
        status: failed ? ('error' as const) : ('ok' as const),
        attributes: { scenario: 'auto/scenario' },
        error: failed
          ? scenarioErrors.find((error) => error.startsWith(`${event}:`))
          : undefined,
      }
    })
    const toolTrace = scenarioToolResults.map((tool, index) => {
      const start =
        scenarioStartedAt + scenarioSpanDuration * (scenarioEventList.length + index)
      return {
        id: `auto/scenario:tool:${index}`,
        parentId: 'auto/scenario',
        name: tool.name,
        kind: 'tool' as const,
        start,
        end: start + scenarioSpanDuration,
        durationMs: scenarioSpanDuration,
        status: tool.status === 'ok' ? ('ok' as const) : ('error' as const),
        attributes: { tool: tool.name, status: tool.status },
        error: tool.error,
      }
    })
    const scenarioSkippedNote = scenarioSkipped.length
      ? `，跳过 ${scenarioSkipped.join('、')}（探针无法构造真实的 session 上下文）`
      : ''
    const scenarioAssertions = [
      {
        kind: 'noError',
        passed: scenarioErrors.length === 0,
        message:
          scenarioErrors.length > 0
            ? `执行报错：${scenarioErrors[0]}`
            : `已发射 ${scenarioEventList.length} 个事件，成功调用 ${scenarioToolResults.filter((tool) => tool.status === 'ok').length}/${scenarioToolCalls.length} 个工具，没有报错${scenarioSkippedNote}`,
      },
      ...scenarioToolCalls.map((call) => {
        const result = scenarioToolResults.find((tool) => tool.name === call.name)
        const passed = result?.status === 'ok'
        return {
          kind: 'toolCalled',
          passed,
          message: passed
            ? `调用了 ${call.name}`
            : `没有成功调用 ${call.name}（${result?.status ?? '未执行'}${result?.error ? `：${result.error}` : ''}）`,
          expected: call.name,
          actual: result?.status ?? 'not-run',
        }
      }),
    ]
    const scenarioPassed =
      scenarioErrors.length === 0 && scenarioAssertions.every((assertion) => assertion.passed)
    // 只有被跳过的事件（例如插件只订阅 session/event）也要出一条场景结果，
    // 否则用户会以为「没有场景」，而不是「这件事没测到」。
    const hasScenarioContent =
      scenarioEventList.length > 0 ||
      scenarioToolResults.length > 0 ||
      scenarioSkipped.length > 0
    const scenarios: ScenarioResult[] = !multi && scenarioEvent && hasScenarioContent
      ? [
          {
            id: 'auto/scenario',
            name: scenarioName,
            passed: scenarioPassed,
            assertions: scenarioAssertions,
            trace: [
              {
                id: 'auto/scenario',
                name: scenarioName,
                kind: 'scenario',
                start: scenarioStartedAt,
                end: scenarioStartedAt + scenarioDurationMs,
                durationMs: scenarioDurationMs,
                status: scenarioPassed ? 'ok' : 'error',
                attributes: {
                  events: scenarioEventList.length,
                  tools: scenarioToolResults.length,
                },
                error: scenarioErrors[0],
              },
              ...eventTrace,
              ...toolTrace,
            ],
            output: [...scenarioEventList, ...scenarioToolResults.map((tool) => tool.name)].join(', '),
            error: scenarioErrors[0],
            durationMs: scenarioDurationMs,
          },
        ]
      : []

    const targetNeverActive = !snapshot
    const explicitScenariosResult: ScenarioResult[] = scenarioSpec.map((spec, index) => {
      const event = explicitResults.find((item) => item.data?.id === spec.id)
      const steps = event?.data?.steps ?? []
      const errors = event?.data?.errors ?? []
      if (!event && targetNeverActive) {
        // 插件根本没激活，场景无从执行：标成 skipped，而不是“没有调用工具”。
        return {
          id: spec.id,
          name: spec.name,
          passed: false,
          skipped: true,
          skippedReason: ledger.blocked
            ? `插件在测试 profile 中没有进入 active（${ledger.blockedReason ?? '缺少宿主服务'}），场景未执行`
            : '插件在测试 profile 中没有进入 active，场景未执行',
          assertions: [],
          trace: [],
          durationMs: 0,
        }
      }
      const passed =
        Boolean(event) &&
        errors.length === 0 &&
        steps.every((step) => step.status === 'ok')
      const startedAt = Date.now() - Number(event?.data?.durationMs ?? 0)
      return {
        id: spec.id,
        name: spec.name,
        passed,
        assertions: [
          ...(spec.assertions.length
            ? spec.assertions.map((assertion) => {
                if (assertion.kind === 'noError') {
                  return {
                    kind: assertion.kind,
                    passed: errors.length === 0,
                    message:
                      errors.length === 0
                        ? '执行过程中没有报错'
                        : `执行报错：${errors[0]}`,
                  }
                }
                if (assertion.kind === 'toolCalled') {
                  const name = String(assertion.value ?? '')
                  const step = steps.find((item) => item.name === name)
                  return {
                    kind: assertion.kind,
                    passed: step?.status === 'ok',
                    message:
                      step?.status === 'ok'
                        ? `调用了 ${name}`
                        : `没有成功调用 ${name}（${step?.status ?? '未执行'}）`,
                    expected: name,
                    actual: step?.status ?? 'not-run',
                  }
                }
                if (assertion.kind === 'toolNotCalled') {
                  const name = String(assertion.value ?? '')
                  const step = steps.find((item) => item.name === name)
                  return {
                    kind: assertion.kind,
                    passed: !step,
                    message: !step ? `没有调用 ${name}` : `不应调用 ${name}`,
                    expected: name,
                    actual: step?.status ?? 'not-run',
                  }
                }
                return {
                  kind: assertion.kind,
                  passed: true,
                  message: assertion.message ?? '未实现该断言类型，按通过处理',
                }
              })
            : [
                {
                  kind: 'noError',
                  passed,
                  message: passed
                    ? `执行了 ${steps.length} 个步骤，没有报错`
                    : errors[0] ?? '场景未完成',
                },
              ]),
        ],
        trace: [
          {
            id: spec.id,
            name: spec.name,
            kind: 'scenario',
            start: startedAt,
            end: startedAt + Number(event?.data?.durationMs ?? 0),
            durationMs: Number(event?.data?.durationMs ?? 0),
            status: passed ? 'ok' : 'error',
            attributes: { steps: steps.length },
            error: errors[0],
          },
          ...steps.map((step, stepIndex) => ({
            id: `${spec.id}:${stepIndex}`,
            parentId: spec.id,
            name: step.name,
            kind: 'tool' as const,
            start: startedAt + (step.durationMs ?? 0) * stepIndex,
            end: startedAt + (step.durationMs ?? 0) * (stepIndex + 1),
            durationMs: Number(step.durationMs ?? 0),
            status: step.status === 'ok' ? ('ok' as const) : ('error' as const),
            attributes: { tool: step.name, status: step.status },
            error: step.error,
          })),
        ],
        output: steps.map((step) => step.name).join(', '),
        error: errors[0],
        durationMs: Number(event?.data?.durationMs ?? 0),
      }
    })

    if (!keep) {
      // 清理失败（Windows 上容器/进程刚退出时目录可能仍被占用）不能算体检失败。
      await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
        () => {},
      )
    }

    return {
      ledger,
      scenarios,
      explicitScenarios: explicitScenariosResult,
      events,
      stdout,
      stderr,
      dshVersion: command.version,
      ...(command.nodeVersion ? { nodeVersion: command.nodeVersion } : {}),
      ...(command.nodeSource ? { nodeSource: command.nodeSource } : {}),
      ...(command.dshEnginesNode ? { dshEnginesNode: command.dshEnginesNode } : {}),
      tempDir,
      kept: keep,
      ...(sandboxFallback ? { sandboxFallback } : {}),
      ...(sandbox ? { sandboxDescription: describeSandbox(sandbox) } : {}),
      isolationBackend:
        sandbox?.backend ?? (wantsSandbox ? 'best-effort' : 'none'),
      ...(sandboxRuntimeNode ? { sandboxNode: sandboxRuntimeNode } : {}),
      ...(isolationMode !== 'best-effort' && !sandbox
        ? { isolationDowngrade: sandboxFallback ?? '没有可用的隔离后端' }
        : {}),
      ...(bundleLedgers ? { bundleLedgers } : {}),
      ...(multi ? { bundleFailures } : {}),
      ...(templateFit ? { templateFit } : {}),
      ...(serviceClosure ? { serviceClosure } : {}),
      ...(serviceLayers ? { serviceLayers } : {}),
      ...(serviceStates ? { serviceStates } : {}),
      ...(serviceClosureNote ? { serviceClosureNote } : {}),
      ...(profileOverrides.size ? { workspaceDeps: [...profileOverrides.keys()] } : {}),
    }
  } catch (error) {
    await restoreHmrFile()
    if (staging && !keep) await staging.cleanup().catch(() => {})
    if (!keep) {
      await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
        () => {},
      )
    }
    throw error
  }
}
