import { useEffect, useState } from 'react'
import { DESIGN_WIDTH } from './viewport'

/**
 * DSH 插件在宿主页面里直接测量工作区宽度，通过 postMessage 告诉 iframe
 * 宿主侧栏是否展开。这里只接受父窗口发来的、结构正确的消息。
 */
export function useHostSidebarOpen(embedded: boolean): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null)

  useEffect(() => {
    if (!embedded || typeof window === 'undefined') return

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return
      const data = event.data as { type?: unknown; sidebarOpen?: unknown } | null
      if (!data || data.type !== 'dshq:host-layout') return
      if (typeof data.sidebarOpen === 'boolean') {
        setOpen(data.sidebarOpen)
        // 回执只带一个布尔值，方便宿主/联调脚本确认跨源消息已送达并生效。
        try {
          window.parent.postMessage(
            { type: 'dshq:host-layout:ack', sidebarOpen: data.sidebarOpen },
            '*',
          )
        } catch {
          // 宿主不可达时忽略
        }
      }
    }

    window.addEventListener('message', onMessage)
    try {
      window.parent.postMessage({ type: 'dshq:ready' }, '*')
    } catch {
      // 宿主不可达时保持宽度推断
    }
    return () => window.removeEventListener('message', onMessage)
  }, [embedded])

  if (!embedded || typeof window === 'undefined') return null
  // 宿主一旦明确上报过，就完全信任它：侧栏收起时即使 iframe 只有 968px
  // 也要回到侧边导航。
  if (open !== null) return open
  // 还没收到上报时，窄 iframe 先按「宿主侧栏展开」处理，避免首屏落回侧边；
  // 宽 iframe 保持 null，让 layout 用宽度推断。
  return window.innerWidth < DESIGN_WIDTH ? true : null
}