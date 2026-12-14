export const FEEDBACK_REPO = 'Seramys/dshq'
export const ISSUE_NEW_URL = 'https://github.com/Seramys/dshq/issues/new'

export const FEEDBACK_CATEGORIES = [
  {
    key: 'bug',
    label: 'Bug 报告',
    hint: '功能异常、误判或崩溃',
    placeholder: '发生了什么？期望是什么？可以附上复现步骤…',
  },
  {
    key: 'feature',
    label: '功能建议',
    hint: '新的能力或改进想法',
    placeholder: '想解决什么问题？你期待它怎么工作？',
  },
  {
    key: 'question',
    label: '问题咨询',
    hint: '使用方式、配置疑问',
    placeholder: '你想了解什么？已经试过哪些做法？',
  },
] as const

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number]['key']

export interface FeedbackDiagnostics {
  dshqVersion: string
  dshVersion: string
  system: string
  page: string
  lastError: string
}

export function formatDiagnostics(d: FeedbackDiagnostics): string {
  return [
    '### 诊断信息',
    '',
    `- dshq：${d.dshqVersion}`,
    `- DSH：${d.dshVersion}`,
    `- 系统：${d.system}`,
    `- 当前页：${d.page}`,
    `- 最近错误：${d.lastError}`,
  ].join('\n')
}

/** 拼出最终写进 GitHub issue 正文的 Markdown：描述 + 可选诊断信息。 */
export function composeIssueBody(
  description: string,
  diagnostics: FeedbackDiagnostics | null,
): string {
  const text = description.trim()
  if (!diagnostics) return text
  const block = formatDiagnostics(diagnostics)
  return text ? `${text}\n\n---\n\n${block}` : block
}

/**
 * 打开 GitHub 新建 issue 页面。
 *
 * 用 YAML issue 表单时 GitHub 会忽略通用的 `body=` 参数，预填要按表单字段的
 * `id` 传（`details=`）。模板文件名与分类同名：bug.yml / feature.yml / question.yml。
 */
export function buildIssueUrl(category: FeedbackCategory, title: string, body: string): string {
  const params = new URLSearchParams()
  params.set('template', `${category}.yml`)
  if (title.trim()) params.set('title', title.trim())
  if (body.trim()) params.set('details', body.trim())
  return `${ISSUE_NEW_URL}?${params.toString()}`
}
