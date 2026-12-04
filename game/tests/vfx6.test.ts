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
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type Assemble, type PartTable } from '../src/core/part6'
import { DEFAULT_FORM, composeForm } from '../src/core/vfx6'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import type { Enemy, GameState, Tower } from '../src/core/types'

// 54 号 · 打击特效 V1（P1a）：V1 形态由整条链决定 / V2 重石 / V3 抛物线 / V4 激光 / V5 电流。
const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')

const byName = (name: string): string => {
  const p = table.parts.find((x) => x.name === name)
  if (!p) throw new Error('parts6 里没有「' + name + '」')
  return p.id
}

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
  return s.towers[s.towers.length - 1]
}

function towerPos(s: GameState, t: Tower): { x: number; y: number } {
  return cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
}

function put(s: GameState, x: number, y: number, hp = 90000): Enemy {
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

/** 只打一枪，方便看这一发的形态 */
const singleShot = (t: Tower): Tower => {
  t.stats.interval = 999
  return t
}

/** 制式箭矢载体 + 指定件装在 c/0 */
function carrierWith(partName: string | null): Assemble {
  return loadout('训练皮筋', '制式箭矢', partName ? [['c/0', partName]] : [])
}

/** 投石机 + 重石：重石挂在动力枝（力 → 件），这才是配件表允许的接法 */
function catapultWithStone(): Assemble {
  return loadout('投石机', '重石')
}

function fireOnce(asm: Assemble, dist = 70, hp = 90000): { s: GameState; t: Tower; e: Enemy } {
  const s = boot()
  const t = spawnTower(s)
  t.level = Object.values(asm.tree).includes(byName('等离子体')) ? 5 : 4
  installLoadout(s, t, asm, table)
  singleShot(t)
  s.freezeT = 1e9
  const c = towerPos(s, t)
  const e = put(s, c.x + dist, c.y, hp)
  for (let i = 0; i < 200 && s.projectiles.length === 0; i++) stepGame(s, TICK)
  return { s, t, e }
}

describe('54 V1 形态由整条装配链决定', () => {
  it('一个件都没有 → 基线细箭（老弹丸回落用）', () => {
    const empty: Assemble = {
      roots: { platform: null, power: null, carrier: null },
      tree: {},
      slots: {},
    }
    expect(composeForm(empty, table)).toEqual(DEFAULT_FORM)
  })

  it('训练箭矢比制式更细更快（数值仍从表里来）', () => {
    const train = composeForm(defaultAssemble(), table)
    let asm = placePart(defaultAssemble(), table, 'c', byName('制式箭矢')).asm
    const std = composeForm(asm, table)
    expect(train.widthMul).toBeCloseTo(0.8, 6)
    expect(train.speedMul).toBeCloseTo(0.9, 6)
    expect(std.widthMul).toBeCloseTo(1, 6)
    asm = asm
    expect(std.body).toBe('arrow')
    expect(std.glow).toBe('thin')
  })

  it('换载体根：箭 → 激光 → 电流，三种 glow 各不相同', () => {
    const arrow = composeForm(carrierWith(null), table)
    const laser = composeForm(loadout('序流', '高压激光束'), table)
    const current = composeForm(loadout('高压激光束', '集束电流'), table)
    expect(arrow.glow).toBe('thin')
    expect(laser.glow).toBe('pulse')
    expect(laser.speedMul).toBeCloseTo(3.2, 6)
    // 2026-11-11 17:0x Terry：「激光线太粗了」→ 2 降到 1.2（白芯 1.2px / 外晕 3.6px）。
    // 这条断言是**刻意钉住**的：线宽是观感，改它必须有人明确说要改。
    expect(laser.widthMul).toBeCloseTo(1.2, 6)
    expect(current.glow).toBe('arc')
    expect(current.trail).toBeCloseTo(0.12, 6)
  })

  it('投石机发射重石：抛物线、石弹与 4 倍宽', () => {
    const f = composeForm(catapultWithStone(), table)
    expect(f.track).toBe('arc')
    expect(f.body).toBe('stone')
    expect(f.speedMul).toBeCloseTo(0.55, 6)
    expect(f.widthMul).toBeCloseTo(4, 6)
    expect(f.trail).toBeCloseTo(0.7, 6)
  })

  // N19：能量源优先级取代「深度优先」—— arc 永远盖过 plasma。
  // 等离子体不再把集束电流抢成团块，只留 plasmaCore + 弹速（线宽封顶 2）。
  it('N19 能量源优先级：集束电流的 arc 盖过等离子体', () => {
    const asm = placePart(
      loadout('高压激光束', '集束电流'),
      table,
      'c/0',
      byName('等离子体'),
    ).asm
    const f = composeForm(asm, table)
    expect(f.glow).toBe('arc')
    expect(f.plasmaCore).toBe(true)
    expect(f.speedMul).toBeCloseTo(1.8, 6)
    expect(f.widthMul).toBeCloseTo(2, 6)
  })

  it('开火时快照：开完枪再换件，在飞的弹丸形态不变', () => {
    const { s } = fireOnce(carrierWith(null))
    const p = s.projectiles[0]
    expect(p.form?.glow).toBe('thin')
    const t = s.towers[0]
    installLoadout(s, t, loadout('序流', '高压激光束'), table)
    expect(p.form?.glow).toBe('thin')
  })
})

describe('54 V2/V3 重石与抛物线', () => {
  it('重石弹速真的慢下来（×0.55），线宽 ×4', () => {
    const { s, t } = fireOnce(catapultWithStone())
    const p = s.projectiles[0]
    expect(p.form?.body).toBe('stone')
    expect(p.speed).toBeCloseTo(t.stats.projectileSpeed * s.cell * 0.55, 6)
    expect(p.arcTotal).toBeGreaterThan(0)
  })

  it('抛物线进度随飞行前进，命中时留尘环', () => {
    const { s } = fireOnce(catapultWithStone())
    const p = s.projectiles[0]
    const t0 = p.arcT ?? 0
    expect(t0).toBeLessThan(1)
    ticks(s, 12)
    const alive = s.projectiles[0]
    if (alive) {
      expect(alive.arcT ?? 0).toBeGreaterThanOrEqual(t0)
      expect(alive.arcT ?? 0).toBeLessThanOrEqual(1)
    }
    // 打到底：命中那一帧必须有 dust（落地尘环）
    let sawDust = false
    for (let i = 0; i < 400; i++) {
      stepGame(s, TICK)
      if (s.fx.some((fx) => fx.kind === 'dust')) sawDust = true
    }
    expect(sawDust).toBe(true)
  })

  it('换成长弦：同装配走直线，不会出 arc', () => {
    let asm = placePart(defaultAssemble(), table, 'w', byName('制式长弦')).asm
    asm = placePart(asm, table, 'c', byName('制式箭矢')).asm
    expect(placePart(asm, table, 'w/0', byName('重石')).errors).not.toEqual([])
    expect(composeForm(asm, table).track).toBe('line')
  })
})

describe('54 V4 激光', () => {
  it('笔直脉冲：白芯形态 pulse、无拖尾、弹速 ×3.2', () => {
    const { s, t } = fireOnce(loadout('序流', '高压激光束'))
    const p = s.projectiles[0]
    expect(p.form?.glow).toBe('pulse')
    expect(p.form?.trail).toBe(0)
    expect(p.speed).toBeCloseTo(t.stats.projectileSpeed * s.cell * 3.2, 6)
    // 炮口位置有快照，渲染才能从口画到目标
    expect(p.mx).toBeTypeOf('number')
    expect(p.my).toBeTypeOf('number')
  })

  it('命中后整条线进 fx（0.06s 淡出由渲染层负责）', () => {
    const { s } = fireOnce(loadout('序流', '高压激光束'), 50)
    let sawBeam = false
    for (let i = 0; i < 120; i++) {
      stepGame(s, TICK)
      if (s.fx.some((fx) => fx.kind === 'beam')) sawBeam = true
    }
    expect(sawBeam).toBe(true)
  })
})

describe('54 V5 集束电流', () => {
  it('载体根是电流 → glow arc，并自带一次弹跳（chain count 2）', () => {
    const s0 = boot()
    const t0 = spawnTower(s0)
    const asm = loadout('高压激光束', '集束电流')
    t0.level = 4
    installLoadout(s0, t0, asm, table)
    expect(t0.mech.chain?.count).toBe(2)
    const f = composeForm(asm, table)
    expect(f.glow).toBe('arc')
  })

  it('电流 + 穿透 = 弹跳传播：不出直线穿透，改走 chain', () => {
    const asm = loadout('高压激光束', '集束电流', [['c/0', '穿透']])
    const { s, t } = fireOnce(asm, 70)
    expect(t.mech.pierce?.count).toBe(2)
    const p = s.projectiles[0]
    expect(p.pierceLeft).toBe(0)
    expect(p.chain?.count).toBe(3)
    expect(p.chain?.radius).toBe(2)
    expect(p.chain?.falloff).toBeCloseTo(0.3, 6)
  })

  it('电流 + 穿透真的能打到第二只（不是只换了个参数）', () => {
    const asm = loadout('高压激光束', '集束电流', [['c/0', '穿透']])
    const s = boot()
    const t = spawnTower(s)
    t.level = Object.values(asm.tree).includes(byName('等离子体')) ? 5 : 4
  installLoadout(s, t, asm, table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    const a = put(s, c.x + 70, c.y)
    const b = put(s, c.x + 70, c.y + 30)
    ticks(s, 90)
    expect(a.hp).toBeLessThan(90000)
    expect(b.hp).toBeLessThan(90000)
  })

  it('电流命中会推 zap；分裂不再走溅射（M-77 改成裂出实体子弹）', () => {
    const asm = loadout('高压激光束', '集束电流', [['c/0', '分裂']])
    const s = boot()
    const t = spawnTower(s)
    t.level = Object.values(asm.tree).includes(byName('等离子体')) ? 5 : 4
  installLoadout(s, t, asm, table)
    singleShot(t)
    s.freezeT = 1e9
    const c = towerPos(s, t)
    put(s, c.x + 70, c.y)
    put(s, c.x + 74, c.y + 8)
    let sawZap = false
    let sawSplitLine = false
    let maxProj = 0
    for (let i = 0; i < 240; i++) {
      stepGame(s, TICK)
      if (s.fx.some((fx) => fx.kind === 'zap')) sawZap = true
      if (s.fx.some((fx) => fx.kind === 'splitLine')) sawSplitLine = true
      maxProj = Math.max(maxProj, s.projectiles.length)
    }
    expect(sawZap).toBe(true)
    // 58 号 M-77：分裂不再走溅射，也就不再拉电弧短线（分裂行为本身在 split.test.ts 验）
    expect(sawSplitLine).toBe(false)
    void maxProj
  })
})
