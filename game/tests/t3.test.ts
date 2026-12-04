import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, cellAtPos, createGame, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { cellCenterOf } from '../src/core/map'
import { isWalkableTile } from '../src/core/types'

const run = (s: ReturnType<typeof createGame>, seconds: number): void => {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

describe('T3 波次 burst', () => {
  it('12 只同一批涌出，位置分散且都在路面上', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.waves = [
      {
        at: 0,
        label: '测试批',
        name: '测试批',
        groups: [{ enemy: 'mote', count: 12, mode: 'burst', spread: 1.4, interval: 0, delay: 0 }],
      },
    ]
    // T10.2：潮前不刷怪，直接跳到涨潮开始再让这一波触发
    s.time = s.tide!.phases[0].to
    stepGame(s, TICK)
    expect(s.enemies).toHaveLength(12)
    const pts = new Set(s.enemies.map((e) => `${e.x.toFixed(1)},${e.y.toFixed(1)}`))
    expect(pts.size).toBeGreaterThanOrEqual(6)
    for (const e of s.enemies) {
      const c = cellAtPos(s, e.x, e.y)
      expect(c).toBeGreaterThanOrEqual(0)
      expect(isWalkableTile(s.tiles[c])).toBe(true)
    }
    expect(s.stats.pathLens).toHaveLength(12)
  })
})

describe('T3 吐息', () => {
  it('退潮冲刷：清场、修塔、熵进井、不给序流不计漏怪', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.waves = []
    run(s, s.tide!.total - 0.5)
    const tower = s.towers[0]
    tower.structure = 10
    // 离初始塔最远的一格：塔打不到，序流和漏怪不会被动到
    let cell = -1
    let bestD = -1
    const tc = cellCenterOf(tower.cy * s.cols + tower.cx, s.cols, s.cell)
    for (let i = 0; i < s.tiles.length; i++) {
      if (!isWalkableTile(s.tiles[i])) continue
      const c = cellCenterOf(i, s.cols, s.cell)
      const d = Math.hypot(c.x - tc.x, c.y - tc.y)
      if (d > bestD) {
        bestD = d
        cell = i
      }
    }
    expect(cell).toBeGreaterThanOrEqual(0)
    const spawned = spawnEnemiesAt(s, 'mote', 5, cell)
    expect(spawned).toBe(5)
    const sinkBefore = s.sinkEntropy
    const energyBefore = s.energy
    const hitsBefore = s.stats.anchorHits
    run(s, 3)
    // T10.0.07：退潮只是不再刷新怪，不会让场上熵体倒流 / 退场。
    // 它们会一直留到整关最后一刻的吐息，被收进井里。
    expect(s.enemies).toHaveLength(0)
    expect(s.sinkEntropy).toBeGreaterThanOrEqual(sinkBefore)
    expect(tower.structure).toBe(tower.maxStructure)
    expect(s.energy).toBe(energyBefore)
    expect(s.stats.anchorHits).toBe(hitsBefore)
    // 这些怪是被吐息收走的（不是"退潮放生"）
    expect(s.stats.breathKills).toBe(5)
  })
})

describe('T3 拟人寻路', () => {
  it('30 秒内没有熵体背对序锚倒退', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    run(s, 30)
    expect(s.enemies.length).toBeGreaterThan(0)
    for (const e of s.enemies) {
      const dx = s.anchor.x - e.x
      const dy = s.anchor.y - e.y
      const d = Math.hypot(dx, dy) || 1
      const forward = (e.vx * dx + e.vy * dy) / d
      expect(forward).toBeGreaterThan(-0.3)
    }
  })
})
