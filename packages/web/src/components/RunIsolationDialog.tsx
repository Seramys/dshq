import { AlertTriangle, Box, CheckCircle2, Download, HardDrive, Loader2, ShieldAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui'
import {
  checkIsolation,
  type IsolationChoice,
  type IsolationStatus,
} from '@/lib/engine'
import { cn } from '@/lib/utils'

const OPTIONS: Array<{
  value: IsolationChoice
  title: string
  description: string
  icon: typeof Box
  tag?: string
}> = [
  {
    value: 'docker',
    title: 'Docker 容器',
    description: '隔离最彻底：独立文件系统、网络与进程空间。缺 Docker 时不能开始。',
    icon: Box,
    tag: '推荐',
  },
  {
    value: 'wsl',
    title: 'WSL2',
    description: '在 WSL 发行版里跑，有 VM 边界和只读根；适合 Windows 没有 Docker 时。',
    icon: HardDrive,
  },
  {
    value: 'best-effort',
    title: '尽力隔离',
    description: '直接在本机运行，没有隔离。只建议测自己信任的插件。',
    icon: ShieldAlert,
  },
]

/**
 * 运行前的执行环境确认。
 *
 * 插件代码会在运行环境里真实执行，所以不能静默挑一个后端：先让用户选，
 * 点开始后再探测一次。环境缺失时只给出启动提示/下载地址，不自动降级。
 */
export default function RunIsolationDialog({
  open,
  title,
  initial,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  initial: IsolationChoice
  onClose: () => void
  onConfirm: (choice: IsolationChoice) => void
}) {
  const [choice, setChoice] = useState<IsolationChoice>(initial)
  const [checking, setChecking] = useState(false)
  const [status, setStatus] = useState<IsolationStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  // 探测是异步的：弹窗关掉后结果才回来时，不能把运行悄悄启动起来。
  const openRef = useRef(open)
  openRef.current = open

  // 每次打开都回到设置里的默认值，并把上一次的探测结果清掉。
  useEffect(() => {
    if (open) {
      setChoice(initial)
      setStatus(null)
      setFailure(null)
      setChecking(false)
    }
  }, [open, initial])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const selected = OPTIONS.find((option) => option.value === choice) ?? OPTIONS[0]

  const probe = async (target: IsolationChoice): Promise<IsolationStatus | null> => {
    setChecking(true)
    setStatus(null)
    setFailure(null)
    const result = await checkIsolation(target)
    setChecking(false)
    if (!result) {
      setFailure('无法连接体检服务：请确认 dshq inspect 仍在运行。')
      return null
    }
    setStatus(result)
    return result
  }

  const start = async () => {
    const result = await probe(choice)
    // 只有探测通过才开始；不可用时停留在弹窗里给出原因和下载地址。
    if (result?.available && openRef.current) onConfirm(choice)
  }

  const missing = status && !status.available

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div>
            <div className="text-[13px] font-semibold">{title}</div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
              插件代码会在所选环境里真实执行。先选执行环境，确认可用后再开始。
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-2 px-4 py-3">
          {OPTIONS.map((option) => {
            const active = option.value === choice
            const Icon = option.icon
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setChoice(option.value)
                  setStatus(null)
                  setFailure(null)
                }}
                disabled={checking}
                className={cn(
                  'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-60',
                  active
                    ? 'border-[#635BFF] bg-[#635BFF]/5'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md',
                    active ? 'bg-[#635BFF]/10 text-[#635BFF]' : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-[12px] font-medium">{option.title}</span>
                    {option.tag ? (
                      <span className="rounded bg-[#635BFF]/10 px-1.5 py-0.5 text-[9px] font-medium text-[#635BFF]">
                        {option.tag}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                    {option.description}
                  </span>
                </span>
                <span
                  className={cn(
                    'mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border',
                    active ? 'border-[#635BFF]' : 'border-[var(--border-strong)]',
                  )}
                >
                  {active ? <span className="h-1.5 w-1.5 rounded-full bg-[#635BFF]" /> : null}
                </span>
              </button>
            )
          })}

          {failure ? (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--bad-border)] bg-[var(--bad-bg)] px-3 py-2 text-[10px] text-[var(--bad-fg)]">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="leading-relaxed">{failure}</span>
            </div>
          ) : null}

          {status?.available ? (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--ok-border)] bg-[var(--ok-bg)] px-3 py-2 text-[10px] text-[var(--ok-fg)]">
              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="leading-relaxed">{status.reason}</span>
            </div>
          ) : null}

          {missing ? (
            <div className="space-y-1.5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-[10px] text-[var(--warn-fg)]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="font-medium leading-relaxed">{status?.reason}</span>
              </div>
              {status?.startHint ? (
                <div className="pl-5 leading-relaxed">{status.startHint}</div>
              ) : null}
              {status?.downloadUrl ? (
                <a
                  href={status.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-5 inline-flex items-center gap-1 font-medium underline underline-offset-2"
                >
                  <Download className="h-3 w-3" />
                  下载 / 安装说明
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-4 py-3">
          <div className="text-[10px] text-[var(--text-tertiary)]">
            {selected.value === 'best-effort' ? '无隔离：插件可访问本机网络与文件' : '沙箱内真实运行'}
          </div>
          <div className="flex items-center gap-2">
            {missing ? (
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  setChoice('best-effort')
                  setStatus(null)
                  void probe('best-effort').then((result) => {
                    if (result?.available && openRef.current) onConfirm('best-effort')
                  })
                }}
                disabled={checking}
              >
                改用尽力隔离
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={onClose} disabled={checking}>
              取消
            </Button>
            <Button size="sm" onClick={() => void start()} disabled={checking}>
              {checking ? (
                <>
                  <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                  检测中
                </>
              ) : (
                '检查并开始'
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
