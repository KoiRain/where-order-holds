// T10.0.05：波次系统数据层（天 → 潮 → 波 → 批）。
//
// 这一组只测纯数据与引擎接线，不碰 React：
//   1. 旧关卡 0-1 迁移：三波落进覆盖它的潮，批次组 id 保留
//   2. 改某潮 seconds：它后面的潮整体顺延，前面的潮不动，同潮内相对 at 不变
//   3. 拖动潮顺序：绝对时刻按新顺序重算
//   4. 第 2 天用自己的 tides；改第 2 天不影响第 1 天
//   5. 一批绑两个组：两个组都可出怪
//   6. validateSchedule 七类问题各一个，path 指到正确节点

import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, stepGame } from '../src/core/sim'
import {
  daySeconds,
  flattenScheduleDay,
  scheduleFromLevel,
  scheduleFromPlan,
  tideStarts,
  validateSchedule,
} from '../src/core/schedule'
import { defaultPlan } from '../src/game/spawnPlan'
import {
  TILE_ANCHOR,
  TILE_PATH,
  TILE_SPAWN,
  type BatchNode,
  type DayNode,
  type ScheduleDef,
  type TideNode,
  type WaveNode,
} from '../src/core/types'

const at = (x: number, y: number, cols: number): number => y * cols + x

function mkBatch(patch: Partial<BatchNode> = {}): BatchNode {
  return { id: 'b1', enemy: 'mote', count: 1, groups: ['g0'], ...patch }
}

function mkWave(id: string, atSec: number, patch: Partial<WaveNode> = {}): WaveNode {
  return {
    id,
    label: `波次 ${id}`,
    at: atSec,
    batches: [mkBatch({ id: `${id}-b1` })],
    ...patch,
  }
}

function mkTide(id: string, seconds: number, waves: WaveNode[], name = id): TideNode {
  return { id, name, seconds, color: '#4a90e2', waves }
}

function mkDay(id: string, tides: TideNode[]): DayNode {
  return { id, name: id, tides }
}

function scheduleOfDays(days: DayNode[]): ScheduleDef {
  return { days }
}

function eventsOf(schedule: ScheduleDef, dayIndex = 0): ReturnType<typeof flattenScheduleDay> {
  return flattenScheduleDay(schedule, dayIndex)
}

describe('T10.0.05 旧关卡迁移', () => {
  it('0-1 迁移后三波都落在正确的潮里，批次组 id 保留', () => {
    const level = makeConfig('0-1', 'balanced').level
    const schedule = scheduleFromLevel(level)
    expect(schedule.days).toHaveLength(1)

    const day = schedule.days[0]!
    expect(day.tides.map((t) => t.name)).toEqual(['潮前', '涨潮', '满潮', '退潮'])

    // T10.0.06：名字里点了潮名的优先按名字归潮，名字对不上才按 at 落点。
    // 「第 1 波 · 涨潮」at=0，但名字写着涨潮 → 落进涨潮（相对 at 被夹到 0，绝对 20）。
    const byTide = day.tides.map((t) => t.waves.map((w) => w.label))
    expect(byTide[0]).toEqual([])
    expect(byTide[1]).toEqual(['第 1 波 · 涨潮'])
    expect(byTide[2]).toEqual(['第 2 波 · 满潮', '第 3 波 · 终潮'])
    expect(byTide[3]).toEqual([])

    // 相对本潮起点
    expect(day.tides[1]!.waves[0]!.at).toBe(0)
    expect(day.tides[2]!.waves[0]!.at).toBe(0)
    expect(day.tides[2]!.waves[1]!.at).toBe(45)

    // 三波 × 每波两批；旧关卡没有组 id，统一落到默认组 g0
    const allBatches = day.tides.flatMap((t) => t.waves.flatMap((w) => w.batches))
    expect(allBatches).toHaveLength(6)
    expect(allBatches.every((b) => b.groups.length === 1 && b.groups[0] === 'g0')).toBe(true)

    // 摊平后的绝对时刻：按名字归潮后，第 1 波从涨潮起点 20 秒开始
    expect(eventsOf(schedule).map((e) => e.at)).toEqual([20, 65, 110])
  })

  it('名字优先：at 落在别的潮，但波名点名胜过秒数落点', () => {
    const level = structuredClone(makeConfig('0-1', 'balanced').level)
    level.spawn = [
      {
        label: '第 1 波 · 满潮',
        name: '满潮',
        at: 0,
        groups: [{ enemy: 'mote', count: 3, mode: 'burst', interval: 0, delay: 0 }],
      },
      {
        label: '第 2 波 · 没写潮名',
        name: '没写潮名',
        at: 45,
        groups: [{ enemy: 'mote', count: 2, mode: 'burst', interval: 0, delay: 0 }],
      },
    ]
    const day = scheduleFromLevel(level).days[0]!
    const byTide = day.tides.map((t) => t.waves.map((w) => w.label))
    // 名字写着满潮 → 归满潮（即使 at=0 本该是潮前）
    expect(byTide[0]).toEqual([])
    // 名字对不上 → 按 at=45 落进涨潮（20..65），相对 at = 25
    expect(byTide[1]).toEqual(['第 2 波 · 没写潮名'])
    expect(byTide[2]).toEqual(['第 1 波 · 满潮'])
    expect(byTide[3]).toEqual([])
    expect(day.tides[1]!.waves[0]!.at).toBe(25)
    // 名字命中的那条：相对 at 被夹到 0（它本来排在涨潮起点之前）
    expect(day.tides[2]!.waves[0]!.at).toBe(0)
  })

  it('旧调试方案迁移：每个批次的组 id 保留为原组 id', () => {
    const plan = defaultPlan('0-1', [1, 2], 12, 4)
    plan.groups.push({
      id: 'g-extra',
      name: '组 B',
      cells: [3],
      waves: [
        {
          label: '自定义波',
          at: 70,
          speedMul: 1,
          hpMul: 1,
          countMul: 1,
          batches: [{ count: 4, mode: 'burst', gap: 2, delay: 1, enemy: 'clot' }],
        },
      ],
    })
    const schedule = scheduleFromPlan(plan, { tide: makeConfig('0-1', 'balanced').level.tide })
    const groupIds = new Set(
      schedule.days[0]!.tides.flatMap((t) => t.waves.flatMap((w) => w.batches.flatMap((b) => b.groups))),
    )
    expect(groupIds).toEqual(new Set(['g0', 'g-extra']))
  })
})

