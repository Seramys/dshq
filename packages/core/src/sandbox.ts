import { existsSync } from 'node:fs'
import os from 'node:os'
import { execa } from 'execa'

export type SandboxBackend = 'docker' | 'podman' | 'bwrap'

export interface SandboxRuntime {
  backend: SandboxBackend
  /** 容器镜像；bubblewrap 不使用镜像。 */
  image: string
  /** 容器内工作目录，插件目录会挂载到这里。 */
  workdir: string
}

export interface SandboxAvailability {
  available: boolean
  backend?: SandboxBackend
  image?: string
  reason?: string
  /** 已就绪所需的额外说明（例如首次拉取镜像）。 */
  note?: string
}

export const DEFAULT_SANDBOX_IMAGE = 'node:22-bookworm-slim'

function resolveExecutable(backend: SandboxBackend): string | undefined {
  const names =
    process.platform === 'win32'
      ? backend === 'docker'
        ? ['docker.exe', 'docker']
        : ['podman.exe', 'podman']
      : [backend]
  for (const name of names) {
    if (existsSync(name)) return name
  }
  return names[0]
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
    })
    return result.exitCode === 0
  } catch {
    return false
  }
}

async function containerUsable(backend: 'docker' | 'podman', timeoutMs: number): Promise<boolean> {
  const executable = resolveExecutable(backend)
  if (!executable) return false
  // `version --format` 只有在 daemon/podman machine 真正可用时才成功。
  return commandWorks(executable, ['version', '--format', '{{.Server.Version}}'], timeoutMs)
}

async function ensureImage(
  backend: 'docker' | 'podman',
  image: string,
  timeoutMs: number,
): Promise<{ ok: boolean; note?: string; reason?: string }> {
  const executable = resolveExecutable(backend)
  if (!executable) return { ok: false, reason: `${backend} 不可用` }
  const present = await commandWorks(executable, ['image', 'inspect', image], timeoutMs)
  if (present) return { ok: true }
  // 镜像不在本地时尝试拉取；拉取失败给出明确原因，而不是等到运行时才报错。
  const pulled = await commandWorks(executable, ['pull', image], Math.max(timeoutMs, 120_000))
  if (pulled) return { ok: true, note: `已拉取镜像 ${image}` }
  return {
    ok: false,
    reason: `镜像 ${image} 不在本地且拉取失败；请先执行 ${backend} pull ${image}，或设置 DSHQ_SANDBOX_IMAGE`,
  }
}

/**
 * 按可靠性排一组隔离后端：
 *
 *  1. Docker / Podman：完整容器隔离（只读挂载、断网、限额、drop capability）；
 *  2. bubblewrap（Linux）：无守护进程的轻量沙箱，只读根文件系统 + 独立命名空间；
 *  3. 都没有时明确失败，不假装隔离。
 */
export async function detectSandbox(options: {
  backend?: SandboxBackend
  image?: string
  timeoutMs?: number
} = {}): Promise<SandboxAvailability> {
  const image = options.image ?? process.env.DSHQ_SANDBOX_IMAGE ?? DEFAULT_SANDBOX_IMAGE
  const timeoutMs = options.timeoutMs ?? 15_000
  const candidates: SandboxBackend[] = options.backend
    ? [options.backend]
    : process.platform === 'win32'
      ? ['docker', 'podman']
      : ['docker', 'podman', 'bwrap']

  for (const backend of candidates) {
    if (backend === 'bwrap') {
      if (process.platform === 'win32') continue
      const executable = resolveExecutable('bwrap')
      if (!executable) continue
      if (await commandWorks(executable, ['--version'], timeoutMs)) {
        return {
          available: true,
          backend: 'bwrap',
          image: '',
          note: 'bubblewrap 轻量沙箱：只读根文件系统 + 独立命名空间',
        }
      }
      continue
    }
    if (!(await containerUsable(backend, timeoutMs))) continue
    const ensured = await ensureImage(backend, image, timeoutMs)
    if (!ensured.ok) {
      return { available: false, backend, image, reason: ensured.reason }
    }
    return { available: true, backend, image, note: ensured.note }
  }

  return {
    available: false,
    image,
    reason:
      '没有可用的隔离后端（Docker / Podman / bubblewrap）。安装其一并启动，或用 DSHQ_SANDBOX_BACKEND 指定；不加 --sandbox 时使用尽力隔离。',
  }
}

/** 构造一次容器运行的参数；供真实 DSH 适配器在 --sandbox 时使用。 */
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

  if (runtime.backend === 'bwrap') {
    const args = [
      '--die-with-parent',
      '--unshare-all',
      '--new-session',
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      // 根文件系统只读，仅临时目录可写、插件目录只读可见。
      '--ro-bind',
      '/',
      '/',
      '--bind',
      tempDir,
      '/work',
      '--ro-bind',
      pluginDir,
      '/plugin',
      '--chdir',
      '/work',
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
  // 容器内用非 root 用户跑，降低逃逸后的影响面。
  if (process.platform !== 'win32') args.push('--user', '65534:65534')
  args.push(runtime.image, ...command)
  return args
}

/** 用于日志/报告的简短描述。 */
export function describeSandbox(runtime: SandboxRuntime): string {
  if (runtime.backend === 'bwrap') return 'bwrap · 只读根文件系统 · 独立命名空间 · 默认断网'
  return `${runtime.backend} · ${runtime.image} · 只读挂载 · 默认断网`
}

export function sandboxTempRoot(): string {
  return os.tmpdir()
}
