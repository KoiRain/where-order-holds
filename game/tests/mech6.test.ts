import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  MECH6_BY_NAME,
  TICK,
  assembleMech,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
  syncAssemble6,
} from '../src/core/sim'
import { buildView } from '../src/core/assemble6'
import { defaultAssemble, type Assemble, type PartTable } from '../src/core/part6'
import { cellCenterOf } from '../src/core/map'
import { LEVEL_STEPS } from '../src/core/upgrades'
import { composeTower } from '../src/core/parts'
import parts6 from '../src/data/parts6.json'
import { installLoadout, loadout } from './parts6-rig'
import type { Enemy, GameState, Tower } from '../src/core/types'

// T9.6.2：A25/A26 默认训练三件 → A27–A29 默认塔真的能打 → A30 缺主干停火
// → A31 换件肉眼可分（穿透 / 连发 / 分裂 / 减速四族）。
const table = parts6 as unknown as PartTable
const cfg = makeConfig('0-1', 'balanced')
const MAX = 4000

function boot(): GameState {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 100000
  return s
}

/** 新开一局自带的塔 = 默认训练塔（放下的第一座塔就是这个） */
function defaultTower(): { s: GameState; t: Tower } {
  const s = boot()
  expect(s.towers).toHaveLength(1)
  return { s, t: s.towers[0] }
}

/** 清场后单独放一座默认塔：换件对照实验里只能有这一门塔在开火 */
function spawnTower(s: GameState): Tower {
  s.towers.length = 0
  s.energy = 100000
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  return s.towers[s.towers.length - 1]
}

function towerPos(s: GameState, t: Tower): { x: number; y: number } {
  return cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
}

function put(s: GameState, x: number, y: number, hp = MAX): Enemy {
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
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

/** 只打一枪：把装填拉到 999，看清这一次出手的去向 */
const singleShot = (t: Tower): Tower => {
  t.stats.interval = 999
  return t
}

/** 一棵「制式箭矢 + c/0 装一件」的装配：口是这么用的（载体之后才长口） */
function carrierWith(partName: string | null): Assemble {
  return loadout('训练皮筋', '制式箭矢', partName ? [['c/0', partName]] : [], table)
}

interface Fight {
  hpA: number
  hpB: number
  hpC: number
  tower: Tower
  a: Enemy
  b: Enemy
  c: Enemy | null
  state: GameState
}

/** 同一波怪、同一塔等级下，换件前后的战果 */
function fight(
  asm: Assemble,
  layout: { a: [number, number]; b: [number, number]; c?: [number, number] },
  enemyHp = MAX,
): Fight {
  const s = boot()
  const t = spawnTower(s)
  t.level = 4
  installLoadout(s, t, asm, table)
  singleShot(t)
  s.freezeT = 1e9
  const origin = towerPos(s, t)
  const a = put(s, origin.x + layout.a[0], origin.y + layout.a[1], enemyHp)
  const b = put(s, origin.x + layout.b[0], origin.y + layout.b[1], enemyHp)
  const c = layout.c ? put(s, origin.x + layout.c[0], origin.y + layout.c[1], enemyHp) : null
  ticks(s, 70)
  return { hpA: a.hp, hpB: b.hp, hpC: c ? c.hp : 0, tower: t, a, b, c, state: s }
}

describe('T9.6.2 A25/A26 默认 = 训练三件', () => {
  it('新塔的装配就是训练基座/皮筋/箭矢，主干完整', () => {
    const { t } = defaultTower()
    expect(t.assemble).toEqual(defaultAssemble())
    const view = buildView(t.assemble!, table)
    expect(view.ok).toBe(true)
    expect(view.nodes.map((n) => n.part.name).sort()).toEqual(['训练基座', '训练皮筋', '训练箭矢'].sort())
    // A26：三件 id 不变、note='默认'
    for (const p of view.nodes) {
      expect(['pmw7iglaf0iv', 'pmw7ifa76li8', 'pmw7iduhgj9q']).toContain(p.part.id)
      expect(p.part.note).toBe('默认')
    }
  })
})

describe('T9.6.2 A27–A29 默认训练塔真的能打', () => {
  it('A27 自动索敌 + 自动发射：弹射物看得见', () => {
    const s = boot()
    const t = spawnTower(s)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y)
    let sawProjectile = false
    for (let i = 0; i < 90; i++) {
      stepGame(s, TICK)
      if (s.projectiles.some((p) => !p.trial)) sawProjectile = true
    }
    expect(s.stats.fired).toBeGreaterThan(0)
    expect(sawProjectile).toBe(true)
    expect(t.aim).not.toBe(-Math.PI / 2) // 真的转向目标了
  })

  it('A28 命中掉血，且命中那一帧有反馈（hitFlash）', () => {
    const s = boot()
    const t = spawnTower(s)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const e = put(s, c.x + 70, c.y)
    let maxFlash = 0
    for (let i = 0; i < 70; i++) {
      stepGame(s, TICK)
      maxFlash = Math.max(maxFlash, e.hitFlash)
    }
    expect(e.hp).toBeLessThan(MAX)
    expect(maxFlash).toBeGreaterThan(0)
  })

  it('A29 血量归零的敌人真的消失（不是卡在原地）', () => {
    const s = boot()
    const t = spawnTower(s)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const e = put(s, c.x + 70, c.y, 8)
    // 冻结时熵体模块不跑（击杀清场也在那一块），所以先打死，再放行让它被清掉
    for (let i = 0; i < 600 && e.hp > 0; i++) stepGame(s, TICK)
    expect(e.hp).toBeLessThanOrEqual(0)
    s.freezeT = 0
    let sawKillFx = false
    for (let i = 0; i < 3; i++) {
      stepGame(s, TICK)
      if (s.fx.some((fx) => fx.kind === 'kill')) sawKillFx = true
    }
    expect(s.enemies.includes(e)).toBe(false)
    expect(sawKillFx).toBe(true)
    expect(t.kills).toBeGreaterThan(0)
    expect(s.stats.kills).toBeGreaterThan(0)
  })

  it('默认塔打出来的数字 = 塔等级表的 Lv1（不是零伤害）', () => {
    const s = boot()
    const t = spawnTower(s)
    const base = composeTower(cfg.parts).stats
    expect(t.stats.damage).toBeCloseTo(base.damage * LEVEL_STEPS[0].damage, 6)
    expect(t.stats.damage).toBeGreaterThan(0)
    expect(t.stats.interval).toBeGreaterThan(0)
  })
})

