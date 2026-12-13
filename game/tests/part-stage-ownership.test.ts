// T11.10.1：弹射塔九段归属在代码里落地（口径：塔防设定/60-弹射塔标准体系.md）
//
// 判定不读效果文字（会误判「结构：3 个口」这类拓扑描述），只看结构化机制：
//   burst/multishot/charge/haste → 动力；pierce/splash/chain/slow/mark/knock/split → 载体；
//   targeting/fireWhen → 基座；mine 暂不纳入（矿塔归属待拍板）。
import { describe, expect, it } from 'vitest'
import { STAGE_OWNER, STAGE_ORDER, mechanismOwnershipIssues, stageOwnershipIssues } from '../src/core/partRules6.mjs'

describe('T11.10.1 九段归属', () => {
  it('段顺序固定，每段都有唯一主人', () => {
    expect(STAGE_ORDER).toEqual(['目标', '瞄准', '开火', '装填', '发射', '飞行', '命中', '生效', '残留'])
    for (const stage of STAGE_ORDER) expect(['platform', 'power', 'carrier']).toContain(STAGE_OWNER[stage])
    // 基座管看见与转向，动力管节律与力度，载体管推出去之后
    expect(STAGE_OWNER['目标']).toBe('platform')
    expect(STAGE_OWNER['装填']).toBe('power')
    expect(STAGE_OWNER['生效']).toBe('carrier')
  })

  it('机制与轴相符时不报，缺主人轴时逐条报', () => {
    expect(mechanismOwnershipIssues(['carrier'], ['pierce', 'splash'])).toEqual([])
    expect(mechanismOwnershipIssues(['carrier'], ['burst'])).toEqual([{ mech: 'burst', owner: 'power' }])
    expect(mechanismOwnershipIssues(['power'], ['targeting'])).toEqual([{ mech: 'targeting', owner: 'platform' }])
    // 多轴件按机制各自核对
    expect(mechanismOwnershipIssues(['platform', 'power'], ['charge', 'targeting'])).toEqual([])
  })

  it('采集（mine）暂不纳入，免得把矿塔全标红', () => {
    expect(mechanismOwnershipIssues(['carrier'], ['mine'])).toEqual([])
  })

  it('文字体检会跳过构造台默认占位', () => {
    const base = { axes: ['platform'], effects: { 命中: { t: '单体命中' }, 生效: { t: '结构：2 个口 / 1 个附槽' } } }
    expect(stageOwnershipIssues(base)).toEqual([])
    const real = { axes: ['carrier'], effects: { 装填: { t: '每次连续发射 4 发' } } }
    expect(stageOwnershipIssues(real)).toEqual([{ stage: '装填', owner: 'power', field: 'effects' }])
  })
})
