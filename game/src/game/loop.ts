// 主循环的推进决策（纯逻辑，不碰 DOM / React）。
//
// 抽出来是为了能真的测「暂停时模拟不推进」：
// 以前这段判断埋在 requestAnimationFrame 的回调里，测试只能假装它是对的。

import { TICK, stepGame } from '../core/sim'
import type { GameState, Phase } from '../core/types'

/** 一帧最多补多少步：掉帧/切标签页回来时别一口气跑几秒 */
/**
 * 一帧最多补多少步。
 *
 * 上限要容得下最高倍率（10×）：16ms 一帧 × 10 倍 = 10 步，加上掉帧的余量，
 * 取 32 —— 不然高倍速下会"追不上"，看起来像掉帧。
 */
export const MAX_STEPS = 32

export type FpsLimit = 0 | 30 | 60 | 90 | 120 | 144

export function frameDelay(elapsed: number, fpsLimit: FpsLimit): number {
  return fpsLimit === 0 ? 0 : Math.max(0, 1000 / fpsLimit - Math.max(0, elapsed))
}

/** Keep a fixed cadence even when a browser timer wakes a little late. Skip missed slots. */
export function nextFrameDeadline(previous: number, now: number, fpsLimit: Exclude<FpsLimit, 0>): number {
  const interval = 1000 / fpsLimit
  const next = previous + interval
  if (next > now) return next
  return next + (Math.floor((now - next) / interval) + 1) * interval
}

export interface FrameInput {
  paused: boolean
  /** 设置 / 关于这类全屏弹窗开着 */
  overlayPaused: boolean
  /** 调试模式（编辑时模拟也不推进） */
  editing: boolean
  /**
   * `/stop`：世界冻结（敌人不动、塔不开火、时间不累积），
   * 但界面不锁 —— 建造 / 升级 / 装配照常。
   *
   * 可选：既有测试的 FrameInput 字面量没有这一项，缺省 = 没停。
   */
  stopped?: boolean
  speed: number
  /** 距上一帧的秒数 */
  dt: number
  /** 上一帧剩下的时间 */
  acc: number
  /** 不传 = 按 state.phase 算 */
  phase?: Phase
}

/** 这一帧要推几个 TICK，以及剩下的欠账 */
export function planFrame(i: FrameInput & { phase: Phase }): { steps: number; acc: number } {
  // stopped：和 paused 一样不推进、不留欠账（否则恢复时会一口气补帧），
  // 但**不**顺带锁界面 —— 这是 `/stop` 与暂停的本质区别。
  if (i.paused || i.overlayPaused || i.editing || i.stopped || i.phase !== 'running') {
    return { steps: 0, acc: 0 }
  }
  let acc = i.acc + Math.max(0, i.dt) * Math.max(0, i.speed)
  let steps = 0
  while (acc >= TICK && steps < MAX_STEPS) {
    steps++
    acc -= TICK
  }
  if (steps >= MAX_STEPS) acc = 0
  return { steps, acc }
}

/**
 * T10.0.10b：方向键调速（↑ 加一档 / ↓ 减一档）。
 *
 * 图编模式 1~10（要快速看一波怪怎么走），对局沿用 1~3。
 * 只处理整数档；不碰 Shift+1/2/3 的既有快捷键。
 */
export function bumpSpeed(current: number, delta: number, editing: boolean): number {
  const max = editing ? 10 : 3
  const base = Math.min(max, Math.max(1, Math.round(Number.isFinite(current) ? current : 1)))
  return Math.min(max, Math.max(1, base + delta))
}

/** 空格与 HUD 共用倍率档位；一次按键只换一档。 */
export function cycleSpeed(current: number, editing = false): number {
  return Number.isInteger(current) && current >= 1 && current < (editing ? 10 : 3) ? current + 1 : 1
}

/** 推进 n 个 TICK */
export function advance(state: GameState, steps: number): void {
  for (let k = 0; k < steps; k++) stepGame(state, TICK)
}

/** 一帧：算步数 + 推进，返回新的欠账 */
export function runFrame(state: GameState, i: FrameInput): { steps: number; acc: number } {
  // T10.2：等「部署完毕」时和 /stop 一样冻结世界（但界面照常可操作）。
  // 放在这里而不是 stepGame 里，是为了不留下欠账 —— 部署后不会一口气补帧。
  const stopped = i.stopped === true || state.deployPending === true
  const plan = planFrame({ ...i, stopped, phase: i.phase ?? state.phase })
  // 告诉模拟层现在几倍速：纯视觉计时（受击闪红等）据此换算成真实时间
  // 真实倍率（可能是 0.5 慢放）：终局演出按它换算成真实时间。
  // 每帧都写 —— 慢放时可能好几帧才走一步，那几步的倍率也得是对的。
  state.speedFactor = Math.max(0.1, i.speed)
  if (plan.steps > 0) state.visSpeed = Math.max(1, i.speed)
  advance(state, plan.steps)
  return plan
}
