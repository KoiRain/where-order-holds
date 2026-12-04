import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  TICK,
  stepGame,
  createGame,
  placeTower,
  spawnEnemiesAt,
} from '../src/core/sim'
import {
  buildCostField,
  cellId,
  costFieldBuilds,
  getCostField,
  makeLayer,
  resetCostFieldCache,
} from '../src/core/pathfinding'
import { TILE_ANCHOR, TILE_EMPTY, TILE_PATH, TILE_SPAWN } from '../src/core/types'
import type { MapData } from '../src/core/types'

const COLS = 16
const ROWS = 5
const at = (x: number, y: number) => y * COLS + x

/** T5：路径终点是「锚相邻格」（序锚本身不可通行） */
const endsNextToAnchor = (s: { cols: number; anchorCell: number }, cell: number): boolean => {
  const ax = s.anchorCell % s.cols
  const ay = Math.floor(s.anchorCell / s.cols)
  return Math.abs((cell % s.cols) - ax) + Math.abs(Math.floor(cell / s.cols) - ay) === 1
}

/** 16×5，两条分支 16 / 20 格 */
function branchMap(): MapData {
  const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
  for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
  for (let x = 4; x <= 12; x++) tiles[at(x, 0)] = TILE_PATH
  tiles[at(4, 1)] = TILE_PATH
  tiles[at(12, 1)] = TILE_PATH
  tiles[at(0, 2)] = TILE_SPAWN
  tiles[at(COLS - 1, 2)] = TILE_ANCHOR
  return {
    cols: COLS,
    rows: ROWS,
    tiles,
    dirt: new Float64Array(COLS * ROWS),
    spawns: [at(0, 2)],
    anchorCell: at(COLS - 1, 2),
  }
}

function makeWithMap(map: MapData) {
  const s = createGame(makeConfig('0-1', 'balanced'), { ...map, noInitialTower: true })
  s.towers.length = 0
  s.enemies = []
  return s
}

describe('T4-1 无环', () => {
  it('任何一条 plan 都不含重复格（结构上由 seen + 兜底保证）', () => {
    const s = makeWithMap(branchMap())
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 50, s.spawns[0])
    expect(s.enemies.length).toBe(200)
    for (const e of s.enemies) {
      expect(new Set(e.path).size).toBe(e.path.length)
    }
  })
})

describe('T4-2 执行层代价单调', () => {
  it('沿 costField.next 走，代价单调不增并到锚', () => {
    const s = makeWithMap(branchMap())
    const f = s.baseCost
    for (let i = 0; i < s.tiles.length; i++) {
      if (!Number.isFinite(f.cost[i]) || i === s.anchorCell) continue
      let cur = i
      let guard = 0
      while (cur !== s.anchorCell && guard++ < 100) {
        const nxt = f.next[cur]
        expect(nxt).toBeGreaterThanOrEqual(0)
        expect(f.cost[nxt]).toBeLessThanOrEqual(f.cost[cur] + 1e-3)
        cur = nxt
      }
      expect(cur).toBe(s.anchorCell)
    }
  })
})

describe('T4-3 必达', () => {
  it('每条 plan 都停在序锚相邻格', () => {
    const s = makeWithMap(branchMap())
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 20, s.spawns[0])
    for (const e of s.enemies) {
      expect(endsNextToAnchor(s, e.path[e.path.length - 1])).toBe(true)
    }
  })
})

describe('T4-4 长度上界', () => {
  it('path.length <= cost[start]*1.6+12', () => {
    const s = makeWithMap(branchMap())
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 20, s.spawns[0])
    for (const e of s.enemies) {
      const bound = Math.floor(s.baseCost.cost[e.path[0]] * 1.6 + 12)
      expect(e.path.length).toBeLessThanOrEqual(bound)
    }
  })
})

describe('自动分流与手绘权重', () => {
  it('不标岔口也能自动分流', () => {
    const s = makeWithMap(branchMap())
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const paths = new Set(s.enemies.map((e) => e.path.join(',')))
    expect(paths.size).toBe(2)
  })

  it('标了岔口 → 按权重分成两条', () => {
    const map = branchMap()
    map.junctions = [
      {
        id: 1,
        groups: [
          { cells: [at(4, 1)], weight: 1 }, // 走上路
          { cells: [at(5, 2)], weight: 1 }, // 继续走主路
        ],
      },
    ]
    const s = makeWithMap(map)
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const upper = s.enemies.filter((e) => e.path.some((c) => Math.floor(c / COLS) <= 1)).length
    expect(upper).toBeGreaterThanOrEqual(8)
    expect(s.enemies.length - upper).toBeGreaterThanOrEqual(8)
  })
})

describe('T4-6 不横跳', () => {
  it('plan 里不存在 A→B→A', () => {
    const s = makeWithMap(branchMap())
    for (let i = 0; i < 3; i++) spawnEnemiesAt(s, 'mote', 40, s.spawns[0])
    for (const e of s.enemies) {
      for (let k = 2; k < e.path.length; k++) expect(e.path[k]).not.toBe(e.path[k - 2])
    }
  })
})

