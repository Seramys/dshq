import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * 带样式的悬停卡片。
 *
 * 原生 `title` 只有一行灰字、无法排版、移动端也不出现。这里用 portal 渲染一张
 * 真正的卡片：有标题、状态、字段和说明，靠近视口边缘时自动翻转/收拢。
 * 触发器可聚焦（Esc 关闭），读屏用户也能拿到 aria-describedby 的内容。
 */
export function HoverCard({
  children,
  content,
  className,
  disabled = false,
  label,
}: {
  children: ReactNode
  content: ReactNode
  className?: string
  disabled?: boolean
  /** 无内容时的兜底 aria-label。 */
  label?: string
}) {
  const id = useId()
  const triggerRef = useRef<HTMLSpanElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const update = () => {
      const trigger = triggerRef.current
      const card = cardRef.current
      if (!trigger || !card) return
      const rect = trigger.getBoundingClientRect()
      const cardRect = card.getBoundingClientRect()
      const margin = 8
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      let left = rect.left + rect.width / 2 - cardRect.width / 2
      left = Math.max(margin, Math.min(left, viewportWidth - cardRect.width - margin))
      let top = rect.top - cardRect.height - margin
      if (top < margin) top = rect.bottom + margin
      top = Math.max(margin, Math.min(top, viewportHeight - cardRect.height - margin))
      setPosition({ left, top })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const show = () => {
    if (!disabled) setOpen(true)
  }
  const hide = () => setOpen(false)

  return (
    <>
      <span
        ref={triggerRef}
        className={cn('inline-flex', className)}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-describedby={open ? id : undefined}
        aria-label={label}
      >
        {children}
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={cardRef}
            id={id}
            role="tooltip"
            className={cn(
              'pointer-events-none fixed z-[120] w-[260px] rounded-xl border border-[var(--border-strong)]',
              'bg-[var(--surface-translucent-strong)] p-3 text-[11px] text-[var(--text-primary)]',
              'shadow-lift backdrop-blur-xl',
            )}
            style={{
              left: position?.left ?? -9999,
              top: position?.top ?? -9999,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  )
}

/** 卡片内的字段行。 */
export function TooltipRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="mt-1 flex items-start justify-between gap-3">
      <span className="shrink-0 text-[9px] text-[var(--text-tertiary)]">{label}</span>
      <span className="min-w-0 break-words text-right text-[10px] text-[var(--text-secondary)]">
        {value}
      </span>
    </div>
  )
}
