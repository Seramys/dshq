/**
 * 视口等比缩放。
 *
 * 页面按 1440px 宽的设计稿绘制。窗口宽度落在 1100–1440px 之间时，整页用 CSS
 * zoom 等比缩小：布局、间距、字号比例与 1440px 时完全一致，只是整体更小。
 * 低于 1100px（导航切换为顶部栏的位置）时不再缩放，改由响应式布局接管，
 * 保证小屏上文字仍然可读。
 *
 * 1100px 这个分界与 tailwind 的 `xl` 断点、以及导航的 TOP_NAV_BREAKPOINT
 * 保持一致，避免出现「内容按 1440 排版、断点却按真实宽度判断」的错位。
 */
export const DESIGN_WIDTH = 1440
export const SCALE_BREAKPOINT = 1100

export function resolveViewportScale(width: number): number {
  if (width < SCALE_BREAKPOINT) return 1
  return Math.min(1, width / DESIGN_WIDTH)
}

export function initViewportScale(): void {
  if (typeof window === 'undefined') return
  const root = document.documentElement
  let timer = 0

  const apply = () => {
    timer = 0
    root.style.setProperty('--ui-scale', resolveViewportScale(window.innerWidth).toFixed(4))
  }

  // 用 setTimeout 合并连续 resize（rAF 在后台标签页 / 嵌入式预览里可能被暂停）。
  const schedule = () => {
    if (timer) return
    timer = window.setTimeout(apply, 16)
  }

  apply()
  window.addEventListener('resize', schedule)
  window.addEventListener('orientationchange', schedule)
  window.visualViewport?.addEventListener('resize', schedule)

  // 部分宿主（桌面壳、预览面板）只改视口尺寸、不派发 window resize，
  // 用 ResizeObserver 兜底。
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(schedule).observe(root)
  }
}
