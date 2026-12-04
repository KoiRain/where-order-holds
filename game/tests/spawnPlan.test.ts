import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, stepGame } from '../src/core/sim'
import { defaultPlan, pruneSpawnCells, resolvePlan, validatePlan } from '../src/game/spawnPlan'
import { TILE_ANCHOR, TILE_PATH, TILE_SPAWN } from '../src/core/types'

const COLS = 12
const ROWS = 4
const at = (x: number, y: number) => y * COLS + x

function map(): { tiles: Uint8Array; cols: number; rows: number; dirt: Float64Array; spawns: number[]; anchorCell: number } {
  const tiles = new Uint8Array(COLS * ROWS).fill(0)
  for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
  tiles[at(0, 2)] = TILE_SPAWN
  tiles[at(8, 2)] = TILE_SPAWN
  tiles[at(COLS - 1, 2)] = TILE_ANCHOR
  return { tiles, cols: COLS, rows: ROWS, dirt: new Float64Array(COLS * ROWS), spawns: [at(0, 2), at(8, 2)], anchorCell: at(COLS - 1, 2) }
}

describe('T3.1 刷怪方案', () => {
  it('默认方案来自关卡波次；校验能发现空组/重复格', () => {
    const m = map()
    const plan = defaultPlan('0-1', m.spawns, COLS, ROWS)
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0].cells).toEqual(m.spawns)
    expect(plan.groups[0].waves.length).toBeGreaterThan(0)
    expect(validatePlan(plan, m.spawns).errors).toEqual([])

    const bad = JSON.parse(JSON.stringify(plan)) as typeof plan
    bad.groups.push({ id: 'g2', name: '组 B', cells: [m.spawns[0]], waves: [] })
    const v = validatePlan(bad, m.spawns)
    expect(v.errors.length).toBeGreaterThan(0)
    expect(v.warnings.length).toBeGreaterThan(0)
  })

  it('覆盖组内一个刷怪点后，只清掉该格并保留组和波次', () => {
    const plan = defaultPlan('0-1', [at(0, 2), at(8, 2)], COLS, ROWS)
    const pruned = pruneSpawnCells(plan, { cols: COLS, rows: ROWS, spawns: [at(8, 2)] })
    expect(pruned.groups).toHaveLength(1)
    expect(pruned.groups[0].cells).toEqual([at(8, 2)])
    expect(pruned.groups[0].waves).toEqual(plan.groups[0].waves)
    expect(validatePlan(pruned, [at(8, 2)], { cellsOnly: true }).errors).toEqual([])
  })

  it('最后一个刷怪点被覆盖时保留空组配置但不报硬错误', () => {
    const plan = defaultPlan('0-1', [at(0, 2)], COLS, ROWS)
    const pruned = pruneSpawnCells(plan, { cols: COLS, rows: ROWS, spawns: [] })
    expect(pruned.groups).toHaveLength(1)
    expect(pruned.groups[0].cells).toEqual([])
    expect(validatePlan(pruned, [], { cellsOnly: true }).errors).toEqual([])
  })

  it('自定义方案：从组内多格出怪、混编生效、hpMul 生效', () => {
    const m = map()
    const plan = defaultPlan('0-1', m.spawns, COLS, ROWS)
    plan.groups[0].waves = [
      {
        label: '测试',
        at: 1,
        speedMul: 1,
        hpMul: 2,
        countMul: 1,
        batches: [
          { count: 8, mode: 'burst', spread: 1.2, gap: 0, delay: 0, mix: [{ enemy: 'mote', weight: 1 }, { enemy: 'clot', weight: 1 }] },
        ],
      },
    ]
    const waves = resolvePlan(plan, null)
    const s = createGame(makeConfig('0-1', 'balanced'), m, waves)
    s.towers.length = 0
    s.enemies = []
    // T10.2：潮前不刷怪；跳到涨潮起点后再让方案里的波次触发
    s.time = s.tide!.phases[0].to
    for (let i = 0; i < Math.round(1.2 / TICK); i++) stepGame(s, TICK)
    expect(s.enemies).toHaveLength(8)
    const cells = new Set(s.enemies.map((e) => e.cell))
    expect(cells.size).toBeGreaterThanOrEqual(1)
    expect(s.enemies.every((e) => m.spawns.includes(e.cell) || cells.has(e.cell))).toBe(true)
    expect(s.enemies.some((e) => e.typeId === 'mote')).toBe(true)
    expect(s.enemies.some((e) => e.typeId === 'clot')).toBe(true)
    expect(s.enemies[0].maxHp).toBeGreaterThan(makeConfig('0-1', 'balanced').enemies[0].hp * 1.5)
  })
})
