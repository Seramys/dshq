import { describe, expect, it } from 'vitest'
import {
  normalizePrereleaseRange,
  resolveDshVersionSpec,
  resolveDshVersionSpecs,
  sortVersionsDesc,
  type DshVersionCatalog,
} from '../src/dsh-versions.js'
import { selectSmartVersions } from '../src/versions.js'

const catalog: DshVersionCatalog = {
  fetchedAt: Date.now(),
  versions: [
    '0.2.1-rc.1',
    '0.2.2-rc.4',
    '0.2.2-rc.5',
    '0.2.3-alpha.1',
    '0.2.3-alpha.2',
    '0.2.3-alpha.3',
    '0.2.3-alpha.4',
  ],
  distTags: { latest: '0.2.2-rc.5', next: '0.2.2-rc.5', alpha: '0.2.3-alpha.4' },
}

describe('dsh versions', () => {
  it('resolves a dist-tag to its exact version', () => {
    expect(resolveDshVersionSpec('alpha', catalog)).toEqual([
      { requested: 'alpha', version: '0.2.3-alpha.4', source: 'tag' },
    ])
  })

  it('keeps an exact version as-is', () => {
    expect(resolveDshVersionSpec('0.2.2-rc.4', catalog)[0]).toMatchObject({
      version: '0.2.2-rc.4',
      source: 'exact',
    })
  })

  it('matches prereleases inside a range (the default semver trap)', () => {
    const matched = resolveDshVersionSpec('>=0.2.2-rc.5 <0.3.0-0', catalog).map(
      (item) => item.version,
    )
    expect(matched).toContain('0.2.3-alpha.4')
    expect(matched).toContain('0.2.2-rc.5')
    expect(matched).not.toContain('0.2.1-rc.1')
  })

  it('normalizes bare upper bounds to prerelease bounds', () => {
    expect(normalizePrereleaseRange('>=0.2.0 <0.3.0')).toBe('>=0.2.0-0 <0.3.0-0')
  })

  it('dedupes versions across specs and sorts newest first', () => {
    const resolved = resolveDshVersionSpecs(['latest', 'alpha', '0.2.2-rc.5'], catalog)
    expect(resolved.map((item) => item.version)).toEqual([
      '0.2.3-alpha.4',
      '0.2.2-rc.5',
    ])
  })

  it('throws a helpful error for an unknown spec', () => {
    expect(() => resolveDshVersionSpec('nope', catalog)).toThrow(/无法解析/)
  })

  it('sorts versions with semver, prereleases included', () => {
    expect(sortVersionsDesc(catalog.versions).slice(0, 3)).toEqual([
      '0.2.3-alpha.4',
      '0.2.3-alpha.3',
      '0.2.3-alpha.2',
    ])
  })

  it('keeps the original smart-selection shape', () => {
    const smart = selectSmartVersions(catalog.versions, { limit: 3 })
    expect(smart.versions).toHaveLength(3)
    expect(smart.reason).toContain('版本')
  })
})