describe('T10.0.05 时间轴', () => {
  it('改某潮 seconds：后面各潮的波整体顺延，前面的潮不动，同潮内相对 at 不变', () => {
    const schedule = scheduleOfDays([
      mkDay('d1', [
        mkTide('t-a', 10, [mkWave('w-a', 2)]),
        mkTide('t-b', 30, [mkWave('w-b', 5)]),
        mkTide('t-c', 8, [mkWave('w-c', 1)]),
      ]),
    ])
    expect(eventsOf(schedule).map((e) => e.at)).toEqual([2, 15, 41])

    schedule.days[0]!.tides[1]!.seconds = 40

    // 同潮内：相对 at 不动（绝对起点也没变，仍是 10+5）
    expect(schedule.days[0]!.tides[1]!.waves[0]!.at).toBe(5)
    // 前面的潮不受影响；后面的潮整体 +10
    expect(eventsOf(schedule).map((e) => e.at)).toEqual([2, 15, 51])
  })

  it('拖动潮顺序后，各潮内波的绝对时刻按新顺序重算', () => {
    const schedule = scheduleOfDays([
      mkDay('d1', [
        mkTide('t-a', 10, [mkWave('w-a', 2)]),
        mkTide('t-b', 20, [mkWave('w-b', 2)]),
        mkTide('t-c', 5, [mkWave('w-c', 2)]),
      ]),
    ])
    expect(eventsOf(schedule).map((e) => e.at)).toEqual([2, 12, 32])

    // 把最后一个潮拖到最前
    const tides = schedule.days[0]!.tides
    tides.unshift(tides.pop()!)

    // 新顺序：t-c 0 起、t-a 5 起、t-b 15 起
    expect(eventsOf(schedule).map((e) => e.at)).toEqual([2, 7, 17])
    // 每个波仍留在自己的潮里
    expect(flattenScheduleDay(schedule, 0).map((e) => e.label)).toEqual([
      '波次 w-c',
      '波次 w-a',
      '波次 w-b',
    ])
  })

  it('拖潮段右边界：改一段秒数后，后面各潮起点顺延、当天总时长跟着变', () => {
    const day = mkDay('d1', [
      mkTide('t-a', 10, [mkWave('w-a', 1)]),
      mkTide('t-b', 20, [mkWave('w-b', 2)]),
      mkTide('t-c', 30, []),
    ])
    expect(tideStarts(day.tides)).toEqual([0, 10, 30])
    expect(daySeconds(day)).toBe(60)
    expect(eventsOf(scheduleOfDays([day])).map((e) => e.at)).toEqual([1, 12])

    // 拖第一段右边界：10s → 15s
    day.tides[0]!.seconds = 15

    // 本潮起点不动；后面两潮各顺延 5 秒；总时长跟着 +5
    expect(tideStarts(day.tides)).toEqual([0, 15, 35])
    expect(daySeconds(day)).toBe(65)
    expect(eventsOf(scheduleOfDays([day])).map((e) => e.at)).toEqual([1, 17])
  })

  it('第 2 天用自己的 tides；改第 2 天不影响第 1 天', () => {
    const schedule = scheduleOfDays([
      mkDay('d1', [mkTide('t1', 10, [mkWave('w1', 0)])]),
      mkDay('d2', [
        mkTide('t2a', 5, []),
        mkTide('t2b', 10, [mkWave('w2', 1)]),
      ]),
    ])
    const day1Before = eventsOf(schedule, 0)
    expect(day1Before.map((e) => e.at)).toEqual([0])
    expect(eventsOf(schedule, 1).map((e) => e.at)).toEqual([6])

    schedule.days[1]!.tides[0]!.seconds = 15

    expect(eventsOf(schedule, 0)).toEqual(day1Before)
    expect(eventsOf(schedule, 1).map((e) => e.at)).toEqual([16])
  })

  it('引擎接线：第 1 天用第 1 天的潮，跨天换成第 2 天自己的潮', () => {
    const schedule = scheduleOfDays([
      mkDay('d1', [mkTide('t1', 10, [])]),
      mkDay('d2', [
        mkTide('t2a', 5, []),
        mkTide('t2b', 10, []),
      ]),
    ])
    const cfg = structuredClone(makeConfig('0-1', 'balanced'))
    const s = createGame(cfg, undefined, undefined, undefined, { schedule, groups: [] })
    expect(s.days).toBe(2)
    expect(s.tide?.total).toBe(10)
    expect(s.planWaves).toHaveLength(0)
    expect(s.waves).toHaveLength(0)

    s.time = 9.99
    stepGame(s, TICK)
    expect(s.day).toBe(2)
    expect(s.tide?.total).toBe(15)
  })
})

