import { projectStorage } from '../save/fileStorage'
import { buildClearance } from '../core/pathing'
import { makeGrid } from '../core/pathfinding'
import { createNavigation, navigationPreview, openTerrain } from '../core/navigation'
import { buildDefaultMap, cellCenterOf } from '../core/map'
import {
  ORE_ART_CELLS,
  ORE_ART_GRID,
  TILE_ANCHOR,
  TILE_EMPTY,
  TILE_NORMAL,
  TILE_ORE,
  TILE_PATH,
  TILE_SPAWN,
  TILE_VEIN,
  TILE_WALL,
} from '../core/types'
import type { GameState, Junction, MapData, OreArtSegment, RegionDef } from '../core/types'
import type { SpawnPlan } from '../core/types'

export { ORE_ART_CELLS, ORE_ART_GRID }

/**
 * 笔刷编号与地块常量是**两套**编号（7 号笔刷是墙，地块 7 是矿产），
 * 别混：笔刷只管「点一下写哪个 tile」。
 */
export type BrushId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

export const BRUSHES: { id: BrushId; name: string; hint: string }[] = [
  { id: 1, name: '普通', hint: '可建、不可走' },
  { id: 2, name: '路面', hint: '可建、可走' },
  { id: 3, name: '污浊', hint: '刷熵量，不可建' },
  { id: 4, name: '刷怪点', hint: '可放多个' },
  { id: 5, name: '序锚', hint: '只能一个' },
  { id: 6, name: '空置', hint: '地图外' },
  { id: 7, name: '墙', hint: '不可建不可走 · 在地图内' },
  { id: 8, name: '岔口', hint: '把格子画进"岔口组"（先在岔口窗口里选中一个组）' },
  // T11α：两种资源地块（可建、不可走）
  { id: 9, name: '矿产', hint: '可建、不可走 · 基础矿物' },
  { id: 10, name: '矿脉', hint: '可建、不可走 · 基础矿物 + 概率高阶矿产' },
]

// ---------------------------------------------------------------- 纹样笔（T11α-f）

/** 手绘纹样的参考格边长；和渲染层的 `VEIN_REF_CELL` 必须一致 */
export const ORE_ART_REF = 36
/** 每个小格的参考边长（36 / 12 = 3px） */
export const ORE_ART_CELL_PX = ORE_ART_REF / ORE_ART_GRID
/** 旧格式短线的高度（参考像素），只用于迁移 */
export const ORE_ART_LEGACY_THICK = 2

const artKey = (cell: number): string => String(cell)

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

export type OreArtThickness = 1 | 2

/** 参考像素坐标 → 12×12 小格下标；越界夹到边上，绝不返回 -1 */
export function oreArtCellAt(refX: number, refY: number): number {
  const gx = clamp(Math.floor(refX / ORE_ART_CELL_PX), 0, ORE_ART_GRID - 1)
  const gy = clamp(Math.floor(refY / ORE_ART_CELL_PX), 0, ORE_ART_GRID - 1)
  return gy * ORE_ART_GRID + gx
}

/** 旧格式的一条横线 → 它覆盖的小格下标（迁移用） */
export function migrateOreArtSegment(seg: OreArtSegment): number[] {
  const x0 = clamp(Math.round(Number(seg.x0) || 0), 0, ORE_ART_REF - 1)
  const y0 = clamp(Math.round(Number(seg.y0) || 0), 0, ORE_ART_REF - 1)
  const len = clamp(Math.round(Number(seg.len) || 0), 1, ORE_ART_REF)
  const x1 = clamp(x0 + len, 1, ORE_ART_REF)
  const y1 = clamp(y0 + ORE_ART_LEGACY_THICK, 1, ORE_ART_REF)
  const out: number[] = []
  for (let gy = Math.floor(y0 / ORE_ART_CELL_PX); gy <= Math.floor((y1 - 1) / ORE_ART_CELL_PX); gy++) {
    for (let gx = Math.floor(x0 / ORE_ART_CELL_PX); gx <= Math.floor((x1 - 1) / ORE_ART_CELL_PX); gx++) {
      if (gx < 0 || gy < 0 || gx >= ORE_ART_GRID || gy >= ORE_ART_GRID) continue
      out.push(gy * ORE_ART_GRID + gx)
    }
  }
  return out
}

/** 旧格式一组横线 → 去重后的格块下标 */
export function migrateOreArtSegments(segments: readonly OreArtSegment[]): number[] {
  return sanitizeOreArtBlocks(segments)
}

