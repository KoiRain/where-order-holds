import { afterEach, describe, expect, it } from 'vitest'
import { ENEMIES, makeConfig, TOWERS } from '../src/data'
import { PARTS6 } from '../src/data/parts6'
import { defaultAssemble } from '../src/core/part6'
import { buildCheck, createGame, placeTower, sellTower, syncAssemble6, refreshTowerStats, stepGame, TICK, spawnEnemiesAt, upgradeTowerLevel, saveTowerTemplate6, applyTowerTemplate6 } from '../src/core/sim'
import { emptyTunables, setPartOverride, setRuntimeTunables, setUpgradeOverride } from '../src/core/tunables'
import { towerStatKey } from '../src/core/parts'
import { towerRange } from '../src/game/placement'
import { cycleSpeed } from '../src/game/loop'

function field() {
  const state = createGame(makeConfig('0-1', 'balanced'))
  state.energy = 1000
  return state
}
function build(state: ReturnType<typeof field>, cost: number) {
  const i = state.tiles.findIndex((_, i) => buildCheck(state, i % state.cols, Math.floor(i / state.cols), cost).ok)
  expect(i).toBeGreaterThanOrEqual(0)
  expect(placeTower(state, i % state.cols, Math.floor(i / state.cols), { ...TOWERS[0], cost })).toBe(true)
  return state.towers.at(-1)!
}
const id = 'test-platform'
const asm = defaultAssemble()
const alternate = { ...asm, roots: { ...asm.roots, platform: id } }
const table = { ...PARTS6, parts: [...PARTS6.parts, { ...PARTS6.parts.find(p => p.id === asm.roots.platform)!, id }] }
const price = { energy: 12, ore: 3, rare: 1 }
function pricing(energy = 12) {
  let data = emptyTunables()
  for (const [k, v] of Object.entries({ ...price, energy })) data = setPartOverride(data, id, `price.${k}`, v)
  setRuntimeTunables(data)
}
afterEach(() => setRuntimeTunables(emptyTunables()))

