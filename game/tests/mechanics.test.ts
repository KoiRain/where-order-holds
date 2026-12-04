import { describe, expect, it } from 'vitest'
import { dryMap } from './nav-fixtures'
import { equipPart } from './t94-helpers'
import { makeConfig } from '../src/data'
import {
  MECHANIC_IMPL,
  TICK,
  createGame,
  mechanicImplemented,
  placeTower,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import { composeTower } from '../src/core/parts'
import { MECHANIC_KEYS, MECHANIC_PENDING, applyParts, defaultLoadout } from '../src/core/upgrades'
import { cellCenterOf } from '../src/core/map'
import type { Enemy, GameState, Tower } from '../src/core/types'

// T9.1：十个机制键逐个在 sim 里有实现，且测得出来。
const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades
const base = composeTower(cfg.parts).stats

function newGame(): GameState {
  const s = createGame(cfg)
  s.towers.length = 0
  s.energy = 100000
  return s
}

/** 摆一座塔并装上件（默认 Lv4，维度件才装得上） */
function armTower(s: GameState, parts: [string, string][], level = 4): Tower {
  expect(placeTower(s, 5, 2)).toBe(true)
  const t = s.towers[s.towers.length - 1]
  t.level = level
  // T9.4 树是逐层长的：装一件深件要先装上它上面那节，所以整棵树都得有货。
  // 这组测的是机制本身，不是库存账（库存账在 inventory.test.ts）。
  for (const p of data.parts) {
    if (!p.isDefault) s.upgrades.stock[p.id] = Math.max(s.upgrades.stock[p.id] ?? 0, 1)
  }
  for (const [, id] of parts) {
    const r = equipPart(s, t.id, id)
    expect(r.ok, `${id}: ${r.reason}`).toBe(true)
  }
  return t
}

function towerPos(s: GameState, t: Tower): { x: number; y: number } {
  return cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
}

function put(s: GameState, x: number, y: number, type = 'mote', hp = 4000): Enemy {
  spawnEnemiesAt(s, type, 1, s.spawns[0])
  const e = s.enemies[s.enemies.length - 1]
  e.x = x
  e.y = y
  e.hp = hp
  e.maxHp = hp
  return e
}

const ticks = (s: GameState, n: number): void => {
  for (let i = 0; i < n; i++) stepGame(s, TICK)
}
const singleShot = (t: Tower): Tower => {
  t.stats.interval = 999
  return t
}

describe('T9.1 mechanics · 清单与编译期兜底', () => {
  it('每个机制键都在 sim 的清单里（加键不登记 = 编译不过）', () => {
    expect(Object.keys(MECHANIC_IMPL).sort()).toEqual([...MECHANIC_KEYS].sort())
    for (const key of MECHANIC_KEYS) {
      expect(mechanicImplemented(key)).toBe(true)
      expect(MECHANIC_IMPL[key].length).toBeGreaterThan(0)
    }
    expect(mechanicImplemented('purify')).toBe(false)
    expect([...MECHANIC_PENDING]).toEqual([])
    expect(MECHANIC_IMPL.mark).toContain('applyMark')
    expect(MECHANIC_IMPL.knock).toContain('applyKnock')
  })
})

describe('T9.1 mechanics · pierce 穿透', () => {
  it('重箭打穿两个人，第二个人只吃 75%', () => {
    const s = newGame()
    const t = singleShot(armTower(s, [['sl-proj', 'proj-heavy']]))
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const a = put(s, c.x + 70, c.y)
    const b = put(s, c.x + 116, c.y)
    ticks(s, 60)
    const dmg = t.stats.damage
    expect(a.hp).toBeCloseTo(4000 - dmg, 4)
    expect(b.hp).toBeCloseTo(4000 - dmg * 0.75, 4)
  })

  it('双穿把穿透次数抬到 3：三个人排队都掉血', () => {
    const s = newGame()
    const t = singleShot(
      armTower(s, [
        ['sl-proj', 'proj-heavy'],
        ['pierce-count', 'part-pierce-count-3'],
      ]),
    )
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const a = put(s, c.x + 66, c.y)
    const b = put(s, c.x + 104, c.y)
    const d = put(s, c.x + 142, c.y)
    ticks(s, 60)
    expect(a.hp).toBeLessThan(4000)
    expect(b.hp).toBeLessThan(4000)
    expect(d.hp).toBeLessThan(4000)
  })
})

describe('T9.1 mechanics · splash 溅射 / 分裂', () => {
  it('裂箭命中点半径内的都掉血，圈外没事，并留下分叉短线（V8）', () => {
    const s = newGame()
    const t = singleShot(armTower(s, [['sl-proj', 'proj-crack']]))
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const main = put(s, c.x + 70, c.y)
    const near = put(s, c.x + 78, c.y + 10)
    const far = put(s, c.x + 70, c.y + 90)
    ticks(s, 60)
    expect(main.hp).toBeLessThan(4000)
    expect(near.hp).toBeLessThan(4000)
    expect(far.hp).toBe(4000)
    expect(s.fx.some((fx) => fx.kind === 'splitLine')).toBe(true)
  })

  it('分裂·数量限制最多再打几个：2 片只挑最近的', () => {
    const s = newGame()
    singleShot(
      armTower(s, [
        ['sl-proj', 'proj-crack'],
        ['split-count', 'part-split-count-2'],
      ]),
    )
    s.freezeT = 1e9
    const t = s.towers[0]
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y) // 主目标
    const n1 = put(s, c.x + 74, c.y + 8)
    const n2 = put(s, c.x + 74, c.y - 8)
    const n3 = put(s, c.x + 80, c.y + 14)
    ticks(s, 60)
    const hurt = [n1, n2, n3].filter((e) => e.hp < 4000).length
    expect(hurt).toBeGreaterThanOrEqual(1)
    expect(hurt).toBeLessThanOrEqual(2)
  })

  it('分裂·性能提高比例，边缘不再二次衰减', () => {
    const s = newGame()
    const t = singleShot(
      armTower(s, [
        ['sl-proj', 'proj-crack'],
        ['split-power', 'part-split-power-3'],
      ]),
    )
    expect(t.mech.splash?.ratio).toBeCloseTo(0.62, 6)
    expect(t.mech.splash?.edgeFalloff).toBe(0)
    const lo = {
      ...defaultLoadout(data),
      'sl-proj': 'proj-crack',
      'split-power': 'part-split-power-3',
    }
    expect(applyParts(base, 4, lo, data).damage).toBeLessThan(base.damage * 1.2)
  })
})

