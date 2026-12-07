import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Tone = 'default' | 'success' | 'error'

interface ToastItem {
  id: number
  message: string
  tone: Tone
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {})

export function useToast(): (message: string, tone?: Tone) => void {
  return useContext(ToastContext)
}

const ICON = {
  default: Info,
  success: CheckCircle2,
  error: XCircle,
}

const COLOR = {
  default: 'var(--brand-fg)',
  success: 'var(--ok-fg)',
  error: 'var(--bad-fg)',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])

  const push = useCallback((message: string, tone: Tone = 'default') => {
    const id = Date.now() + Math.random()
    setItems((current) => [...current.slice(-3), { id, message, tone }])
    window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id))
    }, 3200)
  }, [])

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        role="status"
        className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[320px] flex-col gap-2"
      >
        <AnimatePresence>
          {items.map((item) => {
            const Icon = ICON[item.tone]
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-translucent-strong)] p-3 shadow-lift backdrop-blur"
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: COLOR[item.tone] }} />
                <div className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  {item.message}
                </div>
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}
