import { describe, expect, it } from 'vitest'
import { ScenarioResultSchema } from '../src/types.js'

/**
 * 插件在测试 profile 里没进入 active 时，场景不会执行。
 * 这种结果必须是 skipped（UI 显示“未执行”），不能算作“场景失败”，
 * 否则一个缺宿主服务的插件会在场景页显示一堆红点，误导用户。
 */
describe('skipped scenarios', () => {
  const base = {
    id: 'auto/tool/memory_search',
    name: '调用工具 memory_search',
    passed: false,
    skipped: true,
    skippedReason: '插件在测试 profile 中没有进入 active，场景未执行',
    assertions: [],
    trace: [],
    durationMs: 0,
  }

  it('accepts a skipped result without assertions or trace', () => {
    const parsed = ScenarioResultSchema.parse(base)
    expect(parsed.skipped).toBe(true)
    expect(parsed.assertions).toHaveLength(0)
  })

  it('keeps skipped optional so old reports still parse', () => {
    const parsed = ScenarioResultSchema.parse({
      ...base,
      skipped: undefined,
      skippedReason: undefined,
      passed: true,
    })
    expect(parsed.skipped).toBeUndefined()
  })

  it('rejects a result without the required fields', () => {
    expect(() => ScenarioResultSchema.parse({ id: 'x' })).toThrow()
  })
})