describe('T9.6.2 A30 缺主干 = 塔不成立', () => {
  it('拆掉动力：面板明写「缺动力」，塔一枪不发', () => {
    const s = boot()
    const t = spawnTower(s)
    const asm = defaultAssemble()
    syncAssemble6(s, t, { ...asm, roots: { ...asm.roots, power: null } }, table)
    const view = buildView(t.assemble!, table)
    expect(view.ok).toBe(false)
    expect(view.missing).toEqual(['动力'])
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y)
    ticks(s, 180)
    expect(s.stats.fired).toBe(0)
    expect(s.projectiles.filter((p) => !p.trial)).toHaveLength(0)
    expect(t.burstLeft).toBe(0)
  })

  it('三节各缺一次都能报出来，且都不开火', () => {
    for (const [key, name] of [
      ['platform', '平台'],
      ['power', '动力'],
      ['carrier', '载体'],
    ] as const) {
      const s = boot()
      const t = spawnTower(s)
      const asm = defaultAssemble()
      syncAssemble6(s, t, { ...asm, roots: { ...asm.roots, [key]: null } }, table)
      expect(buildView(t.assemble!, table).missing).toEqual([name])
      s.freezeT = 1e9
      const c = towerPos(s, t)
      put(s, c.x + 70, c.y)
      ticks(s, 120)
      expect(s.stats.fired).toBe(0)
    }
  })
})

