import { describe, expect, it } from 'vitest'
import { TOWERS, makeConfig } from '../src/data'
import {
  TICK,
  buildCheck,
  createGame,
  forceEnd,
  placeTower,
  spawnEnemiesAt,
  stepGame,
  triggerBreath,
} from '../src/core/sim'
import { isWalkableTile } from '../src/core/types'
import type { GameState } from '../src/core/types'
import { planFrame, runFrame } from '../src/game/loop'
import { playCues } from '../src/audio/sfx'

function fresh(): GameState {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.waves = []
  s.spawnQueue = []
  s.enemies = []
  return s
}

function buildableCell(s: GameState): { x: number; y: number } {
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      if (buildCheck(s, x, y, TOWERS[0].cost).ok) return { x, y }
    }
  }
  throw new Error('地图上没有可建格')
}

const frame = {
  paused: false,
  overlayPaused: false,
  editing: false,
  dt: 0.05,
  acc: 0,
}

describe('T7：生长面板是"慢", 不是"停"', () => {
  it('0.1 倍速下 time 只走十分之一', () => {
    const s = fresh()
    let acc = 0
    for (let i = 0; i < 40; i++) {
      acc = runFrame(s, { ...frame, speed: 0.1, dt: 0.05, acc }).acc
    }
    // 40 帧 × 0.05s = 2 秒真实时间 → 模拟时间应该只有 0.2 秒左右
    expect(s.time).toBeGreaterThan(0.17)
    expect(s.time).toBeLessThan(0.23)
  })

  it('不再等于暂停：同样的帧数，1x 会走满 2 秒', () => {
    const slow = fresh()
    const fast = fresh()
    let a = 0
    let b = 0
    for (let i = 0; i < 40; i++) {
      a = runFrame(slow, { ...frame, speed: 0.1, dt: 0.05, acc: a }).acc
      b = runFrame(fast, { ...frame, speed: 1, dt: 0.05, acc: b }).acc
    }
    expect(fast.time).toBeGreaterThan(slow.time * 8)
  })

  it('累积够一个 TICK 才推进一步（不是每帧都推）', () => {
    const once = planFrame({ ...frame, phase: 'running', speed: 0.1, dt: 0.05 })
    expect(once.steps).toBe(0)
    expect(once.acc).toBeCloseTo(0.005, 5)
    const ten = planFrame({ ...frame, phase: 'running', speed: 1, dt: 0.05, acc: 0.1 })
    expect(ten.steps).toBe(Math.floor(0.15 / TICK))
  })
})

describe('T7：音效提示（模拟层只排队，不碰音频）', () => {
  it('开局队列是空的', () => {
    expect(fresh().sfx).toEqual([])
  })

  it('吐息 = 一条 breath', () => {
    const s = fresh()
    triggerBreath(s)
    expect(s.sfx.filter((c) => c.kind === 'breath')).toHaveLength(1)
  })

  it('序锚碎裂 = 一条 shatter', () => {
    const s = fresh()
    forceEnd(s, false)
    expect(s.sfx.map((c) => c.kind)).toContain('shatter')
  })

  it('放塔 = 一条 build', () => {
    const s = fresh()
    const c = buildableCell(s)
    expect(placeTower(s, c.x, c.y, TOWERS[0])).toBe(true)
    expect(s.sfx.map((c2) => c2.kind)).toContain('build')
  })

  it('真的打起来时会有 hit / kill（不是只在本帧存在）', () => {
    const s = fresh()
    // 找一块能建塔、旁边就有路的格子：熵体从路过，必然进射程
    let spot: { x: number; y: number; near: number } | null = null
    for (let y = 0; y < s.rows && !spot; y++) {
      for (let x = 0; x < s.cols && !spot; x++) {
        if (!buildCheck(s, x, y, TOWERS[0].cost).ok) continue
        const sides = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ]
        for (const [nx, ny] of sides) {
          if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue
          const idx = ny * s.cols + nx
          if (isWalkableTile(s.tiles[idx])) {
            spot = { x, y, near: idx }
            break
          }
        }
      }
    }
    expect(spot).not.toBeNull()
    placeTower(s, spot!.x, spot!.y, TOWERS[0])
    s.sfx.length = 0
    spawnEnemiesAt(s, 'mote', 1, spot!.near)
    for (let i = 0; i < 480 && s.enemies.length > 0; i++) stepGame(s, TICK)
    const kinds = new Set(s.sfx.map((x) => x.kind))
    expect(kinds.has('hit') || kinds.has('kill')).toBe(true)
  })

  it('音频层在没有 AudioContext 的环境里静默返回，不抛错', () => {
    expect(() => playCues([{ kind: 'hit' }, { kind: 'kill' }, { kind: 'breath' }])).not.toThrow()
  })
})
