import { describe, expect, it } from 'vitest'
import { compareVersions, selectSmartVersions } from '../src/versions.js'

describe('compareVersions', () => {
  it('orders releases and prereleases', () => {
    expect(compareVersions('0.2.2', '0.2.1')).toBe(1)
    expect(compareVersions('0.3.0-rc.1', '0.2.9')).toBe(1)
    expect(compareVersions('0.2.2-rc.5', '0.2.2-rc.4')).toBe(1)
    expect(compareVersions('0.2.2', '0.2.2-rc.5')).toBe(1)
  })
})

describe('selectSmartVersions', () => {
  const available = [
    '0.0.1-rc.1',
    '0.1.0-rc.2',
    '0.1.0-rc.3',
    '0.2.0',
    '0.2.2-rc.5',
    '0.2.3-rc.1',
  ]

  it('picks current + latest stable + recent prereleases, capped', () => {
    const { versions, reason } = selectSmartVersions(available, {
      current: ['0.2.2-rc.5'],
      limit: 4,
    })
    expect(versions[0]).toBe('0.2.2-rc.5')
    expect(versions).toContain('0.2.0')
    expect(versions.length).toBeLessThanOrEqual(4)
    expect(reason).toContain('当前')
  })

  it('never includes unknown current versions', () => {
    const { versions } = selectSmartVersions(available, { current: ['9.9.9'], limit: 3 })
    expect(versions).not.toContain('9.9.9')
  })

  it('handles prerelease-only registries', () => {
    const { versions } = selectSmartVersions(['0.1.0-rc.1', '0.1.0-rc.2'], { limit: 5 })
    expect(versions.length).toBe(2)
  })

  it('is stable regardless of input order', () => {
    const a = selectSmartVersions([...available].reverse(), { limit: 4 }).versions
    const b = selectSmartVersions(available, { limit: 4 }).versions
    expect(a).toEqual(b)
  })
})
