import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { composeTower } from '../src/core/parts'
import { LEVEL_STEPS } from '../src/core/upgrades'

const cfg = makeConfig('0-1', 'balanced')
const base = composeTower(cfg.parts).stats

describe('T9.5 平衡（T9.4 数据）', () => {
  it('基础塔 DPS > 0', () => {
    expect(base.damage).toBeGreaterThan(0)
    expect(base.interval).toBeGreaterThan(0)
    expect(base.damage / base.interval).toBeGreaterThan(0)
  })

  it('等级表攻击单调递增', () => {
    for (let i = 1; i < LEVEL_STEPS.length; i++) {
      expect(LEVEL_STEPS[i].damage).toBeGreaterThanOrEqual(LEVEL_STEPS[i - 1].damage)
    }
  })

  it('基础转向速度 > 0', () => {
    expect(base.turn).toBeGreaterThan(0)
  })

  it('基础射程与结构 > 0', () => {
    expect(base.range).toBeGreaterThan(0)
    expect(base.structure).toBeGreaterThan(0)
  })
})
