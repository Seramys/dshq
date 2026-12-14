import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const sandboxSource = readFileSync(
  fileURLToPath(new URL('../src/sandbox.ts', import.meta.url)),
  'utf8',
)

/**
 * 沙箱运行时卷的复用检查。
 *
 * 真实事故：安装 DSH 0.3.0-rc.1 时被超时杀掉，卷里留下半装的依赖树
 * （`npm-run-path/node_modules/path-key` 是空目录）。复用检查只比对版本号，
 * 于是下次直接复用坏卷，`dsh plugin add` 一 import 就 ERR_MODULE_NOT_FOUND，
 * 被记成「DSH 自身无法启动」，把插件打到 59 分 broken。
 */
describe('sandbox runtime volume reuse', () => {
  it('health-checks the entry before reusing a volume', () => {
    // 复用检查必须真的跑一次 bin.js，而不是只看 package.json 的版本号。
    const checkBlock = sandboxSource.slice(
      sandboxSource.indexOf('const checkScript = ['),
      sandboxSource.indexOf('const probeNodeVersion'),
    )
    expect(checkBlock).toContain('--version')
    expect(checkBlock).toContain('package-lock.json')
  })

  it('wipes a half-installed tree before installing', () => {
    const installBlock = sandboxSource.slice(
      sandboxSource.indexOf('const installScript = ['),
      sandboxSource.indexOf('const install = await docker'),
    )
    expect(installBlock).toContain('rm -rf node_modules package-lock.json')
    expect(installBlock).toContain('--version')
  })

  it('drops the volume when the install fails, so a bad tree is never reused', () => {
    const failBlock = sandboxSource.slice(
      sandboxSource.indexOf('if (install.exitCode !== 0)'),
      sandboxSource.lastIndexOf('const nodeVersion = await probeNodeVersion()'),
    )
    expect(failBlock).toContain("'volume', 'rm', '-f'")
    expect(failBlock).toContain('超时')
  })
})
