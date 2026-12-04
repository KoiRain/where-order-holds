// T10.6 · 三种新敌种：结壳残块（装甲）/ 噬塔游絮（嗜血）/ 疾行细流（疾行）
//
// 只锁「能认出来、机制真的跑起来」这几条，具体数值全部是暂定值，
// 调平那轮可以改数据，不该逼着改测试（AGENTS.md 铁律 13）。
import { describe, expect, it } from 'vitest'
import { navFixture } from './nav-fixtures'
import { openTerrain } from '../src/core/navigation'
import { makeConfig } from '../src/data'
import {
  TICK,
  cellAtPos,
  createGame,
  placeTower,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import { cellCenterOf } from '../src/core/map'
import type { Enemy, GameState } from '../src/core/types'

function boot(): GameState {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.waves = []
  s.spawnQueue = []
  s.towers.length = 0
  s.enemies = []
  // 测试不跑潮汐：避免 20 秒后进入退潮，把还没走到锚的怪掉头带走
  s.tide = null
  s.energy = 100000
  return s
}

function run(s: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

const def = (id: string) => makeConfig('0-1', 'balanced').enemies.find((e) => e.id === id)!

/** 一次单发实弹命中造成的掉血（塔的数值相同，只有敌种不同） */
function oneHitDamage(typeId: string): number {
  const s = boot()
  expect(placeTower(s, 5, 2)).toBe(true)
  const t = s.towers[s.towers.length - 1]
  t.aim = 0
  t.cooldown = 0
  s.freezeT = 1e9 // 靶子别动，保证两边的"同一击"真的相同
  const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
  expect(spawnEnemiesAt(s, typeId, 1, s.spawns[0])).toBe(1)
  const e = s.enemies[0]
  e.x = c.x + 30
  e.y = c.y
  e.hp = 100000
  e.maxHp = 100000
  const before = e.hp
  for (let i = 0; i < 400 && e.hp >= before; i++) stepGame(s, TICK)
  return before - e.hp
}

/** 不拦它，第一次啃到序锚用了多少秒 */
function firstAnchorHitTime(typeId: string): number {
  const s = boot()
  expect(spawnEnemiesAt(s, typeId, 1, s.spawns[0])).toBe(1)
  for (let i = 0; i < Math.round(60 / TICK); i++) {
    stepGame(s, TICK)
    if (s.stats.anchorHits > 0) return s.time
  }
  return Infinity
}

describe('T10.6 三种新敌种', () => {
  it('三种怪都能刷出来，hp / speed / defense 与 data 一致', () => {
    const s = boot()
    for (const id of ['crust', 'raider', 'darter']) {
      const d = def(id)
      expect(d, id).toBeTruthy()
      s.enemies = []
      expect(spawnEnemiesAt(s, id, 1, s.spawns[0])).toBe(1)
      const e = s.enemies[0]
      expect(e.typeId).toBe(id)
      expect(e.maxHp).toBe(Math.round(d.hp))
      expect(e.hp).toBe(Math.round(d.hp))
      expect(e.speed).toBeCloseTo(d.speed, 6)
      expect(e.defense).toBe(d.defense)
      expect(e.radius).toBe(d.radius)
    }
    // 行为分支只挂在新怪身上
    expect(def('crust').behavior ?? 'normal').toBe('normal')
    expect(def('raider').behavior).toBe('bloodthirsty')
    expect(def('darter').behavior).toBe('runner')
  })

  it('装甲：同样一击，结壳残块掉血明显少于絮状杂兵', () => {
    const armor = oneHitDamage('crust')
    const mote = oneHitDamage('mote')
    expect(armor).toBeGreaterThan(0)
    expect(mote).toBeGreaterThan(0)
    // 固定减伤 8：1 级塔 18 伤害 → 装甲只吃 10，杂兵吃满 18
    expect(armor).toBeLessThan(mote * 0.7)
  })

  it('嗜血主动拆邻接可达的路旁塔，全程留在路面，塔拆后接回原路线', () => {
    const s = createGame(makeConfig('0-1', 'balanced'), navFixture(['##_##', '#S..A', '#####']))
    expect(placeTower(s, 2, 0)).toBe(true)
    const t = s.towers[0]
    t.structure = t.maxStructure = 100000
    t.cooldown = 1e9
    expect(spawnEnemiesAt(s, 'raider', 1, s.spawns[0])).toBe(1)
    const e = s.enemies[0]
    const path = e.path
    for (let i = 0; i < Math.round(4 / TICK); i++) {
      stepGame(s, TICK)
      const cell = cellAtPos(s, e.x, e.y)
      expect(openTerrain(s.tiles[cell], s.dirt[cell])).toBe(true)
    }
    expect(t.structure).toBeLessThan(100000)
    expect(e.attacking).toBe(t.id)
    expect(e.path).toBe(path)
    t.structure = 0.01
    run(s, 4)
    expect(s.towers).not.toContain(t)
    expect(e.path).toBe(path)
    expect(s.stats.anchorHits).toBeGreaterThan(0)
  })

  it('疾行：不拦它，它会先到序锚并造成序锚受击', () => {
    const fast = firstAnchorHitTime('darter')
    const slow = firstAnchorHitTime('mote')
    expect(fast).toBeLessThan(Infinity)
    expect(slow).toBeLessThan(Infinity)
    // 速度 3.0 vs 1.55：同一张图、同一条路，疾行体应明显先到
    expect(fast).toBeLessThan(slow * 0.75)
  })

  it('原有两种怪的数值与行为不变', () => {
    const mote = def('mote')
    const clot = def('clot')
    expect([mote.hp, mote.speed, mote.defense]).toEqual([64, 1.55, 0])
    expect([clot.hp, clot.speed, clot.defense]).toEqual([300, 1.1, 0])
    expect(mote.behavior ?? 'normal').toBe('normal')
    expect(clot.behavior ?? 'normal').toBe('normal')

    // 跑两步：老怪仍然只沿路走，不会主动离路去猎塔
    const s = boot()
    expect(spawnEnemiesAt(s, 'mote', 1, s.spawns[0])).toBe(1)
    const e: Enemy = s.enemies[0]
    let leftRoad = false
    for (let i = 0; i < Math.round(6 / TICK); i++) {
      stepGame(s, TICK)
      const cell = cellAtPos(s, e.x, e.y)
      if (cell >= 0 && !openTerrain(s.tiles[cell], s.dirt[cell])) leftRoad = true
    }
    expect(leftRoad).toBe(false)
    expect((e.huntTower ?? -1)).toBe(-1)
  })
})