describe('T9.1 mechanics · chain 连锁', () => {
  it('命中后跳到最近的一个；三跳让第三只也挨', () => {
    const s = newGame()
    singleShot(
      armTower(s, [
        ['sl-proj', 'proj-universal'],
        ['chain-jumps', 'part-chain-jumps-3'],
      ]),
    )
    s.freezeT = 1e9
    const c = towerPos(s, s.towers[0])
    const main = put(s, c.x + 70, c.y)
    const second = put(s, c.x + 70, c.y + 30)
    const third = put(s, c.x + 70, c.y + 58)
    ticks(s, 70)
    expect(main.hp).toBeLessThan(4000)
    expect(second.hp).toBeLessThan(4000)
    expect(third.hp).toBeLessThan(4000)
    const arcs = s.fx.filter((fx) => fx.kind === 'chain')
    expect(arcs.length).toBeGreaterThan(0)
  })
})

describe('T9.1 mechanics · slow 减速', () => {
  it('减速强度与时长都由维度件给：深滞 40%', () => {
    const s = newGame()
    singleShot(
      armTower(s, [
        ['sl-base', 'base-heavy'],
        ['slow-strength', 'part-slow-strength-3'],
      ]),
    )
    s.freezeT = 1e9
    const c = towerPos(s, s.towers[0])
    const e = put(s, c.x + 70, c.y)
    ticks(s, 30)
    expect(e.slowPct).toBeCloseTo(0.4, 6)
    expect(e.slowT).toBeGreaterThan(0)
    expect(s.fx.some((fx) => fx.kind === 'slow')).toBe(true)
  })

  it('域滞有半径：命中点周围一起慢', () => {
    const s = newGame()
    singleShot(
      armTower(s, [
        ['sl-base', 'base-heavy'],
        ['slow-range', 'part-slow-range-3'],
      ]),
    )
    s.freezeT = 1e9
    const c = towerPos(s, s.towers[0])
    const main = put(s, c.x + 70, c.y)
    const near = put(s, c.x + 76, c.y + 10)
    ticks(s, 30)
    expect(main.slowPct).toBeGreaterThan(0)
    expect(near.slowPct).toBeGreaterThan(0)
  })
})

