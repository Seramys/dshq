import { describe, expect, it } from 'vitest'
import { buildRealLedger, type DshEvent } from '../src/dsh-adapter.js'

const base: DshEvent[] = [
  { type: 'probe/load', t: 1000, data: { target: 'demo' } },
  {
    type: 'plugin/snapshot',
    t: 1200,
    data: { name: 'demo', state: 'loading', effects: [] },
  },
  {
    type: 'plugin/snapshot',
    t: 1300,
    data: {
      name: 'demo',
      state: 'active',
      effects: ['anonymous', 'tools.register()', 'ctx.on("demo/ping")'],
    },
  },
  {
    type: 'plugin/snapshot',
    t: 2000,
    data: { name: 'demo', state: 'disposed', effects: [] },
  },
  { type: 'process/exit', t: 2100, data: {} },
]

describe('buildRealLedger', () => {
  it('turns real snapshots into an effect ledger', () => {
    const ledger = buildRealLedger(base, 'demo', 1800)
    expect(ledger.activated).toEqual(['demo'])
    expect(ledger.deactivated).toEqual(['demo'])
    expect(ledger.records).toHaveLength(3)
    expect(ledger.records.map((record) => record.kind)).toEqual(['config', 'tool', 'event'])
    expect(ledger.records.every((record) => record.revertedAt)).toBe(true)
    expect(ledger.records.every((record) => !record.leaked)).toBe(true)
    expect(ledger.loadTimeMs).toBe(300)
    expect(ledger.unloadTimeMs).toBe(300)
    expect(ledger.errors).toEqual([])
  })

  it('marks effects that survive dispose as leaked', () => {
    const events = base.map((event) =>
      event.type === 'plugin/snapshot' && event.data?.state === 'disposed'
        ? { ...event, data: { ...event.data, effects: ['ctx.on("demo/ping")'] } }
        : event,
    )
    const ledger = buildRealLedger(events, 'demo', 1800)
    const leaked = ledger.records.filter((record) => record.leaked)
    expect(leaked).toHaveLength(1)
    expect(leaked[0]?.kind).toBe('event')
  })

  it('records effects that only appear in the disposed snapshot as observed leaks', () => {
    const events = base.map((event) =>
      event.type === 'plugin/snapshot' && event.data?.state === 'disposed'
        ? {
            ...event,
            data: {
              ...event.data,
              effects: ['ctx.on("demo/ping")', 'timer:late-registration'],
            },
          }
        : event,
    )
    const ledger = buildRealLedger(events, 'demo', 1800)
    const late = ledger.records.find((record) => record.target === 'timer:late-registration')
    expect(late?.leaked).toBe(true)
    expect(late?.evidenceStrength).toBe('observed')
  })

  it('does not treat repeated labels as duplicates (real labels carry no arguments)', () => {
    const events: DshEvent[] = [
      { type: 'probe/load', t: 1000, data: { target: 'demo' } },
      {
        type: 'plugin/snapshot',
        t: 1200,
        data: {
          name: 'demo',
          state: 'active',
          effects: [
            'ctx.plugin()',
            'ctx.plugin()',
            'ctx.on("demo/ping")',
            'ctx.on("demo/ping")',
            'tools.register()',
            'tools.register()',
          ],
        },
      },
      {
        type: 'plugin/snapshot',
        t: 2000,
        data: { name: 'demo', state: 'disposed', effects: [] },
      },
      { type: 'process/exit', t: 2100, data: {} },
    ]
    const ledger = buildRealLedger(events, 'demo', 1800)
    // DSH 的 effect 标签是 `tools.register()`，不带工具名——注册两个不同工具
    // 也会得到两个相同标签。同名撞车由 DSH 自己抛 already registered 并让
    // 激活失败（errors 已覆盖），所以真实模式必须放弃标签级重复判定；
    // 能看到注册名的 mock 模式仍保留这条规则。
    expect(ledger.duplicateRegistrations).toEqual([])
  })

  it('reports a failed activation', () => {
    const events: DshEvent[] = [
      { type: 'probe/load', t: 1000, data: { target: 'demo' } },
      {
        type: 'plugin/snapshot',
        t: 1200,
        data: { name: 'demo', state: 'failed', effects: [] },
      },
    ]
    const ledger = buildRealLedger(events, 'demo', 1300, 'TypeError: boom')
    expect(ledger.activated).toEqual([])
    expect(ledger.errors.length).toBeGreaterThan(0)
    expect(ledger.errors.join('\n')).toContain('boom')
  })
})
