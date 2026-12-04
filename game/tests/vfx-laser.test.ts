// 2026-11-11 17:0x Terry 的三条反馈，其中两条落在激光上：
//   「激光线太粗了」        → vfx6 的 widthMul 2 → 1.2（白芯 1.2px / 外晕 3.6px）
//   「打近处目标线会看不见」 → 命中后必须留一条完整的光束残影，且与飞行中的线同粗细
//
// 第三条「射程过近」实测**不是数值问题**：箭 / 激光 / 等离子在同一座塔上 range 完全相同
// （1 级 = 3.6 × 0.72 = 2.592 格；3 级 = 3.6 格）。看得"近"是因为激光 1 格目标只要 0~1 帧
// 就命中，整条线活不过两帧 —— 留下残影之后这个错觉自然消失。
import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, placeTower, rebuildField, spawnEnemiesAt, stepGame } from '../src/core/sim'
import type { PartTable } from '../src/core/part6'
import { installLoadout, loadout } from './parts6-rig'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import { composeForm } from '../src/core/vfx6'
import type { GameState, Tower } from '../src/core/types'

const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')
function bootLaser(): { s: GameState; t: Tower } {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 100000
  s.towers.length = 0
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  const t = s.towers[s.towers.length - 1]
  t.level = 4
  installLoadout(s, t, loadout('序流', '高压激光束'), table)
  t.stats.interval = 999
  t.cooldown = 0
  s.freezeT = 1e9
  s.spawnQueue = []
  s.fx.length = 0
  return { s, t }
}

describe('激光（高压激光束）：粗细与「打近处看得见」', () => {
  it('widthMul 是 1.2 —— 白芯 1.2px、外晕 3.6px（一个格子 36px，不许再像根棍）', () => {
    const form = composeForm(loadout('序流', '高压激光束'), table)
    expect(form.glow).toBe('pulse')
    expect(form.widthMul).toBeCloseTo(1.2, 6)
    expect(form.trail).toBe(0) // 激光没有拖尾：拖尾会让它变"箭"
  })

  it('打 1 格目标：弹丸可能一帧都不停，但命中必须留下整条光束残影', () => {
    const { s, t } = bootLaser()
    const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[s.enemies.length - 1]
    e.x = c.x + s.cell // 正前方 1 格（贴脸）
    e.y = c.y
    e.hp = 90000
    e.maxHp = 90000

    let hitFrame = -1
    let aliveFrames = 0
    for (let i = 0; i < 120; i++) {
      const hp0 = e.hp
      stepGame(s, TICK)
      if (s.projectiles.length > 0) aliveFrames++
      if (hitFrame < 0 && e.hp < hp0) hitFrame = i
    }

    expect(hitFrame, '贴脸必须打中').toBeGreaterThanOrEqual(0)
    // 记下现状：1 格目标 0~2 帧就结算完 —— 所以"飞行中那条线"本来就不可能看见
    expect(aliveFrames, '激光贴脸飞行帧数（0 也正常，命中即删）').toBeLessThanOrEqual(2)

    const beams = s.fx.filter((f) => f.kind === 'beam')
    expect(beams.length, '命中必须推 beam 残影（这正是"看得见"的唯一来源）').toBeGreaterThan(0)
    const b = beams[beams.length - 1]
    // 残影必须和飞行中的线同粗细，否则命中瞬间会"变粗/变细"闪一下
    expect(b.value).toBeCloseTo(1.2, 6)
    // 起点是炮口、终点是命中点：整条线才叫光束
    expect(Math.hypot((b.x2 ?? 0) - (b.x ?? 0), (b.y2 ?? 0) - (b.y ?? 0))).toBeGreaterThan(s.cell * 0.5)
  })

  it('打 2.5 格目标：一样留残影，且起点仍在炮口（不是从弹头开始画）', () => {
    const { s, t } = bootLaser()
    const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[s.enemies.length - 1]
    e.x = c.x + s.cell * 2.5
    e.y = c.y
    e.hp = 90000
    e.maxHp = 90000

    for (let i = 0; i < 120 && e.hp === 90000; i++) stepGame(s, TICK)
    expect(e.hp).toBeLessThan(90000)
    const beams = s.fx.filter((f) => f.kind === 'beam')
    expect(beams.length).toBeGreaterThan(0)
    expect(Math.hypot((beams[0].x2 ?? 0) - (beams[0].x ?? 0), (beams[0].y2 ?? 0) - (beams[0].y ?? 0))).toBeGreaterThan(
      s.cell * 2,
    )
  })

  it('同级塔上，激光和箭的射程一致（「激光射得近」是错觉，不是数值）', () => {
    const ranges: number[] = []
    for (const [power, carrier] of [['序流', '高压激光束'], ['训练皮筋', '制式箭矢']]) {
      const s = createGame(cfg)
      s.stock = { ore: 100, rare: 100 }
      s.energy = 100000
      s.towers.length = 0
      expect(placeTower(s, 5, 2)).toBe(true)
      rebuildField(s)
      const t = s.towers[s.towers.length - 1]
      t.level = 4
      installLoadout(s, t, loadout(power, carrier), table)
      ranges.push(t.stats.range)
    }
    expect(ranges[0]).toBeCloseTo(ranges[1], 9)
  })
})
