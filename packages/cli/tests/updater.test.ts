import { describe, expect, it } from 'vitest'
import { isNewer, parseVersionOutput } from '../src/lib/updater.js'

describe('updater', () => {
  it('reads the version even when npm mixes warnings into stdout', () => {
    // 旧实现的 bug：`npm view` 输出里混了警告时整段被当成「无法解析的版本」。
    expect(parseVersionOutput('npm warn deprecated foo@1.0.0\n2.0.1\n')).toBe('2.0.1')
    expect(parseVersionOutput('2.0.1')).toBe('2.0.1')
    expect(parseVersionOutput('2.0.0-rc.1')).toBe('2.0.0-rc.1')
  })

  it('returns undefined for output without a version', () => {
    expect(parseVersionOutput('')).toBeUndefined()
    expect(parseVersionOutput('npm ERR! network timeout')).toBeUndefined()
  })

  it('compares prereleases numerically', () => {
    expect(isNewer('2.0.1', '2.0.0')).toBe(true)
    expect(isNewer('2.0.0', '2.0.1')).toBe(false)
    expect(isNewer('2.0.0', '2.0.0')).toBe(false)
  })
})
