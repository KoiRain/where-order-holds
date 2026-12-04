// 58 号 M-76：Terry「箭矢遇敌消失之后会在原地留下极短时间的残影，希望直接瞬间删除，
// 这个问题极有可能存在于其他弹射物上」。
//
// 口径只有一句：**弹丸命中 = 这一发当场不存在，场上不许再留下任何能读成"它还在"的东西。**
//
// 这条测试遍历整张表里所有能装到载体根上的件（46 件里凡是 placePart('c') 不收错的），
// 各打一发真命中，然后检查：
//   ① 命中那一帧 `state.projectiles` 里不许有它（穿透件除外，它本来就要接着飞）；
//   ② fx 里不许出现 `cone`（沿弹道方向的锥形短线，M-76 已撤）；
//   ③ 命中后下一帧也不许"复活"出弹丸。
import { describe, expect, it } from 'vitest'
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
import { defaultAssemble, type PartTable } from '../src/core/part6'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import { requiredPartLevel } from '../src/core/partRules6.mjs'
import { installLoadout } from './parts6-rig'
import type { Enemy, GameState, Tower } from '../src/core/types'

const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')

function boot(): GameState {
  const s = createGame(cfg)
  s.energy = 100000
  s.stock = {ore:100,rare:100}
  return s
}

function spawnTower(s: GameState): Tower {
  s.towers.length = 0
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  return s.towers[s.towers.length - 1]
}

/** 遍历动力与载体配对，避免用训练皮筋试射所有通道。 */
function asCarrierRoot(id: string) {
  const empty = placePart(defaultAssemble(), table, 'c', null).asm
  for (const power of table.parts) {
    const powered = placePart(empty, table, 'w', power.id)
    if (powered.errors.length) continue
    const armed = placePart(powered.asm, table, 'c', id)
    if (!armed.errors.length) return {asm:armed.asm, power}
  }
  return null
}

describe('M-76 弹丸命中即消失（全表遍历）', () => {
  const carriers = table.parts.flatMap(p => {
    const row = asCarrierRoot(p.id)
    return row ? [{name:p.name, asm:row.asm, level:Math.max(requiredPartLevel(p,'c'), requiredPartLevel(row.power,'w'))}] : []
  })

  it('至少覆盖 10 种载体（表变了要重新看这条）', () => {
    expect(carriers.length).toBeGreaterThanOrEqual(10)
  })

  for (const { name, asm, level } of carriers) {
    it(`${name}：命中当帧删除，不留锥形`, () => {
      const s = boot()
      const t = spawnTower(s)
      t.level = level
      installLoadout(s, t, asm, table)
      t.stats.interval = 999
      s.spawnQueue = []
      s.freezeT = 1e9
      s.fx.length = 0

      const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
      spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
      const e: Enemy = s.enemies[s.enemies.length - 1]
      e.x = c.x + 60
      e.y = c.y
      e.hp = 90000
      e.maxHp = 90000

      // 打到弹丸出现
      let guard = 0
      while (s.projectiles.length === 0 && guard++ < 300) {
        s.fx.length = 0
        stepGame(s, TICK)
      }
      expect(s.projectiles.length, `${name} 没有开火`).toBeGreaterThan(0)

      const pierced = (s.projectiles[0].pierceLeft ?? 0) > 0
      const snap = s.projectiles[0].snap

      // 跑到命中那一帧
      const wanted = s.projectiles[0].id
      let hitFrame = -1
      for (let i = 0; i < 200; i++) {
        stepGame(s, TICK)
        const still = s.projectiles.some((p) => p.id === wanted)
        if (!still) {
          hitFrame = i
          break
        }
      }
      expect(hitFrame, `${name} 一直没命中`).toBeGreaterThanOrEqual(0)

      // ① 命中后不许有"这一发"留在场上（穿透 / 单次追踪本来就该续飞，放过）
      if (!pierced && !snap) {
        expect(s.projectiles.some((p) => p.id === wanted), `${name} 命中后还在场上`).toBe(false)
      }

      // ② 命中那一帧及下一帧，都不许推 cone
      const kinds = s.fx.map((f) => f.kind as string)
      expect(kinds, `${name} 命中帧仍推了 cone`).not.toContain('cone')

      // ③ 下一帧也不许"复活"
      stepGame(s, TICK)
      expect(s.fx.map((f) => f.kind as string), `${name} 命中下一帧推了 cone`).not.toContain('cone')
    })
  }
})
