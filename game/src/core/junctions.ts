// 手绘岔口：路线骨架仍是自动最短路，**只在玩家画了岔口的那道门上**由玩家决定走哪条。
//
// 模型：
//   岔口分界（Junction） = 路线分开的那道门
//   ├─ 岔口组 A（一格或几格 + 权重）
//   └─ 岔口组 B（一格或几格 + 权重）
// 熵体走到门口（同时挨着两组格子）时，按权重选一组进去；之后继续沿最短路走向序锚。

import type { FlowField, Junction } from './types'

/** 只保留"成立"的岔口：至少两组、每组至少一格 */
export function validJunctions(list?: Junction[]): Junction[] {
  if (!list) return []
  return list
    .map((j) => ({ id: j.id, groups: j.groups.filter((g) => g.cells.length > 0) }))
    .filter((j) => j.groups.length >= 2)
}

const GOLDEN = 0.6180339887498949

/** 四邻（带横向越界保护） */
function nbrs(c: number, cols: number, rows: number): number[] {
  const x = c % cols
  const y = (c - x) / cols
  const out: number[] = []
  if (y > 0) out.push(c - cols)
  if (y + 1 < rows) out.push(c + cols)
  if (x > 0) out.push(c - 1)
  if (x + 1 < cols) out.push(c + 1)
  return out
}

export interface JunctionChoice {
  ji: number
  gi: number
  /** 该组里离序锚最近的那一格（熵体就往这格走） */
  cell: number
  weight: number
}

/**
 * 站在 cur，该不该在这里做一次"岔口选择"？
 *
 * 判据：**沿默认最短路往前看几步，最先踏进哪个岔口组**。看到了就在这里决定 ——
 * 也就是"在分开之前决定"，而不是站到某条分支里再回头。
 *
 * 为什么不用"上下左右是否贴着两组"：那要求玩家把叉口格画得严丝合缝贴着分叉点，
 * 往里画一格就永远触发不了（实测就是这个问题）。
 */
export function junctionDecision(
  field: FlowField,
  junctions: Junction[],
  cur: number,
  cols: number,
  rows: number,
  lookahead = 5,
): { ji: number; choices: JunctionChoice[] } | null {
  if (junctions.length === 0) return null

  // 沿最短路向前窥视，找到第一个落进某组的格子
  const probe: number[] = []
  let c = cur
  for (let k = 0; k < lookahead; k++) {
    const nx = field.next[c]
    if (nx < 0) break
    probe.push(nx)
    c = nx
  }
  if (probe.length === 0) return null

  for (let ji = 0; ji < junctions.length; ji++) {
    const j = junctions[ji]
    const hit = j.groups.findIndex((g) => g.cells.some((x) => probe.includes(x)))
    if (hit < 0) continue

    const choices: JunctionChoice[] = []
    for (let gi = 0; gi < j.groups.length; gi++) {
      const g = j.groups[gi]
      let best = -1
      // 取"从 cur 出发最近的一格"，这样路线不会为了进组而绕过半个地图
      const d = bfsFrom(field, cur, cols, rows, null)
      for (const cell of g.cells) {
        if (field.dist[cell] < 0 || d[cell] < 0) continue
        if (best < 0 || d[cell] < d[best]) best = cell
      }
      if (best >= 0) choices.push({ ji, gi, cell: best, weight: Math.max(0, g.weight) })
    }
    return choices.length >= 2 ? { ji, choices } : null
  }
  return null
}

/** 从 start 出发的 BFS 步数（只看能到序锚的格子） */
function bfsFrom(
  field: FlowField,
  start: number,
  cols: number,
  rows: number,
  blocked: Set<number> | null,
  /** 这一格即使在 blocked 里也放行（通常就是"我们现在站的格子"） */
  allow = -1,
): Int32Array {
  const n = cols * rows
  const d = new Int32Array(n).fill(-1)
  d[start] = 0
  const queue = [start]
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi]
    for (const nb of nbrs(c, cols, rows)) {
      if (field.dist[nb] < 0 || d[nb] >= 0) continue
      if (blocked && blocked.has(nb) && nb !== allow) continue
      d[nb] = d[c] + 1
      queue.push(nb)
    }
  }
  return d
}

/**
 * 从 from 走到 target 的最短路（避开 blocked）。岔口要"改道去另一组"时用。
 */
export function pathTo(
  field: FlowField,
  cols: number,
  rows: number,
  from: number,
  target: number,
  blocked: Set<number>,
): number[] {
  if (from === target) return [from]
  const d = bfsFrom(field, target, cols, rows, blocked.size > 0 ? blocked : null, from)
  if (d[from] < 0) return []
  const out = [from]
  let cur = from
  for (let step = 0; step < cols * rows + 8 && cur !== target; step++) {
    let best = -1
    for (const nb of nbrs(cur, cols, rows)) {
      if (d[nb] < 0) continue
      if (best < 0 || d[nb] < d[best]) best = nb
    }
    if (best < 0) return []
    out.push(best)
    cur = best
  }
  return cur === target ? out : []
}

/** 按权重抽一个 */
function pickIndex(choices: JunctionChoice[], phase: number): number {
  const total = choices.reduce((a, c) => a + c.weight, 0)
  if (total <= 0) return 0
  let u = (phase % 1) * total
  for (let i = 0; i < choices.length; i++) {
    u -= choices[i].weight
    if (u <= 0) return i
  }
  return choices.length - 1
}

