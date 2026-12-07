import { AnimatePresence, motion } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'
import { ArrowUpRight, Check, ChevronDown, Inbox } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export type BadgeTone = 'clean' | 'warning' | 'broken' | 'neutral'

// 语义色走 CSS 变量，深色模式自动切换（见 index.css）。
const TONE: Record<BadgeTone, { color: string; bg: string; label: string; hint: string }> = {
  clean: { color: 'var(--ok-fg)', bg: 'var(--ok-bg)', label: '健康', hint: '没有错误，分数达标' },
  warning: {
    color: 'var(--warn-fg)',
    bg: 'var(--warn-bg)',
    label: '待改进',
    hint: '没有错误，但有需要关注的警告',
  },
  broken: {
    color: 'var(--bad-fg)',
    bg: 'var(--bad-bg)',
    label: '有问题',
    hint: '存在错误，或分数低于 70',
  },
  neutral: { color: 'var(--neutral-fg)', bg: 'var(--neutral-bg)', label: '—', hint: '' },
}

export function Badge({
  tone = 'neutral',
  children,
  dot = true,
  className,
  showHint = false,
}: {
  tone?: BadgeTone
  children?: ReactNode
  dot?: boolean
  className?: string
  showHint?: boolean
}) {
  const style = TONE[tone]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-[3px] text-[10px] font-semibold tracking-[.02em]',
        className,
      )}
      style={{ color: style.color, background: style.bg }}
      title={showHint ? style.hint : undefined}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.color }} />}
      {children ?? style.label}
    </span>
  )
}

export function Card({
  children,
  className,
  interactive = false,
  sheen = false,
  onClick,
}: {
  children?: ReactNode
  className?: string
  interactive?: boolean
  sheen?: boolean
  onClick?: () => void
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-card',
        interactive &&
          'transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-lift',
        sheen && 'card-sheen',
        className,
      )}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onClick()
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  )
}

export function Button({
  children,
  variant = 'ghost',
  size = 'md',
  className,
  onClick,
  title,
  disabled = false,
}: {
  children: ReactNode
  variant?: 'primary' | 'outline' | 'ghost' | 'soft'
  size?: 'sm' | 'md'
  className?: string
  onClick?: () => void
  title?: string
  disabled?: boolean
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all duration-200 active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]'
  const variants = {
    primary:
      'bg-[var(--button-bg)] text-white shadow-[0_1px_2px_rgba(16,24,40,.16)] hover:bg-[var(--button-hover)]',
    outline:
      'border border-[var(--border-input)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]',
    ghost:
      'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]',
    soft: 'bg-[var(--surface-tint)] text-[var(--brand-fg)] hover:bg-[var(--brand-bg)]',
  }
  const sizes = { sm: 'h-7 px-2.5 text-[11px]', md: 'h-8 px-3 text-[12px]' }
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        base,
        variants[variant],
        sizes[size],
        disabled && 'pointer-events-none opacity-60',
        className,
      )}
    >
      {children}
    </button>
  )
}

