import { describe, expect, it } from 'vitest'
import { cellCenterOf } from '../src/core/map'
import { ENEMIES, makeConfig } from '../src/data'
import {
  applyEnemyBalance,
  balanceHasOverrides,
  defenseDamage,
  normalizeBalance,
  patchEnemyBalance,
  patchBalanceGlobals,
} from '../src/core/balance'
import { createGame, placeTower, setBalance, spawnEnemiesAt, stepGame, TICK } from '../src/core/sim'
import type { BalanceConfig, GameState } from '../src/core/types'

const emptyGame = (cfg?: BalanceConfig): GameState => {
  const s = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, cfg)
  s.waves = []
  s.spawnQueue = []
  s.enemies = []
  s.towers.length = 0
  return s
}

describe('T5 G：cunxu.balance.v1 覆盖层', () => {
  it('覆盖后，新生成的熵体 hp / speed / attackInterval / defense 等于配置值', () => {
    const cfg: BalanceConfig = {
      enemies: [{ id: 'mote', hp: 999, speed: 3.5, attackInterval: 0.5, defense: 7, entropy: 9 }],
    }
    const s = emptyGame(cfg)
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[0]
    expect(e.maxHp).toBe(999)
    expect(e.hp).toBe(999)
    expect(e.speed).toBeCloseTo(3.5, 6)
    expect(e.attackInterval).toBe(0.5)
    expect(e.defense).toBe(7)
    expect(e.entropy).toBe(9)
  })

  it('只对之后出生的生效：场上已有的不变', () => {
    const s = emptyGame()
    spawnEnemiesAt(s, 'mote', 2, s.spawns[0])
    const before = s.enemies.map((e) => e.maxHp)
    expect(before[0]).toBe(64)

    setBalance(s, { enemies: [{ id: 'mote', hp: 500 }] })
    // 已有的还是旧的
    expect(s.enemies.map((e) => e.maxHp)).toEqual(before)

    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    expect(s.enemies[s.enemies.length - 1].maxHp).toBe(500)
  })

  it('防御公式写死：max(1, 塔单次伤害 - 防御)', () => {
    expect(defenseDamage(18, 0)).toBe(18)
    expect(defenseDamage(18, 7)).toBe(11)
    expect(defenseDamage(18, 18)).toBe(1)
    expect(defenseDamage(3, 999)).toBe(1)
  })

  it('清空覆盖后回到 enemies.json 原值', () => {
    const s = emptyGame({ enemies: [] })
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[0]
    const def = ENEMIES.find((x) => x.id === 'mote')!
    expect(e.maxHp).toBe(def.hp)
    expect(e.speed).toBe(def.speed)
    expect(e.attackInterval).toBe(def.attackInterval)
    expect(e.defense).toBe(def.defense)
  })

  it('加载顺序：enemies.json → 覆盖层（关卡难度倍率仍在最外层）', () => {
    const cfg: BalanceConfig = { enemies: [{ id: 'mote', hp: 100 }] }
    const balanced = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, cfg)
    const collapsing = createGame(makeConfig('0-1', 'collapsing'), undefined, undefined, cfg)
    balanced.waves = []
    collapsing.waves = []
    balanced.spawnQueue = []
    collapsing.spawnQueue = []
    spawnEnemiesAt(balanced, 'mote', 1, balanced.spawns[0])
    spawnEnemiesAt(collapsing, 'mote', 1, collapsing.spawns[0])
    // 覆盖值 100，再乘难度的敌血倍率（1.45）
    expect(balanced.enemies[0].maxHp).toBe(100)
    expect(collapsing.enemies[0].maxHp).toBe(Math.round(100 * 1.45))
  })

  it('容错：坏数据 / 越界值退回安全范围，不抛错', () => {
    expect(normalizeBalance(null).enemies).toEqual([])
    expect(normalizeBalance('nope').enemies).toEqual([])
    const n = normalizeBalance({
      enemies: [
        { id: 'mote', hp: 1e9, speed: -5, defense: 'x', entropy: 999 },
        { nope: true },
      ],
    })
    expect(n.enemies).toHaveLength(1)
    expect(n.enemies[0].hp).toBe(1e9)
    expect(n.enemies[0].speed).toBe(0)
    expect(n.enemies[0].defense).toBeUndefined()
    expect(n.enemies[0].entropy).toBe(999)
  })

  it('防御真的进结算：999 防御时一箭只掉 1 点', () => {
    const hitWith = (defense: number): number => {
      const s = emptyGame({ enemies: [{ id: 'mote', hp: 100000, defense }] })
      s.energy = 9999
      expect(placeTower(s, 4, 2)).toBe(true)
      const tower = s.towers[0]
      const center = cellCenterOf(tower.cy * s.cols + tower.cx, s.cols, s.cell)
      tower.aim = 0
      s.freezeT = 10
      spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
      const e = s.enemies[0]
      e.x = center.x + 30
      e.y = center.y
      const before = e.hp
      for (let i = 0; i < 400 && e.hp === before; i++) stepGame(s, TICK)
      return before - e.hp
    }
    // 锁定实弹第一发的伤害，排除走位及在射程中停留的时间。
    expect(hitWith(0)).toBeGreaterThan(1)
    expect(hitWith(999)).toBe(1)
  })

  it('改回默认值时不留覆盖（「已改」标记不骗人）', () => {
    const def = ENEMIES[0]
    let cfg: BalanceConfig = { enemies: [] }
    cfg = patchEnemyBalance(cfg, def, { hp: def.hp })
    expect(cfg.enemies).toHaveLength(0)

    cfg = patchEnemyBalance(cfg, def, { hp: def.hp + 1 })
    expect(balanceHasOverrides(cfg)).toBe(true)
    expect(applyEnemyBalance(def, cfg).hp).toBe(def.hp + 1)

    cfg = patchEnemyBalance(cfg, def, { hp: def.hp })
    expect(cfg.enemies).toHaveLength(0)
    expect(balanceHasOverrides(cfg)).toBe(false)
  })

  it('全局页：序锚上限 -1（无限）、起始序流、敌血倍率', () => {
    const cfg: BalanceConfig = {
      enemies: [],
      globals: { anchorMax: -1, startEnergy: 500, enemyHpMul: 2 },
    }
    const s = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, cfg)
    expect(s.maxIntegrity).toBe(-1)
    expect(s.energy).toBe(500)
    s.waves = []
    s.spawnQueue = []
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    expect(s.enemies[0].maxHp).toBe(128) // 64 × 2
  })

  it('全局项等于默认值也不记覆盖', () => {
    const defs = { anchorMax: 3000, startEnergy: 170, enemyHpMul: 1 }
    let cfg: BalanceConfig = { enemies: [] }
    cfg = patchBalanceGlobals(cfg, { anchorMax: 3000 }, defs)
    expect(cfg.globals).toBeUndefined()
    cfg = patchBalanceGlobals(cfg, { anchorMax: 60 }, defs)
    expect(cfg.globals?.anchorMax).toBe(60)
    expect(balanceHasOverrides(cfg)).toBe(true)
    cfg = patchBalanceGlobals(cfg, { anchorMax: 3000 }, defs)
    expect(cfg.globals).toBeUndefined()
  })
})