describe('T4-7 死胡同', () => {
  it('带死胡同支路的地图，所有 plan 仍到锚、不重复、fails 不超上限', () => {
    const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
    for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
    // 死胡同：(6,2) 向上 1 格
    tiles[at(6, 1)] = TILE_PATH
    tiles[at(0, 2)] = TILE_SPAWN
    tiles[at(COLS - 1, 2)] = TILE_ANCHOR
    const s = makeWithMap({
      cols: COLS,
      rows: ROWS,
      tiles,
      dirt: new Float64Array(COLS * ROWS),
      spawns: [at(0, 2)],
      anchorCell: at(COLS - 1, 2),
    })
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 30, s.spawns[0])
    for (const e of s.enemies) {
      expect(endsNextToAnchor(s, e.path[e.path.length - 1])).toBe(true)
      expect(new Set(e.path).size).toBe(e.path.length)
      expect(e.fails).toBeLessThanOrEqual(3)
    }
  })
})

describe('塔位不参与寻路', () => {
  it.each(['mote', 'darter', 'raider'])('放塔后新出生的 %s 仍按原规则选路', (typeId) => {
    const control = makeWithMap(branchMap())
    const built = makeWithMap(branchMap())
    const towerCell = at(10, 2)
    expect(placeTower(built, 10, 2)).toBe(true)
    // 对齐刷怪序列，以便逐只比较两张相同地形的地图。
    control.nextId = built.nextId
    expect(spawnEnemiesAt(control, typeId, 80, control.spawns[0])).toBe(80)
    expect(spawnEnemiesAt(built, typeId, 80, built.spawns[0])).toBe(80)
    expect(control.enemies.some(e => e.path.includes(towerCell))).toBe(true)
    expect(control.enemies.some(e => e.path.includes(at(4, 1)))).toBe(true)
    expect(built.enemies.map(e => e.path)).toEqual(control.enemies.map(e => e.path))
  })
})

describe('T4-9 多层接口', () => {
  it('2 层 + 1 个 portal：从 layer1 可达 layer0 的锚', () => {
    const cols = 6
    const rows = 4
    const t0 = new Uint8Array(cols * rows).fill(TILE_EMPTY)
    const t1 = new Uint8Array(cols * rows).fill(TILE_EMPTY)
    // layer0：锚在 (0,0)，通路到 (1,0)
    t0[0] = TILE_ANCHOR
    t0[1] = TILE_PATH
    // layer1：起点 (2,1)，通路到 (3,1)
    t1[1 * cols + 2] = TILE_PATH
    t1[1 * cols + 3] = TILE_PATH
    const anchor = cellId(0, 0, 0, cols, rows)
    const start = cellId(1, 2, 1, cols, rows)
    const grid = {
      layers: [makeLayer(t0, cols, rows), makeLayer(t1, cols, rows)],
      portals: [
        {
          from: cellId(0, 1, 0, cols, rows),
          to: cellId(1, 3, 1, cols, rows),
          cost: 1,
          bidir: true,
        },
      ],
    }
    const f = buildCostField(grid, anchor, null, { threat: 0, wind: 0 }, null, 'multi')
    expect(Number.isFinite(f.cost[start])).toBe(true)
    let cur = start
    let guard = 0
    while (cur !== anchor && guard++ < 20) {
      cur = f.next[cur]
      expect(cur).toBeGreaterThanOrEqual(0)
    }
    expect(cur).toBe(anchor)
  })
})

describe('T4-10 风力接口', () => {
  it('风设成非 0 跑 1 秒不崩、不越界', () => {
    const s = makeWithMap(branchMap())
    s.grid.layers[0].windX.fill(6)
    for (let i = 0; i < 2; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    for (let i = 0; i < Math.round(1 / TICK); i++) stepGame(s, TICK)
    for (const e of s.enemies) {
      expect(Number.isFinite(e.x)).toBe(true)
      expect(Number.isFinite(e.y)).toBe(true)
      expect(e.x).toBeGreaterThanOrEqual(0)
      expect(e.y).toBeGreaterThanOrEqual(0)
      expect(e.x).toBeLessThanOrEqual(s.cols * s.cell)
      expect(e.y).toBeLessThanOrEqual(s.rows * s.cell)
    }
  })
})

describe('T4-11 场缓存', () => {
  it('同一指纹查两次只建一次', () => {
    resetCostFieldCache()
    const s = makeWithMap(branchMap())
    const key = `test|${s.cols}x${s.rows}|${s.anchorCell}`
    const before = costFieldBuilds()
    getCostField(s.grid, s.anchorCell, null, { threat: 0, wind: 0 }, null, key)
    getCostField(s.grid, s.anchorCell, null, { threat: 0, wind: 0 }, null, key)
    expect(costFieldBuilds() - before).toBe(1)
    getCostField(s.grid, s.anchorCell, null, { threat: 0, wind: 1 }, null, `${key}|w1`)
    expect(costFieldBuilds() - before).toBe(2)
  })
})

describe('T4-12 单层等价', () => {
  it('cellId 单层坐标一致；整数诊断场向上取整斜行代价', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    for (let y = 0; y < s.rows; y++) {
      for (let x = 0; x < s.cols; x++) {
        expect(cellId(0, x, y, s.cols, s.rows)).toBe(y * s.cols + x)
      }
    }
    for (let i = 0; i < s.tiles.length; i++) {
      const d = s.baseField.dist[i]
      const c = s.baseCost.cost[i]
      if (d < 0) expect(Number.isFinite(c)).toBe(false)
      else expect(Math.max(0, Math.ceil(c - 1e-4))).toBe(d)
    }
  })
})
