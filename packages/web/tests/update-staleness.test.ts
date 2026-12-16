import { describe, expect, it } from 'vitest'
import { isNewer, INSTALLED_VERSION_KEY } from '../src/lib/update.js'

/**
 * 更新完成后「更新」按钮要立刻消失。
 *
 * 真实事故：点更新后进度闪一下就退回按钮；更新其实已经装好、插件也重启了，
 * 但旧进程报的 current 还是老版本，下一次轮询又把「有更新」设回来，
 * 按钮一直挂着，要手动刷新页面才消失。
 *
 * 这里覆盖判据本身：装过的版本记在 sessionStorage，只有 latest 比它新才显示。
 */
describe('update button staleness', () => {
  it('does not treat an installed version as still outdated', () => {
    // 装到 2.1.2 后，npm 上的 latest 也是 2.1.2 —— 不该再提示。
    expect(isNewer('2.1.2', '2.1.2')).toBe(false)
    // 只有确实更新的版本才提示。
    expect(isNewer('2.1.3', '2.1.2')).toBe(true)
    expect(isNewer('2.1.2', '2.1.3')).toBe(false)
  })

  it('compares prerelease tags the same way the CLI does', () => {
    expect(isNewer('2.2.0-rc.1', '2.1.9')).toBe(true)
    expect(isNewer('2.1.2', '2.1.2-rc.1')).toBe(false)
  })

  it('keeps a stable storage key for the installed version', () => {
    // 改这个 key 会让已更新过的用户重新看到「更新」按钮。
    expect(INSTALLED_VERSION_KEY).toBe('dshq.installedVersion')
  })
})
