// T8 尺寸布局：全屏舞台，塔 96、根卡 120×76、子卡 84×56。
import type { TreeNode94 } from '../../core/tree94'

export interface BigNode {
  id: string
  kind: 'tower' | 'slot'
  parent: string | null
  depth: number
  x: number
  y: number
  deg: number
  r: number
  slotDef: string | null
}

export interface BigLink {
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export const BIG_R = [0, 170, 320, 470, 620]
const BASE_DEG: Record<string, number> = { 'sl-proj': -90, 'sl-launch': 150, 'sl-base': 30 }
const TOWER_HALF = 42

const hash01 = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 2000) / 1000 - 1
}
const cardHalf = (depth: number): number => (depth <= 1 ? 40 : 28)

const polar = (deg: number, r: number): { x: number; y: number } => {
  const a = (deg * Math.PI) / 180
  return { x: Math.cos(a) * r, y: Math.sin(a) * r }
}

export function layoutBig(nodes: TreeNode94[]): { nodes: BigNode[]; links: BigLink[]; maxX: number; maxY: number } {
  const children = new Map<string, TreeNode94[]>()
  for (const n of nodes) {
    if (!n.parent) continue
    const arr = children.get(n.parent) ?? []
    arr.push(n)
    children.set(n.parent, arr)
  }
  const leaves = new Map<string, number>()
  const count = (id: string, guard = 0): number => {
    if (guard > 8) return 1
    const kids = children.get(id) ?? []
    const v = kids.length === 0 ? 1 : kids.reduce((s, k) => s + count(k.id, guard + 1), 0)
    leaves.set(id, v)
    return v
  }
  for (const b of ['sl-proj', 'sl-launch', 'sl-base']) count(b)

  const out: BigNode[] = [
    { id: 'tower', kind: 'tower', parent: null, depth: 0, x: 0, y: 0, deg: 0, r: 0, slotDef: null },
  ]
  const place = (node: TreeNode94, deg: number, span: number, depth: number): void => {
    const r = BIG_R[depth] ?? (BIG_R[4] ?? 620) + Math.max(0, depth - 4) * 150
    const p = polar(deg, r)
    out.push({ id: node.id, kind: 'slot', parent: node.parent, depth, x: p.x, y: p.y, deg, r, slotDef: node.slotDef })
    const kids = children.get(node.id) ?? []
    if (kids.length === 0) return
    const childDepth = depth + 1
    const childR = BIG_R[childDepth] ?? (BIG_R[4] ?? 620) + Math.max(0, childDepth - 4) * 150
    const childHalf = childDepth <= 1 ? 40 : 28
    const minGap = Math.min(80, (2 * Math.asin(Math.min(0.95, (childHalf + 7) / Math.max(1, childR)))) * 180 / Math.PI)
    // G3：挤不下就向外圈借角度，不把兄弟夹到同一角度
    const effSpan = Math.max(span, kids.length * minGap)
    const total = kids.reduce((s, k) => s + (leaves.get(k.id) ?? 1), 0) || 1
    const items = kids.map((k) => ({ k, w: ((leaves.get(k.id) ?? 1) / total) * effSpan }))
    let acc = deg - effSpan / 2
    const centers = items.map((it) => {
      const c = acc + it.w / 2
      acc += it.w
      return c
    })
    const jitter = centers.map((c, i) => {
      const maxJ = Math.max(0, items[i].w / 2 - minGap / 2)
      return c + hash01(`${node.id}|${items[i].k.id}`) * maxJ * 0.75
    })
    const lo = deg - effSpan / 2 + minGap / 2
    const hi = deg + effSpan / 2 - minGap / 2
    for (let i = 1; i < jitter.length; i++) jitter[i] = Math.max(jitter[i], jitter[i - 1] + minGap)
    jitter[jitter.length - 1] = Math.min(jitter[jitter.length - 1], hi)
    for (let i = jitter.length - 2; i >= 0; i--) jitter[i] = Math.min(jitter[i], jitter[i + 1] - minGap)
    for (let i = 0; i < jitter.length; i++) jitter[i] = Math.max(lo, Math.min(hi, jitter[i]))
    items.forEach((it, i) => place(it.k, jitter[i], it.w, childDepth))
  }
  let dropped = 0
  for (const b of ['sl-proj', 'sl-launch', 'sl-base']) {
    const node = nodes.find((n) => n.id === b)
    if (!node) {
      console.warn('[layoutBig] 基础槽缺失，断了这一支', b)
      dropped++
      continue
    }
    place(node, BASE_DEG[b] ?? 0, 120, 1)
  }

  const links: BigLink[] = []
  for (const n of out) {
    if (!n.parent) continue
    const p = out.find((x) => x.id === n.parent)
    if (!p) {
      console.warn('[layoutBig] 父节点缺失，丢线', n.id, '←', n.parent)
      dropped++
      continue
    }
    const d = Math.hypot(n.x - p.x, n.y - p.y) || 1
    const ux = (n.x - p.x) / d
    const uy = (n.y - p.y) / d
    const fromHalf = p.kind === 'tower' ? TOWER_HALF : p.depth <= 1 ? 40 : 28
    const toHalf = cardHalf(n.depth)
    const k = Math.max(Math.abs(ux), Math.abs(uy)) || 1
    links.push({
      from: p.id,
      to: n.id,
      x1: p.x + (ux / k) * fromHalf,
      y1: p.y + (uy / k) * fromHalf,
      x2: n.x - (ux / k) * toHalf,
      y2: n.y - (uy / k) * toHalf,
    })
  }
  if (dropped > 0) console.warn(`[layoutBig] 共丢 ${dropped} 条线`)
  let maxX = 0
  let maxY = 0
  for (const n of out) {
    const half = n.kind === 'tower' ? TOWER_HALF : n.depth <= 1 ? 42 : 30
    maxX = Math.max(maxX, Math.abs(n.x) + half)
    maxY = Math.max(maxY, Math.abs(n.y) + half)
  }
  return { nodes: out, links, maxX, maxY }
}