describe('T9.6.2 A31 件名 → 战斗机制', () => {
  it('穿透 / 连发 / 多发 / 分裂 / 等离子体 / 晶核 各自接上机制', () => {
    expect(MECH6_BY_NAME['穿透']).toEqual({ pierce: { count: 2 } })
    expect(MECH6_BY_NAME['连发'].burst?.n).toBe(4)
    // 54 号 V9：多发改回「同帧扇面」（原来错接成连发的时间序列）
    expect(MECH6_BY_NAME['多发'].multishot?.n).toBe(4)
    expect(MECH6_BY_NAME['多发'].multishot?.spread).toBeCloseTo(0.1396, 4)
    // 58 号 M-77：分裂改成"命中后裂出实体子弹"，不再是溅射
    expect(MECH6_BY_NAME['分裂'].split?.n).toBe(2)
    expect(MECH6_BY_NAME['分裂'].splash).toBeUndefined()
    expect(MECH6_BY_NAME['等离子体'].splash?.targets).toBe(2)
    expect(MECH6_BY_NAME['属性晶核-高能'].slow?.pct).toBe(0.4)
    // 正式数据恢复了低能晶核。弱减速配合装填代价，区别于高能晶核。
    expect(MECH6_BY_NAME['属性晶核-低能']).toEqual({ slow: { pct: 0.2, time: 0.8 }, haste: { mul: 1.08 } })
  })

  it('训练三件不额外加机制：保底就是「塔本身照常开火」', () => {
    expect(assembleMech(defaultAssemble(), table)).toEqual({})
    expect(assembleMech(carrierWith(null), table)).toEqual({})
  })

  it('同一座塔换件前后 mech 不同（面板换件立刻改机制）', () => {
    const s = boot()
    const t = spawnTower(s)
    const before = JSON.stringify(t.mech)
    t.level = 3
    installLoadout(s, t, carrierWith('穿透'), table)
    expect(t.mech.pierce?.count).toBe(2)
    expect(JSON.stringify(t.mech)).not.toBe(before)
    installLoadout(s, t, carrierWith(null), table)
    expect(t.mech.pierce).toBeUndefined()
    expect(JSON.stringify(t.mech)).toBe(before)
  })

  it('穿透：一发穿 2 个，不是打中第一个就消失', () => {
    const plain = fight(carrierWith(null), { a: [70, 0], b: [116, 0] })
    expect(plain.hpA).toBeLessThan(MAX)
    expect(plain.hpB).toBe(MAX) // 没穿透：第二个毫发无伤
    const pierce = fight(carrierWith('穿透'), { a: [70, 0], b: [116, 0] })
    expect(pierce.hpA).toBeLessThan(MAX)
    expect(pierce.hpB).toBeLessThan(MAX) // 穿透：两个都掉血
  })

  it('连发：一次扣扳机打 4 发，不是 1 发', () => {
    const s = boot()
    const t = spawnTower(s)
    t.level = 3
    installLoadout(s, t, carrierWith('连发'), table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x, c.y - 80, 90000)
    ticks(s, 70)
    expect(s.stats.fired).toBe(4)

    const s2 = boot()
    const t2 = spawnTower(s2)
    t2.level = 3
    installLoadout(s2, t2, carrierWith(null), table)
    singleShot(t2)
    s2.freezeT = 1e9
    const c2 = towerPos(s2, t2)
    put(s2, c2.x, c2.y - 80, 90000)
    ticks(s2, 70)
    expect(s2.stats.fired).toBe(1)
  })

  it('分裂：一箭命中后再分给旁边的，圈外不挨', () => {
    const plain = fight(carrierWith(null), { a: [70, 0], b: [74, 8], c: [74, -8] })
    expect(plain.hpA).toBeLessThan(MAX)
    expect(plain.hpB).toBe(MAX)
    expect(plain.hpC).toBe(MAX)
    const split = fight(carrierWith('分裂'), { a: [70, 0], b: [74, 8], c: [74, -8] })
    expect(split.hpA).toBeLessThan(MAX)
    expect(split.hpB).toBeLessThan(MAX)
    expect(split.hpC).toBeLessThan(MAX)
  })

  it('减速：被打中的熵体明显变慢', () => {
    const plain = fight(carrierWith(null), { a: [70, 0], b: [116, 0] })
    expect(plain.a.slowPct).toBe(0)
    expect(plain.b.slowPct).toBe(0)
    const slow = fight(carrierWith('属性晶核-高能'), { a: [70, 0], b: [116, 0] })
    expect(slow.a.slowPct).toBeCloseTo(0.4, 6)
    expect(slow.a.slowT).toBeGreaterThan(0)
  })
})
