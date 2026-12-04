// T4 寻路核心：图模型（单层/多层留位）、Dijkstra 代价场、三层决策。
// 只依赖 types，不碰 DOM。
import { TILE_ANCHOR, isWalkableTile } from './types'
import type { CostField, CostWeights, GameState, MapGrid, TileLayer } from './types'

export const DIRS: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

/** 全局唯一格 ID：layer * (cols*rows) + y*cols + x。单层时等价于 y*cols+x。 */
export function cellId(layer: number, x: number, y: number, cols: number, rows: number): number {
  return layer * cols * rows + y * cols + x
}

export function cellOf(state: GameState, id: number): { layer: number; x: number; y: number } {
  const size = state.cols * state.rows
  const layer = Math.floor(id / size)
  const rem = id - layer * size
  return { layer, x: rem % state.cols, y: Math.floor(rem / state.cols) }
}

/** 造一层：速度/单向/风本版全默认 */
export function makeLayer(tiles: Uint8Array, cols: number, rows: number): TileLayer {
  const n = cols * rows
  return {
    cols,
    rows,
    tiles,
    speedMul: new Float32Array(n).fill(1),
    oneWay: new Uint8Array(n),
    windX: new Float32Array(n),
    windY: new Float32Array(n),
  }
}

export function makeGrid(tiles: Uint8Array, cols: number, rows: number): MapGrid {
  return { layers: [makeLayer(tiles, cols, rows)], portals: [] }
}

const W0: CostWeights = { threat: 0, wind: 0 }

/** 一层里某个全局 id 的 4 邻（考虑单向：只限制"离开"） */
function layerNeighbors(layer: TileLayer, baseId: number, x: number, y: number): number[] {
  const out: number[] = []
  const oneWay = layer.oneWay[y * layer.cols + x]
  for (let d = 0; d < 4; d++) {
    if (oneWay !== 0 && oneWay !== d + 1) continue
    const nx = x + DIRS[d][0]
    const ny = y + DIRS[d][1]
    if (nx < 0 || ny < 0 || nx >= layer.cols || ny >= layer.rows) continue
    const ni = ny * layer.cols + nx
    if (!isWalkableTile(layer.tiles[ni])) continue
    out.push(baseId + ni)
  }
  return out
}

/**
 * 从序锚反向 Dijkstra：edgeCost(from,to) = 1/speedMul[to] + threat*threat[to] + wind*逆风 + portal。
 * 输出 cost（到锚最小代价）与 next（朝锚下一跳）。
 */
export function buildCostField(
  grid: MapGrid,
  anchorId: number,
  blocked: Set<number> | null,
  weights: CostWeights = W0,
  threat: Float32Array | null = null,
  key = '',
): CostField {
  const layer0 = grid.layers[0]
  const cols = layer0.cols
  const rows = layer0.rows
  const size = cols * rows
  const n = size * grid.layers.length
  const cost = new Float32Array(n).fill(Infinity)
  const next = new Int32Array(n).fill(-1)
  const done = new Uint8Array(n)
  cost[anchorId] = 0

  const dirOf = (from: number, to: number): number => {
    const a = from % size
    const b = to % size
    const ax = a % cols
    const ay = Math.floor(a / cols)
    const bx = b % cols
    const by = Math.floor(b / cols)
    if (bx === ax + 1 && by === ay) return 1
    if (bx === ax - 1 && by === ay) return 3
    if (by === ay + 1 && bx === ax) return 2
    if (by === ay - 1 && bx === ax) return 0
    return -1
  }

  // 从 u（离锚更近）放松 v（更远）；v→u 的代价 = 进入 u
  const relax = (u: number, v: number, extra: number): void => {
    if (blocked?.has(v)) return
    const lu = u % size
    const L = grid.layers[Math.floor(u / size)]
    const baseMul = L ? L.speedMul[lu] || 1 : 1
    let ec = 1 / Math.max(0.05, baseMul) + extra
    if (weights.threat > 0 && threat) ec += weights.threat * (threat[u] || 0)
    if (weights.wind > 0 && L) {
      const d = dirOf(v, u)
      if (d >= 0) {
        const wx = L.windX[lu] || 0
        const wy = L.windY[lu] || 0
        const along = wx * DIRS[d][0] + wy * DIRS[d][1]
        if (along < 0) ec += weights.wind * -along
      }
    }
    const nd = cost[u] + ec
    if (nd < cost[v]) {
      cost[v] = nd
      next[v] = u
      heapPush(queue, v, nd)
    }
  }

  const queue: { id: number; d: number }[] = []
  heapPush(queue, anchorId, 0)

  while (queue.length > 0) {
    const { id: u, d } = heapPop(queue)
    if (done[u]) continue
    if (d > cost[u] + 1e-6) continue
    done[u] = 1
    const layerIdx = Math.floor(u / size)
    const layer = grid.layers[layerIdx]
    const rem = u - layerIdx * size
    const x = rem % cols
    const y = Math.floor(rem / cols)
    for (const v of layerNeighbors(layer, layerIdx * size, x, y)) relax(u, v, 0)
    // 传送门：当成额外邻边
    for (const p of grid.portals) {
      if (p.from === u) relax(u, p.to, p.cost)
      else if (p.to === u && p.bidir) relax(u, p.from, p.cost)
    }
  }
  return { cost, next, key }
}

