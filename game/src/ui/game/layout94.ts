// T9.4 布局（41 号 §三）：同 depth 共圆、环不画、父子直线、按叶子数分角。
import type { TreeNode94 } from '../../core/tree94'

export interface LaidNode94 {
  id: string
  kind: 'tower' | 'slot'
  depth: number
  deg: number
  r: number
  x: number
  y: number
  parent: string | null
}

export interface Link94 {
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export const R94 = [0, 112, 208, 304, 400] as const
const BASE_DEG: Record<string, number> = {
  'sl-proj': -90,
  'sl-launch': 150,
  'sl-base': 30,
}
const TOWER_HALF = 32
const SLOT_HALF = 14

const polar = (deg: number, r: number): { x: number; y: number } => {
  const rad = (deg * Math.PI) / 180
  return { x: Math.cos(rad) * r, y: Math.sin(rad) * r }
}

/** 返回节点坐标与直线边；同 depth 的 r 固定，角度按子树叶子数分配 */
export function layout94(nodes: TreeNode94[]): { nodes: LaidNode94[]; links: Link94[] } {
  const children = new Map<string, TreeNode94[]>()
  for (const n of nodes) {
    if (!n.parent) continue
    const arr = children.get(n.parent) ?? []
    arr.push(n)
    children.set(n.parent, arr)
  }
  const leaves = new Map<string, number>()
  const countLeaves = (id: string, guard = 0): number => {
    if (guard > 8) return 1
    const kids = children.get(id) ?? []
    const n = kids.length === 0 ? 1 : kids.reduce((s, k) => s + countLeaves(k.id, guard + 1), 0)
    leaves.set(id, n)
    return n
  }
  for (const base of ['sl-proj', 'sl-launch', 'sl-base']) countLeaves(base)

  const out: LaidNode94[] = [
    { id: 'tower', kind: 'tower', depth: 0, deg: 0, r: 0, x: 0, y: 0, parent: null },
  ]
  const place = (node: TreeNode94, deg: number, span: number, depth: number): void => {
    const r = R94[Math.min(4, depth)] ?? 400
    const p = polar(deg, r)
    out.push({ id: node.id, kind: 'slot', depth, deg, r, x: p.x, y: p.y, parent: node.parent })
    const kids = children.get(node.id) ?? []
    const total = kids.reduce((s, k) => s + (leaves.get(k.id) ?? 1), 0) || 1
    let start = deg - span / 2
    for (const kid of kids) {
      const w = ((leaves.get(kid.id) ?? 1) / total) * span
      place(kid, start + w / 2, w, depth + 1)
      start += w
    }
  }
  for (const base of ['sl-proj', 'sl-launch', 'sl-base']) {
    const node = nodes.find((n) => n.id === base)
    if (!node) continue
    place(node, BASE_DEG[base] ?? 0, 120, 1)
  }

  const links: Link94[] = []
  for (const n of out) {
    if (!n.parent) continue
    const p = out.find((x) => x.id === n.parent)
    if (!p) continue
    const d = Math.hypot(n.x - p.x, n.y - p.y) || 1
    const ux = (n.x - p.x) / d
    const uy = (n.y - p.y) / d
    const k = Math.max(Math.abs(ux), Math.abs(uy)) || 1
    const from = (p.kind === 'tower' ? TOWER_HALF : SLOT_HALF) / k
    links.push({
      from: p.id,
      to: n.id,
      x1: p.x + ux * from,
      y1: p.y + uy * from,
      x2: n.x - (ux * SLOT_HALF) / k,
      y2: n.y - (uy * SLOT_HALF) / k,
    })
  }
  return { nodes: out, links }
}