/** 把任意存档 / 内存里的值整理成合法格块：数字下标直接收，旧对象自动迁移 */
function sanitizeOreArtBlocks(list: unknown): number[] {
  if (!Array.isArray(list)) return []
  const out = new Set<number>()
  for (const item of list) {
    if (typeof item === 'number') {
      if (Number.isInteger(item) && item >= 0 && item < ORE_ART_CELLS) out.add(item)
      continue
    }
    if (!item || typeof item !== 'object') continue
    const legacy = item as { x0?: unknown; y0?: unknown; len?: unknown }
    if (legacy.x0 === undefined && legacy.y0 === undefined && legacy.len === undefined) continue
    for (const b of migrateOreArtSegment({
      x0: Number(legacy.x0),
      y0: Number(legacy.y0),
      len: Number(legacy.len),
    })) {
      out.add(b)
    }
  }
  return [...out].sort((a, b) => a - b)
}

/** 深拷贝一份手绘纹样；空对象返回 undefined（存档里不写空壳） */
export function cloneOreArt(src?: Record<string, number[]>): Record<string, number[]> | undefined {
  if (!src) return undefined
  const out: Record<string, number[]> = {}
  for (const [k, list] of Object.entries(src)) {
    const cell = Number(k)
    if (!Number.isInteger(cell) || cell < 0) continue
    const blocks = sanitizeOreArtBlocks(list)
    if (blocks.length > 0) out[k] = blocks
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** 某格的手绘格块；没画过返回空数组（只读，别直接 push） */
export function oreArtOf(map: MapData, cell: number): number[] {
  return map.oreArt?.[artKey(cell)] ?? []
}

/** 写入某格的格块；空数组 = 删掉这一格，回到程序生成 */
export function setOreArtBlocks(draft: MapDraft, cell: number, blocks: readonly number[]): void {
  const clean = sanitizeOreArtBlocks(blocks)
  if (clean.length === 0) {
    if (!draft.oreArt) return
    delete draft.oreArt[artKey(cell)]
    if (Object.keys(draft.oreArt).length === 0) draft.oreArt = undefined
    return
  }
  if (!draft.oreArt) draft.oreArt = {}
  draft.oreArt[artKey(cell)] = clean
}

/** 清掉一格的手绘纹样（清空按钮 / 换地块时用） */
export function clearOreArtCell(draft: MapDraft, cell: number): void {
  if (!draft.oreArt?.[artKey(cell)]) return
  setOreArtBlocks(draft, cell, [])
}

/**
 * 画格：把经过的小格填上；粗细 2 时每个格子再多填相邻的一格（合计 2 格高）。
 * 底行没有下一行时改填上一行，保证任何一格都能画出 2 格。
 */
export function paintOreArtBlocks(
  base: readonly number[],
  cells: readonly number[],
  thickness: OreArtThickness = 1,
): number[] {
  const out = new Set(sanitizeOreArtBlocks(base))
  for (const cell of cells) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= ORE_ART_CELLS) continue
    out.add(cell)
    if (thickness === 2) {
      const y = Math.floor(cell / ORE_ART_GRID)
      const buddy = y < ORE_ART_GRID - 1 ? cell + ORE_ART_GRID : y > 0 ? cell - ORE_ART_GRID : -1
      if (buddy >= 0) out.add(buddy)
    }
  }
  return [...out].sort((a, b) => a - b)
}

/** 擦格：把经过的小格从纹样里去掉（右键） */
export function eraseOreArtBlocks(base: readonly number[], cells: readonly number[]): number[] {
  const drop = new Set(cells)
  return sanitizeOreArtBlocks(base).filter((c) => !drop.has(c))
}

/** 「随机一段」：1~2 条 2~4 格长、1 格厚的碎条 */
export function randomOreArtBlocks(rnd: () => number = Math.random): number[] {
  const out = new Set<number>()
  const count = 1 + Math.floor(rnd() * 2)
  for (let s = 0; s < count; s++) {
    const len = 2 + Math.floor(rnd() * 3)
    const y = Math.floor(rnd() * ORE_ART_GRID)
    const x0 = Math.floor(rnd() * (ORE_ART_GRID - len + 1))
    for (let x = x0; x < x0 + len; x++) out.add(y * ORE_ART_GRID + x)
  }
  return [...out].sort((a, b) => a - b)
}

/** 「复制到同类格」：把这一格复制到地图上所有同类矿格，返回改了几格 */
export function copyOreArtToKind(
  draft: MapDraft,
  fromCell: number,
  kind: number,
  blocks?: readonly number[],
): number {
  if (draft.tiles[fromCell] !== kind) return 0
  const src = sanitizeOreArtBlocks(blocks ?? oreArtOf(draft, fromCell))
  if (src.length === 0) return 0
  let n = 0
  for (let i = 0; i < draft.tiles.length; i++) {
    if (i === fromCell || draft.tiles[i] !== kind) continue
    setOreArtBlocks(draft, i, src)
    n++
  }
  return n
}

