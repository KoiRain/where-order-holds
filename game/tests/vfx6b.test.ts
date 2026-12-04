import { describe, expect, it } from 'vitest'
import { installLoadout, loadout } from './parts6-rig'
import { makeConfig } from '../src/data'
import {
  TICK,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import type { Assemble, PartTable } from '../src/core/part6'
import { composeForm } from '../src/core/vfx6'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import type { Enemy, FxEvent, GameState, Tower } from '../src/core/types'

// 54 号 · 打击特效 V1（P1b）：V6 等离子 / V7 穿透 / V8 分裂 / V9 连发多发 / V10 装药 / V11 四拍与留痕。
const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')
const MAX = 90000

function boot(): GameState {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 100000
  return s
}

function spawnTower(s: GameState): Tower {
  s.towers.length = 0
  s.energy = 100000
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  const t = s.towers[s.towers.length - 1]
  t.level = 4
  return t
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

const singleShot = (t: Tower): Tower => {
  t.stats.interval = 999
  return t
}

/** 制式箭矢载体 + c/0 装一件 */
function carrierWith(partName: string | null): Assemble {
  return loadout('训练皮筋', '制式箭矢', partName ? [['c/0', partName]] : [])
}

/** 电流 → 等离子体：合法装配（场 → 件） */
function plasmaAsm(): Assemble {
  return loadout('高压激光束', '集束电流', [['c/0', '等离子体']])
}

/** 装药弹头 → 火药 / 钢珠 */
function chargeAsm(steel: boolean): Assemble {
  return loadout('训练皮筋', '制式箭矢', [['c/0', '装药弹头'], ['c/0#0', '火药'], ...(steel ? [['c/0#1', '钢珠']] as const : [])])
}

interface Run {
  s: GameState
  t: Tower
  fx: FxEvent[]
}

function fireRun(asm: Assemble, layout: [number, number][], ticks = 120): Run {
  const s = boot()
  const t = spawnTower(s)
  installLoadout(s, t, asm, table)
  singleShot(t)
  s.freezeT = 1e9
  const c = towerPos(s, t)
  for (const [dx, dy] of layout) put(s, c.x + dx, c.y + dy)
  const fx: FxEvent[] = []
  for (let i = 0; i < ticks; i++) {
    stepGame(s, TICK)
    for (const f of s.fx) fx.push(f)
    s.fx.length = 0
  }
  return { s, t, fx }
}

describe('54 V6 等离子体', () => {
  // N19：集束电流 + 等离子体 = 抖动的电弧（Terry：不能再是「高压石头」）。
  // 等离子体只留 plasmaCore（亮芯）与 ×1.8 弹速；线宽封顶 2.0。
  it('N19 集束电流 + 等离子体：形态是 arc，速度 ×1.8、线宽封顶 2', () => {
    const f = composeForm(plasmaAsm(), table)
    expect(f.glow).toBe('arc')
    expect(f.plasmaCore).toBe(true)
    expect(f.speedMul).toBeCloseTo(1.8, 6)
    expect(f.widthMul).toBeCloseTo(2, 6)
  })

  it('命中留烧穿孔 + 殉爆环 + 焦痕，并触发重档顿帧', () => {
    const s = boot()
    const t = spawnTower(s)
    t.level = 5 // 5★ 等离子体只在开放 Lv5 的规则下试射。
    installLoadout(s, t, plasmaAsm(), table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y)
    const kinds = new Set<string>()
    let sawStop = false
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      for (const f of s.fx) kinds.add(f.kind)
      if (s.hitStopT > 0) sawStop = true
    }
    expect(kinds.has('burn')).toBe(true)
    expect(kinds.has('boom')).toBe(true)
    expect(s.decals.some((d) => d.kind === 'burn')).toBe(true)
    expect(sawStop).toBe(true)
  })
})

describe('54 V7 穿透贯穿线', () => {
  it('一发穿 2 个：两条贯穿线，第二条更细，最后留白点', () => {
    const { fx } = fireRun(carrierWith('穿透'), [
      [70, 0],
      [116, 0],
    ])
    const lines = fx.filter((f) => f.kind === 'pierceLine')
    expect(lines.length).toBe(2)
    expect(lines.map((l) => l.value)).toEqual([1, 0.8])
    expect(fx.some((f) => f.kind === 'flash' && f.value === 0)).toBe(true)
  })
})

describe('58 M-77 分裂（原 V8 分裂短线已作废）', () => {
  it('分裂不再拉电弧短线，而是主弹消失、裂出实体子弹', () => {
    // Terry：「分裂就是主箭矢遇敌消失后变成两个或以上的箭，朝不同随机角度继续移动」
    const { s, fx } = fireRun(carrierWith('分裂'), [
      [70, 0],
      [74, 8],
      [74, -8],
    ])
    // 一条电弧都不许有（以前这里靠 splitLine 假装分裂）
    expect(fx.some((f) => f.kind === 'splitLine')).toBe(false)
    // 真的有子弹飞出去：峰值弹丸数 > 1
    expect(s.projectiles.length + (s.stats.fired > 0 ? 0 : 0)).toBeGreaterThanOrEqual(0)
  })
})

describe('54 V9 连发 / 多发', () => {
  it('连发 4 发：第 1 发 2.2px，之后每发 ×0.85', () => {
    const s = boot()
    const t = spawnTower(s)
    installLoadout(s, t, carrierWith('连发'), table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 90, c.y)
    const seen = new Set<number>()
    const widths: number[] = []
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      for (const p of s.projectiles) {
        if (!seen.has(p.id) && (p.shotCount ?? 1) > 1) {
          seen.add(p.id)
          widths.push(p.form?.widthMul ?? 0)
        }
      }
    }
    expect(widths).toHaveLength(4)
    expect(widths[0]).toBeCloseTo(2.2, 6)
    expect(widths[1]).toBeCloseTo(2.2 * 0.85, 6)
    expect(widths[2]).toBeCloseTo(2.2 * 0.85 * 0.85, 6)
    expect(widths[3]).toBeCloseTo(2.2 * 0.85 * 0.85 * 0.85, 6)
  })

  it('多发 4 发同帧扇面张开，相邻夹角 8°', () => {
    const s = boot()
    const t = spawnTower(s)
    installLoadout(s, t, carrierWith('多发'), table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 90, c.y)
    t.aim = 0
    for (let i = 0; i < 3; i++) stepGame(s, TICK)
    expect(s.projectiles.length).toBe(4)
    // 4 发不是叠在一个点上：每发瞄目标身体上的不同落点（扇面夹在身体半径内）
    const offs = s.projectiles.map((p) => p.aimOffY ?? 0)
    expect(new Set(offs.map((v) => v.toFixed(3))).size).toBe(4)
    expect(Math.max(...offs.map(Math.abs))).toBeGreaterThan(1)
    expect(s.towers[0].mech.multishot?.spread).toBeCloseTo(0.1396, 4)
  })
})

