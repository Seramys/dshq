import { existsSync } from 'node:fs'
import os from 'node:os'
import { execa, execaSync } from 'execa'

export type SandboxBackend = 'docker' | 'podman' | 'bwrap' | 'wsl'

/** 一个具体的后端运行时。 */
export interface SandboxRuntime {
  backend: SandboxBackend
  /** 容器镜像；bubblewrap / wsl 不使用镜像时为 ''。 */
  image: string
  /** 容器内工作目录，插件目录会挂载到这里。 */
  workdir: string
  /** wsl 后端使用的发行版名。 */
  distro?: string
}

/** 三档阶梯的检测结果。 */
export interface SandboxAvailability {
  available: boolean
  backend?: SandboxBackend
  image?: string
  /** 实际生效的阶梯层：容器 / WSL2 / 兜底。 */
  ladder?: 'container' | 'wsl' | 'none'
  /** wsl 后端使用的发行版名。 */
  distro?: string
  /** 环境是否允许 real 运行（false 时退回 mock）。 */
  reason?: string
  /** 已就绪的补充说明（例如首次拉取镜像）。 */
  note?: string
  /** 逐层探测的明细，doctor 里原样打印。 */
  checks?: Array<{ layer: string; ok: boolean; detail: string }>
}

export const DEFAULT_SANDBOX_IMAGE = 'node:22-bookworm-slim'
export const DEFAULT_WSL_DISTRO = 'Ubuntu-24.04'

function resolveExecutable(backend: SandboxBackend): string | undefined {
  const candidates: string[] =
    process.platform === 'win32'
      ? backend === 'docker'
        ? ['docker.exe', 'docker']
        : backend === 'podman'
          ? ['podman.exe', 'podman']
          : ['wsl.exe', 'wsl']
      : backend === 'bwrap'
        ? ['bwrap']
        : [backend]
  for (const name of candidates) {
    if (existsSync(name)) return name
  }
  return candidates[0]
}

async function commandWorks(
  executable: string,
  args: string[],
  timeoutMs: number,
): Promise<boolean> {
  try {
    const result = await execa(executable, args, {
      reject: false,
      timeout: timeoutMs,
      windowsHide: true,
      env: { WSL_UTF8: '1' },
    })
    return result.exitCode === 0
  } catch {
    return false
  }
}

async function containerUsable(
  backend: 'docker' | 'podman',
  timeoutMs: number,
): Promise<boolean> {
  const executable = resolveExecutable(backend)
  if (!executable) return false
  // `version --format` 只有在 daemon / machine 真正可用时才成功。
  return commandWorks(executable, ['version', '--format', '{{.Server.Version}}'], timeoutMs)
}

async function ensureImage(
  backend: 'docker' | 'podman',
  image: string,
  timeoutMs: number,
): Promise<{ ok: boolean; note?: string; reason?: string }> {
  const executable = resolveExecutable(backend)
  if (!executable) return { ok: false, reason: `${backend} 不可用` }
  if (await commandWorks(executable, ['image', 'inspect', image], timeoutMs)) {
    return { ok: true }
  }
  // 镜像不在本地时尝试拉取；失败给出明确原因，而不是等到运行时才报错。
  const pulled = await commandWorks(executable, ['pull', image], Math.max(timeoutMs, 120_000))
  if (pulled) return { ok: true, note: `已拉取镜像 ${image}` }
  return {
    ok: false,
    reason: `镜像 ${image} 不在本地且拉取失败；请先执行 ${backend} pull ${image}，或设置 DSHQ_SANDBOX_IMAGE`,
  }
}

