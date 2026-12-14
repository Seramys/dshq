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
    // loading@1200 → active@1300：只算插件自己这一段，不含探针启动。
    expect(ledger.loadTimeMs).toBe(100)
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

  it('measures load time from the loading snapshot, not from probe boot', () => {
    // 真实事件：probe/load 在探针启动时写入，比目标插件 apply() 早得多。
    // 用 active - probeLoad 会把整棵宿主插件树的启动时间算到这一个插件头上。
    const events: DshEvent[] = [
      { type: 'probe/load', t: 1000, data: { target: 'demo' } },
      { type: 'plugin/snapshot', t: 2676, data: { name: 'demo', state: 'loading', effects: [] } },
      {
        type: 'plugin/snapshot',
        t: 2689,
        data: { name: 'demo', state: 'active', effects: [] },
      },
      { type: 'plugin/snapshot', t: 3000, data: { name: 'demo', state: 'disposed', effects: [] } },
      { type: 'process/exit', t: 3100, data: {} },
    ]
    const ledger = buildRealLedger(events, 'demo', 2900)
    expect(ledger.loadTimeMs).toBe(13)
    expect(ledger.loadTimeIncludesHostBoot).toBeUndefined()
  })

  it('flags the old measurement when no loading snapshot exists', () => {
    // 老探针只写 active；这时数字包含宿主启动，规则层据此不扣分。
    const events = base.filter(
      (event) => !(event.type === 'plugin/snapshot' && event.data?.state === 'loading'),
    )
    const ledger = buildRealLedger(events, 'demo', 1800)
    expect(ledger.loadTimeMs).toBe(300)
    expect(ledger.loadTimeIncludesHostBoot).toBe(true)
  })

  it('records the entry name on a snapshot matched through the loader entry', () => {
    // 探针靠 loader entry 的包名识别到目标（入口没导出可用 name）时，
    // 会把 snapshot 的 name 写成 entry 名，并保留 fiber 原名。
    const events: DshEvent[] = [
      { type: 'probe/load', t: 1000, data: { target: 'demo' } },
      {
        type: 'plugin/snapshot',
        t: 1200,
        data: {
          name: 'demo',
          fiberName: 'Include',
          matchedBy: 'entry',
          entryName: 'demo',
          state: 'active',
          effects: [],
        },
      },
    ]
    const ledger = buildRealLedger(events, 'demo', 1300)
    expect(ledger.activated).toEqual(['demo'])
    // 这份事件里没有 dispose 快照，只应留下那一条提示；不该出现「没加载」。
    expect(ledger.errors.join('\n')).not.toContain('did not reach active')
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
