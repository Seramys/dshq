import { resolveViewportScale, SCALE_BREAKPOINT } from './viewport'

/**
 * 导航布局。
 *
 * - `auto`：跟随宿主。嵌入 DSH 时，宿主侧栏展开 → 顶部导航，收起 → 侧边导航；
 *   独立打开时跟随窗口宽度。
 * - `top` / `side`：用户手动固定，不再随宿主或宽度变化。
 */
export type NavLayout = 'auto' | 'top' | 'side'
export type NavPlacement = 'top' | 'side'

const KEY = 'dshq.navLayout'

/**
 * 低于这个宽度就切到顶部导航。
 *
 * 页面按设计稿宽度绘制，窄窗口用 CSS zoom 等比缩小（见 lib/viewport.ts），所以
 * 判断时必须用「缩放后的设计宽度」而不是原始窗口宽度，否则窗口变窄后布局其实仍是
 * 1440 的排法，却会被误判成窄屏。两个断点因此共用同一个常量。
 */
export const TOP_NAV_BREAKPOINT = SCALE_BREAKPOINT

/** 宿主侧栏至少占这么宽；更小的宽度差按窗口边框处理。 */
const HOST_PANEL_MIN_INSET = 240
/** 读不到宿主窗口宽度时，用屏幕工作区估算，额外给窗口边框留余量。 */
const HOST_PANEL_SCREEN_INSET = 280

export interface HostEnv {
  /** 是否从 DSH 的 iframe（?embedded=1）里打开。 */
  embedded: boolean
  /** iframe 所属的顶层窗口宽度；个别运行时会报成 iframe 自身宽度。 */
  outerWidth: number
  /** 屏幕工作区宽度。 */
  screenWidth: number
}

function readHostEnv(): HostEnv {
  if (typeof window === 'undefined') return { embedded: false, outerWidth: 0, screenWidth: 0 }
  let embedded = false
  try {
    embedded = new URLSearchParams(window.location.search).get('embedded') === '1'
  } catch {
    embedded = false
  }
  return {
    embedded,
    outerWidth: window.outerWidth || 0,
    screenWidth: window.screen?.availWidth || window.screen?.width || 0,
  }
}

/**
 * 嵌入 DSH 时，宿主侧栏是否展开。
 *
 * DSH 把控制台放进 iframe，宿主侧栏一展开，iframe 就变窄。iframe 里
 * `outerWidth` 是顶层窗口宽度（Chromium 行为），和 `innerWidth` 的差值近似
 * 「宿主侧栏 + 窗口边框」；如果运行时把它报成 iframe 自身宽度，则退回屏幕
 * 工作区估算。
 */
export function hostPanelOpen(width: number, env: HostEnv = readHostEnv()): boolean {
  if (!env.embedded) return false
  // outerWidth 属于宿主窗口时，它和 iframe 的差值就是侧栏 + 窗口边框，最可靠。
  if (env.outerWidth > width) return env.outerWidth - width >= HOST_PANEL_MIN_INSET
  // 读不到宿主窗口时（某些运行时返回 iframe 自身宽度或 0），退回屏幕工作区。
  return env.screenWidth > 0 && env.screenWidth - width >= HOST_PANEL_SCREEN_INSET
}

/**
 * 把真实窗口宽度换算成缩放后的设计宽度。
 *
 * 与 lib/viewport.ts 的 `#root { width: 100vw / scale; zoom: scale }` 保持一致：
 * 缩放时布局宽度恒为设计稿宽度，不缩放时就是真实宽度。
 */
export function designWidth(width: number): number {
  const scale = resolveViewportScale(width)
  return scale > 0 ? Math.round(width / scale) : width
}

export function readNavLayout(): NavLayout {
  try {
    const value = localStorage.getItem(KEY)
    if (value === 'top' || value === 'side' || value === 'auto') return value
  } catch {
    // localStorage 不可用时用默认值
  }
  return 'auto'
}

export function writeNavLayout(layout: NavLayout): void {
  try {
    localStorage.setItem(KEY, layout)
  } catch {
    // ignore
  }
}

export interface PlacementContext {
  /**
   * DSH 插件直接测出来的宿主侧栏状态。有它就优先使用，不再靠宽度猜。
   */
  hostSidebarOpen?: boolean | null
  /** 测试或服务端渲染时注入的宿主环境。 */
  env?: HostEnv
}

export function resolvePlacement(
  layout: NavLayout,
  width: number,
  context: PlacementContext = {},
): NavPlacement {
  if (layout === 'top') return 'top'
  if (layout === 'side') return 'side'

  const narrow = designWidth(width) < TOP_NAV_BREAKPOINT

  // 1. 面板直接测出来的状态最可信：宿主侧栏展开 → 必用顶部导航，
  //    否则侧边导航会和宿主侧栏抢同一块空间。
  if (context.hostSidebarOpen === true) return 'top'
  // 2. 明确上报「已收起」时回到正常判断：宽度够就用侧边，太窄仍用顶部，
  //    避免 900px 这种宽度下侧边导航把内容挤没。
  if (context.hostSidebarOpen === false) return narrow ? 'top' : 'side'

  // 3. 还没收到上报：嵌入时用宿主窗口宽度推断侧栏是否展开。
  const env = context.env ?? readHostEnv()
  if (env.embedded) return hostPanelOpen(width, env) ? 'top' : 'side'

  // 4. 独立打开：按缩放后的设计宽度决定。
  return narrow ? 'top' : 'side'
}

export function nextLayout(
  layout: NavLayout,
  width: number,
  context: PlacementContext = {},
): NavLayout {
  // 只有两种状态：自动 ↔ 固定。
  //   - auto 点一下 → 固定成「当前形态的另一种」，让用户马上看到变化；
  //   - 已固定再点 → 回到 auto，重新跟随宿主侧栏 / 窗口宽度。
  // 之前 auto → top → side 的单向循环会让用户永远回不到「跟随宿主」。
  if (layout !== 'auto') return 'auto'
  const current = resolvePlacement(layout, width, context)
  return current === 'top' ? 'side' : 'top'
}
