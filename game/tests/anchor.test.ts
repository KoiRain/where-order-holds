import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { pathFrom } from '../src/core/pathing'
import { TILE_ANCHOR, isWalkableTile } from '../src/core/types'
import type { GameState } from '../src/core/types'

/** 一局没有波次的空场：只放测试熵体 */
function emptyGame(): GameState {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.waves = []
  s.spawnQueue = []
  s.towers.length = 0
  s.enemies = []
  return s
}

/** 路径终点 = 序锚相邻格 */
function adjacentCell(s: GameState): number {
  const p = pathFrom(s.baseField, s.spawns[0])
  expect(p.length).toBeGreaterThan(1)
  return p[p.length - 1]
}

function run(s: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

function runUntilHit(s: GameState, maxSeconds = 10): void {
  const steps = Math.round(maxSeconds / TICK)
  for (let i = 0; i < steps; i++) {
    stepGame(s, TICK)
    if (s.stats.anchorHits > 0) return
  }
}

describe('T5 E：序锚是能被碰撞攻击的实体', () => {
  it('序锚格不可通行；路径终点是锚相邻格', () => {
    expect(isWalkableTile(TILE_ANCHOR)).toBe(false)
    const s = emptyGame()
    const cell = adjacentCell(s)
    const ax = s.anchorCell % s.cols
    const ay = Math.floor(s.anchorCell / s.cols)
    const d = Math.abs((cell % s.cols) - ax) + Math.abs(Math.floor(cell / s.cols) - ay)
    expect(d).toBe(1)
    expect(s.baseField.dist[s.anchorCell]).toBe(0)
  })

  it('撞到序锚后仍然在场上（不消失），停在锚边啃', () => {
    const s = emptyGame()
    const cell = adjacentCell(s)
    expect(spawnEnemiesAt(s, 'mote', 3, cell)).toBe(3)
    expect(s.enemies).toHaveLength(3)

    run(s, 6)
    // 核心改动：撞锚不再 "扣一次血然后消失"
    expect(s.enemies).toHaveLength(3)
    expect(s.stats.anchorHits).toBeGreaterThan(0)
    for (const e of s.enemies) {
      expect(e.attacking).toBe(-1) // -1 = 正在啃序锚
      const cellNow = Math.floor(e.y / s.cell) * s.cols + Math.floor(e.x / s.cell)
      expect(cellNow).not.toBe(s.anchorCell)
    }
  })

  it('每啃一次扣「单次伤害 = dps × attackInterval」', () => {
    const s = emptyGame()
    const cell = adjacentCell(s)
    spawnEnemiesAt(s, 'mote', 1, cell)
    const e = s.enemies[0]
    expect(e.attackInterval).toBe(1)
    expect(e.dps).toBe(6)

    const before = s.integrity
    runUntilHit(s)
    expect(s.stats.anchorHits).toBe(1)
    expect(before - s.integrity).toBeCloseTo(6, 6)

    // 一秒后再啃一口
    run(s, 1.05)
    expect(s.stats.anchorHits).toBeGreaterThanOrEqual(2)
  })

  it('血量归零 → 立刻判负（phase = lost）', () => {
    const s = emptyGame()
    const cell = adjacentCell(s)
    s.integrity = 3
    spawnEnemiesAt(s, 'mote', 1, cell)
    run(s, 3)
    expect(s.phase).toBe('lost')
    expect(s.integrity).toBe(0)
    expect(s.result?.won).toBe(false)
  })

  it('φ：没被啃过 = true；被啃过 = false', () => {
    const clean = emptyGame()
    clean.time = clean.tide!.total - 0.1
    run(clean, 2.5) // 吐息冲刷演完（1.6 秒）才结算
    expect(clean.phase).toBe('won')
    expect(clean.result?.phi).toBe(true)

    const bitten = emptyGame()
    spawnEnemiesAt(bitten, 'mote', 1, adjacentCell(bitten))
    runUntilHit(bitten)
    expect(bitten.stats.anchorHits).toBeGreaterThan(0)
    bitten.enemies = []
    bitten.spawnQueue = []
    bitten.time = bitten.tide!.total - 0.1
    run(bitten, 2.5)
    expect(bitten.phase).toBe('won')
    expect(bitten.result?.phi).toBe(false)
  })

  it('调试把上限设成无限，不影响 φ（看的是有没有被打过）', () => {
    const s = emptyGame()
    s.maxIntegrity = -1
    s.integrity = 3000
    spawnEnemiesAt(s, 'mote', 1, adjacentCell(s))
    runUntilHit(s)
    expect(s.integrity).toBe(3000) // 无限血不掉
    expect(s.stats.anchorHits).toBeGreaterThan(0)
    s.enemies = []
    s.spawnQueue = []
    s.time = s.tide!.total - 0.1
    run(s, 2.5)
    expect(s.result?.phi).toBe(false)
  })

  it('潮汐结束的吐息仍是唯一的清场手段：啃锚的熵体当场崩解', () => {
    const s = emptyGame()
    spawnEnemiesAt(s, 'mote', 4, adjacentCell(s))
    run(s, 4)
    expect(s.enemies).toHaveLength(4)
    const chest = s.stats.breathKills
    s.time = s.tide!.total - 0.1
    run(s, 4)
    expect(s.enemies).toHaveLength(0)
    expect(s.stats.breathKills).toBeGreaterThanOrEqual(chest + 4)
  })
})
