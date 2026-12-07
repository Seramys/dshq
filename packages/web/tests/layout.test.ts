import { describe, expect, it } from 'vitest'
import { hostPanelOpen, resolvePlacement, type HostEnv } from '../src/lib/layout'

const env = (embedded: boolean, outerWidth: number, screenWidth = 1536): HostEnv => ({
  embedded,
  outerWidth,
  screenWidth,
})

describe('hostPanelOpen', () => {
  it('独立打开时永远不判定宿主侧栏', () => {
    expect(hostPanelOpen(1166, env(false, 1486))).toBe(false)
  })

  it('宿主窗口 1486、iframe 1166 时判定宿主侧栏展开', () => {
    expect(hostPanelOpen(1166, env(true, 1486))).toBe(true)
  })

  it('iframe 接近宿主窗口宽时判定收起，窗口边框不算侧栏', () => {
    expect(hostPanelOpen(1460, env(true, 1486))).toBe(false)
    expect(hostPanelOpen(1400, env(true, 1480))).toBe(false)
  })

  it('outerWidth 报成 iframe 宽度时退回屏幕工作区估算', () => {
    expect(hostPanelOpen(1166, env(true, 1166, 1536))).toBe(true)
    expect(hostPanelOpen(1460, env(true, 1460, 1536))).toBe(false)
  })
})

describe('resolvePlacement', () => {
  it('嵌入 + 宿主侧栏展开：窗口再宽也用顶部导航', () => {
    expect(resolvePlacement('auto', 1166, { env: env(true, 1486) })).toBe('top')
    // 大屏 + 宿主侧栏：iframe 1600 已经很宽，但宿主窗口 1920 说明侧栏仍展开
    expect(resolvePlacement('auto', 1600, { env: env(true, 1920) })).toBe('top')
  })

  it('嵌入 + 宿主侧栏收起：恢复侧边导航', () => {
    expect(resolvePlacement('auto', 1460, { env: env(true, 1486) })).toBe('side')
  })

  it('插件直接上报的宿主状态优先于宽度推断', () => {
    expect(resolvePlacement('auto', 1600, { hostSidebarOpen: true })).toBe('top')
    expect(resolvePlacement('auto', 900, { hostSidebarOpen: false })).toBe('top')
    expect(
      resolvePlacement('auto', 1600, {
        hostSidebarOpen: false,
        env: env(true, 1920),
      }),
    ).toBe('side')
  })

  it('独立打开：沿用设计宽度断点', () => {
    expect(resolvePlacement('auto', 1460, { env: env(false, 1486) })).toBe('side')
    expect(resolvePlacement('auto', 1000, { env: env(false, 1486) })).toBe('top')
  })

  it('手动固定优先于自动判断', () => {
    expect(resolvePlacement('top', 1460, { env: env(false, 1486) })).toBe('top')
    expect(resolvePlacement('side', 1000, { env: env(true, 1486) })).toBe('side')
  })
})