/** 读存档里的 oreArt：键越界 / 值非法一律丢掉；旧线段格式自动迁移成格块 */
export function parseOreArt(
  raw: unknown,
  cols: number,
  rows: number,
  tiles?: Uint8Array,
): Record<string, number[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const n = cols * rows
  const out: Record<string, number[]> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const cell = Number(key)
    if (!Number.isInteger(cell) || cell < 0 || cell >= n) continue
    if (tiles && tiles[cell] !== TILE_ORE && tiles[cell] !== TILE_VEIN) continue
    const blocks = sanitizeOreArtBlocks(value)
    if (blocks.length > 0) out[key] = blocks
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export interface MapDraft extends MapData {
  cols: number
  rows: number
  /** 当前正在画的岔口（id）与组（下标），只用于编辑交互，不进存档 */
  selJunction?: number
  selGroup?: number
}

export function draftFromState(state: GameState): MapDraft {
  return {
    cols: state.cols,
    rows: state.rows,
    tiles: Uint8Array.from(state.tiles),
    dirt: Float64Array.from(state.dirt),
    spawns: [...state.spawns],
    anchorCell: state.anchorCell,
    junctions: state.junctions.map((j) => ({ id: j.id, groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })) })),
    oreArt: cloneOreArt(state.oreArt),
    noInitialTower: state.noInitialTower,
    ox: state.ox,
    oy: state.oy,
  }
}

export function draftFromRegion(
  region: RegionDef,
  /** T11α：关卡自带的样板地块（矿产 / 矿脉），重置地图时也要铺回去 */
  extraTiles?: { x: number; y: number; tile: number }[],
): MapDraft {
  const m = buildDefaultMap(region)
  for (const t of extraTiles ?? []) {
    if (!Number.isInteger(t.x) || !Number.isInteger(t.y)) continue
    if (t.x < 0 || t.y < 0 || t.x >= m.cols || t.y >= m.rows) continue
    if (t.tile !== TILE_ORE && t.tile !== TILE_VEIN) continue
    const i = t.y * m.cols + t.x
    if (m.tiles[i] !== TILE_NORMAL) continue
    m.tiles[i] = t.tile
    m.dirt[i] = 0
    m.dirtInitial[i] = 0
  }
  return {
    cols: region.cols,
    rows: region.rows,
    tiles: m.tiles,
    dirt: m.dirt,
    spawns: m.spawns,
    anchorCell: m.anchorCell,
    ox: 0,
    oy: 0,
  }
}

/** 鼠标快速拖动时会跳格：补一条 Bresenham 线 */
export function lineCells(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  if (![x0, y0, x1, y1, x1 - x0, y1 - y0].every(Number.isSafeInteger)) return out
  let x = x0
  let y = y0
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    out.push({ x, y })
    if (x === x1 && y === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x += sx
    }
    if (e2 <= dx) {
      err += dx
      y += sy
    }
  }
  return out
}

export interface GrowResult {
  left: number
  top: number
  right: number
  bottom: number
}

const NO_GROW: GrowResult = { left: 0, top: 0, right: 0, bottom: 0 }

/** 画到地图外就长网格：空置本来就是"地图之外"，所以地图尺寸不写死 */
export function ensureBounds(draft: MapDraft, x: number, y: number, minX = x, minY = y): GrowResult {
  const left = Math.max(0, -minX)
  const top = Math.max(0, -minY)
  const right = Math.max(0, x - (draft.cols - 1))
  const bottom = Math.max(0, y - (draft.rows - 1))
  if (!left && !top && !right && !bottom) return NO_GROW

  const cols = draft.cols + left + right
  const rows = draft.rows + top + bottom

  const tiles = new Uint8Array(cols * rows)
  const dirt = new Float64Array(cols * rows)
  const remap = (i: number): number => {
    const x = i % draft.cols
    const y = Math.floor(i / draft.cols)
    return (y + top) * cols + (x + left)
  }
  for (let i = 0; i < draft.tiles.length; i++) {
    const ni = remap(i)
    tiles[ni] = draft.tiles[i]
    dirt[ni] = draft.dirt[i]
  }
  draft.spawns = draft.spawns.map(remap)
  if (draft.anchorCell >= 0) draft.anchorCell = remap(draft.anchorCell)
  // ⚠ 岔口组存的是**格子下标**，不跟着搬就会指到隔壁去
  //（实测症状：画一张远处的地块，岔口全报"不是刷怪格/不可走"）
  if (draft.junctions) {
    for (const j of draft.junctions) {
      for (const g of j.groups) g.cells = g.cells.map(remap)
    }
  }
  // 纹样按格下标存：地图往左/上长时同一个键必须跟着搬，否则画会跑到别的格
  if (draft.oreArt) {
    const next: Record<string, number[]> = {}
    for (const [k, segs] of Object.entries(draft.oreArt)) {
      const i = Number(k)
      if (!Number.isInteger(i) || i < 0 || i >= draft.tiles.length) continue
      next[String(remap(i))] = segs
    }
    draft.oreArt = Object.keys(next).length > 0 ? next : undefined
  }
  draft.tiles = tiles
  draft.dirt = dirt
  draft.cols = cols
  draft.rows = rows
  // 往左/上长：数组原点挪一格，显示坐标保持不变
  if (left) draft.ox = (draft.ox ?? 0) - left
  if (top) draft.oy = (draft.oy ?? 0) - top
  return { left, top, right, bottom }
}