describe('T9.1 mechanics · multishot / burst', () => {
  it('双弦一次齐射两枚，每枚 60% 伤害', () => {
    const s = newGame()
    const t = singleShot(armTower(s, [['sl-launch', 'launch-twin']], 1))
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x, c.y - 80, 'mote', 9000)
    stepGame(s, TICK)
    const volley = s.projectiles.filter((p) => !p.trial)
    expect(volley.length).toBe(2)
    for (const p of volley) expect(p.damage).toBeCloseTo(t.stats.damage * 0.6, 6)
  })

  it('二连一次扣扳机两发，先出一发、第二发按 spacing 出去', () => {
    const s = newGame()
    singleShot(armTower(s, [['burst-count', 'part-burst-count-2']]))
    const t = s.towers[0]
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x, c.y - 80, 'mote', 90000)
    stepGame(s, TICK)
    expect(s.stats.fired).toBe(1)
    expect(t.burstLeft).toBe(1)
    ticks(s, 10)
    expect(s.stats.fired).toBe(2)
  })
})

describe('T9.1 mechanics · reflect 反噬', () => {
  it('石座被咬时把 15% 还回去', () => {
    const run = (stone: boolean): { hp: number; marks: number } => {
      const s = createGame(cfg, dryMap(cfg.region))
      s.energy = 100000
      s.upgrades.stock['base-stone'] = 1
      expect(placeTower(s, 4, 2)).toBe(true)
      const t = s.towers[s.towers.length - 1]
      expect(equipPart(s, t.id, stone ? 'base-stone' : 'base-wood').ok).toBe(true)
      spawnEnemiesAt(s, 'clot', 1, 2 * s.cols + 3)
      const e = s.enemies[s.enemies.length - 1]
      e.hp = 5000
      e.maxHp = 5000
      let marks = 0
      for (let i = 0; i < 180; i++) {
        stepGame(s, TICK)
        marks = Math.max(marks, s.fx.filter((fx) => fx.kind === 'reflect').length)
      }
      return { hp: e.hp, marks }
    }
    const plain = run(false)
    const stone = run(true)
    expect(stone.hp).toBeLessThan(plain.hp)
    expect(plain.hp - stone.hp).toBeGreaterThan(5)
    expect(stone.marks).toBeGreaterThan(0)
    expect(plain.marks).toBe(0)
  })
})

describe('T9.1 mechanics · charge 蓄力', () => {
  it('晶座射程 +0.6 格，第一发晚 0.12 秒', () => {
    const s = newGame()
    const t = armTower(s, [['sl-base', 'base-crystal']], 1)
    expect(t.stats.range).toBeCloseTo(base.range * 0.72 + 0.6, 6)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x, c.y - 80, 'mote', 9000)
    ticks(s, 6)
    expect(s.stats.fired).toBe(0)
    ticks(s, 4)
    expect(s.stats.fired).toBeGreaterThan(0)
  })

  it('没有蓄能件时第一帧就打出去', () => {
    const s = newGame()
    const t = armTower(s, [], 1)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x, c.y - 80, 'mote', 9000)
    stepGame(s, TICK)
    expect(s.stats.fired).toBe(1)
  })
})

describe('T9.1 mechanics · mark 标记', () => {
  it('命中挂标记，第二发按加成结算', () => {
    const s = newGame()
    const t = singleShot(
      armTower(s, [
        ['sl-base', 'base-heavy'],
        ['mark-bonus', 'part-mark-bonus-3'],
      ]),
    )
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const e = put(s, c.x, c.y - 80, 'mote', 9000)
    ticks(s, 30)
    expect(e.markT).toBeGreaterThan(0)
    expect(e.markBonus).toBeCloseTo(0.3, 6)
    const hp0 = e.hp
    t.stats.interval = 1.2
    t.cooldown = 0
    ticks(s, 40)
    const dealt = hp0 - e.hp
    expect(dealt).toBeGreaterThan(t.stats.damage * 1.15)
    expect(dealt).toBeLessThan(t.stats.damage * 1.45)
  })
})