/**
 * 绕开「已经走过的格子」重算一段：从 from 出发、不进 blocked，走到序锚。
 *
 * 为什么必须要这个：岔口经常把人带到"绕远"的一侧，而从那一格沿最短路回锚，
 * 第一步就是**退回岔口**。不绕开它，路线会当场断掉。
 */
export function routeAvoiding(
  field: FlowField,
  cols: number,
  rows: number,
  from: number,
  anchor: number,
  blocked: Set<number>,
): number[] {
  const n = cols * rows
  if (from === anchor) return [from]
  if (blocked.has(anchor) || field.dist[anchor] < 0) return []
  const d = new Int32Array(n).fill(-1)
  d[anchor] = 0
  const queue = [anchor]
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi]
    for (const nb of nbrs(c, cols, rows)) {
      if (field.dist[nb] < 0 || d[nb] >= 0) continue
      // 起点本身可能在 blocked 里（它就是我们站的那格），必须放行
      if (blocked.has(nb) && nb !== from) continue
      d[nb] = d[c] + 1
      queue.push(nb)
    }
  }
  if (d[from] < 0) return []
  const out = [from]
  let cur = from
  for (let step = 0; step < n + 8 && cur !== anchor; step++) {
    let best = -1
    for (const nb of nbrs(cur, cols, rows)) {
      if (d[nb] < 0) continue
      if (best < 0 || d[nb] < d[best]) best = nb
    }
    if (best < 0) return []
    out.push(best)
    cur = best
  }
  return cur === anchor ? out : []
}

/**
 * 走一条路线：到岔口按权重选组，其余按最短路。
 * `roll` 是这个个体的初始相位，保证同一岔口上的连续个体轮流落进不同组。
 */
export function junctionPath(
  field: FlowField,
  junctions: Junction[],
  start: number,
  anchor: number,
  cols: number,
  rows: number,
  roll = 0,
): number[] {
  if (field.dist[start] < 0) return []
  if (start === anchor) return [start]
  const out = [start]
  const seen = new Set<number>([start])
  const usedJunctions = new Set<number>()
  let cur = start
  let phase = roll % 1

  for (let step = 0; step < cols * rows + 16; step++) {
    // T5：序锚相邻格就是终点（锚格不可通行，走到这里转撞锚）
    if (cur === anchor || field.dist[cur] <= 1) break
    let nxt = -1

    if (!usedJunctions.size || true) {
      const dec = junctionDecision(field, junctions, cur, cols, rows)
      if (dec && !usedJunctions.has(dec.ji)) {
        const avail = dec.choices.filter((c) => !seen.has(c.cell))
        if (avail.length >= 2) {
          phase = (phase + GOLDEN) % 1
          const pick = avail[pickIndex(avail, phase)]
          usedJunctions.add(dec.ji)
          if (nbrs(cur, cols, rows).includes(pick.cell)) {
            nxt = pick.cell
          } else {
            const seg = pathTo(field, cols, rows, cur, pick.cell, seen)
            if (seg.length >= 2) {
              for (const c of seg.slice(1)) {
                if (seen.has(c)) continue
                out.push(c)
                seen.add(c)
              }
              cur = pick.cell
              continue
            }
          }
        }
      }
    }

    if (nxt < 0) {
      const nx = field.next[cur]
      if (nx >= 0 && !seen.has(nx)) nxt = nx
    }

    if (nxt < 0) {
      const seg = routeAvoiding(field, cols, rows, cur, anchor, seen)
      if (seg.length < 2) break
      nxt = seg[1]
    }

    out.push(nxt)
    seen.add(nxt)
    cur = nxt
  }
  return out
}

/**
 * 编辑器绿线：在岔口处分叉，每个岔口组各画一条。
 */
export function junctionBranches(
  field: FlowField,
  junctions: Junction[],
  start: number,
  anchor: number,
  cols: number,
  rows: number,
): number[][] {
  const out: number[][] = []
  const uniq = new Set<string>()
  if (field.dist[start] < 0) return out

  const walk = (cur: number, path: number[], seen: Set<number>, used: Set<number>): void => {
    for (;;) {
      // T5：锚相邻格 = 终点（序锚不可通行）
      if (cur === anchor || field.dist[cur] <= 1) {
        const k = path.join(',')
        if (!uniq.has(k)) {
          uniq.add(k)
          out.push(path)
        }
        return
      }

      const dec = junctionDecision(field, junctions, cur, cols, rows)
      const choices = dec && !used.has(dec.ji) ? dec.choices.filter((c) => !seen.has(c.cell)) : []
      if (dec && choices.length >= 2) {
        for (const c of choices) {
          const seg = pathTo(field, cols, rows, cur, c.cell, seen)
          if (seg.length < 2) continue
          const nextSeen = new Set(seen)
          for (const k of seg.slice(1)) nextSeen.add(k)
          const nextUsed = new Set(used)
          nextUsed.add(dec.ji)
          walk(c.cell, [...path, ...seg.slice(1)], nextSeen, nextUsed)
        }
        return
      }

      let nxt = field.next[cur]
      if (nxt >= 0 && seen.has(nxt)) {
        const seg = routeAvoiding(field, cols, rows, cur, anchor, seen)
        nxt = seg.length >= 2 ? seg[1] : -1
      }
      if (nxt < 0 || seen.has(nxt)) return
      path.push(nxt)
      seen.add(nxt)
      cur = nxt
    }
  }

  walk(start, [start], new Set([start]), new Set())
  return out
}
