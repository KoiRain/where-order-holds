import { describe, expect, it } from 'vitest'
import { openTerrain } from '../src/core/navigation'
import { dryMap } from './nav-fixtures'
import { makeConfig } from '../src/data'
import {
  TICK,
  bodyRadius,
  burstEnemiesAt,
  createGame,
  placeTower,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import { TILE_NORMAL, isWalkableTile } from '../src/core/types'
import type { Enemy, GameState } from '../src/core/types'


function emptyTowers(s: GameState): void {
  s.towers.length = 0
  s.enemies = []
}

describe('T4.0.1 碰撞箱：身体不出路面', () => {
  it('拥堵 + 拐角 + 撞塔，跑 60 秒没有任何熵体压出路面', () => {
    const s = createGame(makeConfig('0-1', 'steadfast'))
    emptyTowers(s)
    s.energy = 99999
    placeTower(s, 4, 2)
    placeTower(s, 4, 6)
    placeTower(s, 9, 8)
    placeTower(s, 14, 6)
    for (let i = 0; i < 3; i++) burstEnemiesAt(s, 'mote', 30, s.spawns[0], 1.4)
    burstEnemiesAt(s, 'clot', 12, s.spawns[0], 1.4)

    let worst = 0
    for (let i = 0; i < Math.round(60 / TICK); i++) {
      stepGame(s, TICK)
      if (i % 3 !== 0) continue
      for (const e of s.enemies) {
        worst = Math.max(worst, outsideRoad(s, e))
      }
      if (s.phase !== 'running') break
    }
    expect(worst).toBeLessThan(0.5)
  })
})

/** 圆心到"路面外"的穿透深度（像素），0 = 完全在路面内 */
function outsideRoad(s: GameState, e: Enemy): number {
  const r = bodyRadius(e)
  const cell = s.cell
  const cx = Math.floor(e.x / cell)
  const cy = Math.floor(e.y / cell)
  let worst = 0
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (x >= 0 && y >= 0 && x < s.cols && y < s.rows) {
        if (openTerrain(s.tiles[y * s.cols + x], s.dirt[y * s.cols + x])) continue
      }
      const qx = Math.min(Math.max(e.x, x * cell), (x + 1) * cell)
      const qy = Math.min(Math.max(e.y, y * cell), (y + 1) * cell)
      const d = Math.hypot(e.x - qx, e.y - qy)
      if (d < r) worst = Math.max(worst, r - d)
    }
  }
  return worst
}

