import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, spawnEnemiesAt } from '../src/core/sim'
import {
  applyBrush,
  draftFromState,
  exportDraft,
  parseDraft,
  shiftStateForGrow,
  validateDraft,
  type MapDraft,
} from '../src/game/editor'
import { defaultPlan, growPlan, validatePlan } from '../src/game/spawnPlan'
import { TILE_ANCHOR, TILE_NORMAL, TILE_PATH, TILE_SPAWN } from '../src/core/types'

const fresh = () => {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.towers.length = 0
  return s
}

const count = (draft: MapDraft, tile: number): number => {
  let n = 0
  for (let i = 0; i < draft.tiles.length; i++) if (draft.tiles[i] === tile) n++
  return n
}

/**
 * 回归：在**远处空置区**画一格，地图会向右/左长网格（cols 变），
 * 所有 `y*cols+x` 的下标都会变。搬漏任何一处，就会出现
 * 「怪物整体位移 / 岔口坐标全错 / 刷怪格报错」。
 */
describe('地图长网格后，一切按格下标存的东西都要跟着搬', () => {
  it('往左上画：刷怪点 / 序锚 / 岔口 全部仍然指向正确地块', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const spawnsBefore = draft.spawns.length

    // 在 (-6, -4) 画一格路面 → 向左 6 格、向上 4 格
    const grow = applyBrush(draft, -6, -4, 2)
    expect(grow.left).toBe(6)
    expect(grow.top).toBe(4)

    // 数量不变
    expect(draft.spawns.length).toBe(spawnsBefore)
    expect(count(draft, TILE_SPAWN)).toBe(spawnsBefore)

    // 每个刷怪点脚下必须是刷怪点地块
    for (const c of draft.spawns) expect(draft.tiles[c]).toBe(TILE_SPAWN)
    // 序锚脚下必须是序锚
    expect(draft.tiles[draft.anchorCell]).toBe(TILE_ANCHOR)
    // 岔口组里的每一格都必须是可走地块
    for (const j of draft.junctions ?? []) {
      for (const g of j.groups) {
        for (const c of g.cells) expect([TILE_PATH, TILE_SPAWN, TILE_ANCHOR]).toContain(draft.tiles[c])
      }
    }
    // 校验必须通过（以前这里会报"至少需要一个刷怪点 / 无法抵达序锚"）
    const v = validateDraft(draft)
    expect(v.errors).toEqual([])
  })

  it('往右下画：cols 变化同样要搬（只是相机不用补）', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const before = draft.spawns.length
    const grow = applyBrush(draft, draft.cols + 7, draft.rows + 5, 2)
    expect(grow.right).toBeGreaterThan(0)
    expect(draft.spawns.length).toBe(before)
    for (const c of draft.spawns) expect(draft.tiles[c]).toBe(TILE_SPAWN)
    expect(validateDraft(draft).errors).toEqual([])
  })

  it('刷怪方案（组里的格子）也要跟着搬，否则报"不是刷怪格"', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const plan = defaultPlan('0-1', draft.spawns, draft.cols, draft.rows)
    const oldCols = draft.cols
    const grow = applyBrush(draft, -5, -3, 2)
    const next = growPlan(plan, { left: grow.left, top: grow.top, oldCols, newCols: draft.cols, newRows: draft.rows })
    expect(validatePlan(next, draft.spawns).errors).toEqual([])
  })

  it('对局状态搬迁：怪物、塔、序锚、路径都跟着走，不会"位移"', () => {
    const s = fresh()
    spawnEnemiesAt(s, 'mote', 3, s.spawns[0])
    const c = s.cell
    const before = {
      enemyX: s.enemies[0].x,
      enemyCell: s.enemies[0].cell,
      anchorX: s.anchor.x,
      anchorCell: s.anchorCell,
      cols: s.cols,
    }
    const draft = draftFromState(s)
    const grow = applyBrush(draft, -6, -4, 2) // 左 6 / 上 4
    shiftStateForGrow(s, { left: grow.left, top: grow.top, oldCols: before.cols, newCols: draft.cols, newRows: draft.rows })

    // 世界坐标按格数平移（像素）
    expect(s.enemies[0].x).toBeCloseTo(before.enemyX + grow.left * c, 5)
    expect(s.anchor.x).toBeCloseTo(before.anchorX + grow.left * c, 5)
    // 下标也搬了：怪物仍然站在原来的那块地上
    const ex = s.enemies[0].cell % s.cols
    const ey = Math.floor(s.enemies[0].cell / s.cols)
    const ox = before.enemyCell % before.cols
    const oy = Math.floor(before.enemyCell / before.cols)
    expect(ex).toBe(ox + grow.left)
    expect(ey).toBe(oy + grow.top)
    expect(s.tiles[s.anchorCell]).toBe(TILE_ANCHOR)
  })
})

