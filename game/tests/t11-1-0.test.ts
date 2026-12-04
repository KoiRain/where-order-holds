import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  TICK,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
  syncAssemble6,
} from '../src/core/sim'
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type PartTable } from '../src/core/part6'
import { PARTS6 } from '../src/data/parts6'

const cfg = makeConfig('0-1', 'balanced')
const table = PARTS6 as PartTable

function partId(name: string): string {
  const part = table.parts.find((candidate) => candidate.name === name)
  if (!part) throw new Error(`parts6 里没有「${name}」`)
  return part.id
}

function carrierWith(name: string | null) {
  let asm = placePart(defaultAssemble(), table, 'c', partId('制式箭矢')).asm
  if (name) asm = placePart(asm, table, 'c/0', partId(name)).asm
  return asm
}

describe('T11.1.0 damage-number events', () => {
  it('emits the actual post-defense direct damage and its type', () => {
    const state = createGame(cfg)
    state.energy = 100_000
    state.towers.length = 0
    expect(placeTower(state, 5, 2)).toBe(true)
    rebuildField(state)
    const tower = state.towers[state.towers.length - 1]
    syncAssemble6(state, tower, carrierWith(null), table)
    tower.stats.interval = 999
    tower.stats.damage = 150
    state.freezeT = 1e9
    spawnEnemiesAt(state, 'mote', 1, state.spawns[0])
    const enemy = state.enemies[state.enemies.length - 1]
    enemy.x = tower.cx * state.cell + state.cell * 0.5 + 70
    enemy.y = tower.cy * state.cell + state.cell * 0.5
    enemy.hp = enemy.maxHp = 100_000
    const hpBefore = enemy.hp

    for (let i = 0; i < 240 && !state.damageNumbers?.length; i++) stepGame(state, TICK)

    expect(state.damageNumbers).toHaveLength(1)
    expect(state.damageNumbers?.[0]).toMatchObject({
      damage: hpBefore - enemy.hp,
      kind: 'physical',
      targetId: enemy.id,
    })
  })

})