describe('T10.0.05 批次绑定多个组', () => {
  it('一批绑两个组：可出怪格是两组并集，两个组都真的出怪', () => {
    const COLS = 12
    const ROWS = 4
    const tiles = new Uint8Array(COLS * ROWS).fill(0)
    for (let x = 0; x < COLS; x++) tiles[at(x, 2, COLS)] = TILE_PATH
    const spawnA = at(0, 2, COLS)
    const spawnB = at(8, 2, COLS)
    tiles[spawnA] = TILE_SPAWN
    tiles[spawnB] = TILE_SPAWN
    const anchorCell = at(COLS - 1, 2, COLS)
    tiles[anchorCell] = TILE_ANCHOR
    const map = {
      tiles,
      cols: COLS,
      rows: ROWS,
      dirt: new Float64Array(COLS * ROWS),
      spawns: [spawnA, spawnB],
      anchorCell,
    }

    const wave = mkWave('w1', 0, {
      batches: [
        {
          id: 'b1',
          enemy: 'mote',
          count: 80,
          mode: 'burst',
          spread: 0,
          interval: 0,
          groups: ['g1', 'g2'],
        },
      ],
    })
    const schedule = scheduleOfDays([mkDay('d1', [mkTide('t1', 30, [wave], '涨潮')])])
    const groups = [
      { id: 'g1', cells: [spawnA] },
      { id: 'g2', cells: [spawnB] },
    ]

    // 摊平：两组的格子都在
    const [event] = flattenScheduleDay(schedule, 0, groups)
    expect(event).toBeDefined()
    expect(event!.batches[0]!.cells.sort()).toEqual([spawnA, spawnB].sort())

    // 引擎：从这批里出怪，两个组各自的刷怪格都出现过
    const cfg = structuredClone(makeConfig('0-1', 'balanced'))
    const s = createGame(cfg, map, undefined, undefined, { schedule, groups })
    expect(s.planWaves[0]?.batches[0]?.cells.sort()).toEqual([spawnA, spawnB].sort())
    stepGame(s, TICK)
    const used = new Set(s.enemies.map((e) => e.cell))
    expect(s.enemies.length).toBeGreaterThan(0)
    expect(used.has(spawnA)).toBe(true)
    expect(used.has(spawnB)).toBe(true)
  })
})

