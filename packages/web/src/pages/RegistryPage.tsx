import type { Report } from '@dshq/core'
import { motion } from 'framer-motion'
import { Copy, Globe2, RefreshCw, Search, UploadCloud } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, SectionHeader } from '@/components/ui'
import { useToast } from '@/components/Toaster'
import { timeAgo } from '@/lib/format'
import {
  fetchRegistryAuth,
  getRegistryUrl,
  registryFetch,
  registryLoginUrl,
  registryLogout,
  type RegistryAuthState,
} from '@/lib/registry'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

export default function RegistryPage({ reports }: { reports: Report[] }) {
  const toast = useToast()
  const registryUrl = getRegistryUrl()
  const [query, setQuery] = useState('')
  const [online, setOnline] = useState<boolean | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [auth, setAuth] = useState<RegistryAuthState | null>(null)

  const checkHealth = async (announce = false) => {
    try {
      const response = await registryFetch('/health', { cache: 'no-store' })
      const ok = response.ok
      setOnline(ok)
      if (announce) toast(ok ? '注册表在线' : '注册表离线', ok ? 'success' : 'error')
    } catch {
      setOnline(false)
      if (announce) toast('注册表离线：检查注册表地址/token，或先运行 npm run dev:registry', 'error')
    }
  }

  useEffect(() => {
    void checkHealth()
    void fetchRegistryAuth().then(setAuth)
  }, [])

  const publish = async (report: Report) => {
    try {
      const response = await registryFetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
      })
      if (!response.ok) throw new Error(await response.text())
      toast(`已发布 ${report.plugin.name}@${report.plugin.version}`, 'success')
      setOnline(true)
    } catch (error) {
      toast(
        `发布失败：${error instanceof Error ? error.message : String(error)}`,
        'error',
      )
    }
  }

  const publishAll = async () => {
    setPublishing(true)
    try {
      for (const report of reports) await publish(report)
    } finally {
      setPublishing(false)
    }
  }

  const list = reports.filter((report) =>
    `${report.plugin.name} ${report.plugin.version}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )

  const copy = async (report: Report) => {
    const snippet = `[![dshq](${registryUrl}/badge/${report.plugin.name}.svg)](${registryUrl}/api/reports/${report.plugin.name})`
    try {
      await navigator.clipboard.writeText(snippet)
      toast('徽章 Markdown 已复制', 'success')
    } catch {
      toast('剪贴板不可用', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-.03em]">质量注册表</h1>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
            发布报告、生成徽章、给团队一个可信的插件清单
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {auth?.user ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[10px] text-[var(--text-secondary)]">
              {auth.user.email ?? auth.user.sub}
              <span className="rounded-full bg-[var(--brand-bg)] px-1.5 text-[9px] font-medium text-[var(--brand-fg)]">
                {auth.user.role}
              </span>
              {auth.user.via === 'oidc' && (
                <button
                  type="button"
                  onClick={async () => {
                    await registryLogout()
                    setAuth(await fetchRegistryAuth())
                    toast('已退出注册表登录')
                  }}
                  className="text-[var(--text-tertiary)] hover:text-[var(--bad-fg)]"
                >
                  退出
                </button>
              )}
            </span>
          ) : auth?.oidc ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                window.location.href = registryLoginUrl()
              }}
            >
              登录
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => void checkHealth(true)}>
            <RefreshCw className="h-3 w-3" />
            刷新
          </Button>
          <Button
            variant="primary"
            size="sm"
            title="把本机所有报告写入注册表，并按企业策略校验"
            onClick={() => void publishAll()}
            className={publishing ? 'opacity-70' : undefined}
          >
            <UploadCloud className="h-3 w-3" />
            {publishing ? '发布中…' : '发布全部'}
          </Button>
        </div>
      </motion.div>

      <Card className="flex flex-wrap items-center gap-3 p-4">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-fg)]">
          <Globe2 className="h-4 w-4" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-medium">{registryUrl}</div>
          <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
            {online === false
              ? '未连接 · 检查地址/token，或先运行 npm run dev:registry'
              : `注册表 · ${reports.length} 份报告 · 报告格式 v1`}
          </div>
          <div className="mt-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            发布 = 把本机报告写入注册表，并按企业策略（白名单 / 最低分 / 健康要求）放行或拦截；成功后可用徽章与报告链接分享。
          </div>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[9px] font-semibold tracking-[.02em]',
            online
              ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
              : online === false
                ? 'bg-[var(--bad-bg)] text-[var(--bad-fg)]'
                : 'bg-[var(--surface-hover)] text-[var(--text-tertiary)]',
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              online ? 'bg-[var(--ok-fg)]' : online === false ? 'bg-[var(--bad-fg)]' : 'bg-[var(--text-tertiary)]',
            )}
          />
          {online === null ? '检测中' : online ? '已连接' : '未连接'}
        </span>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <SectionHeader title="本地报告" subtitle="发布后写入本地注册表并按企业策略校验；按最近更新时间排序" />
          <div className="flex h-8 min-w-[200px] items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索插件…"
              className="h-full w-full bg-transparent text-[11px] outline-none placeholder:text-[var(--text-tertiary)]"
            />
          </div>
        </div>

        <div className="overflow-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[var(--surface-subtle)] text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
              <tr>
                <th className="px-4 py-2 font-medium">插件</th>
                <th className="px-3 py-2 font-medium">版本</th>
                <th className="px-3 py-2 font-medium">分数</th>
                <th className="px-3 py-2 font-medium">状态</th>
                <th className="px-3 py-2 font-medium">问题数</th>
                <th className="px-3 py-2 font-medium">更新时间</th>
                <th className="px-3 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {list.map((report) => (
                <tr
                  key={report.id}
                  className="group border-t border-[var(--border-subtle)] transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--surface-tint)] text-[9px] font-semibold text-[var(--brand-fg)]">
                        {report.plugin.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium">{report.plugin.name}</div>
                        <div className="truncate font-mono text-[9px] text-[var(--text-tertiary)]">
                          {report.plugin.path}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 font-mono text-[10px] text-[var(--text-secondary)]">
                    v{report.plugin.version}
                  </td>
                  <td className="px-3 py-3">
                    <span className="text-[13px] font-semibold tracking-[-.02em]">
                      {report.score}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={report.badge} />
                  </td>
                  <td className="px-3 py-3 text-[var(--text-secondary)]">
                    {report.findings.length}
                  </td>
                  <td className="px-3 py-3 text-[10px] text-[var(--text-tertiary)]">
                    {timeAgo(report.generatedAt)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <div className="flex items-center justify-end gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => copy(report)}
                        aria-label="复制徽章 Markdown"
                        title="复制徽章 Markdown"
                        className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void publish(report)}
                        aria-label="发布到注册表"
                        title="发布到注册表"
                        className={cn(
                          'grid h-7 w-7 place-items-center rounded-lg text-[var(--text-tertiary)] transition-colors',
                          'hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40',
                        )}
                      >
                        <UploadCloud className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ['报告格式 v1', '格式稳定，徽章可被 README、注册表和采购清单引用。'],
          ['默认不公开', '报告只存在本机；发布前可以先检查路径和凭据。'],
          ['可直接进 CI', '同一份报告既能发布到注册表，也能做 PR 门禁。'],
        ].map(([title, body]) => (
          <Card key={title} className="p-4">
            <div className="text-[11px] font-medium">{title}</div>
            <div className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
              {body}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
