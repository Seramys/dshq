import { describe, expect, it } from 'vitest'
import {
  buildIssueUrl,
  composeIssueBody,
  formatDiagnostics,
  type FeedbackDiagnostics,
} from '../src/lib/feedback'

const diagnostics: FeedbackDiagnostics = {
  dshqVersion: '2.0.6',
  dshVersion: '0.2.2-rc.5',
  system: 'win32-x64 · Node 22.23.4',
  page: '插件',
  lastError: '无',
}

describe('feedback issue body', () => {
  it('appends diagnostics below the description', () => {
    const body = composeIssueBody('点体检没反应', diagnostics)
    expect(body.startsWith('点体检没反应')).toBe(true)
    expect(body).toContain('---')
    expect(body).toContain('- dshq：2.0.6')
    expect(body).toContain('- DSH：0.2.2-rc.5')
    expect(body).toContain('- 当前页：插件')
  })

  it('keeps the description only when diagnostics are disabled', () => {
    expect(composeIssueBody('只有正文', null)).toBe('只有正文')
  })

  it('does not leave dangling separators for an empty description', () => {
    const body = composeIssueBody('   ', diagnostics)
    expect(body.startsWith('### 诊断信息')).toBe(true)
    expect(body).not.toContain('\n\n---\n\n###')
  })

  it('formats every diagnostic line', () => {
    const text = formatDiagnostics(diagnostics)
    expect(text).toContain('### 诊断信息')
    expect(text).toContain('- 系统：win32-x64 · Node 22.23.4')
    expect(text).toContain('- 最近错误：无')
  })
})

describe('feedback issue url', () => {
  it('points at the dshq repository with the matching form template', () => {
    const url = new URL(buildIssueUrl('bug', '控制台报错', '正文'))
    expect(url.origin + url.pathname).toBe('https://github.com/Seramys/dshq/issues/new')
    expect(url.searchParams.get('template')).toBe('bug.yml')
    expect(url.searchParams.get('title')).toBe('控制台报错')
    // YAML issue 表单忽略通用的 body=，预填必须走表单字段 id。
    expect(url.searchParams.get('details')).toBe('正文')
    expect(url.searchParams.get('body')).toBeNull()
  })

  it('uses a different form per category', () => {
    expect(new URL(buildIssueUrl('feature', 't', 'b')).searchParams.get('template')).toBe(
      'feature.yml',
    )
    expect(new URL(buildIssueUrl('question', 't', 'b')).searchParams.get('template')).toBe(
      'question.yml',
    )
  })

  it('omits empty title and body', () => {
    const url = new URL(buildIssueUrl('bug', '   ', '  '))
    expect(url.searchParams.get('title')).toBeNull()
    expect(url.searchParams.get('details')).toBeNull()
  })
})
