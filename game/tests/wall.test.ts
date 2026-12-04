import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, buildCheck, mapValidation } from '../src/core/sim'
import { mapBounds } from '../src/core/map'
import { applyBrush, draftFromState } from '../src/game/editor'
import { TILE_ANCHOR, TILE_EMPTY, TILE_PATH, TILE_SPAWN, TILE_WALL } from '../src/core/types'
import type { MapData } from '../src/core/types'

const COLS = 12
const ROWS = 5
const at = (x: number, y: number) => y * COLS + x

function straight(): MapData {
  const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
  for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
  tiles[at(0, 2)] = TILE_SPAWN
  tiles[at(COLS - 1, 2)] = TILE_ANCHOR
  return {
    cols: COLS,
    rows: ROWS,
    tiles,
    dirt: new Float64Array(COLS * ROWS),
    spawns: [at(0, 2)],
    anchorCell: at(COLS - 1, 2),
  }
}

function make(m: MapData): ReturnType<typeof createGame> {
  const s = createGame(makeConfig('0-1', 'balanced'), m)
  s.towers.length = 0
  s.enemies = []
  return s
}

describe('墙：和空置一样不可建不可走，但属于地图内', () => {
  it('墙不是可走格 —— 堵住唯一通路后路线归零', () => {
    const s = make(straight())
    expect(mapValidation(s).paths.length).toBeGreaterThan(0)
    s.tiles[at(6, 2)] = TILE_WALL
    expect(mapValidation(s).paths).toHaveLength(0)
    expect(mapValidation(s).errors.join()).toContain('无法抵达序锚')
  })

  it('墙上立不住塔', () => {
    const s = make(straight())
    s.tiles[at(4, 2)] = TILE_WALL
    const check = buildCheck(s, 4, 2)
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('墙')
  })

  it('墙算「地图内」：会撑开取景包围盒', () => {
    const s = make(straight())
    const before = mapBounds(s.tiles, s.cols, s.rows)
    s.tiles[at(COLS - 1, 0)] = TILE_WALL
    const after = mapBounds(s.tiles, s.cols, s.rows)
    // 原本 y0 是 2（只有 y=2 那一行），加了一格墙后应该顶到 0
    expect(before.y0).toBe(2)
    expect(after.y0).toBe(0)
  })

  it('编辑器第 7 号笔刷能画墙，且会把刷怪点/序锚挪走', () => {
    const s = make(straight())
    const draft = draftFromState(s)
    applyBrush(draft, 5, 2, 7)
    expect(draft.tiles[at(5, 2)]).toBe(TILE_WALL)

    // 画在序锚上：序锚被取消，墙留下
    applyBrush(draft, COLS - 1, 2, 7)
    expect(draft.tiles[at(COLS - 1, 2)]).toBe(TILE_WALL)
    expect(draft.anchorCell).toBe(-1)

    // 画在刷怪点上：刷怪点列表同步移除
    applyBrush(draft, 0, 2, 7)
    expect(draft.tiles[at(0, 2)]).toBe(TILE_WALL)
    expect(draft.spawns).not.toContain(at(0, 2))
  })

  it('空地(0) 和 墙(6) 都能被再次覆盖回路面', () => {
    const s = make(straight())
    const draft = draftFromState(s)
    applyBrush(draft, 5, 2, 7)
    applyBrush(draft, 5, 2, 2)
    expect(draft.tiles[at(5, 2)]).toBe(TILE_PATH)
  })
})
