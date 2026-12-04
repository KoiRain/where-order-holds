// T10.0.06：波次排程真源（ScheduleDef）的持久化 / 回读校验 / 引擎接线。
//
// 六条底线：
//   1. 改完落盘、重读还在（值 + 由它算出的绝对时刻）
//   2. 第 2 天独立（只属于第 2 天的潮不会跑到第 1 天）
//   3. 一批绑多个组，引擎真的从两个刷怪格出怪
//   4. 旧关卡迁移只发生一次（第二次直接命中存档，结构不变）
//   5. 回读校验遇到坏值返回 false（界面才能走「未保存」）
//   6. 引擎按「当天」的潮表算绝对时刻

import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, stepGame } from '../src/core/sim'
import { flattenScheduleDay, scheduleFromLevel } from '../src/core/schedule'
import {
  loadOrMigrateSchedule,
  loadSchedule,
  saveSchedule,
  verifyScheduleReadback,
  type ScheduleStore,
} from '../src/game/spawnPlan'
import { TILE_ANCHOR, TILE_PATH, TILE_SPAWN } from '../src/core/types'
import type {
  BatchNode,
  DayNode,
  ScheduleDef,
  ScheduleGroupDef,
  TideNode,
  WaveNode,
} from '../src/core/types'

function memStore(): ScheduleStore & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v)
    },
    removeItem: (k) => {
      map.delete(k)
    },
  }
}

function wave(id: string, at: number, batches: BatchNode[] = []): WaveNode {
  return { id, label: `第 ${id} 波`, at, batches }
}

function tide(id: string, name: string, seconds: number, waves: WaveNode[] = []): TideNode {
  return { id, name, seconds, color: '#7fe6ff', waves }
}

function day(id: string, name: string, tides: TideNode[]): DayNode {
  return { id, name, tides }
}

function batch(id: string, groups: string[], count = 6): BatchNode {
  return { id, enemy: 'mote', count, mode: 'burst', interval: 0, spread: 0, groups }
}

function schedule(days: DayNode[]): ScheduleDef {
  return { days }
}

