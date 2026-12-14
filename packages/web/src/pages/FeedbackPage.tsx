import type { Report } from '@dshq/core'
import { motion } from 'framer-motion'
import {
  Bug,
  Check,
  Copy,
  Github,
  Lightbulb,
  MessageCircleQuestion,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, SectionHeader, Switch } from '@/components/ui'
import { useToast } from '@/components/Toaster'
import type { EngineStatus } from '@/lib/engine'
import {
  buildIssueUrl,
  composeIssueBody,
  FEEDBACK_CATEGORIES,
  FEEDBACK_REPO,
  type FeedbackCategory,
  type FeedbackDiagnostics,
} from '@/lib/feedback'
import { fetchUpdateInfo } from '@/lib/update'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

const CATEGORY_ICON = {
  bug: Bug,
  feature: Lightbulb,
  question: MessageCircleQuestion,
} as const

const CATEGORY_TONE: Record<FeedbackCategory, string> = {
  bug: 'bg-[var(--bad-bg)] text-[var(--bad-fg)]',
  feature: 'bg-[var(--brand-bg)] text-[var(--brand-fg)]',
  question: 'bg-[var(--info-bg)] text-[var(--info-fg)]',
}

function truncate(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export default function FeedbackPage({
  reports,
  engineStatus,
  fromPage,
}: {
  reports: Report[]
  engineStatus: EngineStatus | null
  /** 用户从哪一页来到反馈页，写进诊断信息。 */
  fromPage: string
}) {
  const toast = useToast()
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true)
  const [manualBody, setManualBody] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchUpdateInfo().then((info) => {
      if (!cancelled && info) setVersion(info.current)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // 诊断只带版本、系统与最近一条错误摘要：不带插件路径、报告内容或日志原文。
  const diagnostics = useMemo<FeedbackDiagnostics>(() => {
    const latest = [...reports].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))[0]
    const environment = latest?.environment
    const errorFinding = [...(latest?.findings ?? [])]
      .filter((finding) => finding.severity === 'error')
      .map((finding) => finding.message)
      .find(Boolean)
    const lastError = engineStatus?.lastError
      ? truncate(engineStatus.lastError, 180)
      : errorFinding
        ? truncate(errorFinding, 180)
        : '无'
    return {
      dshqVersion: version ?? '未知',
      dshVersion:
        environment?.dshVersion && environment.dshVersion !== 'unknown'
          ? environment.dshVersion
          : '未知',
      system: environment
        ? `${environment.os} · Node ${environment.node}`
        : navigator.userAgent,
      page: fromPage,
      lastError,
    }
  }, [reports, engineStatus, version, fromPage])

  const autoBody = composeIssueBody(
    description,
    includeDiagnostics ? diagnostics : null,
  )
  // 预览可编辑：用户改过之后就不再被自动生成覆盖，直到点「恢复自动生成」。
  const body = manualBody ?? autoBody
  const edited = manualBody !== null && manualBody !== autoBody

  const url = buildIssueUrl(category, title, body)
  const tooLong = url.length > 7500
  const canSubmit = title.trim().length > 0 && description.trim().length > 0

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        title.trim() ? `# ${title.trim()}\n\n${body}` : body,
      )
      toast('已复制 Markdown', 'success')
    } catch {
      toast('剪贴板不可用', 'error')
    }
  }

  const submit = () => {
    if (!canSubmit) {
      toast('先写标题和描述，再提交到 GitHub', 'error')
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
    toast('已在新标签页打开 GitHub，确认后点 Submit new issue', 'success')
  }

  const selectedCategory = FEEDBACK_CATEGORIES.find((item) => item.key === category)!

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-1 pb-8"
    >
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-5 shadow-card">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[.55]"
          style={{
            background:
              'radial-gradient(120% 180% at 0% 0%, var(--brand-bg) 0%, transparent 52%), radial-gradient(90% 140% at 100% 0%, var(--info-bg) 0%, transparent 46%)',
          }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-fg)] text-white shadow-brand">
              <MessageSquare className="h-4.5 w-4.5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-semibold tracking-[.18em] text-[var(--brand-fg)]">
                  FEEDBACK
                </span>
                <span className="h-1 w-1 rounded-full bg-[var(--text-disabled)]" />
                <span className="font-mono text-[9px] text-[var(--text-tertiary)]">
                  {FEEDBACK_REPO}
                </span>
              </div>
              <h1 className="mt-1 text-[20px] font-semibold tracking-[-.03em]">反馈与建议</h1>
              <p className="mt-1 max-w-[640px] text-[11px] leading-relaxed text-[var(--text-secondary)]">
                问题、建议或疑问都会成为 GitHub 上的一条 issue。提交前你可以检查并编辑最终内容，
                点「提交到 GitHub」后在 GitHub 页面确认即可。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="neutral">无需登录 dshq</Badge>
            <Badge tone="neutral">内容公开</Badge>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <SectionHeader title="类型" subtitle="决定打开哪个 GitHub issue 模板" />
            <div className="grid gap-2 sm:grid-cols-3">
              {FEEDBACK_CATEGORIES.map((item) => {
                const Icon = CATEGORY_ICON[item.key]
                const selected = item.key === category
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(item.key)}
                    className={cn(
                      'group flex flex-col gap-2 rounded-xl border p-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
                      selected
                        ? 'border-[var(--brand-fg)] bg-[var(--brand-bg-soft)] shadow-[0_0_0_3px_rgba(99,91,255,.08)]'
                        : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]',
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={cn(
                          'grid h-8 w-8 place-items-center rounded-lg transition-colors',
                          selected
                            ? 'bg-[var(--brand-fg)] text-white'
                            : CATEGORY_TONE[item.key],
                        )}
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.9} />
                      </span>
                      {selected && (
                        <span className="grid h-4 w-4 place-items-center rounded-full bg-[var(--brand-fg)] text-white">
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </span>
                    <span className="text-[12px] font-semibold">{item.label}</span>
                    <span className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                      {item.hint}
                    </span>
                  </button>
                )
              })}
            </div>
          </Card>

          <Card className="p-5">
            <SectionHeader title="内容" subtitle="标题一句话说清问题，描述里可以附上复现步骤" />
            <label className="block">
              <span className="flex items-center justify-between">
                <span className="text-[11px] font-medium">标题</span>
                <span className="text-[9px] tabular-nums text-[var(--text-tertiary)]">
                  {title.length} / 120
                </span>
              </span>
              <input
                value={title}
                maxLength={120}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={`${selectedCategory.label}：一句话描述`}
                className="mt-1.5 h-9 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 text-[12px] outline-none transition-colors focus:border-[var(--brand-fg)] focus:ring-2 focus:ring-[#635BFF]/12"
              />
            </label>
            <label className="mt-4 block">
              <span className="flex items-center justify-between">
                <span className="text-[11px] font-medium">描述</span>
                <span className="text-[9px] tabular-nums text-[var(--text-tertiary)]">
                  {description.length} / 6000
                </span>
              </span>
              <textarea
                value={description}
                maxLength={6000}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={selectedCategory.placeholder}
                className="mt-1.5 min-h-[150px] w-full resize-y rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 py-2 text-[12px] leading-relaxed outline-none transition-colors focus:border-[var(--brand-fg)] focus:ring-2 focus:ring-[#635BFF]/12"
              />
            </label>
            <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
              支持 Markdown。提交前请确认内容里没有 token、密钥或私有地址。
            </p>
          </Card>

          <Card className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <SectionHeader
                  title="诊断信息"
                  subtitle="只带版本、系统、当前页与最近一条错误摘要；不含插件路径、报告内容或日志原文"
                />
              </div>
              <Switch
                checked={includeDiagnostics}
                onChange={setIncludeDiagnostics}
                label="附带诊断信息"
              />
            </div>
            <div
              className={cn(
                'mt-1 grid gap-1.5 transition-opacity sm:grid-cols-2',
                !includeDiagnostics && 'opacity-45',
              )}
            >
              {(
                [
                  ['dshq 版本', diagnostics.dshqVersion],
                  ['DSH 版本', diagnostics.dshVersion],
                  ['系统', diagnostics.system],
                  ['当前页', diagnostics.page],
                  ['最近错误', diagnostics.lastError],
                ] as const
              ).map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-baseline justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-1.5"
                >
                  <span className="shrink-0 text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                    {label}
                  </span>
                  <span
                    className="min-w-0 truncate text-right font-mono text-[10px] text-[var(--text-secondary)]"
                    title={value}
                  >
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-0 lg:self-start">
          <Card className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
              <Github className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span className="text-[11px] font-semibold">GitHub Issue 预览</span>
              <Badge tone="neutral" className="ml-auto">
                公开可见
              </Badge>
            </div>
            <div className="px-4 pb-4 pt-3">
              <div className="text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">标题</div>
              <div className="mt-1 min-h-[18px] text-[12px] font-medium">
                {title.trim() || (
                  <span className="font-normal text-[var(--text-tertiary)]">（还没有标题）</span>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                  正文（可编辑）
                </span>
                {manualBody !== null && (
                  <button
                    type="button"
                    onClick={() => setManualBody(null)}
                    className="inline-flex items-center gap-1 text-[9px] text-[var(--brand-fg)] transition-opacity hover:opacity-80"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    恢复自动生成
                  </button>
                )}
              </div>
              <textarea
                value={body}
                onChange={(event) => setManualBody(event.target.value)}
                spellCheck={false}
                className="mt-1.5 min-h-[220px] w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[10px] leading-relaxed outline-none transition-colors focus:border-[var(--brand-fg)]"
              />
              {edited && (
                <p className="mt-1 text-[9px] text-[var(--text-tertiary)]">
                  已手动编辑，改动会原样提交；描述变化不再覆盖这份预览。
                </p>
              )}
              {tooLong && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg-soft)] px-2.5 py-1.5 text-[10px] leading-relaxed text-[var(--warn-fg)]">
                  <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
                  内容较长，GitHub 可能拒绝超长链接。可以精简描述，或先复制 Markdown
                  再粘贴到 GitHub。
                </p>
              )}
            </div>
            <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3">
              <Button
                variant="primary"
                className={cn(
                  'h-9 w-full text-[12px]',
                  !canSubmit && 'opacity-60',
                )}
                onClick={submit}
                disabled={!canSubmit}
              >
                <Send className="h-3.5 w-3.5" />
                提交到 GitHub
              </Button>
              <Button variant="outline" size="sm" className="mt-2 w-full" onClick={copy}>
                <Copy className="h-3 w-3" />
                复制 Markdown
              </Button>
              <p className="mt-2 text-center text-[9px] leading-relaxed text-[var(--text-tertiary)]">
                会在新标签页打开 github.com/{FEEDBACK_REPO}，点 Submit new issue 才会真正提交。
              </p>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[var(--ok-bg)] text-[var(--ok-fg)]">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              <div className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
                <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-primary)]">
                  提交前自查
                  <Sparkles className="h-3 w-3 text-[var(--brand-fg)]" />
                </div>
                诊断信息只包含版本、系统、当前页和最近一条错误摘要。预览里的内容会原样进入
                GitHub issue，请确认没有 token、密钥或私有地址。
              </div>
            </div>
          </Card>
        </div>
      </div>
    </motion.div>
  )
}
