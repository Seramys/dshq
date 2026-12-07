import { motion } from 'framer-motion'
import {
  Gauge,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  ShieldCheck,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, SectionHeader, Switch } from '@/components/ui'
import { useToast } from '@/components/Toaster'
import { timeAgo } from '@/lib/format'
import { registryFetch } from '@/lib/registry'
import { cn } from '@/lib/utils'

const EASE = [0.22, 1, 0.36, 1] as const

type Role = 'read' | 'publish' | 'admin'

interface ScopeRule {
  minScore?: number
  requireClean?: boolean
  allowlist?: string[]
  roles: Role[]
}

interface Policy {
  requireClean: boolean
  minScore: number
  allowlist: string[]
  environments: Record<string, ScopeRule>
  actions: Record<'publish' | 'deploy' | 'run-real', ScopeRule>
}

interface AuditEntry {
  at: string
  action: string
  plugin?: string
  version?: string
  score?: number
  badge?: string
  allowed: boolean
  reason?: string
  actor?: string
}

const EMPTY_POLICY: Policy = {
  requireClean: false,
  minScore: 0,
  allowlist: [],
  environments: {},
  actions: {
    publish: { roles: [] },
    deploy: { roles: [] },
    'run-real': { roles: [] },
  },
}

const ROLE_LABEL: Record<Role, string> = { read: '只读', publish: '发布', admin: '管理员' }

interface PolicyTemplate {
  key: string
  title: string
  description: string
  minScore: number
  requireClean: boolean
  icon: typeof ShieldCheck
}

const POLICY_TEMPLATES: PolicyTemplate[] = [
  {
    key: 'strict',
    title: '严格发布',
    description: '只允许健康状态且 95 分以上进入注册表。',
    minScore: 95,
    requireClean: true,
    icon: ShieldCheck,
  },
  {
    key: 'ci',
    title: 'CI 门禁',
    description: '85 分以上、无错误；合并前自动拦截。',
    minScore: 85,
    requireClean: true,
    icon: Lock,
  },
  {
    key: 'release',
    title: '灰度准入',
    description: '80 分以上即可发布，警告项留人工复核。',
    minScore: 80,
    requireClean: false,
    icon: Gauge,
  },
  {
    key: 'third',
    title: '第三方白名单',
    description: '配合现有白名单，只放行清单内插件。',
    minScore: 75,
    requireClean: false,
    icon: Users,
  },
  {
    key: 'emergency',
    title: '紧急放行',
    description: '线上故障时放宽到 60 分，快速发布修复。',
    minScore: 60,
    requireClean: false,
    icon: Zap,
  },
]

