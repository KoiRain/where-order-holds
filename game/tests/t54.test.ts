import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, stepGame } from '../src/core/sim'
import { clampSpeed } from '../src/core/debug'
import { draftFromState } from '../src/game/editor'
import { applyBrush } from '../src/game/editor'
import { TILE_PATH } from '../src/core/types'

/**
 * T5.4 的一组小修（用户逐条报的问题）：
 *   · 污浊为什么挡住熵体
 *   · 删掉"退潮"（因为一到退潮就结算）
 *   · 吐息冲击波速率不该跟时间倍率走
 */
describe('T5.4：潮汐表只有两段（删掉"退潮"）', () => {
  it('潮汐相位是 潮前 → 涨潮 → 满潮 → 退潮（T10.2 起四段）', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    const phases = s.cfg.level.tide.phases
    expect(phases.map((p) => p.name)).toEqual(['潮前', '涨潮', '满潮', '退潮'])
    expect(s.cfg.level.tide.total).toBe(phases[phases.length - 1].to)
  })

  it('吐息在潮汐**结束**那一刻触发（不是相位起点）', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.enemies = []
    s.spawnQueue = []
    // 差 0.5 秒时还没吐息
    s.time = s.tide!.total - 0.5
    stepGame(s, TICK)
    expect(s.breathT).toBeLessThan(0)
    // 到点了才吐息
    s.time = s.tide!.total
    stepGame(s, TICK)
    expect(s.breathT).toBeGreaterThanOrEqual(0)
  })

  it('吐息冲刷演完才结算（演出不会被跳过）', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.enemies = []
    s.spawnQueue = []
    s.time = s.tide!.total
    stepGame(s, TICK)
    expect(s.phase).toBe('running') // 冲刷还在演
    for (let i = 0; i < 120; i++) stepGame(s, TICK) // 2 秒 > 1.6 秒冲刷
    expect(s.phase).toBe('won')
  })
})

describe('T5.4：吐息速率与时间倍率无关', () => {
  it('三倍速下吐息按**真实时间**推进（不是三倍速冲完）', () => {
    const mk = (speed: number) => {
      const s = createGame(makeConfig('0-1', 'balanced'))
      s.enemies = []
      s.spawnQueue = []
      s.speedFactor = speed
      s.time = s.tide!.total
      stepGame(s, TICK) // 触发吐息
      return s
    }
    const slow = mk(1)
    const fast = mk(3)
    // 同一个模拟步之后：1 倍速走了 1/60 真实秒，3 倍速只走了 1/180
    expect(slow.breathT).toBeGreaterThan(fast.breathT)
    expect(slow.breathT / fast.breathT).toBeCloseTo(3, 5)
  })
})

describe('T5.4：时间倍率命令最高 10 倍', () => {
  it('clampSpeed 把倍率夹在 0.1 ~ 10', () => {
    expect(clampSpeed(10)).toBe(10)
    expect(clampSpeed(4.5)).toBe(4.5)
    expect(clampSpeed(999)).toBe(10) // 上限 10（用户要求）
    expect(clampSpeed(0)).toBe(0.1)
    expect(clampSpeed(Number.NaN)).toBe(1)
  })
})

describe('T5.4：污浊不再挡住熵体', () => {
  it('涂污浊时路面保留（熵体照走），只是不能在那建塔', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    const draft = draftFromState(s)
    // 找一格路面
    let pathCell = -1
    for (let i = 0; i < draft.tiles.length; i++) {
      if (draft.tiles[i] === TILE_PATH) {
        pathCell = i
        break
      }
    }
    expect(pathCell).toBeGreaterThanOrEqual(0)
    const x = pathCell % draft.cols
    const y = Math.floor(pathCell / draft.cols)
    applyBrush(draft, x, y, 3) // 涂污浊
    expect(draft.tiles[pathCell]).toBe(TILE_PATH) // 路面还在
    expect(draft.dirt[pathCell]).toBeGreaterThan(0) // 熵量叠上去了
  })
})
