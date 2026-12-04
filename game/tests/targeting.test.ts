// 目标选择 / 开火条件。
// 2026-11-13 Terry 删掉了偏转镜/处决尺/守门闩，只留「重瞄锤」（先打血最多的）。
// 所以这里只验：重瞄锤的登记 + 取值集合合法；具体选目标的算法由 sim 的测试覆盖。

import { describe, it, expect } from 'vitest'
import table from '../src/data/parts6.json'
import { MECH6_BY_NAME } from '../src/core/sim'

const parts = (table as any).parts as any[]
const byName = (n: string) => parts.find((p) => p.name === n)

describe('T9.12 目标选择 / 开火条件', () => {
  it('重瞄锤登记为「先打血最多的」', () => {
    expect(byName('重瞄锤'), '重瞄锤不见了').toBeTruthy()
    expect((MECH6_BY_NAME as any)['重瞄锤']?.targeting).toBe('hp')
  })

  it('目标选择只允许四种取值', () => {
    const all = new Set(Object.values(MECH6_BY_NAME as any).map((m: any) => m?.targeting).filter(Boolean))
    for (const v of all) expect(['progress', 'near', 'far', 'anchor', 'hp', 'low']).toContain(v)
  })

  it('开火条件只允许四种取值', () => {
    const all = new Set(Object.values(MECH6_BY_NAME as any).map((m: any) => m?.fireWhen).filter(Boolean))
    for (const v of all) expect(['always', 'full', 'low', 'close']).toContain(v)
  })
})
