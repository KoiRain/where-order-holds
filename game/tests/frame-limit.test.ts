import { describe, expect, it } from 'vitest'
import { frameDelay, nextFrameDeadline } from '../src/game/loop'

describe('帧率上限', () => {
  it('无限制时不等待下一次显示器刷新回调', () => {
    expect(frameDelay(1, 0)).toBe(0)
  })

  it('有限档位按剩余目标间隔调度', () => {
    expect(frameDelay(0, 60)).toBeCloseTo(1000 / 60)
    expect(frameDelay(10, 60)).toBeCloseTo(1000 / 60 - 10)
    expect(frameDelay(20, 60)).toBe(0)
    expect(frameDelay(0, 144)).toBeCloseTo(1000 / 144)
  })
  it('定时器迟到时保持目标节拍，跳过过期帧位', () => {
    const interval = 1000 / 120
    expect(nextFrameDeadline(0, 2, 120)).toBeCloseTo(interval)
    expect(nextFrameDeadline(interval, 13, 120)).toBeCloseTo(2 * interval)
    expect(nextFrameDeadline(interval, 41, 120)).toBeCloseTo(5 * interval)
  })
})
