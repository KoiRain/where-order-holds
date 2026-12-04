// T10.0.04：潮表可编辑 / 按天独立 / 旧关卡迁移。
//
// 只测纯数据与引擎的时间轴口径，不碰 React：
//   1. 旧关卡只有 `to`，时长按 `to - 上一段 to` 反推
//   2. 改一段时长，后面的段顺延，后面的时长不变
//   3. 增 / 删 / 拖动改顺序时，各段时长不被悄悄改写
//   4. 显式表的任意名字不会被强行补「潮前 / 退潮」
//   5. tunables 的 JSON 覆盖能还原成 LevelDef.dayPhases
//   6. 引擎第 1 天用第 1 张表，跨天换成第 2 张表

import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, normalizeTide, stepGame } from '../src/core/sim'
import {
  appendPhase,
  completePhases,
  fillDayTables,
  materializePhases,
  movePhase,
  parseDayPhases,
  phaseColor,
  phaseRanges,
  phaseSeconds,
  phaseStartTime,
  removePhase,
  samePhaseTables,
  serializeDayPhases,
  tideDefFromPhases,
  tideTotal,
  withPhaseSeconds,
} from '../src/core/tide'
import { applyLevelTunables, emptyTunables, setLevelOverride } from '../src/core/tunables'
import type { GameState, TidePhaseDef } from '../src/core/types'

const base: TidePhaseDef[] = [
  { name: '潮前', to: 20 },
  { name: '涨潮', to: 65 },
  { name: '满潮', to: 130 },
  { name: '退潮', to: 150 },
]