describe('嗜血熵体的接触攻击', () => {
  it('留战时按攻击间隔扣塔结构，塔在时保留原路线和进度', () => {
    const cfg = makeConfig('0-1', 'steadfast')
    const s = createGame(cfg, dryMap(cfg.region))
    expect(placeTower(s, 4, 2)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    spawnEnemiesAt(s, 'raider', 1, s.spawns[0])
    const e = s.enemies[0]
    const path = e.path
    const hitTimes: number[] = []
    let progress = -1
    let structure = tower.structure
    for (let i = 0; i < Math.round(12 / TICK) && hitTimes.length < 4; i++) {
      stepGame(s, TICK)
      if (tower.structure < structure) {
        expect(structure - tower.structure).toBeCloseTo(e.dps * e.attackInterval)
        hitTimes.push(s.time)
        structure = tower.structure
        if (progress < 0) progress = e.pathIndex
      }
      if (progress >= 0) {
        expect(e.attacking).toBe(tower.id)
        expect(e.path).toBe(path)
        expect(e.pathIndex).toBe(progress)
        expect(e.bumpK).toBeGreaterThan(0)
      }
    }
    expect(hitTimes).toHaveLength(4)
    for (let i = 1; i < hitTimes.length; i++) {
      const interval = hitTimes[i] - hitTimes[i - 1]
      expect(interval).toBeGreaterThanOrEqual(e.attackInterval - 1e-6)
      expect(interval).toBeLessThanOrEqual(e.attackInterval + TICK)
    }
  })
})

describe('T4.0.1 原地打转', () => {
  it('200 只挤在一处：没有"转了圈却没挪窝"的个体', () => {
    const s = createGame(makeConfig('0-1', 'steadfast'))
    emptyTowers(s)
    for (let i = 0; i < 4; i++) burstEnemiesAt(s, 'mote', 50, s.spawns[0], 0.25)

    const track = new Map<number, { x: number; y: number; a: number; turn: number; travel: number; n: number }>()
    let spins = 0
    for (let i = 0; i < Math.round(40 / TICK); i++) {
      stepGame(s, TICK)
      for (const e of s.enemies) {
        const a = Math.atan2(e.vy, e.vx)
        const p = track.get(e.id)
        if (!p) {
          track.set(e.id, { x: e.x, y: e.y, a, turn: 0, travel: 0, n: 0 })
          continue
        }
        let d = a - p.a
        while (d > Math.PI) d -= Math.PI * 2
        while (d < -Math.PI) d += Math.PI * 2
        p.turn += Math.abs(d)
        p.travel += Math.hypot(e.x - p.x, e.y - p.y)
        p.x = e.x
        p.y = e.y
        p.a = a
        p.n++
        if (p.n >= 60) {
          if (e.attacking === null && p.turn > Math.PI * 2.4 && p.travel < s.cell * 0.8) spins++
          p.turn = 0
          p.travel = 0
          p.n = 0
        }
      }
      if (s.phase !== 'running') break
    }
    expect(spins).toBe(0)
  })

  it('一整局（守潮）：跑完没有原地打转，也没有卡死', () => {
    const s = createGame(makeConfig('0-1', 'steadfast'))
    const track = new Map<number, { x: number; y: number; a: number; turn: number; travel: number; n: number }>()
    let spins = 0
    let stuck = 0
    const cost = s.cfg.region.towerCost
    for (let i = 0; i < Math.round(160 / TICK); i++) {
      stepGame(s, TICK)
      // 只在非路面格铺塔，模拟"不堵路"的玩家
      if (i % 240 === 0 && s.towers.length < 8 && s.energy >= cost) {
        const spot = bestSpot(s)
        if (spot) placeTower(s, spot.x, spot.y)
      }
      if (i % 2 !== 0) continue
      for (const e of s.enemies) {
        const a = Math.atan2(e.vy, e.vx)
        const p = track.get(e.id)
        if (!p) {
          track.set(e.id, { x: e.x, y: e.y, a, turn: 0, travel: 0, n: 0 })
          continue
        }
        let d = a - p.a
        while (d > Math.PI) d -= Math.PI * 2
        while (d < -Math.PI) d += Math.PI * 2
        p.turn += Math.abs(d)
        p.travel += Math.hypot(e.x - p.x, e.y - p.y)
        p.x = e.x
        p.y = e.y
        p.a = a
        p.n++
        if (p.n >= 30) {
          if (e.attacking === null && p.turn > Math.PI * 1.6 && p.travel < s.cell * 0.5) spins++
          if (e.attacking === null && p.travel < s.cell * 0.06 && e.path.length > 1) stuck++
          p.turn = 0
          p.travel = 0
          p.n = 0
        }
      }
      if (s.phase !== 'running') break
    }
    expect(spins).toBe(0)
    expect(stuck).toBe(0)
  })
})

function bestSpot(s: GameState): { x: number; y: number } | null {
  const walkPts: { x: number; y: number }[] = []
  for (let i = 0; i < s.tiles.length; i++) {
    if (isWalkableTile(s.tiles[i])) {
      walkPts.push({ x: (i % s.cols + 0.5) * s.cell, y: (Math.floor(i / s.cols) + 0.5) * s.cell })
    }
  }
  let best: { x: number; y: number } | null = null
  let bestScore = -1
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      const i = y * s.cols + x
      // 只在**非路面**格铺塔（模拟"不堵路"的玩家）。
      // T6.1：这里以前写的是 TILE_PATH，把塔盖在路上 —— 与上面一行的注释正好相反，
      // 塔把路掐出瓶颈，一整局测下来会被人群挤出的抖动误判成"原地打转"。
      if (s.tiles[i] !== TILE_NORMAL) continue
      if (s.towers.some((t) => t.cx === x && t.cy === y)) continue
      const c = { x: (x + 0.5) * s.cell, y: (y + 0.5) * s.cell }
      let score = 0
      for (const p of walkPts) if (Math.hypot(p.x - c.x, p.y - c.y) <= 3.6 * s.cell) score++
      if (score > bestScore) {
        bestScore = score
        best = { x, y }
      }
    }
  }
  return best
}

