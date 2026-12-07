export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('en', { notation: value > 9999 ? 'compact' : 'standard' }).format(
    value,
  )
}

/**
 * 视觉回归/截图用的确定性模式：`?freeze=1` 时时间文本固定，
 * 避免“19 秒前 → 20 秒前”这类变化造成像素差异。
 */
export function isFrozen(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('freeze') === '1'
  } catch {
    return false
  }
}

export function timeAgo(iso: string): string {
  if (isFrozen()) return '刚刚'
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return '—'
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000))
  if (seconds < 60) return `${seconds} 秒前`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.round(hours / 24)} 天前`
}

export function shortPath(path: string, max = 42): string {
  if (path.length <= max) return path
  return `…${path.slice(path.length - max + 1)}`
}
