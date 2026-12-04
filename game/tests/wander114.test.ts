import { describe, expect, it } from 'vitest'
import { bodyRadius, cellAtPos, createGame, spawnEnemiesAt, stepGame, TICK } from '../src/core/sim'
import { openTerrain } from '../src/core/navigation'
import { makeConfig } from '../src/data'
import { navFixture } from './nav-fixtures'

const game = (rows: string[]) => createGame(makeConfig('0-1', 'balanced'), navFixture(rows))

function trace(rows: string[], id: string, count: number, seconds: number) {
  const s = game(rows)
  expect(spawnEnemiesAt(s, id, count, s.spawns[0])).toBe(count)
  const enemies = s.enemies.slice()
  const sp = s.spawns[0]
  for (const e of enemies) {
    // Compare identical routes and starts; spread must come from movement, not spawn scatter.
    e.x = (sp % s.cols + 0.5) * s.cell
    e.y = (Math.floor(sp / s.cols) + 0.5) * s.cell
    e.vx = 1; e.vy = 0
  }
  const paths = enemies.map(() => [] as { x: number; y: number }[])
  for (let i = 0; i < seconds / TICK; i++) {
    stepGame(s, TICK)
    for (const [j, e] of enemies.entries()) {
      expect(openTerrain(s.tiles[cellAtPos(s, e.x, e.y)], s.dirt[cellAtPos(s, e.x, e.y)])).toBe(true)
      paths[j].push({ x: e.x / s.cell, y: e.y / s.cell })
    }
  }
  return { s, enemies, paths }
}

const flat = [
  '########################',
  '#......................#',
  '#S....................A#',
  '#......................#',
  '########################',
]

describe('T11.4.01 实际游走', () => {
  it('九格宽广场中同点出发的怪群铺开超过两格', () => {
    const rows = [...Array(4).fill('........................'),
      'S......................A', ...Array(4).fill('........................')]
    const { paths } = trace(rows, 'mote', 24, 9)
    const crossings = paths.map(path => path.find(p => p.x > 9)?.y)
    expect(crossings.every(y => y !== undefined)).toBe(true)
    const ys = crossings as number[]
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(2)
  })
  it('同起点、同一条直路：个体走出不同的浅弧，横向变化并非出生散布', () => {
    const { paths } = trace(flat, 'mote', 8, 8)
    const at = (path: typeof paths[number], x: number) => path.find(p => p.x >= x)!.y
    const crossings = paths.map(path => at(path, 7))
    expect(Math.max(...crossings) - Math.min(...crossings)).toBeGreaterThan(0.3)
    const bow = paths.map(path => Math.abs(at(path, 7) - (at(path, 4) + at(path, 10)) / 2))
    expect(bow.filter(v => v > 0.07).length).toBeGreaterThanOrEqual(5)
    for (const path of paths) {
      expect(path.at(-1)!.x).toBeGreaterThan(12.5)
      expect(path.every((p, i) => i === 0 || p.x >= path[i - 1].x - 1e-5)).toBe(true)
    }
  })

  it('大体型通过单格窄弯，身体不蹭进墙，走完仍能咬到序锚', () => {
    const rows = ['############', '#S.....#####', '######.#####', '######....A#', '############']
    const { s, enemies, paths } = trace(rows, 'crust', 4, 17)
    const r = bodyRadius(enemies[0]) / s.cell
    for (const path of paths) for (const p of path) {
      for (let y = Math.floor(p.y - r); y <= Math.floor(p.y + r); y++) {
        for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) {
          if (openTerrain(s.tiles[y * s.cols + x], 0)) continue
          expect(Math.hypot(p.x - Math.max(x, Math.min(x + 1, p.x)), p.y - Math.max(y, Math.min(y + 1, p.y)))).toBeGreaterThanOrEqual(r - 1e-5)
        }
      }
    }
    expect(s.stats.anchorHits).toBeGreaterThan(0)
  })
})