/**
 * 把一格**彻底换成**某种地块。
 *
 * 铁律（T5.2）：**任何地块都可以完全替换目标**，不许留残余。
 * 所以这里先把这个格子上所有"附着物"摘干净，再写地块值：
 *   - 刷怪点（draft.spawns）
 *   - 序锚（draft.anchorCell）
 *   - 岔口组里的引用（否则会指向一格已经不是路面的格子）
 *   - 污浊（dirt 是独立数组，不清就会"路面下面还在烂"）
 */
function setTile(draft: MapDraft, i: number, tile: number): void {
  draft.spawns = draft.spawns.filter((s) => s !== i)
  if (draft.anchorCell === i) draft.anchorCell = -1
  dropCellFromJunctions(draft, i)
  draft.dirt[i] = 0
  // 换掉矿格（矿 → 普通 / 矿脉 → 墙…）时，手绘纹样跟着地块一起走；
  // 同种矿再刷一遍则保留，避免手滑点一下就白画。
  if (draft.tiles[i] !== tile) clearOreArtCell(draft, i)
  draft.tiles[i] = tile
}

/**
 * 地图扩边之后，把**对局状态里所有按格下标存的东西**一起搬过去。
 *
 * 不搬的后果（实测）：怪物、塔、锚全部"位移"一大截，路径与岔口指到隔壁格。
 * 调用方搬完记得 `rebuildField(state)`，代价场是按 cols*rows 预分配的。
 */
export function shiftStateForGrow(
  state: GameState,
  grow: { left: number; top: number; oldCols: number; newCols: number; newRows: number },
): void {
  const { left, top, oldCols, newCols, newRows } = grow
  if (!left && !top && state.cols === newCols && state.rows === newRows) return
  const remap = (i: number): number => {
    const x = i % oldCols
    const y = Math.floor(i / oldCols)
    return (y + top) * newCols + (x + left)
  }
  const dx = left * state.cell
  const dy = top * state.cell

  // 地块本体也搬一份，保证 state 的下标和 draft 对得上（编辑器里两者混用）
  const tiles = new Uint8Array(newCols * newRows)
  const dirt = new Float64Array(newCols * newRows)
  for (let i = 0; i < state.tiles.length; i++) {
    const ni = remap(i)
    tiles[ni] = state.tiles[i]
    dirt[ni] = state.dirt[i]
  }
  state.tiles = tiles
  state.dirt = dirt
  if (state.oreArt) {
    const next: Record<string, number[]> = {}
    for (const [k, segs] of Object.entries(state.oreArt)) {
      const i = Number(k)
      if (!Number.isInteger(i) || i < 0 || i >= state.tiles.length) continue
      next[String(remap(i))] = segs
    }
    state.oreArt = Object.keys(next).length > 0 ? next : undefined
  }
  state.cols = newCols
  state.rows = newRows
  // grid 与 clearance 也是按 cols*rows 预分配的：不同步重建，后面 buildFlowField
  // 会拿旧长度的数组去索引 → "Cannot read properties of undefined (reading 'oneWay')"
  state.grid = makeGrid(state.tiles, state.cols, state.rows)
  state.clearance = buildClearance(state.tiles, state.cols, state.rows)

  state.spawns = state.spawns.map(remap)
  if (state.anchorCell >= 0) state.anchorCell = remap(state.anchorCell)
  state.anchor = { x: state.anchor.x + dx, y: state.anchor.y + dy }

  for (const t of state.towers) {
    t.cx += left
    t.cy += top
  }

  for (const e of state.enemies) {
    e.x += dx
    e.y += dy
    e.cell = remap(e.cell)
    e.path = e.path.map(remap)
    e.recent = e.recent.map(remap)
    const mem = new Map<number, number>()
    for (const [k, v] of e.memory) mem.set(remap(k), remap(v))
    e.memory = mem
  }

  state.junctions = state.junctions.map((j) => ({
    ...j,
    groups: j.groups.map((g) => ({ ...g, cells: g.cells.map(remap) })),
  }))
}

