import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  TICK,
  adoptLegacyLoadout,
  craftPart,
  createGame,
  equipTower,
  placeTower,
  stepGame,
  stockAvailable,
  stockUsed,
} from '../src/core/sim'
import {
  availableCount,
  checkPart,
  defaultLoadout,
  migrateLoadout,
  setSlot,
  usedParts,
} from '../src/core/upgrades'
import type { GameState, Tower } from '../src/core/types'
import { craftPart94, equipPart } from './t94-helpers'

// T9.1：库存/经济/拆装复用。没有路线互斥，没有维度名额，只有库存与等级。
const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades

function game(): GameState {
  const s = createGame(cfg)
  s.energy = 1000
  return s
}
const tower = (s: GameState, n = 0): Tower => s.towers[n]
const census = (s: GameState): { onTowers: Record<string, number>; stock: Record<string, number> } => ({
  onTowers: usedParts(s.towers.map((t) => t.loadout)),
  stock: { ...s.upgrades.stock },
})

describe('T9.1 库存 · 造 / 装 / 拆', () => {
  it('造一件 → 库存 +1 → 装上 → 拆回库存，全程不丢件', () => {
    const s = game()
    const t = tower(s)
    const before = census(s)
    expect(craftPart(s, t.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    const mid = census(s)
    expect(mid.stock['proj-heavy']).toBe(1)
    expect(mid.onTowers['proj-heavy']).toBe(1)
    expect(stockAvailable(s, 'proj-heavy')).toBe(0)

    expect(equipTower(s, t.id, 'sl-proj', null).ok).toBe(true)
    const after = census(s)
    expect(after.stock['proj-heavy']).toBe(1)
    expect(after.onTowers['proj-heavy'] ?? 0).toBe(0)
    expect(stockAvailable(s, 'proj-heavy')).toBe(1)
    expect(Object.keys(before.onTowers).length).toBe(3)
  })

  it('维度件：造 → 装 → 换档 → 旧件回库存', () => {
    const s = game()
    const t = tower(s)
    t.level = 4
    s.upgrades.stock['proj-heavy'] = 1
    expect(equipTower(s, t.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    // 双穿是第 2 层，挂在重箭开出来的槽上（造出来 → 当场装上）
    expect(craftPart94(s, t.id, 'part-pierce-count-2').ok).toBe(true)
    expect(s.upgrades.stock['part-pierce-count-2']).toBe(1)
    expect(t.mech.pierce?.count).toBe(2)
    // 第 3 层开出来：三穿装上（它和双穿不同层，不是替代关系）
    s.upgrades.stock['part-pierce-count-3'] = 1
    expect(equipPart(s, t.id, 'part-pierce-count-3').ok).toBe(true)
    expect(t.mech.pierce?.count).toBe(3)
    expect(stockAvailable(s, 'part-pierce-count-3')).toBe(0)
    // 同层同类换档：钝穿顶掉三穿，三穿回库存
    s.upgrades.stock['part-pierce-decay-2'] = 1
    expect(equipPart(s, t.id, 'part-pierce-decay-2').ok).toBe(true)
    expect(stockAvailable(s, 'part-pierce-count-3')).toBe(1)
    expect(stockAvailable(s, 'part-pierce-decay-2')).toBe(0)
    expect(t.mech.pierce?.count).toBe(2) // 三穿没了，只剩重箭的 2
    expect(t.mech.pierce?.falloff).toBeCloseTo(0.15, 6)
  })

  it('换根清枝：枝上的件全部回库存（一件都不丢）', () => {
    const s = game()
    const t = tower(s)
    t.level = 4
    const branch = ['part-pierce-count-2', 'part-split-count-2', 'part-chain-jumps-2']
    for (const id of ['proj-universal', 'proj-arrow', ...branch]) {
      s.upgrades.stock[id] = (s.upgrades.stock[id] ?? 0) + 1
    }
    expect(equipTower(s, t.id, 'sl-proj', 'proj-universal').ok).toBe(true)
    for (const id of branch) expect(equipPart(s, t.id, id).ok, id).toBe(true)
    expect(t.loadout['sl-proj']).toBe('proj-universal')
    for (const id of branch) expect(Object.values(t.loadout)).toContain(id)

    expect(equipTower(s, t.id, 'sl-proj', 'proj-arrow').ok).toBe(true)
    expect(t.loadout['sl-proj']).toBe('proj-arrow')
    // 万能箭开出来的槽不再是"可见槽"，枝上的件跟着键一起清掉
    for (const id of branch) {
      expect(Object.values(t.loadout)).not.toContain(id)
      expect(stockAvailable(s, id), id).toBe(1)
    }
  })

  it('三座塔两件货：第三座装不上，拆一座就能装', () => {
    const s = game()
    expect(placeTower(s, 4, 2)).toBe(true)
    expect(placeTower(s, 10, 2)).toBe(true)
    const [a, b, c] = s.towers
    expect(s.towers).toHaveLength(3)
    expect(craftPart(s, a.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    s.upgrades.stock['proj-heavy'] += 1
    expect(equipTower(s, b.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    expect(stockAvailable(s, 'proj-heavy')).toBe(0)
    const denied = equipTower(s, c.id, 'sl-proj', 'proj-heavy')
    expect(denied.ok).toBe(false)
    expect(denied.reason).toContain('库存没有')
    expect(equipTower(s, b.id, 'sl-proj', null).ok).toBe(true)
    expect(equipTower(s, c.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
  })

  it('造件失败不改状态（钱、库存、装配一个都不动）', () => {
    const s = game()
    const t = tower(s)
    s.energy = 10
    const energy0 = s.energy
    const stock0 = JSON.stringify(s.upgrades.stock)
    const loadout0 = JSON.stringify(t.loadout)
    const r = craftPart(s, t.id, 'sl-proj', 'proj-heavy')
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('序流不足')
    expect(s.energy).toBe(energy0)
    expect(JSON.stringify(s.upgrades.stock)).toBe(stock0)
    expect(JSON.stringify(t.loadout)).toBe(loadout0)
  })

  it('默认件不占库存：三座塔都用默认件也不互相排斥', () => {
    const s = game()
    s.energy = 500
    expect(placeTower(s, 4, 2)).toBe(true)
    expect(placeTower(s, 10, 2)).toBe(true)
    expect(s.energy).toBe(500 - cfg.region.towerCost * 2)
    for (const t of s.towers) expect(t.loadout).toEqual(defaultLoadout(data))
    expect(s.upgrades.stock).toEqual({})
    expect(stockUsed(s)['proj-arrow']).toBe(3)
    const chk = checkPart('proj-arrow', 'sl-proj', {
      data,
      level: 1,
      loadout: defaultLoadout(data),
      stock: {},
      used: stockUsed(s),
    })
    expect(chk.ok).toBe(true)
  })
})

describe('T9.1 库存 · 纯函数口径', () => {
  it('availableCount 不会算成负数，usedParts 也不改输入', () => {
    const a = setSlot(defaultLoadout(data), 'sl-proj', 'proj-heavy', 4, data)
    const b = setSlot(defaultLoadout(data), 'sl-proj', 'proj-heavy', 4, data)
    const used = usedParts([a, b])
    expect(availableCount({ 'proj-heavy': 1 }, used, 'proj-heavy')).toBe(0)
    expect(availableCount({}, used, 'proj-heavy')).toBe(0)
    expect(a['sl-proj']).toBe('proj-heavy')
    expect(Object.isFrozen(used)).toBe(false)
  })

  it('库存是整局共享的：时间和波次不会把它冲掉', () => {
    const s = game()
    const t = tower(s)
    expect(craftPart(s, t.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    for (let i = 0; i < Math.round(6 / TICK); i++) stepGame(s, TICK)
    expect(s.upgrades.stock['proj-heavy']).toBe(1)
    expect(t.loadout['sl-proj']).toBe('proj-heavy')
  })
})

describe('T9.1 旧档迁移进这一局', () => {
  it('新键能装就装；旧 6 槽键丢弃；不退款', () => {
    const s = game()
    const t = tower(s)
    t.level = 4
    const energy0 = s.energy
    const r = adoptLegacyLoadout(s, t.id, {
      'sl-proj': 'proj-heavy',
      'sl-launch': 'launch-twin',
      'sl-base': 'base-stone',
      // 第 2 层配件的键 = 树上的槽实例（父件 id : 槽定义 : 序号）
      'proj-heavy:sl-decay:0': 'part-pierce-count-2',
      projectile: 'proj-splash',
      tip: 'tip-pierce',
    })
    expect(r.ok).toBe(true)
    expect(t.loadout['sl-proj']).toBe('proj-heavy')
    expect(t.loadout['sl-launch']).toBe('launch-twin')
    expect(t.loadout['sl-base']).toBe('base-stone')
    expect(t.loadout['proj-heavy:sl-decay:0']).toBe('part-pierce-count-2')
    expect(t.loadout['pierce-count']).toBeUndefined() // 旧键不认识，丢弃
    expect(r.refund).toBe(0)
    expect(s.energy).toBe(energy0)
    expect(s.upgrades.stock).toEqual({})
    expect(t.mech.pierce?.count).toBe(2)
    expect(s.events.some((e) => e.kind === 'migrate')).toBe(true)
  })

  it('等级不够接不住维度件：迁移只保留够得到的，不硬塞', () => {
    const s = game()
    const t = tower(s)
    t.level = 1
    const r = adoptLegacyLoadout(s, t.id, {
      'sl-proj': 'proj-heavy',
      'proj-heavy:sl-decay:0': 'part-pierce-count-2',
    })
    expect(r.ok).toBe(true)
    expect(t.loadout['sl-proj']).toBe('proj-heavy')
    expect(Object.values(t.loadout)).not.toContain('part-pierce-count-2')
  })

  it('迁移是纯函数：同样的旧档读两次结果一样；未知塔 id 拒绝', () => {
    const old = { 'sl-launch': 'launch-twin', projectile: 'proj-heavy' }
    const a = migrateLoadout(old, data)
    const b = migrateLoadout(old, data)
    expect(a).toEqual(b)
    expect(a.loadout['sl-launch']).toBe('launch-twin')
    const s = game()
    const stock0 = JSON.stringify(s.upgrades.stock)
    const r = adoptLegacyLoadout(s, 99999, old)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('塔不在了')
    expect(r.refund).toBe(0)
    expect(JSON.stringify(s.upgrades.stock)).toBe(stock0)
  })

  it('迁移后三棵树都有默认起点件', () => {
    const r = migrateLoadout({}, data)
    for (const key of ['sl-proj', 'sl-launch', 'sl-base']) {
      const part = data.parts.find((p) => p.id === r.loadout[key])
      expect(part?.isDefault, key).toBe(true)
    }
    expect(r.loadout).toEqual(defaultLoadout(data))
  })
})
