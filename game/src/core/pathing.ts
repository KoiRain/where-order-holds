import { TILE_ANCHOR, isWalkableTile } from './types'
import type { FlowField } from './types'

/**
 * 中心线图：每格到最近"非路面格"的步数。
 * 宽路中间值大、贴边值小；1 格宽的路全是 1。
 */
export function buildClearance(tiles: Uint8Array, cols: number, rows: number): Int16Array {
  const n = cols * rows
  const dist = new Int16Array(n).fill(-1)
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  for (let i = 0; i < n; i++) {
    if (!isWalkableTile(tiles[i])) {
      dist[i] = 0
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const cell = queue[head++]
    const cx = cell % cols
    const cy = (cell - cx) / cols
    const nd = dist[cell] + 1
    if (cy > 0) visit(cell - cols)
    if (cy < rows - 1) visit(cell + cols)
    if (cx > 0) visit(cell - 1)
    if (cx < cols - 1) visit(cell + 1)
    function visit(ni: number): void {
      if (dist[ni] !== -1) return
      if (!isWalkableTile(tiles[ni])) return
      dist[ni] = nd
      queue[tail++] = ni
    }
  }
  return dist
}

/**
 * 从序锚做 4 向 BFS，得到"每格到序锚的步数 + 下一格"。
 * blocked[cell] = 1 表示该格当前不可通行（塔占格）。
 */
export function buildFlowField(
  tiles: Uint8Array,
  cols: number,
  rows: number,
  blocked: Uint8Array | null,
  anchorCell: number,
): FlowField {
  const n = cols * rows
  const dist = new Int32Array(n).fill(-1)
  const next = new Int32Array(n).fill(-1)
  const field: FlowField = { dist, next }

  if (anchorCell < 0 || anchorCell >= n) return field
  if (tiles[anchorCell] !== TILE_ANCHOR) return field
  if (blocked && blocked[anchorCell]) return field

  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  dist[anchorCell] = 0
  queue[tail++] = anchorCell

  while (head < tail) {
    const cell = queue[head++]
    const cx = cell % cols
    const cy = (cell - cx) / cols
    const nd = dist[cell] + 1

    for (let k = 0; k < 4; k++) {
      if (k === 0 && cy === 0) continue
      if (k === 1 && cy === rows - 1) continue
      if (k === 2 && cx === 0) continue
      if (k === 3 && cx === cols - 1) continue
      const ni = k === 0 ? cell - cols : k === 1 ? cell + cols : k === 2 ? cell - 1 : cell + 1
      if (dist[ni] !== -1) continue
      if (!isWalkableTile(tiles[ni])) continue
      if (blocked && blocked[ni]) continue
      dist[ni] = nd
      next[ni] = cell
      queue[tail++] = ni
    }
  }

  return field
}

/**
 * 沿 next 回溯出格子序列；不可达返回 []。
 *
 * T5：序锚是实心实体（不可通行），所以**路径终点取「锚相邻格」**——
 * 熵体走到那里就转入撞锚态，不会"想走进锚格里"。
 */
export function pathFrom(field: FlowField, startCell: number): number[] {
  if (startCell < 0 || startCell >= field.dist.length) return []
  if (field.dist[startCell] < 0) return []
  const out: number[] = [startCell]
  let cur = startCell
  let guard = 0
  while (field.dist[cur] > 1 && field.next[cur] !== -1 && guard++ < field.dist.length + 2) {
    cur = field.next[cur]
    out.push(cur)
  }
  return out
}

export function isReachable(field: FlowField, cell: number): boolean {
  return cell >= 0 && cell < field.dist.length && field.dist[cell] >= 0
}