/** 某个格子从所有岔口组里摘掉（改地块时调用，避免残留死引用） */
export function dropCellFromJunctions(draft: MapDraft, cell: number): void {
  if (!draft.junctions) return
  for (const j of draft.junctions) {
    for (const g of j.groups) {
      const i = g.cells.indexOf(cell)
      if (i >= 0) g.cells.splice(i, 1)
    }
  }
  draft.junctions = draft.junctions.filter((j) => j.groups.some((g) => g.cells.length > 0))
  if (draft.junctions.length === 0) draft.junctions = undefined
}

export function addDiscoveredJunctions(draft: MapDraft): number {
  const nav = createNavigation(draft)
  const existing = draft.junctions ?? []
  const added: Junction[] = []
  let id = existing.reduce((max, j) => Math.max(max, j.id), 0)
  navigationPreview(nav, draft.spawns, (_at, branches) => {
    const alreadyMarked = [...existing, ...added].some(j => {
      const hits = branches.map(branch => j.groups.findIndex(g => g.cells.some(c => branch.includes(c))))
      return new Set(hits.filter(i => i >= 0)).size >= 2
    })
    if (!alreadyMarked) added.push({ id: ++id, groups: branches.map(cells => ({ cells: [...cells], weight: 1 })) })
  })
  if (added.length) {
    draft.junctions = [...existing, ...added]
    draft.selJunction = added[0].id
    draft.selGroup = 0
  }
  return added.length
}

let junctionSeq = 1
export function newJunction(draft: MapDraft): void {
  const list = draft.junctions ?? []
  const id = list.reduce((m, j) => Math.max(m, j.id), 0) + 1 || junctionSeq++
  list.push({ id, groups: [{ cells: [], weight: 1 }, { cells: [], weight: 1 }] })
  draft.junctions = list
  draft.selJunction = id
  draft.selGroup = 0
}

/**
 * 给某个岔口加一组。
 *
 * 必须传 `id`：按钮画在每一张岔口卡片里，如果只看 `selJunction`，
 * 点「岔口 1」卡片上的按钮会加到「岔口 2」上（用户报过的 bug）。
 * 加完顺手把这个岔口选中，新组立刻高亮，不会出现"按了没反应"。
 */
export function addJunctionGroup(draft: MapDraft, id: number = draft.selJunction ?? -1): void {
  const j = draft.junctions?.find((x) => x.id === id)
  if (!j) return
  draft.selJunction = j.id
  j.groups.push({ cells: [], weight: 1 })
  draft.selGroup = j.groups.length - 1
}

/** 删掉某个岔口的当前组；同样按卡片所在的岔口算，不跟着全局选中跑 */
export function removeJunctionGroup(draft: MapDraft, id: number = draft.selJunction ?? -1): void {
  const j = draft.junctions?.find((x) => x.id === id)
  if (!j) return
  if (j.groups.length <= 2) return
  draft.selJunction = j.id
  const gi = Math.min(Math.max(0, draft.selGroup ?? 0), j.groups.length - 1)
  j.groups.splice(gi, 1)
  draft.selGroup = 0
}

export function removeJunction(draft: MapDraft): void {
  if (!draft.junctions) return
  draft.junctions = draft.junctions.filter((j) => j.id !== draft.selJunction)
  if (draft.junctions.length === 0) draft.junctions = undefined
  draft.selJunction = draft.junctions?.[0]?.id
  draft.selGroup = 0
}

/**
 * 岔口笔刷：把格子画进/擦出「当前选中的那个岔口组」。
 *
 * 组是"一条分支的门口"，可以是一格也可以是几格 —— 所以这里只做增删，
 * 岔口分界本身（哪几个组、各自权重）由岔口窗口管理。
 */
function paintJunctionCell(draft: MapDraft, cell: number, erase: boolean): void {
  const j = draft.junctions?.find((x) => x.id === draft.selJunction)
  if (!j) return
  const gi = Math.min(Math.max(0, draft.selGroup ?? 0), j.groups.length - 1)
  const g = j.groups[gi]
  const at = g.cells.indexOf(cell)
  if (erase) {
    if (at >= 0) g.cells.splice(at, 1)
    return
  }
  if (!openTerrain(draft.tiles[cell], draft.dirt[cell])) return
  if (at >= 0) return
  // 一个格子只能属于一个组
  for (const jj of draft.junctions!) {
    for (const gg of jj.groups) {
      const k = gg.cells.indexOf(cell)
      if (k >= 0) gg.cells.splice(k, 1)
    }
  }
  g.cells.push(cell)
}

