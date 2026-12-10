import { useCallback, useEffect, useRef, useState } from 'react'
import { QMARK_DATA_URI } from './qmark-data.js'

export const name = 'dshq-client'
export const inject = ['slots']

const PANEL_ID = 'dshq'
const CONSOLE_URL = 'http://127.0.0.1:4322'
const CONSOLE_ORIGIN = new URL(CONSOLE_URL).origin

/** 宿主侧栏至少占这么宽；更小的宽度差按工作区 padding 处理。 */
const HOST_SIDEBAR_MIN_INSET = 240

const COLORS = {
  background: '#f5f6fa',
  text: '#17181c',
  text3: '#98a2b3',
  brand: '#635BFF',
}

const FONT = 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'

type ConsolePhase = 'starting' | 'ready' | 'error'

/**
 * Full-page view, mounted by the shell's `main` slot exactly like the Plugins
 * or Scheduled-tasks page. The console itself is a separate local server, so
 * the page is an iframe that fills the workspace area.
 *
 * The panel measures the workspace it is given (host window width minus slot
 * width) and tells the iframe whether the DSH sidebar is open. That is a direct
 * signal, not a guess from the iframe's own width.
 */
function DshqPage() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [phase, setPhase] = useState<ConsolePhase>('starting')
  const [attempt, setAttempt] = useState(0)

  const sendLayout = useCallback(() => {
    const wrap = wrapRef.current
    const frame = frameRef.current?.contentWindow
    if (!wrap || !frame) return
    const workspace = wrap.getBoundingClientRect().width
    if (!workspace) return
    frame.postMessage(
      {
        type: 'dshq:host-layout',
        sidebarOpen: window.innerWidth - workspace >= HOST_SIDEBAR_MIN_INSET,
        workspaceWidth: Math.round(workspace),
        windowWidth: window.innerWidth,
      },
      CONSOLE_ORIGIN,
    )
  }, [])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return
      const data = event.data as { type?: unknown; hash?: unknown } | null
      if (data?.type === 'dshq:ready') sendLayout()
      // 控制台切换页签时回报 hash，面板记住它，重开回到同一页。
      if (data?.type === 'dshq:navigate' && typeof data.hash === 'string') {
        try {
          if (/^#[\w/-]*$/.test(data.hash)) localStorage.setItem('dshq.panelHash', data.hash)
        } catch {
          // localStorage 不可用
        }
      }
    }
    window.addEventListener('message', onMessage)
    window.addEventListener('resize', sendLayout)
    const observer = new ResizeObserver(sendLayout)
    if (wrapRef.current) observer.observe(wrapRef.current)
    sendLayout()
    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('resize', sendLayout)
      observer.disconnect()
    }
  }, [sendLayout])

  // 控制台通常在插件加载时由服务端半自动拉起；这里等它就绪后再挂 iframe。
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const started = Date.now()

    const check = async () => {
      try {
        const response = await fetch(`${CONSOLE_URL}/api/status`, { cache: 'no-store' })
        // 静态报告模式没有 /api/status（服务器会回落到 index.html），200/404
        // 都说明 4322 上已经有控制台在监听。
        if (response.ok || response.status === 404) {
          if (!cancelled) setPhase('ready')
          return
        }
      } catch {
        // 还没起来，继续重试
      }
      if (cancelled) return
      if (Date.now() - started > 30_000) {
        setPhase('error')
        return
      }
      timer = window.setTimeout(check, 600)
    }

    void check()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [attempt])

  const retry = () => {
    setPhase('starting')
    setAttempt((value) => value + 1)
  }

  return (
    <div
      ref={wrapRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: COLORS.background,
        fontFamily: FONT,
        color: COLORS.text,
      }}
    >
      {phase === 'ready' ? (
        /* 控制台自带品牌栏、搜索和刷新；这里不再叠一层，避免重复。 */
        <iframe
          ref={frameRef}
          src={`${CONSOLE_URL}/?embedded=1${readPanelHash()}`}
          title="dshq console"
          onLoad={sendLayout}
          style={{
            flex: 1,
            minHeight: 0,
            width: '100%',
            border: 0,
            display: 'block',
            background: COLORS.background,
          }}
        />
      ) : phase === 'error' ? (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
          <div
            style={{
              maxWidth: 480,
              padding: '24px 28px',
              borderRadius: 14,
              background: '#fff',
              border: '1px solid #ecedf2',
              boxShadow: '0 1px 3px rgba(16,24,40,.05)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 650, letterSpacing: '-.02em' }}>
              控制台没有启动
            </div>
            <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.7, color: '#667085' }}>
              自动拉起失败。请在终端运行下面的命令，或检查 4322 端口是否被占用。
            </div>
            <code
              style={{
                display: 'block',
                margin: '12px 0',
                padding: '8px 10px',
                borderRadius: 8,
                background: '#fafafc',
                border: '1px solid #ecedf2',
                fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
                fontSize: 11,
                color: '#475467',
                overflowX: 'auto',
              }}
            >
              dshq inspect --profile desktop --no-open
            </code>
            <button
              type="button"
              onClick={retry}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid #17181c',
                background: '#17181c',
                color: '#fff',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              重试
            </button>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24 }}>
          <div style={{ textAlign: 'center' }}>
            <div
              style={{
                width: 30,
                height: 30,
                margin: '0 auto 12px',
                borderRadius: '50%',
                border: '3px solid #E4E7EC',
                borderTopColor: '#635BFF',
                animation: 'dshq-console-spin .9s linear infinite',
              }}
            />
            <div style={{ fontSize: 13, fontWeight: 600 }}>正在启动 DSHQ 控制台…</div>
            <div style={{ marginTop: 6, fontSize: 11, color: '#98a2b3' }}>
              首次打开会自动拉起本地体检服务（127.0.0.1:4322）
            </div>
            <style>{`@keyframes dshq-console-spin{to{transform:rotate(360deg)}}`}</style>
          </div>
        </div>
      )}
    </div>
  )
}

/** Sidebar entry icon; the shell passes { size, active }. */
/** 面板记住上次停留的页签（组合 / 概览等），重开时回到同一页。 */
function readPanelHash(): string {
  try {
    const stored = localStorage.getItem('dshq.panelHash')
    if (stored && /^#[\w/-]*$/.test(stored)) return stored
  } catch {
    // localStorage 不可用
  }
  return ''
}

function DshqIcon(props: { size?: number; active?: boolean }) {
  const size = props.size ?? 16
  return (
    <img
      src={QMARK_DATA_URI}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{
        display: 'block',
        opacity: props.active ? 1 : 0.62,
        transition: 'opacity .15s ease',
      }}
    />
  )
}

/**
 * Client half. DSH loads this through `window.__ModuleLoader__` and calls
 * `apply(ctx)`.
 *
 * Only two slots are registered:
 *
 *   main               keyed slot, `key` = the panel id
 *   sidebar.panellist  list slot, `id` = the same panel id, renders the icon
 *
 * DSH 设置里不再注册 DSHQ 分节；侧栏入口和全页面板已经够用。
 */
export function apply(ctx: any): void {
  const slots = ctx?.slots
  if (!slots?.inject || !slots?.register) return

  slots.inject('main', () =>
    slots.register(
      {
        name: 'main',
        key: PANEL_ID,
        label: () => 'DSHQ',
      },
      DshqPage,
    ),
  )

  slots.inject('sidebar.panellist', () =>
    slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        label: () => 'DSHQ',
      },
      DshqIcon,
    ),
  )
}