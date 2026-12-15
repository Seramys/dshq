import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execa, execaSync } from 'execa'

/**
 * Windows 上的 Git Bash 会把 `/work` 这类容器内路径改写成
 * `C:/Program Files/Git/work`。所有容器调用都必须关掉这种转换。
 */
const CONTAINER_ENV = { MSYS_NO_PATHCONV: '1' }

import { hash } from './utils.js'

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
  /** wsl 内的隔离工具：只接受 bubblewrap（unshare 兜底已下线）。 */
  wslMode?: 'bwrap'
  /** WSL 发行版内的版本化缓存目录（含 node_modules/.bin），由 ensureSandboxDsh 回填。 */
  runtimeCacheDir?: string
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
  /** wsl 内实际使用的隔离工具。 */
  wslMode?: 'bwrap'
  /** 环境是否允许 real 运行（false 时退回 mock）。 */
  reason?: string
  /** 已就绪的补充说明（例如首次拉取镜像）。 */
  note?: string
  /** 逐层探测的明细，doctor 里原样打印。 */
  checks?: Array<{ layer: string; ok: boolean; detail: string }>
}

// DSH 要求 Node >= 24.9，镜像必须匹配，否则 node 直接报错。
/**
 * 沙箱镜像。
 *
 * 用 `-slim`：完整镜像体积大，而且在受限网络里常常拉不下来（拉失败会让
 * dshq 静默降级到 WSL，结果和预期完全不同）。slim 缺的 CA 证书由
 * `ensureSandboxCerts` 从 Node 自带的 CA 包里补进运行时卷，不需要换镜像。
 */
export const DEFAULT_SANDBOX_IMAGE = 'node:24-bookworm-slim'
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

/** WSL2：检测发行版存在，并在其中跑通 bubblewrap 冒烟与 Node 24。 */
async function detectWslBackend(timeoutMs: number): Promise<{
  ok: boolean
  distro?: string
  mode?: 'bwrap'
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
    // 只接受 bubblewrap。util-linux unshare 的兜底会把 job 目录放在 /mnt/c，
    // 并且只把系统目录设为只读——插件仍能写宿主磁盘的其他位置，不是沙箱。
    // 冒烟测试必须真的跑一次 bwrap + 检查 Node 版本，不能只看 command -v。
    const bwrapOk = await commandWorks(
      executable,
      [
        '-d',
        distro,
        '--',
        'bash',
        '-lc',
        'command -v bwrap && command -v node && bwrap --ro-bind / / --unshare-net -- true && node -e "const [a,b]=process.versions.node.split(\".\").map(Number);process.exit(a>24||(a===24&&b>=9)?0:1)"',
      ],
      timeoutMs,
    )
    if (bwrapOk) {
      return {
        ok: true,
        distro,
        mode: 'bwrap',
        detail: `${distro} 中 bubblewrap 冒烟通过，Node >=24.9 可用`,
      }
    }
    return {
      ok: false,
      distro,
      detail: `${distro} 存在，但 bubblewrap 冒烟失败或缺少 Node >=24.9（不再使用 unshare 兜底）`,
    }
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

  const requested =
    options.backend ??
    (process.env.DSHQ_SANDBOX_BACKEND as SandboxBackend | undefined) ??
    undefined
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
        // 容器层不可用（镜像拉不下来）时继续降级，而不是卡在这一层。
        checks.push({ layer: `${backend}-image`, ok: false, detail: ensured.reason ?? '镜像不可用' })
        continue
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
        wslMode: wsl.mode,
        note: 'WSL2 + bubblewrap：VM 边界 + 最小挂载 + 独立命名空间 + 默认断网',
        checks,
      }
    }
  }

  // Linux 本机的 bubblewrap 后备（非 Windows）。
  if (process.platform !== 'win32' && (!requested || requested === 'bwrap')) {
    const executable = resolveExecutable('bwrap')
    // 冒烟：能创建 user/mount/network 命名空间并跑一条命令，才算可用。
    // 只看 --version 会在 AppArmor 限制 unprivileged userns 时误报。
    const ok = executable
      ? await commandWorks(
          executable,
          ['--ro-bind', '/', '/', '--unshare-net', '--', 'true'],
          timeoutMs,
        )
      : false
    checks.push({
      layer: 'bwrap',
      ok,
      detail: ok ? 'bubblewrap 冒烟通过' : 'bubblewrap 未安装或冒烟失败',
    })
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
      '没有可用的隔离后端（Docker / Podman / WSL2+bwrap）。安装其一并启动，或用 DSHQ_SANDBOX_BACKEND 指定。远程插件不会在宿主降级执行。',
    checks,
  }
}

/** 用户显式选择执行环境时的探测结果，供运行前弹窗展示。 */
export interface SandboxBackendStatus {
  backend: 'docker' | 'wsl' | 'best-effort'
  available: boolean
  /** 命令行工具是否存在。 */
  installed?: boolean
  /** 守护进程 / 发行版是否可运行。 */
  running?: boolean
  reason: string
  /** 缺环境时给用户的下载地址。 */
  downloadUrl?: string
  /** 已安装但没启动时的启动提示。 */
  startHint?: string
}