export function applyBrush(draft: MapDraft, x: number, y: number, brushId: BrushId, erase = false): GrowResult {
  // 右键 = 擦成普通地块（岔口笔刷的"擦"是清掉这一格的出口，单独处理）
  const brush: BrushId = erase && brushId !== 8 ? 1 : brushId

  // 空置：本来就是"地图之外"，不扩边
  if (brush === 6) {
    if (x < 0 || y < 0 || x >= draft.cols || y >= draft.rows) return NO_GROW
    setTile(draft, y * draft.cols + x, TILE_EMPTY)
    return NO_GROW
  }

  // 岔口笔刷：不改地块，只标"这里往哪走"
  if (brush === 8) {
    const g8 = ensureBounds(draft, x, y)
    const hx = x + g8.left
    const hy = y + g8.top
    if (hx < 0 || hy < 0 || hx >= draft.cols || hy >= draft.rows) return g8
    paintJunctionCell(draft, hy * draft.cols + hx, erase)
    return g8
  }

  const grow = ensureBounds(draft, x, y)
  const px = x + grow.left
  const py = y + grow.top
  if (px < 0 || py < 0 || px >= draft.cols || py >= draft.rows) return grow
  const i = py * draft.cols + px

  // 1 普通 · 2 路面 · 7 墙：直接换掉整格
  if (brush === 1) {
    setTile(draft, i, TILE_NORMAL)
    return grow
  }
  if (brush === 2) {
    setTile(draft, i, TILE_PATH)
    return grow
  }
  if (brush === 7) {
    setTile(draft, i, TILE_WALL)
    return grow
  }
  // T11α：矿产 / 矿脉（笔刷 9 / 10，地块 7 / 8）
  if (brush === 9) {
    setTile(draft, i, TILE_ORE)
    return grow
  }
  if (brush === 10) {
    setTile(draft, i, TILE_VEIN)
    return grow
  }

  // 3 污浊：熵体量叠加在**原地块**上
  //
  // 关键：**路面不能被拆掉**。污浊是"地块上的熵量"，不是一种地皮；
  // 以前涂污浊会把路面整格换成普通地块 → 那一格熵体过不去 →
  // "污浊挡住熵体"。现在路面照旧是路面（熵体照走，只是不能在那建塔，
  // 要先把污浊清掉）；其他地皮（刷怪点 / 序锚 / 墙）照旧被替换成普通地块。
  if (brush === 3) {
    if (draft.tiles[i] !== TILE_PATH) setTile(draft, i, TILE_NORMAL)
    draft.dirt[i] = 0.6
    return grow
  }

  // 4 刷怪点
  if (brush === 4) {
    setTile(draft, i, TILE_SPAWN)
    draft.spawns = [...draft.spawns, i].sort((a, b) => a - b)
    return grow
  }

  // 5 序锚：全局唯一，旧的锚退回普通地块
  const prev = draft.anchorCell
  if (prev >= 0 && prev !== i) setTile(draft, prev, TILE_NORMAL)
  setTile(draft, i, TILE_ANCHOR)
  draft.anchorCell = i
  return grow
}

export interface DraftValidation {
  ok: boolean
  errors: string[]
  paths: number[][]
  surface: Uint8Array
  unreachable: number[]
}

export function validateDraft(draft: MapDraft): DraftValidation {
  const errors: string[] = []
  let anchors = 0
  let spawns = 0
  for (let i = 0; i < draft.tiles.length; i++) {
    if (draft.tiles[i] === TILE_ANCHOR) anchors++
    if (draft.tiles[i] === TILE_SPAWN) spawns++
  }
  if (anchors !== 1) errors.push(anchors === 0 ? '缺少序锚' : '序锚只能有一个')
  if (spawns < 1) errors.push('至少需要一个刷怪点')

  const ox = draft.ox ?? 0
  const oy = draft.oy ?? 0
  const nav = anchors === 1 ? createNavigation(draft) : null
  const paths = nav ? navigationPreview(nav, draft.spawns) : []
  const unreachable = nav ? draft.spawns.filter(s => !Number.isFinite(nav.open.dist[s])) : []
  for (const s of unreachable) errors.push(
    `刷怪点 (${(s % draft.cols) + ox}, ${Math.floor(s / draft.cols) + oy}) 无法抵达序锚`,
  )
  const surface = (nav ?? createNavigation(draft)).surface
  return { ok: errors.length === 0, errors, paths, surface, unreachable: anchors === 1 ? unreachable : [...draft.spawns] }
}

