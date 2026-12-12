import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createGame, deploy, killEnemies, makeSnapshot, spawnEnemiesAt, stepGame, TICK } from '../src/core/sim'
import { pathFrom } from '../src/core/pathing'
import { makeConfig } from '../src/data'
import { collectOccupiedEntries } from '../src/render/renderer'
import { TILE_PATH, TILE_SPAWN } from '../src/core/types'
import { TopHud } from '../src/ui/game/TopHud'

function game() { return createGame(makeConfig('0-1', 'balanced')) }
function hud(state: ReturnType<typeof game>) {
  const snap = makeSnapshot(state)
  const props = {
    ...snap, levelIdentity: '0-1', remaining: snap.enemies.length, speed: 1, paused: false,
    anchorCost: null, canAffordAnchor: false, onUpgradeAnchor() {}, onOpenSettings() {},
    onTogglePause() {}, onCycleSpeed() {},
  }
  return renderToStaticMarkup(createElement(TopHud, props))
}

it('部署、空场、实敌在场、离场：未出生的队列不触发接敌', () => {
  const state = game()
  state.deployPending = true
  state.spawnQueue.push({ at: 999, type: 'mote' })
  expect(hud(state)).toContain('部署中')
  deploy(state)
  expect(hud(state)).toContain('场上无熵体')
  expect(spawnEnemiesAt(state, 'mote', 2, state.spawns[0])).toBe(2)
  expect(hud(state)).toContain('场上 2 个熵体')
  expect(hud(state)).toContain('data-contact="live"')
  killEnemies(state)
  expect(hud(state)).toContain('场上无熵体')
  expect(hud(state)).not.toContain('data-contact="live"')
})

it('序锚标记只记录实际啃咬，不把历史命中当作当前仍有熵体', () => {
  const state = game()
  state.towers = []
  deploy(state)
  const near = pathFrom(state.baseField, state.spawns[0]).at(-1)!
  spawnEnemiesAt(state, 'mote', 1, near)
  expect(hud(state)).toContain('序锚未受击')
  for (let i = 0; i < 5 / TICK && !state.stats.anchorHits; i++) stepGame(state, TICK)
  expect(state.stats.anchorHits).toBe(1)
  killEnemies(state)
  const html = hud(state)
  expect(html).toContain('序锚累计受击 1 次')
  expect(html).toContain('场上无熵体')
})

it('入口亮标跟随当前世界坐标；排队、已离开、已覆盖的入口不亮', () => {
  const state = game()
  const a = state.spawns[0]
  const b = state.tiles.findIndex((tile, i) => tile === TILE_PATH && i !== a)
  expect(b).toBeGreaterThanOrEqual(0)
  state.tiles[b] = TILE_SPAWN
  state.spawns = [a, b]
  const occupied = new Set<number>()
  const sample = () => { collectOccupiedEntries(state, occupied); return [...occupied] }
  state.spawnQueue.push({ at: 999, type: 'mote', cells: [b] })
  expect(sample()).toEqual([])
  spawnEnemiesAt(state, 'mote', 2, a)
  expect(sample()).toEqual([a])
  for (const e of state.enemies) {
    e.x = (b % state.cols + .5) * state.cell
    e.y = (Math.floor(b / state.cols) + .5) * state.cell
  }
  expect(sample()).toEqual([b])
  state.tiles[b] = TILE_PATH
  expect(sample()).toEqual([])
  killEnemies(state)
  expect(sample()).toEqual([])
})

it('雪花期只报已有熵体，不泄露被遮蔽的相位或下一批敌人', () => {
  const state = game()
  state.cfg = { ...state.cfg, level: { ...state.cfg.level, boss: true } }
  state.time = state.tide!.total - .1
  const snap = makeSnapshot(state)
  expect(snap.tide?.snow).toBe(true)
  spawnEnemiesAt(state, 'mote', 1, state.spawns[0])
  const html = hud(state)
  expect(html).toContain('潮汐信号丢失，相位不可读')
  expect(html).toContain('场上 1 个熵体')
  expect(html).not.toContain(snap.tide!.phases.at(-1)!.name)
  expect(html).not.toContain('g-hud-playhead')
})