export default function EnterprisePage() {
  const toast = useToast()
  const [policy, setPolicy] = useState<Policy>(EMPTY_POLICY)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [online, setOnline] = useState<boolean | null>(null)
  const [allowInput, setAllowInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [environmentInput, setEnvironmentInput] = useState('')

  const load = async (announce = false) => {
    try {
      const [policyResponse, auditResponse] = await Promise.all([
        registryFetch('/api/enterprise/policy', { cache: 'no-store' }),
        registryFetch('/api/enterprise/audit', { cache: 'no-store' }),
      ])
      if (!policyResponse.ok || !auditResponse.ok) throw new Error('registry unavailable')
      setPolicy((await policyResponse.json()) as Policy)
      setAudit((await auditResponse.json()) as AuditEntry[])
      setOnline(true)
      if (announce) toast('企业策略已刷新', 'success')
    } catch {
      setOnline(false)
      if (announce) toast('注册表离线：检查注册表地址/token，或先运行 npm run dev:registry', 'error')
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      const response = await registryFetch('/api/enterprise/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policy),
      })
      if (!response.ok) throw new Error(await response.text())
      toast('企业策略已保存', 'success')
      await load()
    } catch (error) {
      toast(`保存失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const addAllow = () => {
    const value = allowInput.trim()
    if (!value) return
    setPolicy((current) => ({
      ...current,
      allowlist: Array.from(new Set([...current.allowlist, value])),
    }))
    setAllowInput('')
  }

  const removeAllow = (name: string) => {
    setPolicy((current) => ({
      ...current,
      allowlist: current.allowlist.filter((item) => item !== name),
    }))
  }

  const applyTemplate = (template: PolicyTemplate) => {
    setPolicy((current) => ({
      ...current,
      minScore: template.minScore,
      requireClean: template.requireClean,
    }))
    toast(`已套用「${template.title}」，微调后点保存策略`, 'success')
  }

  const addEnvironment = () => {
    const name = environmentInput.trim()
    if (!name) return
    setPolicy((current) => ({
      ...current,
      environments: {
        ...current.environments,
        [name]: current.environments[name] ?? {
          minScore: current.minScore,
          requireClean: current.requireClean,
          roles: [],
        },
      },
    }))
    setEnvironmentInput('')
  }

  const removeEnvironment = (name: string) => {
    setPolicy((current) => {
      const environments = { ...current.environments }
      delete environments[name]
      return { ...current, environments }
    })
  }

  const updateEnvironment = (name: string, patch: Partial<ScopeRule>) => {
    setPolicy((current) => ({
      ...current,
      environments: {
        ...current.environments,
        [name]: { ...current.environments[name]!, ...patch },
      },
    }))
  }

  const toggleActionRole = (action: 'publish' | 'deploy' | 'run-real', role: Role) => {
    setPolicy((current) => {
      const rule = current.actions[action]
      const roles = rule.roles.includes(role)
        ? rule.roles.filter((item) => item !== role)
        : [...rule.roles, role]
      return { ...current, actions: { ...current.actions, [action]: { ...rule, roles } } }
    })
  }

  const toggleEnvironmentRole = (name: string, role: Role) => {
    const rule = policy.environments[name]
    if (!rule) return
    const roles = rule.roles.includes(role)
      ? rule.roles.filter((item) => item !== role)
      : [...rule.roles, role]
    updateEnvironment(name, { roles })
  }

  const approved = audit.filter((entry) => entry.action === 'publish' && entry.allowed).length
  const rejected = audit.filter((entry) => entry.action === 'publish' && !entry.allowed).length

  return (
    <div className="space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="flex flex-wrap items-end justify-between gap-3"
      >
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-.03em]">企业策略</h1>
          <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
            白名单、最低分、健康门槛与审计日志
          </p>
        </div>
        <div className="flex items-center gap-1.5">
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
            {online === null ? '检查中…' : online ? '已连接' : '离线'}
          </span>
          <Button variant="outline" size="sm" onClick={() => void load(true)}>
            <RefreshCw className="h-3 w-3" />
            刷新
          </Button>
          <Button variant="primary" size="sm" onClick={() => void save()} className={saving ? 'opacity-70' : undefined}>
            <Save className="h-3 w-3" />
            {saving ? '保存中…' : '保存策略'}
          </Button>
        </div>
      </motion.div>

      {online === false && (
        <div className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg-soft)] px-4 py-3 text-[11px] text-[var(--warn-fg)]">
          注册表离线。先运行 <code className="font-mono">npm run dev:registry</code>，再刷新这个页面。
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: '白名单', value: policy.allowlist.length || '不限', Icon: Users },
          { label: '最低分', value: policy.minScore, Icon: Gauge },
          { label: '已放行', value: approved, Icon: ShieldCheck },
          { label: '已拦截', value: rejected, Icon: Lock },
        ].map(({ label, value, Icon }) => (
          <Card key={label} className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] tracking-[.02em] text-[var(--text-tertiary)]">
                {label}
              </span>
              <Icon className="h-3.5 w-3.5 text-[var(--text-tertiary)]" strokeWidth={1.8} />
            </div>
            <div className="mt-2 text-[20px] font-semibold tracking-[-.03em]">{value}</div>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <SectionHeader title="策略模板" subtitle="选一个模板，微调后保存即可生效" />
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {POLICY_TEMPLATES.map((template) => {
            const active =
              policy.minScore === template.minScore && policy.requireClean === template.requireClean
            const Icon = template.icon
            return (
              <div
                key={template.key}
                className={cn(
                  'flex flex-col rounded-xl border p-3.5 transition-colors',
                  active
                    ? 'border-[#635BFF]/35 bg-[var(--brand-bg-soft)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)]',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--brand-fg)]">
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </span>
                  {active && (
                    <span className="rounded-full bg-[var(--surface-badge)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--brand-fg)]">
                      当前
                    </span>
                  )}
                </div>
                <div className="mt-2 text-[12px] font-medium">{template.title}</div>
                <div className="mt-1 flex-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                  {template.description}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] text-[var(--text-tertiary)]">
                  <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5">
                    最低 {template.minScore}
                  </span>
                  <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5">
                    {template.requireClean ? '要求健康' : '允许警告'}
                  </span>
                  <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5">保留白名单</span>
                </div>
                <Button
                  variant={active ? 'outline' : 'soft'}
                  size="sm"
                  className="mt-3 w-full"
                  disabled={active}
                  onClick={() => applyTemplate(template)}
                >
                  {active ? '已是当前策略' : '使用模板'}
                </Button>
              </div>
            )
          })}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[.9fr_1.1fr]">
        <Card className="p-5">
          <SectionHeader title="策略" subtitle="发布报告时实时执行" />
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
              <div>
                <div className="text-[12px] font-medium">要求「健康」徽章</div>
                <div className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                  只有状态为「健康」的报告才允许写入注册表。
                </div>
              </div>
              <Switch
                checked={policy.requireClean}
                onChange={(value) =>
                  setPolicy((current) => ({ ...current, requireClean: value }))
                }
                label="要求健康徽章"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">最低分</span>
                <span className="font-mono text-[10px] text-[var(--text-tertiary)]">0–100</span>
              </div>
              <input
                type="number"
                min={0}
                max={100}
                value={policy.minScore}
                onChange={(event) =>
                  setPolicy((current) => ({
                    ...current,
                    minScore: Math.max(0, Math.min(100, Number(event.target.value) || 0)),
                  }))
                }
                className="h-9 w-full rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-3 font-mono text-[12px] outline-none focus:border-[#635BFF]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">白名单</span>
                <span className="text-[10px] text-[var(--text-tertiary)]">
                  {policy.allowlist.length ? `${policy.allowlist.length} 个` : '空 = 全部允许'}
                </span>
              </div>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {policy.allowlist.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[10px]"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => removeAllow(name)}
                      className="text-[var(--text-tertiary)] hover:text-[var(--bad-fg)]"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={allowInput}
                  onChange={(event) => setAllowInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addAllow()
                    }
                  }}
                  placeholder="dsh-weather-clean"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-2.5 font-mono text-[10px] outline-none focus:border-[#635BFF]"
                />
                <Button variant="outline" size="sm" onClick={addAllow}>
                  <Plus className="h-3 w-3" />
                  添加
                </Button>
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <SectionHeader
              title="环境与动作权限"
              subtitle="细化到「谁能在哪个环境做什么」；留空表示任意已认证角色"
            />
            <div className="mb-3 flex gap-1.5">
              <input
                value={environmentInput}
                onChange={(event) => setEnvironmentInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addEnvironment()
                  }
                }}
                placeholder="production / staging / preview"
                className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-input)] bg-[var(--surface)] px-2.5 font-mono text-[10px] outline-none focus:border-[#635BFF]"
              />
              <Button variant="outline" size="sm" onClick={addEnvironment}>
                <Plus className="h-3 w-3" />
                添加环境
              </Button>
            </div>
            <div className="space-y-2">
              {Object.entries(policy.environments).map(([name, rule]) => (
                <div
                  key={name}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-medium">{name}</span>
                    <button
                      type="button"
                      onClick={() => removeEnvironment(name)}
                      className="text-[var(--text-tertiary)] hover:text-[var(--bad-fg)]"
                      aria-label={`删除环境 ${name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                      最低分
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={rule.minScore ?? policy.minScore}
                        onChange={(event) =>
                          updateEnvironment(name, {
                            minScore: Math.max(0, Math.min(100, Number(event.target.value) || 0)),
                          })
                        }
                        className="h-7 w-16 rounded-md border border-[var(--border-input)] bg-[var(--surface)] px-2 font-mono text-[10px] outline-none"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                      要求健康
                      <Switch
                        checked={rule.requireClean ?? policy.requireClean}
                        onChange={(value) => updateEnvironment(name, { requireClean: value })}
                        label={`${name} 要求健康`}
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[9px] text-[var(--text-tertiary)]">允许角色</span>
                    {(['read', 'publish', 'admin'] as Role[]).map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleEnvironmentRole(name, role)}
                        className={cn(
                          'rounded-full border px-1.5 py-0.5 text-[9px]',
                          rule.roles.includes(role)
                            ? 'border-[var(--brand-border)] bg-[var(--brand-bg)] text-[var(--brand-fg)]'
                            : 'border-[var(--border)] text-[var(--text-tertiary)]',
                        )}
                      >
                        {ROLE_LABEL[role]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {!Object.keys(policy.environments).length && (
                <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-3 text-[10px] text-[var(--text-tertiary)]">
                  还没有登记环境。不登记时沿用上面的默认门槛。
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="text-[11px] font-medium">动作授权</div>
              <div className="mt-2 space-y-2">
                {(
                  [
                    ['publish', '发布报告'],
                    ['deploy', '部署到环境'],
                    ['run-real', '跑真实 DSH'],
                  ] as const
                ).map(([action, label]) => (
                  <div key={action} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] text-[var(--text-secondary)]">{label}</span>
                    <div className="flex gap-1">
                      {(['read', 'publish', 'admin'] as Role[]).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => toggleActionRole(action, role)}
                          className={cn(
                            'rounded-full border px-1.5 py-0.5 text-[9px]',
                            policy.actions[action].roles.includes(role)
                              ? 'border-[var(--brand-border)] bg-[var(--brand-bg)] text-[var(--brand-fg)]'
                              : 'border-[var(--border)] text-[var(--text-tertiary)]',
                          )}
                        >
                          {ROLE_LABEL[role]}
                        </button>
                      ))}
                      {!policy.actions[action].roles.length && (
                        <span className="text-[9px] text-[var(--text-tertiary)]">任意</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <div>
              <div className="flex items-center gap-1.5 text-[12px] font-medium">
                <ScrollText className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                审计日志
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
                最近 {Math.min(audit.length, 100)} 条 · 发布与策略变更
              </div>
            </div>
            <Badge tone={rejected ? 'warning' : 'clean'} dot={false}>
              {audit.length} 条记录
            </Badge>
          </div>
          <div className="max-h-[430px] overflow-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-[var(--surface-subtle)] text-[9px] tracking-[.02em] text-[var(--text-tertiary)]">
                <tr>
                  <th className="px-4 py-2 font-medium">时间</th>
                  <th className="px-3 py-2 font-medium">操作</th>
                  <th className="px-3 py-2 font-medium">插件</th>
                  <th className="px-3 py-2 font-medium">角色</th>
                  <th className="px-3 py-2 font-medium">结果</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry, index) => (
                  <tr
                    key={`${entry.at}-${index}`}
                    className="border-t border-[var(--border-subtle)] hover:bg-[var(--surface-subtle)]"
                  >
                    <td className="px-4 py-2.5 font-mono text-[9px] text-[var(--text-tertiary)]">
                      {timeAgo(entry.at)}
                    </td>
                    <td className="px-3 py-2.5 text-[9px] text-[var(--text-secondary)]">
                      {entry.action === 'policy.update' ? '更新策略' : entry.action === 'publish' ? '发布报告' : entry.action}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-[10px]">{entry.plugin ?? '—'}</div>
                      {entry.version && (
                        <div className="font-mono text-[9px] text-[var(--text-tertiary)]">
                          v{entry.version}
                          {entry.score !== undefined ? ` · ${entry.score}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[9px] text-[var(--text-tertiary)]">
                      {entry.actor ?? '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-[.02em]',
                          entry.allowed
                            ? 'bg-[var(--ok-bg)] text-[var(--ok-fg)]'
                            : 'bg-[var(--bad-bg)] text-[var(--bad-fg)]',
                        )}
                      >
                        {entry.allowed ? '已放行' : '已拦截'}
                      </span>
                      {entry.reason && (
                        <div className="mt-1 max-w-[220px] text-[9px] leading-snug text-[var(--text-tertiary)]">
                          {entry.reason}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!audit.length && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-[var(--text-tertiary)]">
                      还没有审计记录。发布一份报告或保存一次策略。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
