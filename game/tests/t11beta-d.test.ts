import { asDeveloper } from './developer-fixture'
asDeveloper()
// T11β-d：新建关卡必须是全空；HUD 左上显示关卡身份。
import { beforeEach, describe, expect, it } from 'vitest'
import { addLevel, deleteLevel, reloadLevels, getEffectiveBook, LEVELS_KEY } from '../src/save/levels'
import { findLevel, makeConfig } from '../src/data'
import { buildEmptyMap, hasPlacedAnchor } from '../src/core/map'
import { createGame, makeSnapshot } from '../src/core/sim'
import { TILE_EMPTY } from '../src/core/types'

/** 内存版 localStorage（node 环境没有真 Storage） */
function memStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => {
      m.delete(k)
    },
    setItem: (k: string, v: string) => {
      m.set(k, String(v))
    },
  } as Storage
}

beforeEach(() => {
  const store = memStorage()
  ;(globalThis as unknown as { window: unknown }).window = { localStorage: store }
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = store
  reloadLevels()
})

describe('T11β-d · 新建关卡是全空的', () => {
  it('新关卡没有地块、没有潮、没有波、没有敌种', () => {
    const id = addLevel('sector-0')!
    const level = findLevel(id)!
    expect(level.emptyMap).toBe(true)
    expect(level.enemies).toEqual([])
    expect(level.tide.total).toBe(0)
    expect(level.tide.phases).toEqual([])
    expect(level.spawn).toEqual([])
  })

  it('引擎给它的是一张全空地图，序锚只留占位、不画出来', () => {
    const id = addLevel('sector-0')!
    const cfg = makeConfig(id, 'balanced')
    const state = createGame(cfg)
    expect(Array.from(state.tiles).every((t) => t === TILE_EMPTY)).toBe(true)
    expect(hasPlacedAnchor({ tiles: state.tiles, anchorCell: state.anchorCell })).toBe(false)
    expect(state.spawns).toEqual([])
  })

  it('空地图能建局不崩，快照可读', () => {
    const id = addLevel('sector-0')!
    const state = createGame(makeConfig(id, 'balanced'))
    const snap = makeSnapshot(state)
    expect(snap.enemies.length).toBe(0)
    expect(snap.day).toBe(1)
  })

  it('刷新后仍是空关卡，不会自己长出模板内容', () => {
    const id = addLevel('sector-0')!
    expect(localStorage.getItem(LEVELS_KEY)).toBeTruthy()
    reloadLevels()
    const again = findLevel(id!)!
    expect(again.emptyMap).toBe(true)
    expect(again.spawn).toEqual([])
    const sector = getEffectiveBook().sectors.find((s) => s.id === 'sector-0')!
    expect(sector.levels.some((l) => l.id === id)).toBe(true)
    deleteLevel(id!)
  })
})

describe('T11β-d · 空地图构型', () => {
  it('buildEmptyMap 全空置、没有刷怪点、没有岔口', () => {
    const map = buildEmptyMap({ cols: 8, rows: 6 })
    expect(map.tiles.every((t) => t === TILE_EMPTY)).toBe(true)
    expect(map.spawns).toEqual([])
    expect(map.junctions).toEqual([])
    expect(map.anchorCell).toBe(3 * 8 + 4)
  })
})