export type SelectOption<T extends string> = {
  value: T
  label: string
  hint?: string
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  icon: Icon,
  label,
  align = 'end',
  className,
  menuClassName,
}: {
  value: T
  options: Array<SelectOption<T>>
  onChange: (value: T) => void
  icon?: LucideIcon
  label?: string
  align?: 'start' | 'end'
  className?: string
  menuClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const selected = options[selectedIndex]

  useEffect(() => {
    if (open) setActive(selectedIndex)
  }, [open, selectedIndex])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const commit = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        setOpen(true)
      }
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActive((index) => (index + 1) % options.length)
        break
      case 'ArrowUp':
        event.preventDefault()
        setActive((index) => (index - 1 + options.length) % options.length)
        break
      case 'Home':
        event.preventDefault()
        setActive(0)
        break
      case 'End':
        event.preventDefault()
        setActive(options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        commit(active)
        break
      case 'Escape':
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
        break
      case 'Tab':
        setOpen(false)
        break
    }
  }

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onKeyDown}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-lg border bg-[var(--surface-subtle)] px-2 text-[10px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
          open
            ? 'border-[var(--border-strong)] text-[var(--text-primary)]'
            : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
        )}
      >
        {Icon && <Icon className="h-3 w-3 text-[var(--text-tertiary)]" />}
        <span className="max-w-[150px] truncate">{selected?.label}</span>
        <ChevronDown
          className={cn(
            'h-3 w-3 text-[var(--text-tertiary)] transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            role="listbox"
            aria-label={label}
            aria-activedescendant={active >= 0 ? `${menuId}-${active}` : undefined}
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'absolute top-full z-50 mt-1 min-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[0_18px_40px_-18px_rgba(16,24,40,.3)]',
              align === 'end' ? 'right-0' : 'left-0',
              menuClassName,
            )}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value
              const isActive = index === active
              return (
                <button
                  key={option.value}
                  id={`${menuId}-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => commit(index)}
                  className={cn(
                    'flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors duration-150',
                    isSelected
                      ? 'bg-[var(--surface-tint)] font-medium text-[var(--brand-fg)]'
                      : isActive
                        ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]',
                  )}
                >
                  <span className="flex-1">{option.label}</span>
                  {option.hint && (
                    <span className="text-[9px] text-[var(--text-tertiary)]">{option.hint}</span>
                  )}
                  {isSelected && <Check className="h-3 w-3" />}
                </button>
              )
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]',
        checked ? 'bg-[#17181C]' : 'bg-[var(--border-input)]',
        className,
      )}
    >
      {/* 左右各留 2px：滑到两端都不会贴边或被轨道圆角裁掉 */}
      <span
        className={cn(
          'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-[var(--surface)] shadow-sm ring-1 ring-black/10 transition-transform duration-200',
          checked ? 'translate-x-4' : 'translate-x-0',
        )}
      />
    </button>
  )
}

export function ScoreRing({
  score,
  tone,
  size = 132,
  stroke = 9,
  label = 'score',
}: {
  score: number
  tone: BadgeTone
  size?: number
  stroke?: number
  label?: string
}) {
  const radius = (size - stroke) / 2 - 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100)
  const color = TONE[tone].color
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#EEF0F6"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="text-[28px] font-semibold leading-none tracking-[-.04em]"
        >
          {score}
        </motion.span>
        {label ? (
          <span className="mt-1 text-[10px] tracking-[.02em] text-[var(--text-tertiary)]">
            {label}
          </span>
        ) : null}
      </div>
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
  onClick,
}: {
  label: string
  value: ReactNode
  hint?: string
  icon: LucideIcon
  tone?: BadgeTone
  onClick?: () => void
}) {
  const color = TONE[tone].color
  const bg = TONE[tone].bg
  return (
    <Card
      interactive
      className={cn(
        'group flex items-center gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
        onClick && 'cursor-pointer',
      )}
      onClick={onClick}
      sheen
    >
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] transition-transform duration-300 group-hover:scale-105"
        style={{ background: bg, color }}
      >
        <Icon className="h-4 w-4" strokeWidth={1.9} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[18px] font-semibold leading-none tracking-[-.03em]">{value}</div>
        <div className="mt-1 truncate text-[11px] text-[var(--text-tertiary)]">{label}</div>
      </div>
      {hint && <span className="text-[10px] text-[var(--text-tertiary)]">{hint}</span>}
    </Card>
  )
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="text-[13px] font-semibold tracking-[-.01em]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ key: string; label: string; count?: number }>
  value: string
  onChange: (key: string) => void
}) {
  return (
    <div
      role="tablist"
      className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1"
    >
      {tabs.map((tab) => {
        const active = tab.key === value
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              'relative rounded-lg px-3 py-1.5 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
              active
                ? 'font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            )}
          >
            {active && (
              <motion.span
                layoutId="tab-pill"
                className="absolute inset-0 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] shadow-[0_1px_2px_rgba(16,24,40,.05)]"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {tab.label}
              {tab.count !== undefined && (
                <span className="rounded-full bg-[var(--surface-hover)] px-1.5 py-0.5 text-[9px] text-[var(--text-tertiary)]">
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function ProgressBar({
  value,
  tone = 'clean',
  className,
}: {
  value: number
  tone?: BadgeTone
  className?: string
}) {
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-full bg-[#EEF0F6]', className)}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(2, Math.min(100, value))}%` }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        className="h-full rounded-full"
        style={{ background: TONE[tone].color }}
      />
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-[5px] border border-[var(--border-input)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-tertiary)]">
      {children}
    </kbd>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-6 py-12 text-center">
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--surface-hover)] text-[var(--text-tertiary)]">
        <Inbox className="h-5 w-5" strokeWidth={1.7} />
      </div>
      <div className="text-[13px] font-medium">{title}</div>
      {description && (
        <div className="max-w-sm text-[11px] leading-relaxed text-[var(--text-tertiary)]">
          {description}
        </div>
      )}
      {action}
    </div>
  )
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-[11px] text-[var(--brand-fg)] hover:underline"
    >
      {children}
      <ArrowUpRight className="h-3 w-3" />
    </a>
  )
}

