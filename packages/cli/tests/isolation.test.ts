import { describe, expect, it } from 'vitest'
import { resolveIsolation } from '../src/lib/isolation.js'

describe('resolveIsolation', () => {
  it('defaults to auto when neither flag is set', () => {
    expect(resolveIsolation({})).toBe('auto')
  })

  it('keeps --sandbox as an alias for auto', () => {
    expect(resolveIsolation({ sandbox: true })).toBe('auto')
  })

  it('accepts every explicit backend', () => {
    expect(resolveIsolation({ isolation: 'docker' })).toBe('docker')
    expect(resolveIsolation({ isolation: 'wsl' })).toBe('wsl')
    expect(resolveIsolation({ isolation: 'best-effort' })).toBe('best-effort')
  })

  it('lets --isolation win over --sandbox', () => {
    expect(resolveIsolation({ sandbox: true, isolation: 'best-effort' })).toBe('best-effort')
  })

  it('rejects unknown values with a usable message', () => {
    expect(() => resolveIsolation({ isolation: 'firecracker' })).toThrow(/auto \| docker \| wsl \| best-effort/)
  })
})