describe('T11.0.1', () => {
  it('资源不够不扣费、不拆旧件；卖塔归库，重装优先用库存，连件按实付退款', () => {
    pricing()
    const st = field()
    const t = build(st, 43)
    const before = st.energy
    expect(syncAssemble6(st, t, alternate, table)).toMatchObject({ ok: false, reason: expect.stringContaining('高阶矿产') })
    expect(t.assemble).toEqual(asm)
    expect(st.energy).toBe(before)
    expect(Object.keys(st.upgrades.stock6)).toEqual([])
    st.stock = { ore: 4, rare: 2 }
    expect(syncAssemble6(st, t, alternate, table).ok).toBe(true)
    expect(st.energy).toBe(before - 12)
    expect(st.stock).toEqual({ ore: 1, rare: 1 })
    expect(sellTower(st, t.id, false).refund).toBe(21.5)
    expect(st.towers).not.toContain(t)
    expect(st.fallenTowers).not.toContain(t)
    expect(st.upgrades.stock6[id]).toEqual([price])
    expect(sellTower(st, t.id, true).ok).toBe(false)
    expect(st.fx.at(-1)).toMatchObject({ kind: 'sell', value: 43 })
    const other = build(st, 80)
    pricing(999)
    const balance = st.energy
    expect(syncAssemble6(st, other, alternate, table).ok).toBe(true)
    expect(st.energy).toBe(balance)
    expect(sellTower(st, other.id, true).resources).toEqual({ energy: 46, ore: 1.5, rare: 0.5 })
    expect(st.stock).toEqual({ ore: 2.5, rare: 1.5 })
    expect(st.upgrades.stock6[id]).toBeUndefined()
    expect(st.fx.at(-1)).toMatchObject({ kind: 'sellAll', value: 80 })
  })

  it('赠塔不退款，塔升级费按原实付折半，终局不能售塔', () => {
    const st = field()
    expect(st.towers.length).toBeGreaterThan(0)
    expect(sellTower(st, st.towers[0].id, true).refund).toBe(0)
    const tower = build(st, 40)
    st.anchorLevel = 2
    const before = st.energy
    expect(upgradeTowerLevel(st, tower.id).ok).toBe(true)
    const paid = before - st.energy
    expect(sellTower(st, tower.id, true).refund).toBe(20 + paid / 2)
    const next = build(st, 40)
    st.phase = 'lost'
    expect(sellTower(st, next.id, false).ok).toBe(false)
    expect(st.towers).toContain(next)
  })

  it('批量套装只有一件库存时不重复抵扣；不够则整批不装', () => {
    pricing()
    const st = field()
    st.towers = []
    const t1 = build(st, 40)
    const t2 = build(st, 40)
    const t3 = build(st, 40)
    t1.assemble = alternate
    const tpl = saveTowerTemplate6(st, t1.id, '价格测试')
    st.upgrades.stock6[id] = [price]
    expect(applyTowerTemplate6(st, tpl.templateId!, t1.id, table).ok).toBe(false)
    expect(t2.assemble).toEqual(asm)
    expect(t3.assemble).toEqual(asm)
    expect(st.upgrades.stock6[id]).toEqual([price])
    st.stock = { ore: 3, rare: 1 }
    const before = st.energy
    expect(applyTowerTemplate6(st, tpl.templateId!, t1.id, table).applied).toBe(3)
    expect(st.energy).toBe(before - 12)
    expect(st.stock).toEqual({ ore: 0, rare: 0 })
    expect(t3.assemble).toMatchObject(alternate)
  })

  it('控制器覆盖新建塔、已建塔和射程预览；模拟验证实际破甲、射速和射程', () => {
    const st = field()
    for (const t of [...st.towers]) sellTower(st, t.id, false)
    const t = build(st, 40)
    t.structure = t.maxStructure * 0.5
    let data = emptyTunables()
    for (const [key, value] of [['damage', 30], ['armorPen', 9], ['interval', 0.2], ['range', 8], ['structure', 180]] as const) {
      data = setUpgradeOverride(data, towerStatKey('bolt', key), value)
    }
    setRuntimeTunables(data)
    refreshTowerStats(st)
    expect(t.stats.armorPen).toBe(9)
    expect(t.structure / t.maxStructure).toBeCloseTo(0.5)
    const next = build(st, 40)
    expect(next.stats).toEqual(t.stats)
    expect(towerRange(st, TOWERS[0])).toBe(t.stats.range)
    sellTower(st, next.id, false)
    const hpLost = (pen: number, range: number) => {
      setRuntimeTunables(setUpgradeOverride(setUpgradeOverride(data, towerStatKey('bolt', 'armorPen'), pen), towerStatKey('bolt', 'range'), range))
      refreshTowerStats(st)
      st.enemies = []
      st.projectiles = []
      expect(spawnEnemiesAt(st, ENEMIES[0].id, 1, st.spawns[0])).toBe(1)
      const enemy = st.enemies[0]
      enemy.x = (t.cx + 2) * st.cell
      enemy.y = (t.cy + 0.5) * st.cell
      enemy.speed = 0
      enemy.defense = 12
      enemy.hp = 200
      t.cooldown = 0
      t.aim = 0
      stepGame(st, TICK)
      if (range > 0) expect(t.cooldown).toBeCloseTo(t.stats.interval)
      for (let i = 0; i < 10; i++) stepGame(st, TICK)
      return 200 - enemy.hp
    }
    expect(hpLost(9, 0)).toBe(0)
    const without = hpLost(0, 8)
    expect(without).toBeGreaterThan(0)
    expect(hpLost(9, 8) - without).toBeCloseTo(9)
  })

  it('空格使用循环档位', () => {
    expect([1, 2, 3, 0.5].map(v => cycleSpeed(v))).toEqual([2, 3, 1, 1])
    expect(cycleSpeed(9, true)).toBe(10)
    expect(cycleSpeed(10, true)).toBe(1)
  })
})
