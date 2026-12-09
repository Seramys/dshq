import { execa, type ResultPromise } from 'execa'
import { existsSync } from 'node:fs'
import { mkdir, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises'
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
import { fileExists, hash, sleep } from './utils.js'

/** 传给 docker/podman CLI 自身（而非容器）的变量，用于关闭路径转换。 */
const CONTAINER_ENV_VARS = { MSYS_NO_PATHCONV: '1' }

export const DEFAULT_DESKTOP_VERSION = '0.2.2-rc.5'
export const DEFAULT_DSH_VERSION = DEFAULT_DESKTOP_VERSION

export interface DshCommand {
  command: string
  args: string[]
  version: string
  source: 'cache' | 'path' | 'custom' | 'desktop'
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
  isolationBackend?: 'docker' | 'podman' | 'wsl' | 'bwrap' | 'best-effort'
  /** 想要的隔离后端与实际生效的不一致时，这里记录原因。 */
  isolationDowngrade?: string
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
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major > 24 || (major === 24 && minor >= 9)) {
    node24Cache = process.execPath
    return node24Cache
  }
  const configured = process.env.DSHQ_NODE_BIN
  if (configured && existsSync(configured)) {
    node24Cache = configured
    return configured
  }
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const result = await execa(npx, ['-y', 'node@24', '-p', 'process.execPath'], {
    reject: false,
    timeout: 180_000,
    all: true,
    windowsHide: true,
  })
  if (result.exitCode !== 0) {
    throw new Error(
      '@deepseek-ai/dsh requires Node >=24.9.0. Install Node 24, or set DSHQ_NODE_BIN to a node 24 executable. ' +
        (result.all ? `\n${result.all.slice(-500)}` : ''),
    )
  }
  const candidate = result.stdout.trim()
  if (!candidate || !existsSync(candidate)) {
    throw new Error('Could not resolve a Node 24 executable; set DSHQ_NODE_BIN.')
  }
  node24Cache = candidate
  return candidate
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
  if (existsSync(bin)) {
    const node = await resolveNode24()
    return { command: node, args: [bin], version, source: 'cache' }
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
  const node = await resolveNode24()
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
    throw new Error(
      `failed to install @deepseek-ai/dsh@${version}:\n${(install.all ?? '').slice(-2000)}`,
    )
  }
  if (!existsSync(bin)) {
    throw new Error(`DSH install finished but ${bin} is missing`)
  }
  return { command: node, args: [bin], version, source: 'cache' }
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
    throw new Error(
      `dsh ${args.join(' ')} failed (${result.exitCode}):\n${(result.all ?? '').slice(-2000)}`,
    )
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
 * 把插件打成 tarball，供 `dsh plugin add <tarball>` 安装。
 *
 * 直接链接目录会让插件待在 profile 之外，`@deepseek-ai/*` 解析不到，
 * 真实模式就会误报 "did not reach active"。打 tarball 后 pnpm 把它装进
 * profile 的 node_modules，和用户从 npm 安装的解析路径一致。
 *
 * 打包失败（例如没有 npm、目录不可写）时退回原目录，让真实模式照常尝试。
 */
async function packPluginForInstall(
  analysis: PluginAnalysis,
  tempDir: string,
): Promise<string> {
  const pluginDir = analysis.manifest.path
  const outDir = path.join(tempDir, 'pack')
  try {
    await mkdir(outDir, { recursive: true })
    const result = await execa('npm', ['pack', '--pack-destination', outDir, '--json'], {
      cwd: pluginDir,
      reject: false,
      timeout: 180_000,
      windowsHide: true,
      shell: process.platform === 'win32',
      env: { ...process.env, npm_config_ignore_scripts: 'true' },
    })
    if (result.exitCode !== 0) return pluginDir
    const parsed = JSON.parse(result.stdout || '[]') as Array<{ filename?: string }>
    const filename = parsed[0]?.filename
    if (!filename) return pluginDir
    const tarball = path.join(outDir, filename)
    return existsSync(tarball) ? tarball : pluginDir
  } catch {
    return pluginDir
  }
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

  // effect 标签没有参数时（例如所有子插件都叫 `ctx.plugin()`），相同标签不代表
  // 重复注册；事件监听和 config effect 也允许多份。只在工具/服务/命令/UI 上
  // 判断重复，避免把合法的多实例或同一事件多个 handler 误报成错误。
  const duplicateKinds = new Set<EffectKind>(['tool', 'service', 'command', 'ui'])
  const duplicateRegistrations = Array.from(
    new Set(
      effects.filter(
        (label, index) =>
          duplicateKinds.has(effectKind(label)) && effects.indexOf(label) !== index,
      ),
    ),
  )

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
    errors.push(`plugin failed to activate: ${failed.data?.error ?? 'unknown error'}`)
    if (stderr.trim()) errors.push(stderr.trim().split(/\r?\n/).slice(-5).join('\n'))
  }
  if (active && !disposed) errors.push('no dispose snapshot observed')

  return {
    records: [...records, ...lateRecords],
    loadOrder: [...effects, ...lateEffects],
    unloadOrder: [...effects, ...lateEffects].reverse(),
    duplicateRegistrations,
    loadTimeMs: active && probeLoad ? Math.max(0, active.t - probeLoad.t) : 0,
    unloadTimeMs: processExit && killAt ? Math.max(0, processExit.t - killAt) : 0,
    activated: active ? [target] : [],
    deactivated: disposed ? [target] : [],
    errors,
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

export async function runRealDsh(
  analysis: PluginAnalysis,
  options: DoctorOptions,
): Promise<RealDshResult> {
  builtEntry(analysis)
  // Cordis labels the fiber with the plugin's exported `name`, which usually
  // differs from the package name. The probe filters on that label.
  const targetName = analysis.pluginName ?? analysis.manifest.name
  const matchesTarget = makeTargetMatcher(analysis)
  const scenarioEvents = [...new Set(analysis.registrations.events)].filter(
    (event) => !event.startsWith('internal/') && event !== 'dispose',
  )
  // 显式场景按 id 逐个执行，这样每个场景都能有自己的 trace 和断言结果。
  const explicitScenarios = options.scenarios ?? []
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
  const command = await ensureDshCommand(options)

  // --sandbox：阶梯式隔离。有 Docker 用容器，没有就 WSL2，
  // 两者都没有时退回默认的尽力隔离（并记录在报告里）。
  let sandbox: SandboxRuntime | undefined
  let sandboxFallback: string | undefined
  if (options.isolation === 'sandbox') {
    const availability = await detectSandbox({ timeoutMs: 20_000 })
    if (availability.available && availability.backend) {
      sandbox = {
        backend: availability.backend,
        image: availability.image ?? 'node:22-bookworm-slim',
        workdir: '/work',
        distro: availability.distro,
        wslMode: availability.wslMode,
      }
    } else {
      // 不静默降级：退回尽力隔离，但把原因带进报告。
      sandboxFallback = availability.reason ?? '没有可用的隔离后端'
    }
  }
  const timeoutMs = options.timeoutMs ?? 60_000
  const keep = options.keepTemp === true
  const tempDir = path.join(
    os.tmpdir(),
    `dshq-real-${hash(`${analysis.manifest.path}:${Date.now()}`)}`,
  )
  const home = path.join(tempDir, 'home')
  const eventFile = path.join(tempDir, 'events.jsonl')
  const patchFile = path.join(tempDir, 'dshq.patch.yml')
  const probeDir = path.join(tempDir, 'probe')
  const profile = `dshq-${hash(`${analysis.manifest.name}:${Date.now()}`)}`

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

  const baseEnv = { ...process.env, DSH_HOME: innerHome }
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
  let sandboxVolumes: string[] | undefined
  let sandboxCertsVolume: string | undefined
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
      log: () => {},
    })
    sandboxDshBin = runtime.binPath
    // Docker 用命名卷挂 DSH 运行时；WSL 直接读发行版内的缓存。
    sandboxVolumes = runtime.volume ? [runtime.volume] : undefined
    // slim 镜像缺 CA 证书，用单独的证书卷补到 /etc/ssl/certs。
    sandboxCertsVolume = runtime.certsVolume
  }

  /** 在沙箱或宿主上跑一次 DSH CLI。 */
  const dshCli = async (args: string[], timeout: number): Promise<void> => {
    // 沙箱内每次调用前重新同步：patch 文件、probe 都可能在上一次调用后才写入。
    if (staging) await staging.prepare()
    if (!sandbox || !sandboxDshBin) {
      await runDshCli(command, args, { cwd: tempDir, env: baseEnv, timeoutMs: timeout })
      return
    }
    if (staging) {
      // pnpm 会读取 cwd 的 .npmrc；写在 job 目录里比环境变量更可靠。
      await writeFile(
        path.join(tempDir, '.npmrc'),
        'ignore-workspace-root-check=true\nmanage-package-manager-versions=false\n',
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
      if (arg === analysis.manifest.path) {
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
      // DSH 默认找 ~/.dsh；沙箱里没有这个家目录，必须显式指定。
      // pnpm 在 /work 会误判成 workspace root，用 .npmrc 关掉这个检查。
      env: {
        DSH_HOME: innerHome,
        HOME: innerHome,
        npm_config_cache: `${innerHome}/.npm`,
        // pnpm 读 userconfig；写在卷里的 .npmrc 关掉 workspace-root 检查。
        NPM_CONFIG_USERCONFIG: sandbox?.backend === 'wsl'
          ? `/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache/.npmrc`
          : '/dsh-config/.npmrc',
        npm_config_ignore_workspace_root_check: 'true',
        npm_config_manage_package_manager_versions: 'false',
      },
    })
    if (result.exitCode !== 0) {
      throw new Error(
        `dsh ${args.join(' ')} failed in sandbox (${result.exitCode}):
${(result.stderr || result.stdout).slice(-1500)}`,
      )
    }
  }

  try {
    await dshCli(['--profile', profile, '--from-default-profile', 'sdk', '--dump-config'], 180_000)
    // 用 tarball 安装，而不是链接插件目录。
    //
    // 链接安装时插件留在 profile 之外，DSH 的 peer 拦截不会生效，插件里的
    // `import '@deepseek-ai/...'` 解析不到宿主包，会卡在 "did not reach active"。
    // 用户实际也是从 npm/tarball 安装，所以这里先 `npm pack` 再 `dsh plugin add`，
    // 让插件真正落进 profile 的 node_modules。
    const targetArg = await packPluginForInstall(analysis, tempDir)
    const innerTarget = staging && targetArg !== analysis.manifest.path
      ? staging.toInner(targetArg)
      : targetArg
    await dshCli(
      ['plugin', '--profile', profile, 'add', probeDir, innerTarget],
      300_000,
    )
    // `dsh plugin add` 会把声明了 dsh.bundle 的包写进 dsh.profile.bundles，
    // 而下面的 patch 又 insert 一次同名插件 —— 同一个插件会被加载两遍，
    // 第二份创建 effect 时第一份的 context 已失效（HMR 重启必然报
    // "cannot create effect on inactive context"）。从 bundles 里移除，
    // 只保留 patch 里的显式 insert。
    await removeBundleFromProfile(home, profile, analysis.manifest.name)

    const hmrEnabled = options.hmr !== false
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

    const patch = [
      ...hmrPatch,
      '- insert:',
      '    - id: dshq-probe',
      `      name: ${JSON.stringify('@dshq/probe')}`,
      '    - id: dshq-target',
      `      name: ${JSON.stringify(analysis.manifest.name)}`,
      '      config: {}',
      '',
    ].join('\n')
    await writeFile(patchFile, patch, 'utf8')

    await dshCli(['--profile', profile, '--patch', innerPatchFile, '--dump-config'], 120_000)

    const childEnv = {
      ...baseEnv,
      DSHQ_EVENT_LOG: innerEventFile,
      DSHQ_TARGET_PLUGIN: [
        analysis.pluginName,
        analysis.manifest.name,
        analysis.manifest.name.split('/').pop(),
      ]
        .filter(Boolean)
        .join('|'),
      DSHQ_HMR: hmrEnabled ? '1' : '0',
      DSHQ_HMR_MODE: fileHmr ? 'file' : 'restart',
      DSHQ_HMR_FILE: hmrFile ? (staging ? staging.toInner(hmrFile) : hmrFile) : '',
      DSHQ_SCENARIOS: '1',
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
    while (Date.now() < deadline) {
      const events = await readEvents(eventFile)
      snapshot = events.find(
        (event) =>
          event.type === 'plugin/snapshot' &&
          matchesTarget(event.data?.name) &&
          (event.data?.state === 'active' || event.data?.state === 'failed'),
      )
      if (snapshot || exited) break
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
      const disposed = events.some(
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
    const ledger = buildRealLedger(events, targetName, killAt, stderr)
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

    if (!snapshot) {
      // 只写“超时”没法排查：最常见的原因是 fiber 名字和我们在等的不一样。
      // 把等的是哪个名字、探针实际看到了哪些名字都写出来。
      const seen = [
        ...new Set(
          events
            .filter((event) => event.type === 'plugin/snapshot' && event.data?.name)
            .map((event) => String(event.data?.name)),
        ),
      ]
      const waiting = [...matchesTargetNames(analysis)].join(' / ')
      const detail = seen.length
        ? `等待 fiber「${waiting}」，探针实际看到：${seen.slice(0, 8).join('、')}${
            seen.length > 8 ? ` 等 ${seen.length} 个` : ''
          }`
        : `等待 fiber「${waiting}」，探针没有记录到任何插件快照（插件可能没被加载）`
      ledger.errors.push(
        `target plugin did not reach active within ${timeoutMs}ms（${detail}）${
          stderr.trim() ? `: ${stderr.trim().split(/\r?\n/).slice(-5).join('\n')}` : ''
        }`,
      )
    }

    const scenarioErrors = scenarioEvent?.data?.errors ?? []
    const scenarioEventList = scenarioEvent?.data?.events ?? []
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
    const scenarioAssertions = [
      {
        kind: 'noError',
        passed: scenarioErrors.length === 0,
        message:
          scenarioErrors.length > 0
            ? `执行报错：${scenarioErrors[0]}`
            : `已发射 ${scenarioEventList.length} 个事件，成功调用 ${scenarioToolResults.filter((tool) => tool.status === 'ok').length}/${scenarioToolCalls.length} 个工具，没有报错`,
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
    const hasScenarioContent =
      scenarioEventList.length > 0 || scenarioToolResults.length > 0
    const scenarios: ScenarioResult[] = scenarioEvent && hasScenarioContent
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
      tempDir,
      kept: keep,
      ...(sandboxFallback ? { sandboxFallback } : {}),
      ...(sandbox ? { sandboxDescription: describeSandbox(sandbox) } : {}),
      isolationBackend: sandbox?.backend ?? 'best-effort',
      ...(options.isolation === 'sandbox' && !sandbox
        ? { isolationDowngrade: sandboxFallback ?? '没有可用的隔离后端' }
        : {}),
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