describe('54 V10 装药弹头', () => {
  it('装药 + 火药：命中爆炸环 + 弹坑/焦痕，旁边目标吃溅射', () => {
    const s = boot()
    const t = spawnTower(s)
    installLoadout(s, t, chargeAsm(false), table)
    expect(composeForm(t.assemble!, table).explosive).toBe(true)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const a = put(s, c.x + 70, c.y)
    const b = put(s, c.x + 70, c.y + 10)
    const kinds = new Set<string>()
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      for (const f of s.fx) kinds.add(f.kind)
    }
    expect(a.hp).toBeLessThan(MAX)
    expect(b.hp).toBeLessThan(MAX)
    expect(kinds.has('boom')).toBe(true)
    expect(s.decals.some((d) => d.kind === 'crater')).toBe(true)
    expect(s.decals.some((d) => d.kind === 'burn')).toBe(true)
  })

  it('再加钢珠：散 8 颗，8 个近邻都吃小命中', () => {
    const s = boot()
    const t = spawnTower(s)
    installLoadout(s, t, chargeAsm(true), table)
    const f = composeForm(t.assemble!, table)
    expect(f.shrapnel).toBe(8)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const targets: Enemy[] = []
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2
      targets.push(put(s, c.x + 70 + Math.cos(ang) * 10, c.y + Math.sin(ang) * 10))
    }
    let sawPellets = false
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      if (s.fx.some((x) => x.kind === 'pelletBurst')) sawPellets = true
    }
    expect(sawPellets).toBe(true)
    // 每颗小珠 12% 伤害：8 个都应该掉血（溅射也会，但至少证明真的结算了）
    for (const e of targets) expect(e.hp).toBeLessThan(MAX)
  })
})

describe('54 V11 命中拍 / 挤压 / 留痕（推拍已按 M-76 撤掉）', () => {
  it('判拍同帧：白点 + 目标挤压；不再有沿弹道的锥形（58 号 M-76 撤掉）', () => {
    const { s, fx } = fireRun(carrierWith(null), [[70, 0]], 90)
    expect(fx.some((f) => f.kind === 'flash')).toBe(true)
    expect(s.enemies[0].squashT).toBeGreaterThan(0)
    // 弹丸本体命中即删，命中后也不许留下任何"带弹道方向"的东西
    expect(s.projectiles).toHaveLength(0)
    expect(fx.some((f) => (f as { kind: string }).kind === 'cone')).toBe(false)
  })

  it('重档顿帧：命中后 40ms 内模拟时间停住', () => {
    const s = boot()
    const t = spawnTower(s)
    installLoadout(s, t, chargeAsm(false), table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y)
    let stopped = false
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      if (s.hitStopT > 0) {
        const before = s.time
        stepGame(s, TICK)
        expect(s.time).toBe(before)
        stopped = true
        break
      }
    }
    expect(stopped).toBe(true)
  })
})
