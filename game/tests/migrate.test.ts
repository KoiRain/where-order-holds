import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { adoptLegacyLoadout, createGame } from '../src/core/sim'
import { defaultLoadout, migrateLoadout } from '../src/core/upgrades'

// T9.1：旧 6 槽（projectile / tip / …）与自由组合没有对应关系，**不做兼容映射**。
// 认得出的新键（root:<tree> / 维度 id）原样保留；旧件不折算、不退款、不退回库存。
const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades

describe('T9.1 迁移 · 只认新键', () => {
  it('新键原样保留（槽实例键）', () => {
    const r = migrateLoadout(
      {
        'sl-proj': 'proj-heavy',
        'sl-launch': 'launch-twin',
        'sl-base': 'base-crystal',
        'proj-heavy:sl-decay:0': 'part-pierce-count-2',
      },
      data,
    )
    expect(r.refund).toBe(0)
    expect(r.refunded).toEqual([])
    expect(r.loadout['sl-proj']).toBe('proj-heavy')
    expect(r.loadout['sl-launch']).toBe('launch-twin')
    expect(r.loadout['sl-base']).toBe('base-crystal')
    expect(r.loadout['proj-heavy:sl-decay:0']).toBe('part-pierce-count-2')
  })

  it('旧 6 槽键与旧件 id 一律丢弃，三棵树补默认件', () => {
    const r = migrateLoadout(
      {
        projectile: 'proj-heavy',
        launcher: 'launch-twin',
        base: 'base-stone',
        tip: 'tip-pierce',
        shaft: 'shaft-pierce',
        arrowfletch: 'fletch-feather',
        attachment: 'attach-bomb',
        growth: ['base-extend'],
      },
      data,
    )
    expect(r.refund).toBe(0)
    expect(r.refunded).toEqual([])
    expect(r.loadout).toEqual(defaultLoadout(data))
  })

  it('认不出的新键 / 对不上位置的件被丢弃', () => {
    const r = migrateLoadout(
      {
        'sl-proj': 'base-heavy', // 起点件装错树
        'pierce-count': 'proj-heavy', // 起点件放进维度
        'slow-strength': 'part-pierce-count-2', // 配件放错维度
        'nope-key': 'part-pierce-count-2',
      },
      data,
    )
    expect(r.loadout).toEqual(defaultLoadout(data))
  })

  it('未知 / 空数据也补默认，不抛错', () => {
    expect(migrateLoadout(null, data).loadout).toEqual(defaultLoadout(data))
    expect(migrateLoadout('not-an-object', data).loadout).toEqual(defaultLoadout(data))
  })

  it('adoptLegacyLoadout 把迁移结果装进塔，不折序流、不加库存', () => {
    const s = createGame(cfg)
    const t = s.towers[0]
    t.level = 4
    const energy0 = s.energy
    const stock0 = JSON.stringify(s.upgrades.stock)
    const r = adoptLegacyLoadout(s, t.id, {
      'sl-proj': 'proj-heavy',
      // T9.4 的维度件键 = 槽实例（重箭开出来的第 0 号槽）
      'proj-heavy:sl-decay:0': 'part-pierce-count-2',
      projectile: 'proj-splash',
      attachment: 'attach-bomb',
    })
    expect(r.ok).toBe(true)
    expect(r.refund).toBe(0)
    expect(r.refunded).toEqual([])
    expect(s.energy).toBe(energy0)
    expect(JSON.stringify(s.upgrades.stock)).toBe(stock0)
    expect(t.loadout['sl-proj']).toBe('proj-heavy')
    expect(t.loadout['proj-heavy:sl-decay:0']).toBe('part-pierce-count-2')
    expect(t.mech.pierce?.count).toBe(2)
    expect(s.events.some((e) => e.kind === 'migrate')).toBe(true)
  })

  it('未知塔 id 拒绝，不改任何状态', () => {
    const s = createGame(cfg)
    const stock0 = JSON.stringify(s.upgrades.stock)
    const r = adoptLegacyLoadout(s, 99999, { 'sl-proj': 'proj-heavy' })
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('塔不在了')
    expect(JSON.stringify(s.upgrades.stock)).toBe(stock0)
  })
})