/** WSL2：检测发行版存在，并能在其中找到 bwrap 与 node。 */
async function detectWslBackend(timeoutMs: number): Promise<{
  ok: boolean
  distro?: string
  detail: string
}> {
  const executable = resolveExecutable('wsl')
  if (!executable) return { ok: false, detail: 'wsl.exe 不存在' }
  try {
    const listed = execaSync(executable, ['-l', '-q'], {
      timeout: timeoutMs,
      windowsHide: true,
      env: { WSL_UTF8: '1' },
    })
    const distros = listed.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const distro =
      process.env.DSHQ_SANDBOX_WSL_DISTRO && distros.includes(process.env.DSHQ_SANDBOX_WSL_DISTRO)
        ? process.env.DSHQ_SANDBOX_WSL_DISTRO
        : distros.includes(DEFAULT_WSL_DISTRO)
          ? DEFAULT_WSL_DISTRO
          : distros[0]
    if (!distro) return { ok: false, detail: 'WSL2 已启用，但没有安装发行版' }
    const probe = await commandWorks(
      executable,
      ['-d', distro, '--', 'bash', '-lc', 'command -v bwrap && command -v node'],
      timeoutMs,
    )
    if (!probe) {
      return {
        ok: false,
        distro,
        detail: `${distro} 存在，但缺少 bwrap 或 node（需要 bubblewrap + Node 24）`,
      }
    }
    return { ok: true, distro, detail: `${distro} 中 bwrap 与 node 可用` }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 按可靠性阶梯检测隔离后端：
 *
 *  1. Docker / Podman：完整容器隔离（只读挂载、断网、限额、drop capability）；
 *  2. WSL2 + bubblewrap：VM 边界 + 命名空间；
 *  3. 都没有时明确失败，不假装隔离。
 *
 * 检测顺序写死在 checks 里，doctor 会逐层打印，便于用户理解为什么降级。
 */
export async function detectSandbox(options: {
  backend?: SandboxBackend
  image?: string
  timeoutMs?: number
} = {}): Promise<SandboxAvailability> {
  const image = options.image ?? process.env.DSHQ_SANDBOX_IMAGE ?? DEFAULT_SANDBOX_IMAGE
  const timeoutMs = options.timeoutMs ?? 15_000
  const checks: Array<{ layer: string; ok: boolean; detail: string }> = []

  const requested = options.backend
  const containerBackends: Array<'docker' | 'podman'> = requested
    ? requested === 'docker' || requested === 'podman'
      ? [requested]
      : []
    : ['docker', 'podman']

  if (!requested || containerBackends.length) {
    for (const backend of containerBackends) {
      const usable = await containerUsable(backend, timeoutMs)
      checks.push({
        layer: backend,
        ok: usable,
        detail: usable ? 'daemon 可用' : '未安装或 daemon 未启动',
      })
      if (!usable) continue
      const ensured = await ensureImage(backend, image, timeoutMs)
      if (!ensured.ok) {
        return {
          available: false,
          backend,
          image,
          ladder: 'container',
          reason: ensured.reason,
          checks,
        }
      }
      return {
        available: true,
        backend,
        image,
        ladder: 'container',
        note: ensured.note,
        checks,
      }
    }
  }

  const wantWsl = !requested || requested === 'wsl' || requested === 'bwrap'
  if (wantWsl && (process.platform === 'win32' || requested === 'wsl')) {
    const wsl = await detectWslBackend(timeoutMs)
    checks.push({ layer: 'wsl2', ok: wsl.ok, detail: wsl.detail })
    if (wsl.ok && wsl.distro) {
      return {
        available: true,
        backend: 'wsl',
        image: '',
        ladder: 'wsl',
        distro: wsl.distro,
        note: 'WSL2 + bubblewrap：VM 边界 + 只读根文件系统 + 独立命名空间',
        checks,
      }
    }
  }

  // Linux 本机的 bubblewrap 后备（非 Windows）。
  if (process.platform !== 'win32' && (!requested || requested === 'bwrap')) {
    const executable = resolveExecutable('bwrap')
    const ok = executable ? await commandWorks(executable, ['--version'], timeoutMs) : false
    checks.push({ layer: 'bwrap', ok, detail: ok ? 'bubblewrap 可用' : 'bubblewrap 未安装' })
    if (ok) {
      return {
        available: true,
        backend: 'bwrap',
        image: '',
        ladder: 'wsl',
        note: 'bubblewrap 轻量沙箱：只读根文件系统 + 独立命名空间',
        checks,
      }
    }
  }

  return {
    available: false,
    image,
    ladder: 'none',
    reason:
      '没有可用的隔离后端（Docker / Podman / WSL2+bwrap）。安装其一并启动，或用 DSHQ_SANDBOX_BACKEND 指定；不加 --sandbox 时使用尽力隔离。',
    checks,
  }
}

/** 构造一次隔离运行的参数；供真实 DSH 适配器在 --sandbox 时使用。 */
export function buildSandboxArgs(options: {
  runtime: SandboxRuntime
  pluginDir: string
  tempDir: string
  command: string[]
  network?: boolean
  memory?: string
  cpus?: string
  pids?: number
}): string[] {
  const { runtime, pluginDir, tempDir, command } = options

  if (runtime.backend === 'wsl') {
    // WSL2：在发行版内用 bwrap 包住命令，只读根、独立命名空间、默认断网。
    const distro = runtime.distro ?? DEFAULT_WSL_DISTRO
    const script = [
      'set -e',
      `cd ${runtime.workdir}`,
      'bwrap',
      '--ro-bind /usr /usr',
      '--ro-bind /lib /lib',
      '--ro-bind /lib64 /lib64',
      '--bind . .',
      '--tmpfs /tmp',
      '--proc /proc',
      '--dev /dev',
      '--unshare-pid',
      options.network ? '' : '--unshare-net',
      '--die-with-parent',
      ...command,
    ]
      .filter(Boolean)
      .join(' ')
    return ['-d', distro, '--', 'bash', '-lc', script]
  }

  if (runtime.backend === 'bwrap') {
    const args = [
      '--ro-bind', '/', '/',
      '--bind', tempDir, '/work',
      '--ro-bind', pluginDir, '/plugin',
      '--tmpfs', '/tmp',
      '--proc', '/proc',
      '--dev', '/dev',
      '--unshare-pid',
      '--die-with-parent',
      '--chdir', '/work',
    ]
    if (!options.network) args.push('--unshare-net')
    args.push(...command)
    return args
  }

  const args = [
    'run',
    '--rm',
    '--init',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=256m',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    String(options.pids ?? 256),
    '--memory',
    options.memory ?? '2g',
    '--cpus',
    options.cpus ?? '2',
    '-v',
    `${pluginDir}:/plugin:ro`,
    '-v',
    `${tempDir}:/work:rw`,
    '-w',
    runtime.workdir,
  ]
  args.push('--network', options.network ? 'bridge' : 'none')
  if (process.platform !== 'win32') args.push('--user', '65534:65534')
  args.push(runtime.image, ...command)
  return args
}

/** 用于日志 / 报告的简短描述。 */
export function describeSandbox(runtime: SandboxRuntime): string {
  if (runtime.backend === 'wsl') {
    return `wsl:${runtime.distro ?? DEFAULT_WSL_DISTRO} · bwrap · 只读根 · 独立命名空间 · 默认断网`
  }
  if (runtime.backend === 'bwrap') {
    return 'bwrap · 只读根文件系统 · 独立命名空间 · 默认断网'
  }
  return `${runtime.backend} · ${runtime.image} · 只读挂载 · 默认断网`
}

export function sandboxTempRoot(): string {
  return os.tmpdir()
}