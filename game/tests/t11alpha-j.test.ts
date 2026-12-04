// T11α-j：潮长允许 0 秒（= 本关没有这个潮），以及演算的停止按钮。
import { describe, expect, it } from 'vitest'
import { tidePhaseIndexAt, tidePhaseNameAt } from '../src/core/sim'
import { flattenScheduleDay } from '../src/core/schedule'
import type { ScheduleDef, TideNode } from '../src/core/types'

const tide = (name: string, seconds: number, count = 1): TideNode => ({
  id: `t-${name}`,
  name,
  seconds,
  color: '#35c6a8',
  waves:
    seconds > 0
      ? [
          {
            id: `w-${name}`,
            label: `波次 1`,
            at: 0,
            batches: [
              { id: `b-${name}`, enemy: 'mote', count, mode: 'burst', groups: ['g0'] },
            ],
          },
        ]
      : [],
})

const scheduleWith = (tides: TideNode[]): ScheduleDef => ({
  days: [{ id: 'd1', name: '第 1 天', tides }],
})

describe('T11α-j · 潮长 0 秒', () => {
  it('0 秒的潮不占时间、不出怪；后面的潮从 0 秒开始', () => {
    const plan = flattenScheduleDay(scheduleWith([tide('潮前', 0), tide('涨潮', 10)]), 0, [])
    expect(plan).toHaveLength(1)
    expect(plan[0]!.at).toBe(0)
    expect(plan[0]!.batches).toHaveLength(1)
  })

  it('相位查找跳过 0 秒的潮', () => {
    const t = {
      total: 10,
      phases: [
        { name: '潮前', to: 0 },
        { name: '涨潮', to: 10 },
      ],
    }
    expect(tidePhaseIndexAt(t, 0)).toBe(1)
    expect(tidePhaseNameAt(t, 0)).toBe('涨潮')
  })

  it('全是 0 秒时当作没有潮汐，不崩', () => {
    const t = { total: 0, phases: [{ name: '潮前', to: 0 }, { name: '退潮', to: 0 }] }
    expect(tidePhaseIndexAt(t, 0)).toBe(-1)
    expect(tidePhaseNameAt(t, 0)).toBeNull()
  })
})
