import { expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, placeTower, setGodMode, syncAssemble6 } from '../src/core/sim'
import { PARTS6 } from '../src/data/parts6'
import { commitTemplate, previewTemplate } from '../src/core/portableFit'
import { snapshotTemplate } from '../src/core/portableTemplate'

it('grants exact resources and HP to existing and new towers, and clears the override', () => {
  const s = createGame(makeConfig('0-1', 'balanced'))
  const cap = 2 ** 31 - 1
  const max = s.maxIntegrity
  const existing = s.towers[0]!
  setGodMode(s, true)
  expect([s.energy, s.stock.ore, s.stock.rare, s.integrity, s.maxIntegrity]).toEqual(Array(5).fill(cap))
  expect([existing.structure, existing.maxStructure]).toEqual([cap, cap])
  expect(Array.from({length:s.cols*s.rows}, (_, i)=>i).some(i=>placeTower(s,i%s.cols,Math.floor(i/s.cols)))).toBe(true)
  expect(s.energy).toBe(cap)
  expect(s.towers.every(t => t.structure === cap && t.maxStructure === cap)).toBe(true)
  setGodMode(s, true)
  setGodMode(s, false)
  expect(s.maxIntegrity).toBe(max)
  expect(s.energy).toBeLessThan(cap)
  expect(s.towers.every(t => t.maxStructure === t.stats.structure && t.structure === t.maxStructure)).toBe(true)
})

it('只在 God 开启期间解除手动装配和模板的配件解锁限制', () => {
  const unlocks = { towers: new Set(['bolt']), parts: new Set<string>() }
  const state = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, undefined, { unlocks })
  const tower = state.towers[0]!
  const complete = structuredClone(tower.assemble!)
  const empty = structuredClone(complete)
  empty.roots.power = null
  const template = { format: 'CX2' as const, snapshot: snapshotTemplate('装回电源', 'bolt', 1, complete, PARTS6) }
  expect(syncAssemble6(state, tower, empty, PARTS6).ok).toBe(true)
  expect(syncAssemble6(state, tower, complete, PARTS6).reason).toContain('尚未解锁')
  expect(commitTemplate(state, tower, template, PARTS6, false, previewTemplate(state, tower, template, PARTS6)).reason).toContain('尚未解锁')

  setGodMode(state, true)
  expect(syncAssemble6(state, tower, complete, PARTS6).ok).toBe(true)
  expect(syncAssemble6(state, tower, empty, PARTS6).ok).toBe(true)
  expect(previewTemplate(state, tower, template, PARTS6).error).toBe('')
  expect(commitTemplate(state, tower, template, PARTS6, false, previewTemplate(state, tower, template, PARTS6)).ok).toBe(true)

  setGodMode(state, false)
  expect(tower.assemble?.roots.power).toBe(complete.roots.power)
  expect(unlocks).toEqual({ towers: new Set(['bolt']), parts: new Set() })
  expect(syncAssemble6(state, tower, empty, PARTS6).ok).toBe(true)
  expect(syncAssemble6(state, tower, complete, PARTS6).reason).toContain('尚未解锁')
})
