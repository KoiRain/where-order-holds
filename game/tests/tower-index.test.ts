import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, placeTower, sellTower, towerAtIndex } from '../src/core/sim'

function assertTowerIndex(state: ReturnType<typeof createGame>): void {
  for (let cell = 0; cell < state.cols * state.rows; cell++) {
    const x = cell % state.cols
    const y = Math.floor(cell / state.cols)
    const expected = state.towers.find(tower => tower.cx === x && tower.cy === y) ?? null
    expect(towerAtIndex(state, cell)).toBe(expected)
  }
}

describe('tower cell index', () => {
  it('stays in sync when towers are added and removed', () => {
    const state = createGame(makeConfig('0-1', 'balanced'))
    state.energy = 100000
    assertTowerIndex(state)

    const placed: number[] = []
    for (let y = 0; y < state.rows && placed.length < 5; y++) {
      for (let x = 0; x < state.cols && placed.length < 5; x++) {
        if (!placeTower(state, x, y)) continue
        placed.push(state.towers.at(-1)!.id)
        assertTowerIndex(state)
      }
    }
    expect(placed.length).toBe(5)

    for (const towerId of placed.slice(1, 4)) {
      expect(sellTower(state, towerId, false).ok).toBe(true)
      assertTowerIndex(state)
    }
  })
})
