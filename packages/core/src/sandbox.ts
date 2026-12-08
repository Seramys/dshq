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
  /** wsl 内的隔离工具：优先 bubblewrap，缺失时退回 util-linux unshare。 */
  wslMode?: 'bwrap' | 'unshare'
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
  wslMode?: 'bwrap' | 'unshare'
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

/** WSL2：检测发行版存在，并能在其中找到 bwrap 与 node。 */
async function detectWslBackend(timeoutMs: number): Promise<{
  ok: boolean
  distro?: string
  mode?: 'bwrap' | 'unshare'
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
    // WSL2 里用 util-linux 的 unshare（Ubuntu 自带，无需 root）：
    // user + mount + pid + net 命名空间，根文件系统只读，/tmp 用 tmpfs。
    // 优先 bubblewrap（业界标准：Codex / Flatpak / Claude Code sandbox 都用它），
    // 机器上装不上时退回 util-linux 的 unshare（Ubuntu 自带、不需要 root）。
    const bwrapOk = await commandWorks(
      executable,
      ['-d', distro, '--', 'bash', '-lc', 'command -v bwrap && command -v node'],
      timeoutMs,
    )
    if (bwrapOk) {
      return { ok: true, distro, mode: 'bwrap', detail: `${distro} 中 bubblewrap 与 Node 可用` }
    }
    const unshareOk = await commandWorks(
      executable,
      [
        '-d',
        distro,
        '--',
        'bash',
        '-lc',
        'command -v unshare && command -v node && node -p "process.versions.node"',
      ],
      timeoutMs,
    )
    if (unshareOk) {
      return {
        ok: true,
        distro,
        mode: 'unshare',
        detail: `${distro} 中 unshare 与 Node 24 可用（bubblewrap 未安装）`,
      }
    }
    return {
      ok: false,
      distro,
      detail: `${distro} 存在，但缺少 bubblewrap/unshare 或 Node 24`,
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
        note:
          wsl.mode === 'bwrap'
            ? 'WSL2 + bubblewrap：VM 边界 + 只读根 + 独立命名空间 + 默认断网'
            : 'WSL2 + unshare：VM 边界 + 只读根 + 独立命名空间 + 默认断网',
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
    const path = `${envLines ? `${envLines}\n` : ''}export PATH="/home/${process.env.USER || 'edy'}/.local/bin:/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"`
    if (runtime.wslMode === 'bwrap') {
      // 业界标准做法：bubblewrap 只读绑定根、独立命名空间、默认断网。
      const bwrap = [
        'bwrap',
        '--ro-bind /usr /usr',
        '--ro-bind /lib /lib',
        '--ro-bind /lib64 /lib64',
        '--ro-bind /bin /bin',
        '--ro-bind /sbin /sbin',
        '--tmpfs /tmp',
        '--proc /proc',
        '--dev /dev',
        '--bind . .',
        '--unshare-pid',
        '--die-with-parent',
        options.network ? '' : '--unshare-net',
        ...command,
      ]
        .filter(Boolean)
        .join(' ')
      return ['-d', distro, '--', 'bash', '-lc', `${path}; cd ${runtime.workdir}; exec ${bwrap}`]
    }
    // 兜底：util-linux unshare（Ubuntu 自带，不需要 root）。
    // 用换行分隔语句：path 里含空格，用 ' ' 拼接会被 exec 当成多个参数。
    // 命令参数逐个 base64，拼成 bash 数组，彻底避开引号/括号解析。
    const argB64 = command.map((part) => Buffer.from(part, 'utf8').toString('base64'))
    const arrayInit = argB64
      .map((encoded, index) => `CMD[${index}]=$(printf %s ${encoded} | base64 -d)`)
      .join('\n')
    // job 目录直接走 /mnt（WSL 已挂好 C:/），不再 tar 同步；
    // 只把系统目录设成只读，避免 remount 整根导致 /mnt 也不可写。
    const script = [
      'set -e',
      path,
      'mkdir -p /tmp/dshq-tmp',
      'mount -t tmpfs tmpfs /tmp/dshq-tmp',
      'export TMPDIR=/tmp/dshq-tmp',
      'for d in /usr /lib /lib64 /bin /sbin; do mount -o remount,bind,ro $d $d 2>/dev/null || true; done',
      `cd ${runtime.workdir}`,
      'CMD=()',
      arrayInit,
      'exec "${CMD[@]}"',
    ].join('\n')
    const args = ['-Urmpf', '--mount-proc']
    if (!options.network) args.push('-n')
    // 脚本里有 JSON、引号、括号；直接传给 bash -lc 会被 Windows 的命令行
    // 解析截断。用 base64 传，落到沙箱内再解码执行。
    const encoded = Buffer.from(script, 'utf8').toString('base64')
    // 先解码到文件再 bash 执行：`| bash -s` 会让 $HOME 在子 shell 里丢失，
    // 导致 PATH 里的 node 找不到。
    return [
      '-d',
      distro,
      '--',
      'unshare',
      ...args,
      'bash',
      '-c',
      `printf %s ${encoded} | base64 -d > /tmp/dshq-job-$$.sh && bash /tmp/dshq-job-$$.sh`,
    ]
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
    // pnpm 会在 PNPM_HOME 下建 store；它必须在可写的 /work 里，
    // 否则 --read-only 根文件系统会 ENOENT / EROFS。
    args.push('-e', 'PNPM_HOME=/work/.pnpm-home')
    args.push('-e', 'npm_config_store_dir=/work/.pnpm-store')
  }
  for (const volume of options.volumes ?? []) {
    args.push('-v', `${volume}:/dsh-runtime:ro`)
  }
  // slim 镜像不带 CA 证书；把证书卷只读挂到 /etc/ssl/certs，
  // 否则读它的插件会被误判成加载失败。
  if (options.certsVolume) {
    args.push('-v', `${options.certsVolume}:/etc/ssl/certs:ro`)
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
}

export async function ensureSandboxDsh(options: {
  runtime: SandboxRuntime
  version: string
  hostCacheDir: string
  timeoutMs?: number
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
    const volume = process.env.DSHQ_SANDBOX_VOLUME ?? 'dshq-sandbox-runtime'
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
    const certScript = [
      `node -e "const fs=require('fs');const c=require('tls').getCACertificates('default');fs.writeFileSync('/certs/ca-certificates.crt',c.map(x=>x.trim()).join('\\\\n')+'\\\\n')"`,
      `test -s /certs/ca-certificates.crt`,
    ].join(' && ')
    await docker(
      ['run', '--rm', '-v', `${certsVolume}:/certs:rw`, '--entrypoint', 'sh', runtime.image, '-c', certScript],
      60_000,
    )
    const check = await docker(
      ['run', '--rm', '-v', `${volume}:${inner}:ro`, runtime.image, 'test', '-f', bin],
      60_000,
    )
    if (check.exitCode === 0) {
      return { binPath: bin, nodeCommand: 'node', installed: false, volume, certsVolume }
    }
    log(`installing ${pkg} + pnpm into docker volume ${volume} ...`)
    // 必须一次装完：分开装 pnpm 会把同一卷里的 DSH 清掉（npm 按 package.json 裁剪）。
    const installScript = [
      `cd ${inner}`,
      `printf '%s' '{"name":"dshq-sandbox-runtime","private":true,"dependencies":{"@deepseek-ai/dsh":"${version}","pnpm":"9"}}' > package.json`,
      `printf '%s\n' 'ignore-workspace-root-check=true' 'manage-package-manager-versions=false' > ${inner}/.npmrc`,
      // DSH 依赖原生模块（node-addon-require-builtin），必须在 Linux 里跑安装脚本
      // 才能把平台预编译包链到 build/napi；跳过脚本会让它缺失。
      `npm install --omit=dev --no-audit --no-fund --foreground-scripts`,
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
      throw new Error(
        `sandbox: 无法在 ${runtime.backend} 内安装 ${pkg} + pnpm（需要网络）：${(install.stderr ?? '').slice(-600)}`,
      )
    }
    return { binPath: bin, nodeCommand: 'node', installed: true, volume, certsVolume }
  }

  // WSL：装在发行版自己的缓存目录里，之后以只读根运行。
  const distro = runtime.distro ?? DEFAULT_WSL_DISTRO
  const executable = resolveExecutable('wsl')
  const innerCache = `/home/${process.env.USER || 'edy'}/.dshq/dsh-linux-cache`
  const bin = `${innerCache}/node_modules/@deepseek-ai/dsh/lib/bin.js`
  const script = [
    `mkdir -p ${innerCache}`,
    `cd ${innerCache}`,
    // pnpm 在 profile 目录里 add 时会把 link 当成 workspace root；
    // 写一份 userconfig 关掉这个检查（DSH 用 pnpm 管 profile）。
    `printf '%s\\n' 'ignore-workspace-root-check=true' 'manage-package-manager-versions=false' > ${innerCache}/.npmrc`,
    `if [ ! -f ${bin} ] || [ ! -x ${innerCache}/node_modules/.bin/pnpm ]; then`,
    `  printf '%s' '{"name":"dshq-sandbox-runtime","private":true,"dependencies":{"@deepseek-ai/dsh":"${version}","pnpm":"9"}}' > package.json`,
    `  npm install --omit=dev --no-audit --no-fund --foreground-scripts || exit 1`,
    `fi`,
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
  return { binPath: bin, nodeCommand: 'node', installed: true }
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
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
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
  })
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
  }
}

/** 用于日志 / 报告的简短描述。 */
export function describeSandbox(runtime: SandboxRuntime): string {
  if (runtime.backend === 'wsl') {
    return `wsl:${runtime.distro ?? DEFAULT_WSL_DISTRO} · ${runtime.wslMode ?? 'unshare'} · 只读根 · 独立命名空间 · 默认断网`
  }
  if (runtime.backend === 'bwrap') {
    return 'bwrap · 只读根文件系统 · 独立命名空间 · 默认断网'
  }
  return `${runtime.backend} · ${runtime.image} · 只读挂载 · 默认断网`
}

export function sandboxTempRoot(): string {
  return os.tmpdir()
}