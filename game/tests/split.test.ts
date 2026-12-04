import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  MECH6_BY_NAME,
  TICK,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import type { PartTable } from '../src/core/part6'
import { installLoadout, loadout } from './parts6-rig'
import parts6 from '../src/data/parts6.json'
import type { Enemy, GameState, Tower } from '../src/core/types'

/**
 * 58 号 M-77（Terry 原话）：
 * 「分裂就是主箭矢遇敌消失后变成两个或以上的箭，朝不同随机角度继续移动。」
 *
 * 所以分裂**不是**电特效、**不是**溅射：主弹命中即消失，裂出来的是会飞、会各自命中的实体子弹。
 * 这里逐条钉住：数量 / 散角 / 伤害比例 / 深度上限 / 不再穿透 / 主弹不残留。
 */
const table = parts6 as unknown as PartTable
const cfg = makeConfig('0-1', 'balanced')

interface Rig {
  s: GameState
  t: Tower
  e: Enemy
}

function rig(split: { n?: number; spread?: number; ratio?: number }): Rig {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 999999
  s.spawnQueue = []
  s.towers.length = 0
  placeTower(s, 5, 2)
  rebuildField(s)
  expect(s.towers.length).toBeGreaterThan(0)
  const t = s.towers[s.towers.length - 1]
  t.level = 3
  const custom = {...table, parts:table.parts.map(p => p.name === '分裂' ? {...p,mech6:{split}} : p)}
  installLoadout(s, t, loadout('训练皮筋', '制式箭矢', [['c/0', '分裂']], custom), custom)

  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  s.enemies.length = 1
  const e = s.enemies[0]
  e.x = (t.cx + 0.5) * s.cell + s.cell * 1.3
  e.y = (t.cy + 0.5) * s.cell
  e.hp = 1e9
  e.maxHp = 1e9
  e.speed = 0
  return { s, t, e }
}

/** 打一发，返回「主弹命中那一帧之后的弹丸清单」 */
function fireOnce(r: Rig) {
  const { s, t } = r
  let shot: number | null = null
  for (let i = 0; i < 600; i++) {
    t.cooldown = i === 0 ? 0 : t.cooldown
    stepGame(s, TICK)
    s.spawnQueue.length = 0
    if (shot === null && s.projectiles.length > 0) {
      shot = s.projectiles[0].id
      t.cooldown = 999
    } else if (shot !== null) {
      // 主弹没了 = 命中那一帧
      if (!s.projectiles.some((p) => p.id === shot)) {
        return s.projectiles.filter((p) => (p.splitDepth ?? 0) > 0)
      }
    }
  }
  throw new Error('探针没等到命中')
}

describe('M-77 分裂 = 实体子弹（不是溅射、不是电特效）', () => {
  it('主弹命中即消失，同时裂出 n 支新箭', () => {
    const r = rig({ n: 3, spread: 0.6, ratio: 0.5 })
    const kids = fireOnce(r)
    expect(kids).toHaveLength(3)
    // 主弹本身已经不在场上了（命中即消失，不许留着继续飞）
    expect(r.s.projectiles.filter((p) => (p.splitDepth ?? 0) === 0 && p.id === kids[0].id - 1)).toHaveLength(0)
    for (const k of kids) {
      expect(k.splitDepth).toBe(1)
      expect(k.free).toBe(true)
      expect(k.pierceLeft).toBe(0)
    }
  })

  it('三支朝不同角度走，且都落在 ±spread 内', () => {
    const r = rig({ n: 3, spread: 0.6, ratio: 0.5 })
    const kids = fireOnce(r)
    const angles = kids.map((k) => Math.atan2(k.vy, k.vx))
    // 两两不同
    expect(new Set(angles.map((a) => a.toFixed(4))).size).toBe(3)
    // 主弹是沿 +x 飞过来的（目标在塔正右），所以基准角约等于 0
    for (const a of angles) {
      expect(Math.abs(a)).toBeLessThanOrEqual(0.6 + 0.35)
    }
    // 至少有一支明显朝上、一支明显朝下（不是三支挤在一起）
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.5)
  })

  it('整组裂弹平分主弹拨出的份额', () => {
    const r = rig({ n: 2, spread: 0.5, ratio: 0.4 })
    const kids = fireOnce(r)
    expect(kids).toHaveLength(2)
    for (const k of kids) expect(k.damage).toBeCloseTo(r.t.stats.damage * 0.4 / 2, 4)
    expect(kids.reduce((sum, k) => sum + k.damage, 0)).toBeCloseTo(r.t.stats.damage * 0.4, 4)
  })

  it('裂出来的弹落在命中点、从命中点飞出去（不是从塔口再飞一次）', () => {
    const r = rig({ n: 2, spread: 0.5, ratio: 0.5 })
    const kids = fireOnce(r)
    for (const k of kids) {
      expect(Math.hypot(k.x - r.e.x, k.y - r.e.y)).toBeLessThan(r.s.cell * 0.4)
    }
  })

  it('没有下游分裂件的子弹不会再裂', () => {
    const r = rig({ n: 2, spread: 0.5, ratio: 0.5 })
    const kids = fireOnce(r)
    for (const k of kids) expect(k.splitDepth).toBe(1)
    for (const k of kids) {
      expect(k.split).toBeNull()
      expect(k.splitPlan).toEqual([])
    }
  })

  it('裂弹已经打过命中点那只敌人，不会当帧又打它一次', () => {
    const r = rig({ n: 2, spread: 0.5, ratio: 0.5 })
    const hpBefore = r.e.hp
    const kids = fireOnce(r)
    for (const k of kids) expect(k.hitIds).toContain(r.e.id)
    // 命中帧只结算了主弹那一次直击伤害（不是 1 + n 次）
    expect(hpBefore - r.e.hp).toBeCloseTo(r.t.stats.damage * 0.5, 4)
  })
})

describe('「分裂」零件的机制签名', () => {
  it('分裂走 split 键，不再是溅射', () => {
    const m = MECH6_BY_NAME['分裂']
    expect(m).toBeTruthy()
    expect(m.split).toBeTruthy()
    expect(m.split?.n).toBe(2)
    expect(m.splash).toBeUndefined()
  })

  it('分裂零件装进载体根之后，塔的 mech.split 真的是 n2', () => {
    const s = createGame(cfg)
    s.stock = { ore: 100, rare: 100 }
    s.energy = 999999
    s.spawnQueue = []
    s.towers.length = 0
    placeTower(s, 5, 2)
    rebuildField(s)
    const t = s.towers[s.towers.length - 1]
    t.level = 3
    installLoadout(s, t, loadout('训练皮筋', '制式箭矢', [['c/0', '分裂']]), table)
    expect(t.mech6?.split).toBeTruthy()
    expect(t.mech.split).toBeTruthy()
    expect(t.mech.split?.n).toBe(2)
    // 分裂不再是溅射：不许两条口径同时挂在一个件上
    expect(t.mech.splash).toBeUndefined()
  })
})