/** 深拷贝岔口（草稿/快照/存档三处都要，避免共享同一个数组） */
function cloneJunctions(list?: Junction[]): Junction[] | undefined {
  if (!list || list.length === 0) return undefined
  return list.map((j) => ({ id: j.id, groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })) }))
}

/** 从存档里读岔口：格子越界的、组数不足两个的，一律丢掉 */
function parseJunctions(raw: unknown, cols: number, rows: number): Junction[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const n = cols * rows
  const out: Junction[] = []
  for (const j of raw) {
    if (!j || typeof j !== 'object') continue
    const jj = j as { id?: unknown; groups?: unknown }
    if (!Array.isArray(jj.groups)) continue
    const groups = []
    for (const g of jj.groups) {
      if (!g || typeof g !== 'object') continue
      const gg = g as { cells?: unknown; weight?: unknown }
      if (!Array.isArray(gg.cells)) continue
      const cells = gg.cells
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v >= 0 && v < n)
      const weight = typeof gg.weight === 'number' && Number.isFinite(gg.weight) ? Math.max(0, gg.weight) : 1
      groups.push({ cells, weight })
    }
    if (groups.length < 2) continue
    out.push({ id: Number(jj.id) || out.length + 1, groups })
  }
  return out.length > 0 ? out : undefined
}

export function draftToMap(draft: MapDraft): MapData {
  return {
    cols: draft.cols,
    rows: draft.rows,
    tiles: Uint8Array.from(draft.tiles),
    dirt: Float64Array.from(draft.dirt),
    spawns: [...draft.spawns],
    anchorCell: draft.anchorCell,
    junctions: cloneJunctions(draft.junctions),
    oreArt: cloneOreArt(draft.oreArt),
    noInitialTower: draft.noInitialTower === true,
    ox: draft.ox ?? 0,
    oy: draft.oy ?? 0,
  }
}

export interface DraftSnapshot {
  cols: number
  rows: number
  tiles: Uint8Array
  dirt: Float64Array
  spawns: number[]
  anchorCell: number
  ox: number
  oy: number
  noInitialTower: boolean
  /** 岔口也要进快照，否则撤销会把岔口丢掉 */
  junctions: Junction[]
  spawnPlan?: SpawnPlan
  /** 手绘纹样同样要进快照，撤销一笔不能把它留在原地 */
  oreArt?: Record<string, number[]>
}

export function snapshotDraft(draft: MapDraft, spawnPlan?: SpawnPlan | null): DraftSnapshot {
  return {
    cols: draft.cols,
    rows: draft.rows,
    tiles: Uint8Array.from(draft.tiles),
    dirt: Float64Array.from(draft.dirt),
    spawns: [...draft.spawns],
    anchorCell: draft.anchorCell,
    ox: draft.ox ?? 0,
    oy: draft.oy ?? 0,
    noInitialTower: draft.noInitialTower === true,
    junctions: cloneJunctions(draft.junctions) ?? [],
    spawnPlan: spawnPlan ? structuredClone(spawnPlan) : undefined,
    oreArt: cloneOreArt(draft.oreArt),
  }
}

export function restoreDraft(draft: MapDraft, snap: DraftSnapshot): void {
  draft.cols = snap.cols
  draft.rows = snap.rows
  draft.tiles = Uint8Array.from(snap.tiles)
  draft.dirt = Float64Array.from(snap.dirt)
  draft.spawns = [...snap.spawns]
  draft.anchorCell = snap.anchorCell
  draft.ox = snap.ox
  draft.oy = snap.oy
  draft.noInitialTower = snap.noInitialTower
  draft.junctions = cloneJunctions(snap.junctions)
  draft.oreArt = cloneOreArt(snap.oreArt)
  // 被撤销掉的岔口可能引用了已经不存在的格子，这里顺手清一遍
  const alive = new Set<number>()
  for (let i = 0; i < draft.tiles.length; i++) if (openTerrain(draft.tiles[i], draft.dirt[i])) alive.add(i)
  for (const j of draft.junctions ?? []) {
    for (const g of j.groups) g.cells = g.cells.filter((c) => alive.has(c))
  }
  draft.junctions = (draft.junctions ?? []).filter((j) => j.groups.some((g) => g.cells.length > 0))
  if (draft.junctions.length === 0) draft.junctions = undefined
  // 纹样也只该留在矿格上；撤销回"矿格已改成墙"时顺手清掉
  if (draft.oreArt) {
    for (const key of Object.keys(draft.oreArt)) {
      const i = Number(key)
      if (!Number.isInteger(i) || (draft.tiles[i] !== TILE_ORE && draft.tiles[i] !== TILE_VEIN)) {
        delete draft.oreArt[key]
      }
    }
    if (Object.keys(draft.oreArt).length === 0) draft.oreArt = undefined
  }
  draft.selJunction = draft.junctions?.[0]?.id
  draft.selGroup = 0
}