function run(s: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

describe('T10.0.04 潮表数据', () => {
  it('旧关卡只有 to：时长按上一段终点反推', () => {
    expect(base.map((_, i) => phaseSeconds(base[i], i === 0 ? 0 : base[i - 1].to))).toEqual([
      20, 45, 65, 20,
    ])
    expect(tideTotal(base)).toBe(150)
    expect(phaseRanges(base).map((r) => [r.from, r.to])).toEqual([
      [0, 20],
      [20, 65],
      [65, 130],
      [130, 150],
    ])
  })

  it('改一段时长：后面的段顺延，后面各自的时长不变', () => {
    const next = withPhaseSeconds(base, 1, 60)
    const ranges = phaseRanges(next)
    expect(ranges.map((r) => r.seconds)).toEqual([20, 60, 65, 20])
    expect(ranges.map((r) => r.from)).toEqual([0, 20, 80, 145])
    expect(tideTotal(next)).toBe(165)
  })

  it('增 / 删 / 拖动：各段时长不被改写，颜色跟着珠子走', () => {
    const materialized = materializePhases(base)
    const added = appendPhase(materialized, 2)
    expect(phaseRanges(added).map((r) => r.seconds)).toEqual([20, 45, 20, 65, 20])
    expect(added[2]?.name).toBe('新潮 1')

    const moved = movePhase(materialized, 0, 3)
    expect(moved.map((p) => p.name)).toEqual(['涨潮', '满潮', '退潮', '潮前'])
    expect(phaseRanges(moved).map((r) => r.seconds)).toEqual([45, 65, 20, 20])
    expect(moved.map((p) => phaseColor(p, moved.indexOf(p)))).toEqual([
      '#4a90e2',
      '#a0509e',
      '#c2415e',
      '#35c6a8',
    ])

    const removed = removePhase(materialized, 1)
    expect(removed.map((p) => p.name)).toEqual(['潮前', '满潮', '退潮'])
    expect(phaseRanges(removed).map((r) => r.seconds)).toEqual([20, 65, 20])
  })

  it('显式表的任意名字不会被强行补成潮前 / 退潮', () => {
    const custom = completePhases([
      { name: '起', seconds: 5, to: 5, id: 'a' },
      { name: '落', seconds: 7, to: 12, id: 'b' },
    ])
    expect(custom.map((p) => p.name)).toEqual(['起', '落'])
    const norm = normalizeTide(tideDefFromPhases(custom))
    expect(norm?.phases.map((p) => p.name)).toEqual(['起', '落'])
    expect(norm?.total).toBe(12)

    // 旧两段表仍然补 潮前 / 退潮，行为不变
    const legacy = normalizeTide({ total: 100, phases: [{ name: '涨潮', to: 40 }, { name: '满潮', to: 100 }] })
    expect(legacy?.phases.map((p) => p.name)).toEqual(['潮前', '涨潮', '满潮', '退潮'])
  })

  it('相位起点按名字找段：四段表也正确', () => {
    expect(phaseStartTime(base, 'rise')).toBe(20)
    expect(phaseStartTime(base, 'peak')).toBe(65)
    expect(phaseStartTime(base, 'ebb')).toBe(130)
  })

  it('JSON 覆盖：往返一致，坏数据返回 null', () => {
    const tables = [materializePhases(base), materializePhases(base).slice(0, 2)]
    const json = serializeDayPhases(tables)
    const back = parseDayPhases(json)
    expect(back).toEqual(tables)
    expect(parseDayPhrasesBad()).toBeNull()
    expect(parseDayPhases('[{"x":1}]')).toBeNull()
    expect(parseDayPhases('not json')).toBeNull()

    function parseDayPhrasesBad(): TidePhaseDef[][] | null {
      return parseDayPhases(JSON.stringify([{ name: 1 }]))
    }
  })

  it('samePhaseTables 只看名字 / 终点 / 颜色，忽略 id 与 seconds', () => {
    const a = [materializePhases(base)]
    const b = [materializePhases(base).map((p) => ({ ...p, id: `${p.id}-x` }))]
    expect(samePhaseTables(a, b)).toBe(true)
    b[0]![1]!.to += 1
    expect(samePhaseTables(a, b)).toBe(false)
  })

  it('fillDayTables：缺的天用最后一天补，天数至少 1', () => {
    const tables = fillDayTables([materializePhases(base)], 3, base)
    expect(tables).toHaveLength(3)
    expect(tables[2]?.[0]?.name).toBe('潮前')
    expect(fillDayTables([], 0, base)).toHaveLength(1)
  })
})

describe('T10.0.04 tunables / 引擎', () => {
  it('tide.days + tide.dayPhases 覆盖能还原成 LevelDef.dayPhases', () => {
    const raw = makeConfig('0-1', 'balanced').level
    const day2 = materializePhases([{ name: '长潮', seconds: 30, to: 30, id: 'x' }])
    let data = emptyTunables()
    data = setLevelOverride(data, raw.code, 'tide.days', 2)
    data = setLevelOverride(data, raw.code, 'tide.dayPhases', serializeDayPhases([materializePhases(base), day2]))
    const level = applyLevelTunables(raw, data)
    expect(level.days).toBe(2)
    expect(level.dayPhases).toHaveLength(2)
    expect(level.dayPhases?.[1]?.[0]?.name).toBe('长潮')
    expect(level.tide.phases.map((p) => p.name)).toEqual(['潮前', '涨潮', '满潮', '退潮'])
    expect(level.tide.total).toBe(150)
  })

  it('旧的「本关 → 潮汐」字段同步到按天表的第 1 天，不影响第 2 天', () => {
    const raw = makeConfig('0-1', 'balanced').level
    const day2 = materializePhases([{ name: '第二天', seconds: 12, to: 12, id: 'x' }])
    let data = emptyTunables()
    data = setLevelOverride(data, raw.code, 'tide.days', 2)
    data = setLevelOverride(data, raw.code, 'tide.dayPhases', serializeDayPhases([materializePhases(base), day2]))
    data = setLevelOverride(data, raw.code, 'tide.phase.1.to', 70)
    data = setLevelOverride(data, raw.code, 'tide.phase.1.name', '改过的涨潮')
    const level = applyLevelTunables(raw, data)
    expect(level.dayPhases?.[0]?.[1]?.to).toBe(70)
    expect(level.dayPhases?.[0]?.[1]?.name).toBe('改过的涨潮')
    expect(level.dayPhases?.[0]?.[1]?.seconds).toBeUndefined()
    expect(level.dayPhases?.[1]?.[0]?.name).toBe('第二天')
  })

  it('第 1 天用第 1 张表；跨天换成第 2 张表', () => {
    const cfg = structuredClone(makeConfig('0-1', 'balanced'))
    const d1 = materializePhases([{ name: '起', seconds: 4, to: 4, id: 'd1' }])
    const d2 = materializePhases([{ name: '落', seconds: 8, to: 8, id: 'd2' }])
    cfg.level.days = 2
    cfg.level.dayPhases = [d1, d2]
    const s = createGame(cfg)
    expect(s.days).toBe(2)
    expect(s.tide?.total).toBe(4)
    expect(s.tide?.phases[0]?.name).toBe('起')

    // 直接推过第 1 天末尾，触发 endDay
    s.time = 3.95
    run(s, 0.2)
    expect(s.day).toBe(2)
    expect(s.time).toBeLessThan(0.2)
    expect(s.tide?.total).toBe(8)
    expect(s.tide?.phases[0]?.name).toBe('落')
    // 单天老关卡仍然只读 cfg.level.tide，行为不变
    const old = createGame(makeConfig('0-1', 'balanced'))
    expect(old.days).toBe(1)
    expect(old.tide?.phases.map((p) => p.name)).toEqual(['潮前', '涨潮', '满潮', '退潮'])
  })
})
