import { describe, expect, it } from 'vitest'
import { explainMatrixError, matrixState, matrixStateLabel } from '../src/lib/matrix'
import type { MatrixEntry } from '@dshq/core'

const base = {
  node: '22.23.2',
  os: 'win32-x64',
  findings: [],
} as unknown as MatrixEntry

describe('matrix state helpers', () => {
  it('treats a loaded entry as pass', () => {
    const entry = { ...base, dshVersion: '0.2.2-rc.5', loaded: true } as MatrixEntry
    expect(matrixState(entry)).toBe('pass')
    expect(matrixStateLabel(entry)).toBe('加载成功')
  })

  it('marks missing host services as blocked, not failed', () => {
    const entry = {
      ...base,
      dshVersion: '0.2.2-rc.5',
      loaded: false,
      error:
        'target plugin did not reach active within 60000ms: dsh: warning: 2 entries did not activate\n' +
        'dsh-memory: pending (waiting for service: webServer)',
    } as MatrixEntry
    expect(matrixState(entry)).toBe('blocked')
    expect(matrixStateLabel(entry)).toBe('环境不满足')
    expect(explainMatrixError(entry)).toContain('webServer')
  })

  it('marks real failures as fail', () => {
    const entry = {
      ...base,
      dshVersion: '0.2.2-rc.5',
      loaded: false,
      error: 'plugin failed to activate: boom',
    } as MatrixEntry
    expect(matrixState(entry)).toBe('fail')
  })

  it('explains engine range mismatches in plain language', () => {
    const entry = {
      ...base,
      dshVersion: '0.3.0',
      loaded: false,
      error: 'engine range >=0.1.0-rc.2 <0.3.0-0',
    } as MatrixEntry
    expect(explainMatrixError(entry)).toContain('engines.dsh')
  })

  it('reads the explicit incompatible flag before the error text', () => {
    const entry = {
      ...base,
      dshVersion: '0.2.2-rc.4',
      loaded: false,
      incompatible: true,
      engineRange: '>=0.2.2-rc.5',
      error: 'engine range >=0.2.2-rc.5',
    } as MatrixEntry
    expect(matrixState(entry)).toBe('incompatible')
    expect(matrixStateLabel(entry)).toBe('声明不兼容')
    expect(explainMatrixError(entry)).toContain('engines.dsh')
  })

  it('keeps DSH self-failures out of fail', () => {
    // 0.2.3-alpha.1 的 dsh-app-boot 引用了不存在的导出：DSH 自己坏了。
    const entry = {
      ...base,
      dshVersion: '0.2.3-alpha.1',
      loaded: false,
      blocked: true,
      error:
        'DSH 0.2.3-alpha.1 自身无法启动：SyntaxError: The requested module ' +
        "'@deepseek-ai/cordis-plugin-loader' does not provide an export named 'EntryValidationError'",
    } as MatrixEntry
    expect(matrixState(entry)).toBe('blocked')
    expect(matrixStateLabel(entry)).toBe('环境不满足')
  })

  it('returns untested without an entry', () => {
    expect(matrixState(undefined)).toBe('untested')
    expect(matrixStateLabel(undefined)).toBe('未测试')
    expect(explainMatrixError(undefined)).toBeUndefined()
  })
})
