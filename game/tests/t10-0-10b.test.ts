// T10.0.10b：六条收口里能被单测覆盖的部分。
//
// · 四档难度开局序流相同（不再乘 energyPct）
// · 实时演算：触及序锚消散、不扣血、不判负；关掉恢复原规则
// · 本关造价覆盖 > 全局（本关为空时继承全局）
// · ↑ / ↓ 调速的档位边界（图编 1~10 / 对局 1~3）

import { afterEach, describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { pathFrom } from '../src/core/pathing'
import {
  emptyTunables,
  resetRuntimeTunables,
  setLevelOverride,
  setRuntimeTunables,
} from '../src/core/tunables'
import { bumpSpeed } from '../src/game/loop'
import type { GameState } from '../src/core/types'

afterEach(() => {
  resetRuntimeTunables()
})

function emptyGame(): GameState {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.waves = []
  s.spawnQueue = []
  s.towers.length = 0
  s.enemies = []
  return s
}

function adjacentCell(s: GameState): number {
  const p = pathFrom(s.baseField, s.spawns[0])
  expect(p.length).toBeGreaterThan(1)
  return p[p.length - 1]
}

function run(s: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

describe('T10.0.10b 实时演算', () => {
  it('开着时：熵体触及序锚直接消散，不扣血、不判负、vanish 计数 +1', () => {
    const s = emptyGame()
    s.realtime = true
    s.maxIntegrity = 1000
    s.integrity = 500
    spawnEnemiesAt(s, 'mote', 1, adjacentCell(s))
    run(s, 4)
    expect(s.stats.vanished).toBe(1)
    expect(s.enemies.length).toBe(0)
    expect(s.stats.anchorHits).toBe(0)
    expect(s.integrity).toBe(500)
    expect(s.phase).toBe('running')
  })

  it('关掉后恢复原规则：照常啃、照常扣血', () => {
    const s = emptyGame()
    s.maxIntegrity = 1000
    s.integrity = 500
    spawnEnemiesAt(s, 'mote', 1, adjacentCell(s))
    run(s, 4)
    expect(s.stats.vanished).toBe(0)
    expect(s.stats.anchorHits).toBeGreaterThan(0)
    expect(s.integrity).toBeLessThan(500)
  })

  it('开着时即使血量已归零也不触发终局', () => {
    const s = emptyGame()
    s.realtime = true
    s.maxIntegrity = 1000
    s.integrity = 0
    run(s, 0.2)
    expect(s.phase).toBe('running')
    expect(s.result).toBeNull()
  })
})

describe('T10.0.10b 本关造价覆盖', () => {
  it('本关写了就盖过全局；没写就沿用全局', () => {
    const base = createGame(makeConfig('0-1', 'balanced'))
    const globalLevelCost = base.cfg.upgrades.levelCost?.[1] ?? 0
    const globalAnchorCost = base.cfg.upgrades.anchorCost?.[1] ?? 0

    let data = setLevelOverride(emptyTunables(), '0-1', 'upgrade.levelCost.1', 999)
    data = setLevelOverride(data, '0-1', 'upgrade.anchorCost.1', 777)
    setRuntimeTunables(data)
    const s = createGame(makeConfig('0-1', 'balanced'))
    expect(s.cfg.upgrades.levelCost?.[1]).toBe(999)
    expect(s.cfg.upgrades.anchorCost?.[1]).toBe(777)

    // 清空本关覆盖 → 回到全局值（继承）
    setRuntimeTunables(emptyTunables())
    const inherited = createGame(makeConfig('0-1', 'balanced'))
    expect(inherited.cfg.upgrades.levelCost?.[1]).toBe(globalLevelCost)
    expect(inherited.cfg.upgrades.anchorCost?.[1]).toBe(globalAnchorCost)
  })
})

describe('T10.0.10b 方向键调速', () => {
  it('图编 1~10：↑ +1、↓ −1，越界夹住', () => {
    expect(bumpSpeed(1, 1, true)).toBe(2)
    expect(bumpSpeed(10, 1, true)).toBe(10)
    expect(bumpSpeed(1, -1, true)).toBe(1)
    expect(bumpSpeed(9, 1, true)).toBe(10)
  })

  it('对局 1~3：不给超过 3', () => {
    expect(bumpSpeed(1, 1, false)).toBe(2)
    expect(bumpSpeed(3, 1, false)).toBe(3)
    expect(bumpSpeed(1, -1, false)).toBe(1)
  })
})