const DOCKER_URL = 'https://www.docker.com/products/docker-desktop/'
const WSL_URL = 'https://learn.microsoft.com/windows/wsl/install'

/**
 * 运行前检查某个执行环境是否真的可用。
 *
 * 和 `detectSandbox` 的区别：这里要区分「没装」和「装了没启动」，
 * 弹窗才能给出对应的启动提示或下载地址，而不是一句笼统的不可用。
 */
export async function checkSandboxBackend(
  backend: 'docker' | 'wsl' | 'best-effort',
  timeoutMs = 15_000,
): Promise<SandboxBackendStatus> {
  if (backend === 'best-effort') {
    return {
      backend,
      available: true,
      reason: '在本机直接运行：没有容器/WSL 隔离，插件能访问本机网络与文件。',
    }
  }

  if (backend === 'docker') {
    const executable = resolveExecutable('docker')
    if (!executable) {
      return {
        backend,
        available: false,
        installed: false,
        reason: '未检测到 Docker。',
        downloadUrl: DOCKER_URL,
        startHint: '安装 Docker Desktop 并启动后，点「重新检测」。',
      }
    }
    const version = await execa(executable, ['--version'], {
      reject: false,
      timeout: timeoutMs,
      windowsHide: true,
      env: { ...process.env, ...CONTAINER_ENV },
    })
    if (version.exitCode !== 0) {
      return {
        backend,
        available: false,
        installed: false,
        reason: `Docker CLI 无法执行：${(version.stderr || version.stdout || '').slice(-300)}`,
        downloadUrl: DOCKER_URL,
      }
    }
    const info = await execa(executable, ['info', '--format', '{{.ServerVersion}}'], {
      reject: false,
      timeout: timeoutMs,
      windowsHide: true,
      env: { ...process.env, ...CONTAINER_ENV },
    })
    if (info.exitCode !== 0) {
      return {
        backend,
        available: false,
        installed: true,
        running: false,
        reason: 'Docker 已安装，但守护进程没有启动。',
        startHint:
          process.platform === 'win32'
            ? '启动 Docker Desktop，等鲸鱼图标稳定后点「重新检测」。'
            : '运行 `sudo systemctl start docker`（或启动 dockerd）后重试。',
        downloadUrl: DOCKER_URL,
      }
    }
    return {
      backend,
      available: true,
      installed: true,
      running: true,
      reason: `Docker daemon 就绪（${info.stdout.trim() || 'ok'}）。`,
    }
  }

  // WSL：只有 Windows 有。
  if (process.platform !== 'win32') {
    return {
      backend,
      available: false,
      installed: false,
      reason: 'WSL 只能在 Windows 上使用。',
      startHint: '当前系统请选择 Docker 容器或 WSL2+bubblewrap。',
      downloadUrl: WSL_URL,
    }
  }
  const executable = resolveExecutable('wsl')
  if (!executable) {
    return {
      backend,
      available: false,
      installed: false,
      reason: '未检测到 WSL。',
      downloadUrl: WSL_URL,
      startHint: '以管理员身份运行 `wsl --install`，重启后点「重新检测」。',
    }
  }
  const status = await execa(executable, ['--status'], {
    reject: false,
    timeout: timeoutMs,
    windowsHide: true,
    env: { WSL_UTF8: '1' },
  })
  if (status.exitCode !== 0) {
    return {
      backend,
      available: false,
      installed: false,
      reason: 'WSL 未安装或未初始化。',
      downloadUrl: WSL_URL,
      startHint: '以管理员身份运行 `wsl --install`，重启后点「重新检测」。',
    }
  }
  const detection = await detectWslBackend(timeoutMs)
  if (!detection.ok) {
    return {
      backend,
      available: false,
      installed: true,
      running: false,
      reason: detection.detail,
      downloadUrl: WSL_URL,
      startHint: '运行 `wsl --update`，并在发行版里安装 bubblewrap 与 Node >=24.9。',
    }
  }
  return {
    backend,
    available: true,
    installed: true,
    running: true,
    reason: detection.detail,
  }
}

/** 构造一次隔离运行的参数；供真实 DSH 适配器在 --sandbox 时使用。 */
/**
 * Windows 的 `C:\a\b` 转成 `C:/a/b`。
 *
 * docker 走 execa 直接 spawn（不经过 shell），反斜杠路径不会被 Git Bash 那种
 * 转换修好，dockerd 会报 `The system cannot find the file specified`，
 * 容器起不来、一个事件都写不出来。手动在 Git Bash 里跑同样的命令却是好的，
 * 所以这个 bug 只在 dshq 自己调用时出现。
 */
function hostPath(value: string): string {
  return process.platform === 'win32' ? value.replace(/\\/g, '/') : value
}

