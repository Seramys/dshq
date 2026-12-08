import { describe, expect, it } from 'vitest'
import { buildSandboxArgs, describeSandbox, detectSandbox } from '../src/sandbox.js'

const runtime = { backend: 'docker' as const, image: 'node:22-bookworm-slim', workdir: '/work' }

describe('buildSandboxArgs', () => {
  it('mounts the plugin read-only and the temp dir writable', () => {
    const args = buildSandboxArgs({
      runtime,
      pluginDir: '/repo/plugin',
      tempDir: '/tmp/dshq',
      command: ['node', 'bin.js'],
    })
    expect(args.slice(0, 2)).toEqual(['run', '--rm'])
    expect(args).toContain('--read-only')
    expect(args).toContain('/repo/plugin:/plugin:ro')
    expect(args).toContain('/tmp/dshq:/work:rw')
    expect(args).toContain('--cap-drop')
    expect(args).toContain('ALL')
    expect(args).toContain('no-new-privileges')
    expect(args).toContain('--pids-limit')
    expect(args).toContain('--memory')
    expect(args).toContain('--cpus')
  })

  it('disables networking by default and enables it on request', () => {
    const offline = buildSandboxArgs({
      runtime,
      pluginDir: '/p',
      tempDir: '/t',
      command: ['node'],
    })
    expect(offline.join(' ')).toContain('--network none')
    const online = buildSandboxArgs({
      runtime,
      pluginDir: '/p',
      tempDir: '/t',
      command: ['node'],
      network: true,
    })
    expect(online.join(' ')).toContain('--network bridge')
  })

  it('runs the command inside the image through sh -c', () => {
    const args = buildSandboxArgs({
      runtime,
      pluginDir: '/p',
      tempDir: '/t',
      command: ['node', 'bin.js', '--profile', 'x'],
    })
    // node 镜像的 entrypoint 会跑 npm，必须换成 /bin/sh -c；
    // 命令内容在最后的脚本参数里。
    const entry = args.indexOf('--entrypoint')
    expect(args[entry + 1]).toBe('/bin/sh')
    expect(args[entry + 2]).toBe('node:22-bookworm-slim')
    expect(args.at(-2)).toBe('-c')
    expect(args.at(-1)).toContain('bin.js')
  })

  it('describes the runtime for logs and reports', () => {
    expect(describeSandbox(runtime)).toContain('docker')
    expect(describeSandbox(runtime)).toContain('只读挂载')
  })
})

describe('detectSandbox', () => {
  it('reports unavailable with a reason when no backend responds', async () => {
    // 只探测 bubblewrap：GitHub 的 ubuntu runner 自带 Docker，默认探测会尝试拉镜像，
    // 在 5s 的测试超时内跑不完。
    const result = await detectSandbox({ backend: 'bwrap', timeoutMs: 1500 })
    if (result.available) {
      expect(result.backend).toBe('bwrap')
    } else {
      expect(result.reason).toMatch(/容器|Docker|Podman|bubblewrap/)
    }
  })
})