export function cellPointOf(draft: MapDraft, x: number, cell: number): { x: number; y: number } {
  return cellCenterOf(x, draft.cols, cell)
}

// ---------------------------------------------------------------- 存档

const MAP_KEY = (levelId: string) => `cunxu.map.${levelId}`
const LEGACY_MAP_KEY = (levelId: string) => `xujie.map.${levelId}`

export function saveDraft(levelId: string, draft: MapDraft): boolean {
  try {
    const key = MAP_KEY(levelId)
    const text = JSON.stringify(JSON.parse(exportDraft(draft)))
    if (projectStorage()!.getItem(key) !== text) projectStorage()!.setItem(key, text)
    return projectStorage()!.getItem(key) === text
  } catch {
    return false
  }
}

export function loadSavedDraft(levelId: string): MapDraft | null {
  try {
    if (!projectStorage()) return null
    // 改名迁移：新键为空时搬旧名的自定义地图（旧键保留）
    if (!projectStorage()!.getItem(MAP_KEY(levelId))) {
      const legacy = projectStorage()!.getItem(LEGACY_MAP_KEY(levelId))
      if (legacy) return parseDraft(legacy)
    }
    const raw = projectStorage()!.getItem(MAP_KEY(levelId))
    if (!raw) return null
    return parseDraft(raw)
  } catch {
    return null
  }
}

export function clearSavedDraft(levelId: string): void {
  try {
    if (!projectStorage()) return
    projectStorage()!.removeItem(MAP_KEY(levelId))
    projectStorage()!.removeItem(LEGACY_MAP_KEY(levelId))
  } catch {
    /* ignore */
  }
}

export function exportDraft(draft: MapDraft): string {
  return JSON.stringify({
    version: 'T2',
    cols: draft.cols,
    rows: draft.rows,
    tiles: Array.from(draft.tiles),
    dirt: Array.from(draft.dirt).map((v) => Math.round(v * 1000) / 1000),
    spawns: draft.spawns,
    anchorCell: draft.anchorCell,
    noInitialTower: draft.noInitialTower === true,
    ox: draft.ox ?? 0,
    oy: draft.oy ?? 0,
    oreArt: cloneOreArt(draft.oreArt),
    junctions: draft.junctions
      ? draft.junctions.map((j) => ({ id: j.id, groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })) }))
      : [],
  })
}

/**
 * 解析地图 JSON。传了 expectedCols / expectedRows 就要求尺寸一致（导入时防串档）；
 * 不传则按文件里的 cols/rows 还原（存档里的地图可能是扩过的）。
 */
export function parseDraft(text: string, expectedCols?: number, expectedRows?: number): MapDraft | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>
    const cols = Number(raw.cols)
    const rows = Number(raw.rows)
    if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols < 1 || rows < 1) return null
    if (expectedCols !== undefined && (cols !== expectedCols || rows !== expectedRows)) return null

    const tiles = Array.isArray(raw.tiles) ? raw.tiles : null
    const dirt = Array.isArray(raw.dirt) ? raw.dirt : null
    if (!tiles || tiles.length !== cols * rows) return null
    const t = Uint8Array.from(tiles.map((v) => Number(v) || 0))
    const d = new Float64Array(cols * rows)
    if (dirt) for (let i = 0; i < Math.min(dirt.length, d.length); i++) d[i] = Number(dirt[i]) || 0
    const spawns = Array.isArray(raw.spawns)
      ? raw.spawns.map((v) => Number(v)).filter((v) => v >= 0 && v < cols * rows)
      : []
    const anchorCell = Number(raw.anchorCell)
    const draft: MapDraft = {
      cols,
      rows,
      tiles: t,
      dirt: d,
      spawns,
      anchorCell: anchorCell >= 0 && anchorCell < cols * rows ? anchorCell : -1,
      noInitialTower: raw.noInitialTower === true,
      ox: Number(raw.ox) || 0,
      oy: Number(raw.oy) || 0,
      junctions: parseJunctions(raw.junctions, cols, rows),
      oreArt: parseOreArt(raw.oreArt, cols, rows, t),
    }
    if (draft.junctions && draft.junctions.length > 0) {
      draft.selJunction = draft.junctions[0].id
      draft.selGroup = 0
    }
    return draft
  } catch {
    return null
  }
}
