import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * 页面级错误边界：单个页面的渲染异常不应该把整个控制台变成白屏。
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[dshq] page error', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="rounded-xl border border-[var(--bad-border)] bg-[var(--bad-bg-soft)] p-6">
        <div className="text-[13px] font-semibold text-[var(--bad-fg)]">这个页面渲染出错了</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
          其他页面不受影响。可以重试；如果持续出现，请把错误信息反馈给维护者。
        </p>
        <pre className="mt-3 max-h-40 overflow-auto rounded-lg border border-[var(--bad-border)] bg-[var(--surface)] p-2.5 font-mono text-[10px] text-[var(--bad-fg)]">
          {this.state.error.message}
        </pre>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="rounded-lg bg-[#17181C] px-3 py-1.5 text-[11px] font-medium text-white"
          >
            重试
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]"
          >
            刷新页面
          </button>
        </div>
      </div>
    )
  }
}