describe('T10.0.06 排程持久化', () => {
  it('1. 改完落盘、重读还在：第 1 天涨潮 20→35，波时刻顺延', () => {
    const store = memStore()
    const before = schedule([
      day('d1', '第 1 天', [
        tide('t-pre', '潮前', 20),
        tide('t-rise', '涨潮', 30, [wave('w1', 5, [batch('b1', ['g0'])])]),
      ]),
    ])
    // 改之前：20 + 5 = 25
    expect(flattenScheduleDay(before, 0).map((e) => e.at)).toEqual([25])

    before.days[0]!.tides[0]!.seconds = 35
    const saved = saveSchedule('0-1', before, store)
    expect(saved.ok).toBe(true)

    const loaded = loadSchedule('0-1', store)
    expect(loaded).not.toBeNull()
    expect(loaded!.days[0]!.tides[0]!.seconds).toBe(35)
    // 重读出来的结构仍然算出 35 + 5 = 40
    expect(flattenScheduleDay(loaded!, 0).map((e) => e.at)).toEqual([40])
  })

  it('2. 第 2 天独立：只属于第 2 天的潮，存读一轮后不会串到第 1 天', () => {
    const store = memStore()
    const s = schedule([
      day('d1', '第 1 天', [tide('t1', '涨潮', 10, [wave('w1', 1)]), tide('t2', '满潮', 10)]),
      day('d2', '第 2 天', [tide('t3', '涨潮', 10), tide('t4', '第二天的独有潮', 20)]),
    ])
    expect(saveSchedule('0-1', s, store).ok).toBe(true)
    const loaded = loadSchedule('0-1', store)!
    expect(loaded.days).toHaveLength(2)
    expect(loaded.days[0]!.tides.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(loaded.days[1]!.tides.map((t) => t.id)).toEqual(['t3', 't4'])
    expect(loaded.days[0]!.tides.some((t) => t.name === '第二天的独有潮')).toBe(false)
    expect(loaded.days[1]!.tides.some((t) => t.name === '第二天的独有潮')).toBe(true)
  })

  it('3. 多组批次真出怪：一批绑 g0、g1，跑 3 秒两个刷怪格都出现过怪', () => {
    const COLS = 12
    const ROWS = 4
    const at = (x: number, y: number): number => y * COLS + x
    const tiles = new Uint8Array(COLS * ROWS).fill(0)
    for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
    const spawnA = at(0, 2)
    const spawnB = at(8, 2)
    tiles[spawnA] = TILE_SPAWN
    tiles[spawnB] = TILE_SPAWN
    const anchorCell = at(COLS - 1, 2)
    tiles[anchorCell] = TILE_ANCHOR
    const map = {
      tiles,
      cols: COLS,
      rows: ROWS,
      dirt: new Float64Array(COLS * ROWS),
      spawns: [spawnA, spawnB],
      anchorCell,
    }

    const s = schedule([
      day('d1', '第 1 天', [
        tide('t1', '涨潮', 30, [wave('w1', 0, [batch('b1', ['g0', 'g1'], 120)])]),
      ]),
    ])
    const groups: ScheduleGroupDef[] = [
      { id: 'g0', cells: [spawnA] },
      { id: 'g1', cells: [spawnB] },
    ]
    const game = createGame(makeConfig('0-1', 'balanced'), map, undefined, undefined, {
      schedule: s,
      groups,
    })
    expect(flattenScheduleDay(s, 0, groups)[0]!.batches[0]!.cells.sort((a, b) => a - b)).toEqual(
      [spawnA, spawnB].sort((a, b) => a - b),
    )
    for (let i = 0; i < Math.ceil(3 / TICK); i++) stepGame(game, TICK)

    // `recent[0]` 是出生格：跑 3 秒后怪已经离开出生格，不能用当前 cell 判断
    const used = new Set(game.enemies.map((e) => e.recent[0]))
    expect(used.has(spawnA)).toBe(true)
    expect(used.has(spawnB)).toBe(true)
  })

  it('4. 旧关卡迁移只发生一次：第二次读直接命中存档，结构不再变化', () => {
    const store = memStore()
    let migrations = 0
    const migrate = (): ScheduleDef => {
      migrations += 1
      return scheduleFromLevel(makeConfig('0-1', 'balanced').level)
    }

    const first = loadOrMigrateSchedule('0-1', migrate, store)
    expect(first.migrated).toBe(true)
    expect(migrations).toBe(1)
    expect(first.save.ok).toBe(true)

    const second = loadOrMigrateSchedule('0-1', migrate, store)
    expect(second.migrated).toBe(false)
    expect(migrations).toBe(1)
    expect(second.schedule).toEqual(first.schedule)

    // 存读一轮后结构完全一致（幂等）
    expect(loadSchedule('0-1', store)).toEqual(first.schedule)
  })

  it('5. 回读校验失败会报错：count 被写成 null 时返回 false', () => {
    const s = schedule([
      day('d1', '第 1 天', [
        tide('t1', '涨潮', 10, [wave('w1', 0, [batch('b1', ['g0'])])]),
      ]),
    ])
    const corrupted = JSON.parse(JSON.stringify(s)) as ScheduleDef
    // 模拟存储写坏 / 被别的脚本改坏
    ;(corrupted.days[0]!.tides[0]!.waves[0]!.batches[0] as unknown as { count: unknown }).count = null
    const direct = verifyScheduleReadback(s, corrupted)
    expect(direct.ok).toBe(false)
    expect(direct.errors.length).toBeGreaterThan(0)

    // 写盘后回读发现坏值 → saveSchedule 也必须报错（界面走「未保存」）
    const badStore = memStore()
    const originalSet = badStore.setItem.bind(badStore)
    badStore.setItem = (k, v): void => {
      originalSet(k, v.replace(/"count":\d+/, '"count":null'))
    }
    const res = saveSchedule('0-1', s, badStore)
    expect(res.ok).toBe(false)
    expect(res.errors.some((e) => e.includes('数量'))).toBe(true)
  })

  it('6. 引擎按当天潮表算时刻：第 2 天潮更长，同一波绝对时刻按第 2 天算', () => {
    const s = schedule([
      day('d1', '第 1 天', [
        tide('t1', '涨潮', 10, [wave('w1', 5, [batch('b1', ['g0'])])]),
      ]),
      day('d2', '第 2 天', [
        tide('t2a', '潮前', 20),
        tide('t2', '涨潮', 10, [wave('w2', 5, [batch('b2', ['g0'])])]),
      ]),
    ])
    expect(flattenScheduleDay(s, 0).map((e) => e.at)).toEqual([5])
    expect(flattenScheduleDay(s, 1).map((e) => e.at)).toEqual([25])

    // 跨天：第 1 天 10 秒走完 → 第 2 天的 planWaves 用第 2 天的潮表重算
    const game = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, undefined, {
      schedule: s,
      groups: [{ id: 'g0', cells: [] }],
    })
    expect(game.planWaves.map((e) => e.at)).toEqual([5])
    game.time = 9.99
    stepGame(game, TICK)
    expect(game.day).toBe(2)
    expect(game.planWaves.map((e) => e.at)).toEqual([25])
  })
})