/**
 * 回归：「任何地块可以完全替换目标」。
 * 以前路面盖不住污浊、盖掉刷怪点后贴图还在，导致"图上有刷怪块，校验说没有"。
 */
describe('地块完全替换（不留残余）', () => {
  it('路面可以覆盖污浊', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const cell = draft.spawns[0]
    applyBrush(draft, cell % draft.cols, Math.floor(cell / draft.cols), 3) // 先涂污浊
    expect(draft.dirt[cell]).toBeGreaterThan(0.5)
    applyBrush(draft, cell % draft.cols, Math.floor(cell / draft.cols), 2) // 再铺路面
    expect(draft.tiles[cell]).toBe(TILE_PATH)
    expect(draft.dirt[cell]).toBe(0)
  })

  it('路面盖掉刷怪点：地块与刷怪点列表同时更新', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const cell = draft.spawns[0]
    const before = draft.spawns.length
    applyBrush(draft, cell % draft.cols, Math.floor(cell / draft.cols), 2)
    expect(draft.tiles[cell]).toBe(TILE_PATH)
    expect(draft.spawns).not.toContain(cell)
    expect(draft.spawns.length).toBe(before - 1)
  })

  it('路面盖掉序锚：序锚被取消，不再有幽灵锚', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const a = draft.anchorCell
    applyBrush(draft, a % draft.cols, Math.floor(a / draft.cols), 2)
    expect(draft.tiles[a]).toBe(TILE_PATH)
    expect(draft.anchorCell).toBe(-1)
  })

  it('污浊盖在路面上：**保留路面**（熵体照样能过），只叠一层熵量', () => {
    // 用户报过"污浊为什么会挡住熵体"：涂污浊会把整格换成普通地块 → 路断了。
    // 污浊是"地块上的熵量"，不是一种地皮 —— 路面必须留着。
    const s = fresh()
    const draft = draftFromState(s)
    const pathCell = draft.spawns[0]
    applyBrush(draft, pathCell % draft.cols, Math.floor(pathCell / draft.cols), 2) // 先铺路
    applyBrush(draft, pathCell % draft.cols, Math.floor(pathCell / draft.cols), 3) // 再涂污浊
    expect(draft.tiles[pathCell]).toBe(TILE_PATH)
    expect(draft.dirt[pathCell]).toBeGreaterThan(0)
    // 非路面（序锚）照旧被替换成普通地块
    const a = draft.anchorCell
    applyBrush(draft, a % draft.cols, Math.floor(a / draft.cols), 3)
    expect(draft.tiles[a]).toBe(TILE_NORMAL)
    expect(draft.anchorCell).toBe(-1)
  })

  it('刷怪点盖在路面上 + 右键擦除 = 回到普通地块', () => {
    const s = fresh()
    const draft = draftFromState(s)
    const cell = draft.anchorCell
    const x = cell % draft.cols
    const y = Math.floor(cell / draft.cols)
    applyBrush(draft, x, y, 4)
    expect(draft.tiles[cell]).toBe(TILE_SPAWN)
    expect(draft.spawns).toContain(cell)
    applyBrush(draft, x, y, 4, true) // 右键
    expect(draft.tiles[cell]).toBe(TILE_NORMAL)
    expect(draft.spawns).not.toContain(cell)
  })
})


it('expands past 1024 and reloads the actual dimensions', () => {
  const draft = draftFromState(fresh())
  applyBrush(draft, 1025, 1, 2)
  expect(draft.cols).toBe(1026)
  expect(parseDraft(exportDraft(draft))?.tiles[1026 + 1025]).toBe(TILE_PATH)
})
