import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, placeTower, rebuildField, spawnEnemiesAt, stepGame } from '../src/core/sim'
import type { Assemble, PartTable } from '../src/core/part6'
import { installLoadout, loadout } from './parts6-rig'
import { composeForm } from '../src/core/vfx6'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import type { GameState, Tower } from '../src/core/types'

// 51 A32：抑制器 / 反曲 / 追踪两档 / 蕴能晶体的保底效果（55 号 §七 提案，T9.7.3 实现）
const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')

const arrowWith = (path: string, part: string): Assemble => loadout('制式长弦', '制式箭矢', [[path, part]])
const boot = (): GameState => {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 100000
  s.towers.length = 0
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  return s
}
const fireOnce = (asm: Assemble, dist = 80): { s: GameState; t: Tower } => {
  const s = boot()
  const t = s.towers[0]
  t.level = 4
  installLoadout(s, t, asm, table)
  t.stats.interval = 999
  t.cooldown = 0
  t.aim = 0
  s.freezeT = 1e9
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  const e = s.enemies[s.enemies.length - 1]
  const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
  e.x = c.x + dist
  e.y = c.y
  e.hp = 90000
  e.maxHp = 90000
  for (let i = 0; i < 10 && s.projectiles.length === 0; i++) stepGame(s, TICK)
  return { s, t }
}

describe('51 A32 五件保底效果', () => {
  it('反曲：弹速 ×1.15', () => {
    const f = composeForm(arrowWith('w#0', '反曲'), table)
    expect(f.speedMul).toBeCloseTo(1.15, 6)
    const { s, t } = fireOnce(arrowWith('w#0', '反曲'))
    expect(s.projectiles[0].speed).toBeCloseTo(t.stats.projectileSpeed * s.cell * 1.15, 6)
  })

  it('抑制器：命中半径 ×0.85，伤害不变', () => {
    const f = composeForm(arrowWith('c#0', '抑制器'), table)
    expect(f.hitRadiusMul).toBeCloseTo(0.85, 6)
    const { s, t } = fireOnce(arrowWith('c#0', '抑制器'))
    expect(s.projectiles[0].damage).toBeCloseTo(t.stats.damage, 6)
  })

  it('追踪-持续：homing=continuous，弹丸还在跟目标', () => {
    const asm = arrowWith('c#0', '弹道追踪-持续')
    expect(composeForm(asm, table).homing).toBe('continuous')
    const { s } = fireOnce(asm)
    expect(s.projectiles[0].form?.homing).toBe('continuous')
    expect(s.projectiles[0].free).toBe(false)
  })

  it('追踪-单次：homing=once，出手后目标定死、走直线', () => {
    const f = composeForm(arrowWith('c#0', '弹道追踪-单次'), table)
    expect(f.homing).toBe('once')
    const { s } = fireOnce(arrowWith('c#0', '弹道追踪-单次'))
    const p = s.projectiles[0]
    expect(p.snap).toBe(true)
    expect(p.free).toBe(true)
    expect(p.targetId).toBe(-1)
    expect(Math.atan2(p.vy, p.vx)).toBeCloseTo(0, 2)
  })

  it('蕴能晶体：能量链上一层 → 下游伤害 ×1.15', () => {
    const asm = loadout('高压激光束', '集束电流', [['c/0', '蕴能晶体']])
    const f = composeForm(asm, table)
    expect(f.damageMul).toBeCloseTo(1.15, 6)
    const { s, t } = fireOnce(asm)
    expect(s.projectiles[0].damage).toBeCloseTo(t.stats.damage * 1.15, 6)
  })
})