// 简单的二叉小顶堆（n 很小，但别用 sort 每轮）
interface HeapItem {
  id: number
  d: number
}
function heapPush(h: HeapItem[], id: number, d: number): void {
  h.push({ id, d })
  let i = h.length - 1
  while (i > 0) {
    const p = (i - 1) >> 1
    if (h[p].d <= h[i].d) break
    ;[h[p], h[i]] = [h[i], h[p]]
    i = p
  }
}
function heapPop(h: HeapItem[]): HeapItem {
  const top = h[0]
  const last = h.pop()!
  if (h.length > 0) {
    h[0] = last
    let i = 0
    for (;;) {
      const l = i * 2 + 1
      const r = l + 1
      let m = i
      if (l < h.length && h[l].d < h[m].d) m = l
      if (r < h.length && h[r].d < h[m].d) m = r
      if (m === i) break
      ;[h[m], h[i]] = [h[i], h[m]]
      i = m
    }
  }
  return top
}

// ------------------------------------------------------------ 场缓存

const CACHE = new Map<string, CostField>()
const MAX_CACHE = 8
let builds = 0

/** 按指纹取场；同一指纹第二次直接命中（测试用打点） */
export function getCostField(
  grid: MapGrid,
  anchorId: number,
  blocked: Set<number> | null,
  weights: CostWeights,
  threat: Float32Array | null,
  key: string,
): CostField {
  const hit = CACHE.get(key)
  if (hit) {
    CACHE.delete(key)
    CACHE.set(key, hit)
    return hit
  }
  builds++
  const f = buildCostField(grid, anchorId, blocked, weights, threat, key)
  CACHE.set(key, f)
  if (CACHE.size > MAX_CACHE) {
    const first = CACHE.keys().next().value
    if (first !== undefined) CACHE.delete(first)
  }
  return f
}

export function costFieldBuilds(): number {
  return builds
}

export function resetCostFieldCache(): void {
  CACHE.clear()
  builds = 0
}

/** 风接口：位置 + 风 * dt（本版全 0） */
export function windStep(state: GameState, x: number, y: number, dt: number): { x: number; y: number } {
  const layer = state.grid.layers[0]
  if (!layer) return { x, y }
  const c = Math.floor(y / state.cell) * state.cols + Math.floor(x / state.cell)
  if (c < 0 || c >= state.cols * state.rows) return { x, y }
  const wx = layer.windX[c] || 0
  const wy = layer.windY[c] || 0
  if (!wx && !wy) return { x, y }
  return { x: x + wx * state.cell * dt, y: y + wy * state.cell * dt }
}

export const ANCHOR_TILE = TILE_ANCHOR