describe('T10.0.05 validateSchedule', () => {
  it('七类问题各一个，path 指到正确节点', () => {
    const goodWave = mkWave('w1', 0, { batches: [mkBatch({ id: 'b1', groups: ['g1'] })] })
    const validTide = () => mkTide('t1', 10, [goodWave])

    // 1. 某天没有潮（警告）
    const noTide = validateSchedule(scheduleOfDays([mkDay('d-empty', [])]))
    expect(noTide).toContainEqual({ level: 'warn', path: ['day', 'd-empty'], message: '这一天没有潮' })

    // 2. 某潮没有波（警告）
    const noWave = validateSchedule(scheduleOfDays([mkDay('d1', [mkTide('t-empty', 10, [])])]))
    expect(noWave).toContainEqual({
      level: 'warn',
      path: ['day', 'd1', 'tide', 't-empty'],
      message: '「t-empty」没有波',
    })

    // 3. 波 at 超出所属潮时长（警告）
    const lateWave = mkWave('w-late', 12)
    const late = validateSchedule(
      scheduleOfDays([mkDay('d1', [mkTide('t1', 10, [lateWave], '短潮')])]),
    )
    expect(late).toContainEqual({
      level: 'warn',
      path: ['day', 'd1', 'tide', 't1', 'wave', 'w-late'],
      message: '「波次 w-late」的 at=12 超出「短潮」的 10 秒',
    })

    // 4. 批次数量 <= 0（错误）
    const zero = mkWave('w-zero', 0, {
      batches: [mkBatch({ id: 'b-zero', count: 0, groups: ['g1'] })],
    })
    const zeroIssue = validateSchedule(
      scheduleOfDays([mkDay('d1', [mkTide('t1', 10, [zero])])]),
      ['g1'],
    )
    expect(zeroIssue).toContainEqual({
      level: 'error',
      path: ['day', 'd1', 'tide', 't1', 'wave', 'w-zero', 'batch', 'b-zero'],
      message: '批次数量必须大于 0（当前 0）',
    })

    // 5. 已绑定刷怪组的波次里，单独漏绑的批次报错。全波未绑定可暂存草稿。
    const noGroup = mkWave('w-nogroup', 0, {
      batches: [mkBatch({ id: 'b-nogroup', groups: [] }), mkBatch({ id: 'b-group', groups: ['g1'] })],
    })
    const noGroupIssue = validateSchedule(
      scheduleOfDays([mkDay('d1', [mkTide('t1', 10, [noGroup])])]),
      ['g1'],
    )
    expect(noGroupIssue).toContainEqual({
      level: 'error',
      path: ['day', 'd1', 'tide', 't1', 'wave', 'w-nogroup', 'batch', 'b-nogroup'],
      message: '批次没有绑定任何刷怪组',
    })

    expect(validateSchedule(scheduleOfDays([mkDay('d1', [mkTide('t1', 10, [{ ...noGroup, batches: noGroup.batches.slice(0, 1) }])])]), ['g1'])).toEqual([])

    // 6. 批次引用了不存在的组 id（错误）
    const ghost = mkWave('w-ghost', 0, {
      batches: [mkBatch({ id: 'b-ghost', groups: ['g-ghost'] })],
    })
    const ghostIssue = validateSchedule(
      scheduleOfDays([mkDay('d1', [mkTide('t1', 10, [ghost])])]),
      ['g1'],
    )
    expect(ghostIssue).toContainEqual({
      level: 'error',
      path: ['day', 'd1', 'tide', 't1', 'wave', 'w-ghost', 'batch', 'b-ghost'],
      message: '批次引用了不存在的组 id：g-ghost',
    })

    // 7. id 重复（错误）：两个天同 id
    const dup = validateSchedule(scheduleOfDays([mkDay('d-dup', [validTide()]), mkDay('d-dup', [])]))
    expect(dup).toContainEqual({
      level: 'error',
      path: ['day', 'd-dup'],
      message: '天 id 重复：d-dup',
    })

    // 干净的一份不该有 error
    const clean = validateSchedule(scheduleOfDays([mkDay('d1', [validTide()])]), ['g1'])
    expect(clean.filter((i) => i.level === 'error')).toEqual([])
  })
})
