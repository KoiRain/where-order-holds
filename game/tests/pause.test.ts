import { describe, expect, it } from 'vitest'
import { TICK, createGame, stepGame } from '../src/core/sim'
import { makeConfig } from '../src/data'
import { MAX_STEPS, planFrame, runFrame } from '../src/game/loop'

const base = {
  paused: false,
  overlayPaused: false,
  editing: false,
  speed: 1,
  dt: 0.05,
  acc: 0,
}

function fresh() {
  return createGame(makeConfig('0-1', 'balanced'))
}

describe('T5：暂停时模拟真的停', () => {
  it('paused = true 时 state.time 一动不动', () => {
    const s = fresh()
    const t0 = s.time
    for (let i = 0; i < 120; i++) runFrame(s, { ...base, dt: 0.1, paused: true })
    expect(s.time).toBe(t0)
    expect(planFrame({ ...base, paused: true, phase: s.phase }).steps).toBe(0)
  })

  it('不暂停时 time 正常前进', () => {
    const s = fresh()
    for (let i = 0; i < 60; i++) runFrame(s, { ...base, dt: 0.1 })
    // 60 帧 × 0.1s = 6s（每帧按 TICK 取整，误差不超过一帧）
    expect(s.time).toBeGreaterThan(5.8)
    expect(s.time).toBeLessThan(6.1)
  })

  it('设置/关于弹窗（overlayPaused）与调试模式（editing）同样停', () => {
    const a = fresh()
    const b = fresh()
    const ta = a.time
    const tb = b.time
    for (let i = 0; i < 30; i++) {
      runFrame(a, { ...base, dt: 0.1, overlayPaused: true })
      runFrame(b, { ...base, dt: 0.1, editing: true })
    }
    expect(a.time).toBe(ta)
    expect(b.time).toBe(tb)
  })

  it('关掉暂停后从停下的地方接着走，不补帧', () => {
    const s = fresh()
    for (let i = 0; i < 30; i++) runFrame(s, { ...base, dt: 0.1, paused: true })
    const t0 = s.time
    runFrame(s, { ...base, dt: 0.1 })
    expect(s.time).toBeGreaterThan(t0)
    expect(s.time - t0).toBeLessThanOrEqual(MAX_STEPS / 60 + 1e-6)
  })

  it('一次补帧不会超过 MAX_STEPS（切标签页回来不雪崩）', () => {
    const plan = planFrame({ ...base, dt: 10, phase: 'running' })
    expect(plan.steps).toBe(MAX_STEPS)
    expect(plan.acc).toBe(0)
  })

  it('结算之后不再推进', () => {
    const s = fresh()
    s.phase = 'won'
    const t0 = s.time
    runFrame(s, { ...base, dt: 0.1 })
    expect(s.time).toBe(t0)
  })
})


/**
 * 三倍速下"移动一闪一闪"（用户报告）：受击闪红等纯视觉计时原本按模拟时间衰减，
 * 三倍速下 0.12 秒的闪红只剩 2~3 帧，整个怪群红色频闪。
 * 现在按真实时间衰减（模拟时间 / 倍速）。
 */
describe('T5.4：倍速下的视觉计时按真实时间走', () => {
  it('runFrame 会把倍速写进 visSpeed（只在有步进时）', () => {
    const s = fresh()
    runFrame(s, { ...base, speed: 3 })
    expect(s.visSpeed).toBe(3)
    // 暂停时不写：上次的值保留，反正也不推进
    runFrame(s, { ...base, speed: 1, paused: true })
    expect(s.visSpeed).toBe(3)
  })

  it('三倍速下 hitFlash 的衰减速度是三分之一', () => {
    const s = fresh()
    s.visSpeed = 3
    s.towers[0].hitFlash = 0.4
    const before = s.towers[0].hitFlash
    for (let i = 0; i < 6; i++) stepGame(s, TICK)
    const decayed = before - s.towers[0].hitFlash
    // 6 tick = 0.1 模拟秒；÷3 倍速 → 衰减约 0.0333
    expect(Math.abs(decayed - 0.1 / 3)).toBeLessThan(0.005)
  })

  it('默认 1 倍速时行为与旧版一致', () => {
    const s = fresh()
    s.visSpeed = 1
    s.towers[0].hitFlash = 0.4
    const before = s.towers[0].hitFlash
    for (let i = 0; i < 6; i++) stepGame(s, TICK)
    expect(before - s.towers[0].hitFlash).toBeCloseTo(0.1, 5)
  })
})
