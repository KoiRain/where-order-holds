import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, mapValidation, placeTower, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { TILE_ANCHOR, TILE_EMPTY, TILE_PATH, TILE_SPAWN } from '../src/core/types'
import type { MapData } from '../src/core/types'
import { navFixture } from './nav-fixtures'

/**
 * 测试图（16×6）：一路走到 x=5 后分成上下两条**彼此隔开**的走廊，再汇到序锚。
 *
 *   y=1:  .....###########     ← 上路（与下路之间隔着 y=2 的墙）
 *   y=2:  S.....#..........A    ← 主干 + 序锚
 *   y=3:  .....###########     ← 下路
 *
 * 注意：两条路中间必须有墙。若它们**相邻**，物理上就是一条宽路（同一个房间），
 * 那不算两条路线 —— 这正是之前画出「田字格」的原因。
 */
const COLS = 16
const ROWS = 6
const at = (x: number, y: number) => y * COLS + x
const UPPER = at(5, 1)
const LOWER = at(5, 3)

/** T5：路径终点是「锚相邻格」（序锚本身不可通行） */
const endsNextToAnchor = (s: { cols: number; anchorCell: number }, cell: number): boolean => {
  const ax = s.anchorCell % s.cols
  const ay = Math.floor(s.anchorCell / s.cols)
  return Math.abs((cell % s.cols) - ax) + Math.abs(Math.floor(cell / s.cols) - ay) === 1
}

function branchMap(): MapData {
  const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
  for (let x = 0; x <= 5; x++) tiles[at(x, 2)] = TILE_PATH
  for (let x = 5; x < COLS; x++) {
    tiles[at(x, 1)] = TILE_PATH
    tiles[at(x, 3)] = TILE_PATH
  }
  tiles[at(0, 2)] = TILE_SPAWN
  tiles[at(COLS - 1, 2)] = TILE_ANCHOR
  return {
    cols: COLS,
    rows: ROWS,
    tiles,
    dirt: new Float64Array(COLS * ROWS),
    spawns: [at(0, 2)],
    anchorCell: at(COLS - 1, 2),
    // 手绘岔口：门口 (5,2) 分向两组，权重相等
    junctions: [
      {
        id: 1,
        groups: [
          { cells: [at(5, 1)], weight: 1 },
          { cells: [at(5, 3)], weight: 1 },
        ],
      },
    ],
  }
}

function make(): ReturnType<typeof createGame> {
  const s = createGame(makeConfig('0-1', 'balanced'), { ...branchMap(), noInitialTower: true })
  s.towers.length = 0
  s.enemies = []
  return s
}

describe('分流：岔口两条路都必须有人走', () => {
  it('两条等长的走廊 → 都有人，且比例接近对半', () => {
    const s = make()
    for (let i = 0; i < 10; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const total = s.enemies.length
    const upper = s.enemies.filter((e) => e.path.includes(UPPER)).length
    const share = upper / total
    console.log(`分流比例：上路 ${upper}/${total} = ${(share * 100).toFixed(0)}%`)
    expect(share).toBeGreaterThan(0.3)
    expect(share).toBeLessThan(0.7)
  })

  it('路线不绕远，且都终结在序锚相邻格', () => {
    const s = make()
    for (let i = 0; i < 5; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    for (const e of s.enemies) {
      // 主路 6 格 + 上下各 1 格 + 走廊 10 格 = 17（终点在锚旁边，不再含锚格）
      expect(e.path.length).toBe(17)
      expect(endsNextToAnchor(s, e.path[e.path.length - 1])).toBe(true)
    }
  })

  it('编辑器绿线：两条都画出来', () => {
    const s = make()
    const v = mapValidation(s)
    expect(v.paths.length).toBe(2)
    expect(v.paths.some((p) => p.includes(UPPER))).toBe(true)
    expect(v.paths.some((p) => p.includes(LOWER))).toBe(true)
  })
})

describe('真实跑一段：分流不是"计划里分了、实际不走"', () => {
  it('40 只跑 6 秒后，上路与下路上都有人', () => {
    const s = make()
    for (let i = 0; i < 4; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    for (let i = 0; i < Math.round(6 / TICK); i++) stepGame(s, TICK)
    const alive = s.enemies.filter((e) => e.path.length > 1)
    const upper = alive.filter((e) => Math.floor(e.cell / COLS) === 1).length
    const lower = alive.filter((e) => Math.floor(e.cell / COLS) === 3).length
    console.log(`6 秒后在场：上路 ${upper} · 下路 ${lower}`)
    expect(upper).toBeGreaterThan(0)
    expect(lower).toBeGreaterThan(0)
  })
})

describe('场上已有熵体不因塔改道', () => {
  it('上路放塔后，两支继续分流，只有碰塔的一支才攻击', () => {
    const s = make()
    expect(spawnEnemiesAt(s, 'mote', 40, s.spawns[0])).toBe(40)
    const towerCell = at(10, 1)
    const upper = s.enemies.filter(e => e.path.includes(towerCell))
    const lower = s.enemies.filter(e => e.path.includes(LOWER))
    expect(upper.length).toBeGreaterThan(0)
    expect(lower.length).toBeGreaterThan(0)
    const paths = s.enemies.map(e => e.path)
    expect(placeTower(s, 10, 1)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    const initialStructure = tower.structure
    expect(s.enemies.every((e, i) => e.path === paths[i] && e.attacking === null)).toBe(true)

    let sawUpperBite = false
    let sawLowerBite = false
    for (let i = 0; i < Math.round(8 / TICK); i++) {
      stepGame(s, TICK)
      sawUpperBite ||= upper.some(e => e.attacking === tower.id)
      sawLowerBite ||= lower.some(e => e.attacking === tower.id)
    }
    expect(sawUpperBite).toBe(true)
    expect(sawLowerBite).toBe(false)
    expect(tower.structure).toBeLessThan(initialStructure)
    expect(lower.every(e => Math.floor(e.cell / COLS) === 3)).toBe(true)
    expect(s.enemies.every((e, i) => e.path === paths[i])).toBe(true)
  })

  it('大图同时有 3500 只熵体时，放塔保留所有路线和流场引用', () => {
    const cols = 128
    const rows = 64
    const road = Array.from({ length: rows }, () => '#'.repeat(cols))
    road[32] = '#S' + '.'.repeat(cols - 4) + 'A#'
    road[30] = '#'.repeat(32) + '.'.repeat(65) + '#'.repeat(cols - 97)
    road[31] = '#'.repeat(32) + '.' + '#'.repeat(63) + '.' + '#'.repeat(cols - 97)
    const s = createGame(makeConfig('0-1', 'balanced'), navFixture(road))
    expect(spawnEnemiesAt(s, 'mote', 3500, s.spawns[0])).toBe(3500)
    const paths = s.enemies.map(e => [e.path, e.pathIndex] as const)
    const field = s.field
    const cost = s.cost
    expect(s.enemies.some(e => e.path.includes(32 * cols + 64))).toBe(true)

    expect(placeTower(s, 64, 32)).toBe(true)
    expect(s.enemies).toHaveLength(3500)
    expect(s.enemies.every((e, i) => e.path === paths[i][0] && e.pathIndex === paths[i][1])).toBe(true)
    expect(s.field).toBe(field)
    expect(s.cost).toBe(cost)
  })
})
