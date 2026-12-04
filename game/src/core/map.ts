import { TILE_ANCHOR, TILE_EMPTY, TILE_NORMAL, TILE_PATH, TILE_SPAWN } from './types'
import type { MapData, RegionDef, Vec2 } from './types'

export interface CellBounds {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** 非空地块的包围盒；空置 = 地图之外，不撑大取景 */
export function mapBounds(tiles: Uint8Array, cols: number, rows: number): CellBounds {
  let x0 = cols
  let y0 = rows
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (tiles[y * cols + x] === TILE_EMPTY) continue
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return { x0: 0, y0: 0, x1: Math.max(0, cols - 1), y1: Math.max(0, rows - 1) }
  return { x0, y0, x1, y1 }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 稳定哈希，用于给每个格子一个固定的小抖动 */
export function hashCell(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function cellCenter(px: number, py: number, cell: number): Vec2 {
  return { x: (px + 0.5) * cell, y: (py + 0.5) * cell }
}

export function cellCenterOf(cellIdx: number, cols: number, cell: number): Vec2 {
  const x = cellIdx % cols
  const y = Math.floor(cellIdx / cols)
  return cellCenter(x, y, cell)
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(px - ax, py - ay)
  let t = ((px - ax) * dx + (py - ay) * dy) / len2
  t = clamp(t, 0, 1)
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

export function distanceToPath(px: number, py: number, path: Vec2[]): number {
  let best = Infinity
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const d = distToSegment(px, py, a.x, a.y, b.x, b.y)
    if (d < best) best = d
  }
  return best
}

export function pathCumulative(path: Vec2[]): { cum: number[]; total: number } {
  const cum = [0]
  let total = 0
  for (let i = 1; i < path.length; i++) {
    total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
    cum.push(total)
  }
  return { cum, total }
}

export function pointAt(path: Vec2[], cum: number[], dist: number): { x: number; y: number; angle: number } {
  if (path.length === 0) return { x: 0, y: 0, angle: 0 }
  if (dist <= 0) {
    const a = path[0]
    const b = path[Math.min(1, path.length - 1)]
    return { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  const total = cum[cum.length - 1]
  if (dist >= total) {
    const a = path[path.length - 2]
    const b = path[path.length - 1]
    return { x: b.x, y: b.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  let i = 1
  while (i < cum.length && cum[i] < dist) i++
  const a = path[i - 1]
  const b = path[i]
  const segLen = cum[i] - cum[i - 1] || 1
  const t = (dist - cum[i - 1]) / segLen
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

// ---------------------------------------------------------------- 默认地图

export interface DefaultMap extends MapData {
  dirtInitial: Float64Array
}

export function buildEmptyMap({ cols, rows }: Pick<RegionDef, 'cols' | 'rows'>): MapData {
  return {
    cols,
    rows,
    tiles: new Uint8Array(cols * rows).fill(TILE_EMPTY),
    dirt: new Float64Array(cols * rows),
    spawns: [],
    junctions: [],
    anchorCell: Math.floor(rows / 2) * cols + Math.floor(cols / 2),
    noInitialTower: true,
  }
}

export function hasPlacedAnchor(map: Pick<MapData, 'tiles' | 'anchorCell'>): boolean {
  return map.tiles[map.anchorCell] === TILE_ANCHOR
}

/** 把地区配置里的折线路径 / 斑块污浊，转成一次性的 tiles 数据（之后以 tiles 为准） */
export function buildDefaultMap(region: RegionDef): DefaultMap {
  const { cols, rows, cell } = region
  const n = cols * rows
  const tiles = new Uint8Array(n).fill(TILE_NORMAL)
  const dirt = new Float64Array(n)

  const pts: Vec2[] = region.path.map(([x, y]) => ({ x: x * cell, y: y * cell }))
  const { cum, total } = pathCumulative(pts)
  const step = Math.max(1, cell / 18)
  for (let d = 0; d <= total; d += step) {
    const p = pointAt(pts, cum, d)
    const cx = Math.floor(p.x / cell)
    const cy = Math.floor(p.y / cell)
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue
    tiles[cy * cols + cx] = TILE_PATH
  }

  // 刷怪点：熵井中心那格（T1 的"井"在 T2 变成刷怪地块）
  const spawnX = clamp(Math.floor(region.well.x), 0, cols - 1)
  const spawnY = clamp(Math.floor(region.well.y), 0, rows - 1)
  const spawnCell = spawnY * cols + spawnX
  tiles[spawnCell] = TILE_SPAWN

  // 序锚
  const anchorCell = region.anchor[1] * cols + region.anchor[0]
  tiles[anchorCell] = TILE_ANCHOR

  // 污浊：只来自散落斑块（旧的"永久熵井"取消，熵井变成全局浓度值）
  for (const patch of region.patches) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x
        if (i === anchorCell) continue
        const c = cellCenter(x, y, cell)
        const d = Math.hypot(c.x - patch.x * cell, c.y - patch.y * cell)
        if (d > patch.r * cell) continue
        const fall = Math.pow(1 - d / (patch.r * cell), 0.9)
        const v = patch.e * fall * (0.85 + 0.3 * hashCell(x, y, 7))
        if (v > dirt[i]) dirt[i] = Math.round(v * 1000) / 1000
      }
    }
  }

  return {
    cols,
    rows,
    tiles,
    dirt,
    dirtInitial: Float64Array.from(dirt),
    spawns: [spawnCell],
    anchorCell,
  }
}

/** 编辑器用：从地区配置重置成默认地图 */
export function defaultMap(region: RegionDef): MapData {
  const m = buildDefaultMap(region)
  return {
    cols: m.cols,
    rows: m.rows,
    tiles: m.tiles,
    dirt: m.dirt,
    spawns: m.spawns,
    anchorCell: m.anchorCell,
  }
}