export function buildSandboxArgs(options: {
  runtime: SandboxRuntime
  pluginDir: string
  tempDir: string
  command: string[]
  network?: boolean
  memory?: string
  cpus?: string
  pids?: number
  /** 额外的只读挂载：[宿主路径, 沙箱内路径]。 */
  mounts?: Array<[string, string]>
  /** 传进沙箱的环境变量。 */
  env?: Record<string, string>
  /** Docker 命名卷：[卷名, 沙箱内路径]。 */
  volumes?: string[]
  /** 装着 CA 证书的命名卷，只读挂到 /etc/ssl/certs。 */
  certsVolume?: string
  /** pnpm store 的命名卷，读写挂到 /dsh-store。 */
  storeVolume?: string
  /** Docker 容器名；超时后靠它找到并删掉还在跑的容器。 */
  name?: string
}): string[] {
  const { runtime, pluginDir, tempDir, command } = options

  if (runtime.backend === 'wsl') {
    const distro = runtime.distro ?? DEFAULT_WSL_DISTRO
    // 用单引号包裹并转义内部的单引号；JSON.stringify 的双引号在 shell 里
    // 会被当作字面量，导致 `export: '-t': not a valid identifier`。
    // 环境变量（含 JSON）一律 base64 传递，避免任何 shell 解析问题。
    // 只导出合法的 shell 变量名：Windows 环境里有 `CommonProgramFiles(x86)`
    // 这类带括号的键，`export` 会直接报语法错误。
    const envLines = Object.entries(options.env ?? {})
      // PATH 必须用沙箱自己的：宿主的 Windows PATH 在 WSL 里无意义，
      // 覆盖后连 node 都找不到。
      .filter(([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && key !== 'PATH')
      .map(([key, value]) => {
        const encoded = Buffer.from(value, 'utf8').toString('base64')
        return `export ${key}=$(printf %s ${encoded} | base64 -d)`
      })
      .join('\n')
    // PATH 最后设置，避免被 env 里的 PATH 覆盖后找不到 node。
    const runtimeBin = runtime.runtimeCacheDir
      ? `${runtime.runtimeCacheDir}/node_modules/.bin`
      : `/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache/node_modules/.bin`
    const path = `${envLines ? `${envLines}\n` : ''}export PATH="/home/${process.env.USER || 'edy'}/.local/bin:${runtimeBin}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"`
    // 只走 bubblewrap：不绑定根文件系统，/mnt（Windows 盘）在沙箱里不可见。
    const bwrap = [
      'bwrap',
      '--ro-bind /usr /usr',
      '--ro-bind /lib /lib',
      '--ro-bind /lib64 /lib64',
      '--ro-bind /bin /bin',
      '--ro-bind /sbin /sbin',
      '--ro-bind /etc/ssl /etc/ssl',
      '--ro-bind /etc/passwd /etc/passwd',
      '--ro-bind /etc/group /etc/group',
      '--ro-bind /etc/nsswitch.conf /etc/nsswitch.conf',
      '--ro-bind /etc/resolv.conf /etc/resolv.conf',
      '--tmpfs /tmp',
      '--proc /proc',
      '--dev /dev',
      '--bind . .',
      '--unshare-pid',
      '--unshare-ipc',
      '--unshare-uts',
      '--new-session',
      '--die-with-parent',
      options.network ? '' : '--unshare-net',
      ...command,
    ]
      .filter(Boolean)
      .join(' ')
    return ['-d', distro, '--', 'bash', '-lc', `${path}; cd ${runtime.workdir}; exec ${bwrap}`]
  }

  if (runtime.backend === 'bwrap') {
    // 本机 Linux 的 bwrap 同样不绑定宿主根：只给系统目录和一次性工作区，
    // 这样 ~/.ssh、~/.aws、~/.dsh 等默认不可见。
    const args = [
      '--ro-bind', '/usr', '/usr',
      '--ro-bind', '/lib', '/lib',
      '--ro-bind', '/lib64', '/lib64',
      '--ro-bind', '/bin', '/bin',
      '--ro-bind', '/sbin', '/sbin',
      '--ro-bind', '/etc/ssl', '/etc/ssl',
      '--ro-bind', '/etc/passwd', '/etc/passwd',
      '--ro-bind', '/etc/group', '/etc/group',
      '--ro-bind', '/etc/nsswitch.conf', '/etc/nsswitch.conf',
      '--ro-bind', '/etc/resolv.conf', '/etc/resolv.conf',
      '--bind', tempDir, '/work',
      '--ro-bind', pluginDir, '/plugin',
      '--tmpfs', '/tmp',
      '--proc', '/proc',
      '--dev', '/dev',
      '--unshare-all',
      '--new-session',
      '--die-with-parent',
      '--chdir', '/work',
    ]
    if (options.network) args.push('--share-net')
    args.push(...command)
    return args
  }

  const args = [
    'run',
    '--rm',
    ...(options.name ? ['--name', options.name] : []),
    '--init',
    '--read-only',
    // 不要给 /tmp 挂 tmpfs：Docker 的 tmpfs 无法 mmap 可执行段，
    // DSH 的原生模块会报 "failed to map segment from shared object"。
    // 容器可写层是 overlayfs，能正常 mmap。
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
    `${hostPath(pluginDir)}:/plugin:ro`,
    '-v',
    `${hostPath(tempDir)}:/work:rw`,
    '-w',
    runtime.workdir,
  ]
  for (const [mountHost, innerPath] of options.mounts ?? []) {
    args.push('-v', `${hostPath(mountHost)}:${innerPath}:ro`)
  }
  for (const [key, value] of Object.entries(options.env ?? {})) {
    args.push('-e', `${key}=${value}`)
  }
  // --read-only 下 /tmp 不可写；DSH 的 dsh-spill-local 会 mkdtemp('/tmp/...')。
  // 把 TMPDIR 指到可写的 /work，同时保留 /tmp 的不可写（真正的只读根）。
  args.push('-e', 'TMPDIR=/work/.tmp')
  args.push('-e', 'TMP=/work/.tmp')
  // 卷里的 node_modules/.bin（pnpm）要在 PATH 上。
  if (options.volumes?.length) {
    const existing = options.env?.PATH
    args.push(
      '-e',
      `PATH=/dsh-runtime/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin${existing ? `:${existing}` : ''}`,
    )
    // pnpm 在 profile 目录里运行；把配置写进全局 npmrc（在卷里），
    // 比依赖 cwd 的 .npmrc 更可靠。
    args.push('-e', 'npm_config_ignore_workspace_root_check=true')
    args.push('-e', 'NPM_CONFIG_USERCONFIG=/dsh-config/.npmrc')
    // pnpm 会在 PNPM_HOME 下建 store；它必须在可写的路径上，
    // 否则 --read-only 根文件系统会 ENOENT / EROFS。默认放 /work；
    // 有 storeVolume 时放命名卷（跨运行复用，且避开 bind mount 上解包 700MB）。
    args.push('-e', 'PNPM_HOME=/work/.pnpm-home')
    if (!options.storeVolume) {
      args.push('-e', 'npm_config_store_dir=/work/.pnpm-store')
    }
  }
  for (const volume of options.volumes ?? []) {
    args.push('-v', `${volume}:/dsh-runtime:ro`)
  }
  // slim 镜像不带 CA 证书；把证书卷只读挂到 /etc/ssl/certs，
  // 否则读它的插件会被误判成加载失败。
  if (options.certsVolume) {
    args.push('-v', `${options.certsVolume}:/etc/ssl/certs:ro`)
  }
  if (options.storeVolume) {
    args.push('-v', `${options.storeVolume}:/dsh-store:rw`)
  }
  // 把卷里的 .npmrc 作为 userconfig 显式挂进 /root 之外的可读位置。
  if (options.volumes?.length) {
    args.push('-v', `${options.volumes[0]}:/dsh-config:ro`)
  }
  args.push('--network', options.network ? 'bridge' : 'none')
  // Windows 的 bind mount 属主是宿主用户，容器内用非 root 会 EACCES 写 /work。
  // 隔离靠 --read-only 根 + --cap-drop ALL + no-new-privileges + 断网，
  // 而不是靠容器内 uid（Dev Containers 在 Windows 上同样以 root 运行）。
  if (process.platform !== 'win32' && process.env.DSHQ_SANDBOX_USER !== '0') {
    args.push('--user', '65534:65534')
  }
  // 用 sh -c 执行，而不是改 entrypoint：
  // 1) 绕过 node 镜像的 docker-entrypoint.sh（它会尝试跑 npm）；
  // 2) 保留 PATH，DSH 的 native addon 需要它。
  const quoted = command.map((part) => (/[\s"']/.test(part) ? JSON.stringify(part) : part)).join(' ')
  args.push('--entrypoint', '/bin/sh', runtime.image, '-c', `exec ${quoted}`)
  return args
}

/**
 * 把宿主上的 job 目录搬进沙箱。
 *
 * 参考 Dev Containers / Codespaces / Codex 的做法：**只挂载一个工作目录，
 * 沙箱内所有路径都在它下面**，而不是逐个翻译绝对路径。这样 patch 文件、
 * DSH_HOME、插件目录、事件日志都能用同一套相对路径，不需要平台特判。
 */
export interface SandboxStaging {
  /** 沙箱内的工作目录根，例如 /work 或 /tmp/dshq-job-abc。 */
  workdir: string
  /** 宿主 job 目录 → 沙箱内路径。 */
  toInner(hostPath: string): string
  /** 运行前把宿主目录同步进沙箱（Docker 用 bind mount，无需复制）。 */
  prepare(): Promise<void>
  /** 运行后把沙箱内产物同步回宿主。 */
  collect(): Promise<void>
  /** 清理沙箱内的临时目录。 */
  cleanup(): Promise<void>
}

async function wsl(executable: string | undefined, distro: string, script: string) {
  const result = await execa(executable ?? 'wsl', ['-d', distro, '--', 'bash', '-lc', script], {
    reject: false,
    timeout: 120_000,
    windowsHide: true,
    env: { WSL_UTF8: '1' },
  })
  if (result.exitCode !== 0) {
    throw new Error(
      `wsl ${distro}: ${(result.stderr || result.stdout || '').slice(-400) || `exit ${result.exitCode}`}`,
    )
  }
  return result
}

/** Docker：bind mount 整个 job 目录到 /work，路径直接映射。 */
function dockerStaging(hostJobDir: string, runtime: SandboxRuntime): SandboxStaging {
  return {
    workdir: runtime.workdir || '/work',
    toInner(hostPath: string) {
      // 插件目录由 buildSandboxArgs 单独只读挂到 /plugin。
      if (!hostPath.startsWith(hostJobDir)) return '/plugin'
      const rel = path.relative(hostJobDir, hostPath).split(path.sep).join('/')
      return `${this.workdir}/${rel}`.replace(/\/+$/, '')
    },
    async prepare() {
      // pnpm / DSH 需要在 /work 下写缓存与 home。
      await mkdir(path.join(hostJobDir, '.pnpm-home'), { recursive: true })
      await mkdir(path.join(hostJobDir, '.pnpm-store'), { recursive: true })
      await mkdir(path.join(hostJobDir, '.tmp'), { recursive: true })
    },
    async collect() {},
    async cleanup() {},
  }
}

/** WSL：把 job 目录 tar 进发行版，跑完再 tar 回来。 */
function wslStaging(hostJobDir: string, distro: string): SandboxStaging {
  // WSL2 已把 C:/ 挂到 /mnt/c：job 目录直接用 /mnt 路径引用，
  // 不需要 tar 同步，也就不会出现「同步把 profile 删掉」的问题。
  // 隔离靠：独立 user/mount/pid/net 命名空间 + 系统目录只读 + 清空 Windows PATH。
  void distro
  return {
    workdir: toWslPath(hostJobDir),
    toInner(hostPath: string) {
      return toWslPath(hostPath)
    },
    async prepare() {},
    async collect() {},
    async cleanup() {},
  }
}

/** C:/Users/x → /mnt/c/Users/x；D:/a → /mnt/d/a。 */
function toWslPath(hostPath: string): string {
  const normalized = hostPath.replace(/\\/g, '/')
  const match = /^([A-Za-z]):\/(.*)$/.exec(normalized)
  if (match) return `/mnt/${match[1].toLowerCase()}/${match[2]}`
  return normalized
}

function shellQuotePath(value: string): string {
  return `'${value.replace(/'/g, `'\''`)}'`
}

/** 用系统 tar 打包目录（Windows 10+ 自带 bsdtar，Linux 自带 GNU tar）。 */
async function tarDirectory(dir: string): Promise<Buffer> {
  // Windows 的 bsdtar 不接受 `C:/...` 作为 -C 参数；用 cwd + 相对路径。
  const result = await execa('tar', ['-cf', '-', '.'], {
    cwd: dir,
    encoding: 'buffer',
    timeout: 180_000,
    windowsHide: true,
  })
  return result.stdout as Buffer
}

async function untarInto(dir: string, archive: Buffer): Promise<void> {
  await execa('tar', ['-xf', '-'], {
    cwd: dir,
    input: archive,
    timeout: 180_000,
    windowsHide: true,
  })
}

/**
 * 沙箱内需要一份 Linux 版 DSH：宿主上解析到的可能是 Windows 的 `dsh.cmd`，
 * 在容器/WSL 里无法执行。这里在沙箱侧装一次（联网），之后离线运行。
 *
 * 参考 Dev Containers 的做法：运行时依赖装进持久缓存，job 目录只放本次数据。
 */
export interface SandboxDshRuntime {
  /** 沙箱内可执行的 node 参数（bin.js 的沙箱内路径）。 */
  binPath: string
  /** 沙箱内可用的 node 命令。 */
  nodeCommand: string
  installed: boolean
  note?: string
  /** Docker 命名卷（比 bind mount 稳定）。 */
  volume?: string
  /**
   * 装着 CA 证书的独立命名卷，运行时只读挂到 `/etc/ssl/certs`。
   * slim 镜像不带证书；用独立卷而不是 `volume/certs` 子路径，因为
   * Docker 不接受「卷名/子路径」这种挂载写法。
   */
  certsVolume?: string
  /**
   * pnpm store 的命名卷，运行时读写挂到 `/dsh-store`。
   * profile 冷装 700+ 个包；store 落在 Windows bind mount 上时解包要十分钟，
   * 放进卷里跨运行复用后，重复体检只需要 import（复制），不再下载解包。
   */
  storeVolume?: string
  /** 沙箱镜像里实际的 node 版本（如 v24.13.0），用于报告如实标注运行环境。 */
  nodeVersion?: string
  /** WSL 内的版本化缓存目录；Docker 后端没有这个字段。 */
  cacheDir?: string
}

export async function ensureSandboxDsh(options: {
  runtime: SandboxRuntime
  version: string
  hostCacheDir: string
  timeoutMs?: number
  /** 宿主配置的 npm registry；容器默认走 npmjs.org，国内常超时。 */
  registry?: string
  log?: (message: string) => void
}): Promise<SandboxDshRuntime> {
  const { runtime, version, hostCacheDir } = options
  const timeoutMs = options.timeoutMs ?? 600_000
  const log = options.log ?? (() => {})
  const pkg = `@deepseek-ai/dsh@${version}`

  if (runtime.backend === 'docker' || runtime.backend === 'podman') {
    // Docker Desktop 在 Windows 上用 bind mount 时，npm 的 rename 会 EACCES
    // （9p/virtiofs 跨边界不支持 rename）。改用命名卷：卷在 Linux VM 内部，
    // 行为与原生 Linux 一致。
    //
    // 卷名带版本：版本矩阵要真的跑不同的 DSH，共用同一个卷会让第二个版本
    // 静默复用第一个版本的 bin.js，报告写 A 实际跑 B——矩阵结论就成了假的。
    const volume =
      process.env.DSHQ_SANDBOX_VOLUME ?? `dshq-sandbox-runtime-${version.replace(/[^0-9A-Za-z._-]/g, '-')}`
    const inner = '/dsh-runtime'
    const bin = `${inner}/node_modules/@deepseek-ai/dsh/lib/bin.js`
    const docker = async (args: string[], timeout: number) =>
      execa(runtime.backend, args, {
        reject: false,
        timeout,
        windowsHide: true,
        env: { ...process.env, ...CONTAINER_ENV },
      })

    await docker(['volume', 'create', volume], 60_000)
    // node:*-slim 不带 CA 证书，插件或 DSH 里任何读 /etc/ssl/certs 的代码都会
    // 报 "Cannot open directory /etc/ssl/certs"，被误判成加载失败。
    // 用一个独立的命名卷装证书，运行时只读挂到 /etc/ssl/certs。
    const certsVolume = `${volume}-certs`
    await docker(['volume', 'create', certsVolume], 60_000)
    // pnpm store 也放命名卷并跨运行复用：/work 是 host 的 bind mount，
    // 冷装时 700+ 个包在这里解包（十几分钟），warm store 后只剩解压好的
    // 内容 import 到 node_modules。容器默认以 root 跑，但镜像可能换成
    // 非 root 用户，先 chmod 放开写权限。
    const storeVolume = `${volume}-store`
    await docker(['volume', 'create', storeVolume], 60_000)
    await docker(
      [
        'run',
        '--rm',
        '-v',
        `${storeVolume}:/store:rw`,
        '--entrypoint',
        'sh',
        runtime.image,
        '-c',
        'mkdir -p /store/pnpm && chmod -R 777 /store',
      ],
      60_000,
    )
    const certScript = [
      `node -e "const fs=require('fs');const c=require('tls').getCACertificates('default');fs.writeFileSync('/certs/ca-certificates.crt',c.map(x=>x.trim()).join('\\\\n')+'\\\\n')"`,
      `test -s /certs/ca-certificates.crt`,
    ].join(' && ')
    await docker(
      ['run', '--rm', '-v', `${certsVolume}:/certs:rw`, '--entrypoint', 'sh', runtime.image, '-c', certScript],
      60_000,
    )
    // 复用前必须确认卷里那份 DSH 就是请求的版本，而且能真的跑起来。
    //
    // 只看 bin.js 存在 + package.json 版本号不够：安装被超时杀掉时会留下半装的
    // 依赖树——顶层包在、嵌套依赖是空目录（实测 0.3.0-rc.1 的
    // npm-run-path/node_modules/path-key 为空，`dsh --version` 能跑，但
    // `dsh plugin add` 一 import 就 ERR_MODULE_NOT_FOUND）。这种卷必须重装。
    const checkScript = [
      `test -f ${bin}`,
      `node -e "const v=require('${inner}/node_modules/@deepseek-ai/dsh/package.json').version;process.exit(v==='${version}'?0:1)"`,
      // 真正跑一次入口：能加载完整依赖树才算装好。
      `node ${bin} --version > /dev/null`,
      `test -s ${inner}/package-lock.json`,
    ].join(' && ')
    const probeNodeVersion = async () => {
      const probe = await docker(['run', '--rm', '--entrypoint', 'node', runtime.image, '-v'], 30_000)
      return probe.exitCode === 0 ? probe.stdout.trim() || undefined : undefined
    }
    const check = await docker(
      ['run', '--rm', '-v', `${volume}:${inner}:ro`, '--entrypoint', 'sh', runtime.image, '-c', checkScript],
      60_000,
    )
    if (check.exitCode === 0) {
      const nodeVersion = await probeNodeVersion()
      return { binPath: bin, nodeCommand: 'node', installed: false, volume, certsVolume, storeVolume, nodeVersion }
    }
    log(`installing ${pkg} + pnpm into docker volume ${volume} ...`)
    // 必须一次装完：分开装 pnpm 会把同一卷里的 DSH 清掉（npm 按 package.json 裁剪）。
    // 这是沙箱里唯一需要联网的一步（profile 里的插件按本地路径装，不需要网络），
    // 网络抖动时重试一次；npm 自己的 fetch 也放宽重试，避免一次超时就判死。
    const npmInstall =
      'npm install --omit=dev --no-audit --no-fund --foreground-scripts --fetch-retries=5 --fetch-timeout=120000'
    // 先清掉上一次可能留下的半装树。安装被超时杀掉时 node_modules 会停在中间态
    // （顶层包在、嵌套依赖空），而 checkScript 以前只验版本号，于是下次直接复用
    // 这个坏卷，报 ERR_MODULE_NOT_FOUND——看起来像 DSH 自己坏了。
    // 这里清 node_modules 与 lockfile 后重装，保证卷要么完整、要么被重建。
    const installScript = [
      `cd ${inner}`,
      `rm -rf node_modules package-lock.json`,
      `printf '%s' '{"name":"dshq-sandbox-runtime","private":true,"dependencies":{"@deepseek-ai/dsh":"${version}","pnpm":"9"}}' > package.json`,
      `printf '%s\\n' 'ignore-workspace-root-check=true' 'manage-package-manager-versions=false'${options.registry ? ` 'registry=${options.registry}'` : ''} > ${inner}/.npmrc`,
      // DSH 依赖原生模块（node-addon-require-builtin），必须在 Linux 里跑安装脚本
      // 才能把平台预编译包链到 build/napi；跳过脚本会让它缺失。
      `(${npmInstall} || (echo 'dshq: npm install failed, retrying once...' && sleep 2 && ${npmInstall}))`,
      // 装完立刻自检一次入口；失败就当作安装失败，不留坏卷给下次复用。
      `node ${bin} --version > /dev/null`,
    ].join(' && ')
    const install = await docker(
      [
        'run',
        '--rm',
        '-v',
        `${volume}:${inner}:rw`,
        '-w',
        inner,
        '--entrypoint',
        'sh',
        runtime.image,
        '-c',
        installScript,
      ],
      timeoutMs,
    )
    if (install.exitCode !== 0) {
      // 半装的卷不能用：直接删掉，下次重装而不是复用坏数据。
      await docker(['volume', 'rm', '-f', volume], 60_000)
      const timedOut = install.timedOut === true
      throw new Error(
        timedOut
          ? `sandbox: 在 ${runtime.backend} 内安装 ${pkg} 超时（${Math.round(timeoutMs / 1000)}s）。首次安装约 790MB，网络慢时需要更久；卷已清理，重跑会重新安装。`
          : `sandbox: 无法在 ${runtime.backend} 内安装 ${pkg} + pnpm（需要网络）：${(install.stderr ?? '').slice(-600)}`,
      )
    }
    const nodeVersion = await probeNodeVersion()
    return { binPath: bin, nodeCommand: 'node', installed: true, volume, certsVolume, storeVolume, nodeVersion }
  }

  // WSL：装在发行版自己的缓存目录里，之后以只读根运行。
  // 缓存目录带版本，和 Docker 卷名同理：矩阵跑第二个版本时不能复用第一个
  // 版本的 bin.js，否则报告写 A、实际跑 B。复用前还会再校验 package.json
  // 里的版本，防止目录被手动改过。
  if (!/^[0-9A-Za-z][0-9A-Za-z._+-]*$/.test(version)) {
    throw new Error(`sandbox: 非法的 DSH 版本号 "${version}"`)
  }
  const distro = runtime.distro ?? DEFAULT_WSL_DISTRO
  const executable = resolveExecutable('wsl')
  const innerCache = `/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache-${version.replace(/[^0-9A-Za-z._-]/g, '-')}`
  const bin = `${innerCache}/node_modules/@deepseek-ai/dsh/lib/bin.js`
  const script = [
    `mkdir -p ${innerCache}`,
    `cd ${innerCache}`,
    // pnpm 在 profile 目录里 add 时会把 link 当成 workspace root；
    // 写一份 userconfig 关掉这个检查（DSH 用 pnpm 管 profile）。
    `printf '%s\\n' 'ignore-workspace-root-check=true' 'manage-package-manager-versions=false' > ${innerCache}/.npmrc`,
    // 三个条件都满足才算可复用：bin 存在、pnpm 存在、package.json 的版本一致。
    `if [ -f ${bin} ] && [ -x ${innerCache}/node_modules/.bin/pnpm ] && node -e "const v=require('${innerCache}/node_modules/@deepseek-ai/dsh/package.json').version;process.exit(v==='${version}'?0:1)"; then`,
    `  echo DSHQ_REUSED`,
    `  exit 0`,
    `fi`,
    `printf '%s' '{"name":"dshq-sandbox-runtime","private":true,"dependencies":{"@deepseek-ai/dsh":"${version}","pnpm":"9"}}' > package.json`,
    `npm install --omit=dev --no-audit --no-fund --foreground-scripts --fetch-retries=5 --fetch-timeout=120000 || exit 1`,
    `test -f ${bin} && test -x ${innerCache}/node_modules/.bin/pnpm`,
  ].join('\n')
  const result = await execa(executable ?? 'wsl', ['-d', distro, '--', 'bash', '-lc', script], {
    reject: false,
    timeout: timeoutMs,
    windowsHide: true,
    env: { WSL_UTF8: '1' },
  })
  if (result.exitCode !== 0) {
    throw new Error(
      `sandbox: 无法在 WSL 内安装 ${pkg}（需要网络）：${(result.stderr ?? '').slice(-500)}`,
    )
  }
  return {
    binPath: bin,
    nodeCommand: 'node',
    installed: !result.stdout.includes('DSHQ_REUSED'),
    cacheDir: innerCache,
  }
}

/** 沙箱容器都带 dshq-<宿主进程 PID>-<随机后缀> 的名字，方便追踪归属。 */
const SANDBOX_CONTAINER_RE = /^dshq-(\d+)-[0-9a-f]{8}$/

function hostProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM 说明进程还在，只是没权限发信号——不能当孤儿删。
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * 清掉宿主进程已经不在的沙箱容器。
 *
 * 控制台被重启、CLI 被 taskkill 时，runInSandbox 的清理逻辑没有机会执行，
 * 命名容器会一直留在 docker/podman 里占卷和 CPU。每次开跑前按名字里的
 * PID 判断归属进程是否活着，孤儿直接删；存活进程的容器不碰（并发运行安全）。
 */
async function sweepStaleContainers(backend: string): Promise<void> {
  const listed = await execa(backend, ['ps', '--format', '{{.Names}}'], {
    reject: false,
    timeout: 10_000,
    windowsHide: true,
    env: { ...process.env, ...CONTAINER_ENV },
  }).catch(() => undefined)
  if (!listed || listed.exitCode !== 0) return
  for (const raw of (listed.stdout ?? '').split(/\r?\n/)) {
    const name = raw.trim()
    const match = SANDBOX_CONTAINER_RE.exec(name)
    if (!match) continue
    const pid = Number(match[1])
    if (!Number.isFinite(pid) || pid <= 0) continue
    if (pid === process.pid || hostProcessAlive(pid)) continue
    await execa(backend, ['rm', '-f', name], {
      reject: false,
      timeout: 30_000,
      windowsHide: true,
      env: { ...process.env, ...CONTAINER_ENV },
    }).catch(() => {})
  }
}

export function createStaging(runtime: SandboxRuntime, hostJobDir: string): SandboxStaging {
  if (runtime.backend === 'wsl') {
    return wslStaging(hostJobDir, runtime.distro ?? DEFAULT_WSL_DISTRO)
  }
  return dockerStaging(hostJobDir, runtime)
}

/**
 * 在沙箱里执行一次命令（DSH 的 init / plugin add / dump-config）。
 *
 * 关键点：profile 必须在沙箱内创建，否则 `dsh plugin add` 会把宿主路径
 * （D:\... 或 /mnt/c/...）写进 profile，容器里解析不到。
 */
export async function runInSandbox(options: {
  runtime: SandboxRuntime
  tempDir: string
  pluginDir: string
  command: string[]
  network?: boolean
  timeoutMs?: number
  mounts?: Array<[string, string]>
  env?: Record<string, string>
  volumes?: string[]
  certsVolume?: string
  storeVolume?: string
}): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut?: boolean }> {
  // 只在 Docker/Podman 上命名：超时后 execa 在 Windows 上只杀掉 docker 客户端
  // （taskkill），容器里的进程还活着，不删就会一直占着卷和 CPU，
  // 下一次安装会撞上残留的 pnpm。命名后超时直接 rm -f。
  const name =
    options.runtime.backend === 'docker' || options.runtime.backend === 'podman'
      ? `dshq-${process.pid}-${randomUUID().slice(0, 8)}`
      : undefined
  const args = buildSandboxArgs({
    runtime: options.runtime,
    pluginDir: options.pluginDir,
    tempDir: options.tempDir,
    command: options.command,
    network: options.network,
    mounts: options.mounts,
    env: options.env,
    volumes: options.volumes,
    certsVolume: options.certsVolume,
    storeVolume: options.storeVolume,
    name,
  })
  if (name) await sweepStaleContainers(options.runtime.backend)
  const cleanup = async () => {
    if (!name) return
    // 正常结束 `--rm` 已经删掉，这里删是兜底（幂等，失败不影响结果）。
    await execa(options.runtime.backend, ['rm', '-f', name], {
      reject: false,
      timeout: 30_000,
      windowsHide: true,
      env: { ...process.env, ...CONTAINER_ENV },
    }).catch(() => {})
  }
  try {
    const result = await execa(options.runtime.backend, args, {
      reject: false,
      timeout: options.timeoutMs ?? 300_000,
      all: true,
      windowsHide: true,
      env: { ...process.env, ...CONTAINER_ENV },
    })
    return {
      exitCode: result.exitCode ?? 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      timedOut: result.timedOut,
    }
  } finally {
    // 每一次沙箱命令结束都清理容器：超时、异常、正常退出都走这里。
    await cleanup()
  }
}

/** 用于日志 / 报告的简短描述。 */
export function describeSandbox(runtime: SandboxRuntime): string {
  if (runtime.backend === 'wsl') {
    return `wsl:${runtime.distro ?? DEFAULT_WSL_DISTRO} · bubblewrap · 最小挂载 · 独立命名空间 · 默认断网`
  }
  if (runtime.backend === 'bwrap') {
    return 'bwrap · 只读根文件系统 · 独立命名空间 · 默认断网'
  }
  return `${runtime.backend} · ${runtime.image} · 只读挂载 · 默认断网`
}

export function sandboxTempRoot(): string {
  return os.tmpdir()
}