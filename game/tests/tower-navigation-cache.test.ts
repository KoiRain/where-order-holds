import { describe, expect, it } from 'vitest'
import { createNavigation, navigate, navEdgeOpen } from '../src/core/navigation'
import { navFixture } from './nav-fixtures'

const fixture = () => navFixture([
  '########',
  '#S..._.#',
  '#....#.#',
  '#...#..#',
  '##....A#',
  '########',
])

describe('tower navigation reuses only unaffected data', () => {
  it('updates diagonal access, sectors, surfaces and the two fields when a road tower changes', () => {
    const map = fixture()
    const ground = createNavigation(map)
    const from = map.cols + 2, to = map.cols * 2 + 3
    const tower = map.cols + 3
    const blocked = new Set([tower])
    const withTower = createNavigation(map, blocked, ground, ground)
    const rebuilt = createNavigation(map, blocked)

    expect(navEdgeOpen(ground, from, to)).toBe(true)
    expect(navEdgeOpen(withTower, from, to)).toBe(false)
    expect(withTower.open.dist[tower]).toBe(Infinity)
    expect(withTower.breach.dist[tower]).toBeLessThan(Infinity)
    expect(withTower.surface[tower]).toBe(0)
    expect(withTower.open).toEqual(rebuilt.open)
    expect(withTower.breach).toEqual(rebuilt.breach)
    expect(withTower.sectors).toEqual(rebuilt.sectors)
    expect(withTower.surface).toEqual(rebuilt.surface)

    const cleared = createNavigation(map, new Set(), ground, withTower)
    expect(cleared.open).toBe(ground.open)
    expect(navEdgeOpen(cleared, from, to)).toBe(true)
  })

  it('keeps the fork cache and distance data when a non-road tower is added alongside a road tower', () => {
    const map = fixture()
    const ground = createNavigation(map)
    const roadTower = map.cols + 3, sideTower = map.cols + 5
    const before = createNavigation(map, new Set([roadTower]), ground)
    const options = { near: 0, vision: 8, threat: 0, roll: () => 0.5 }
    const route = navigate(before, map.spawns[0], options)
    const after = createNavigation(map, new Set([roadTower, sideTower]), ground, before)
    expect(after.open).toBe(before.open)
    expect(after.breach).toBe(before.breach)
    expect(after.variants).toBe(before.variants)
    expect(after.towers.has(sideTower)).toBe(true)
    expect(navigate(after, map.spawns[0], options)).toEqual(route)
    expect(before.towers.has(sideTower)).toBe(false)
  })
})
