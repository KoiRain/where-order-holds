// T8 尺寸布局：全屏舞台，塔 96、根卡 120×76、子卡 84×56。
//
// T11.11.0 重写（Terry：「修复同级节点过多出现的重叠、显示不完整问题」）：
//   以前三根各固定 120°、兄弟按「叶子数」比例硬塞进父扇区 —— 兄弟一多，角度被压到
//   比卡片还窄，于是互相压住、标签糊成一团；再往外挤又被画布裁掉。
//   现在改成「按需求分角度」：
//     ① 自底向上算每一支至少需要多少角度 = max(兄弟数 × 最小间距, 各子支需求之和)；
//     ② 三根共享 360°，按需求比例分扇区（需求总和超过 360° 就整体把半径撑大，再算）；
//     ③ 父把扇区按子支需求比例分下去 —— 由构造保证每个兄弟都拿到 ≥ 最小间距。
//   最小间距按弦长算（卡片宽 + 缝），所以半径越大、允许的角度越小，不会越挤越糊。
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
/** 三根从塔心出发的角度：平台朝上、载体右下、动力左下（与旧版一致） */
const BASE_DEG: Record<string, number> = { 'sl-proj': -90, 'sl-base': 30, 'sl-launch': 150 }
/** 顺时针铺开的顺序：-90 → 30 → 150 */
const ROOT_ORDER = ['sl-proj', 'sl-base', 'sl-launch']
const TOWER_HALF = 42
/** 卡片宽度（含描边）与相邻卡之间要留的缝 */
const cardW = (depth: number): number => (depth <= 1 ? 84 : 60)
const GAP = 12
/** 一根就算没有子支，也至少占这么宽，免得三根挤成一坨 */
const MIN_ROOT_SPAN = 24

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

const radiusOf = (depth: number, scale: number): number =>
  (BIG_R[depth] ?? (BIG_R[4] ?? 620) + Math.max(0, depth - 4) * 150) * scale

/** 半径 r 的一圈上，相邻两卡不重叠所需的最小圆心角（度） */
const minGapDeg = (depth: number, scale: number): number => {
  const r = Math.max(1, radiusOf(depth, scale))
  const chord = cardW(depth) + GAP
  return (2 * Math.asin(Math.min(0.98, chord / (2 * r))) * 180) / Math.PI
}

export function layoutBig(nodes: TreeNode94[]): { nodes: BigNode[]; links: BigLink[]; maxX: number; maxY: number } {
  const children = new Map<string, TreeNode94[]>()
  for (const n of nodes) {
    if (!n.parent) continue
    const arr = children.get(n.parent) ?? []
    arr.push(n)
    children.set(n.parent, arr)
  }
  // 兄弟顺序固定下来（同一份数据每次布局都一样，导航才稳定）
  for (const arr of children.values()) arr.sort((a, b) => a.id.localeCompare(b.id))

  // ① 自底向上：每一支「至少需要多少角度」
  const need = new Map<string, number>()
  const needOf = (node: TreeNode94, scale: number, seen = new Set<string>()): number => {
    const memo = need.get(node.id)
    if (memo !== undefined) return memo
    if (seen.has(node.id)) return 0
    seen.add(node.id)
    const kids = children.get(node.id) ?? []
    const gap = minGapDeg(node.depth + 1, scale)
    const value = kids.length === 0
      ? 0
      : Math.max(kids.reduce((s, k) => s + Math.max(needOf(k, scale, seen), gap), 0), kids.length * gap)
    need.set(node.id, value)
    return value
  }

  const present = ROOT_ORDER.map((id) => nodes.find((n) => n.id === id) ?? null)
  let dropped = present.filter((n) => !n).length
  // ② 需求总和超过 360° 就把半径整体撑大，再算一遍（每轮都变大，必然收敛）
  let scale = 1
  for (let i = 0; i < 5; i++) {
    need.clear()
    const total = present.reduce((s, n) => s + (n ? Math.max(needOf(n, scale), MIN_ROOT_SPAN) : 0), 0)
    if (total <= 360) break
    scale *= (total / 360) * 1.04
  }
  need.clear()
  const weights = present.map((n) => (n ? Math.max(needOf(n, scale), MIN_ROOT_SPAN) : 0))
  const totalNeed = weights.reduce((a, b) => a + b, 0) || 360

  const out: BigNode[] = [
    { id: 'tower', kind: 'tower', parent: null, depth: 0, x: 0, y: 0, deg: 0, r: 0, slotDef: null },
  ]
  const place = (node: TreeNode94, deg: number, span: number, depth: number): void => {
    const r = radiusOf(depth, scale)
    const p = polar(deg, r)
    out.push({ id: node.id, kind: 'slot', parent: node.parent, depth, x: p.x, y: p.y, deg, r, slotDef: node.slotDef })
    const kids = children.get(node.id) ?? []
    if (kids.length === 0) return
    const gap = minGapDeg(depth + 1, scale)
    const kidWeights = kids.map((k) => Math.max(need.get(k.id) ?? 0, gap))
    const sum = kidWeights.reduce((a, b) => a + b, 0) || 1
    // 父扇区可能比需求宽（三根按比例分时通常会），多出来的按比例摊给子支
    const effSpan = Math.max(span, sum)
    const items = kids.map((k, i) => ({ k, w: (kidWeights[i]! / sum) * effSpan }))
    // 抖动只用来打散规整感：幅度压到间距的 1/4 以内，且做单调修正，绝不吃掉最小间距
    const centers: number[] = []
    let acc = deg - effSpan / 2
    for (const it of items) {
      centers.push(acc + it.w / 2)
      acc += it.w
    }
    const gapHalf = gap / 2
    const jitter = centers.map((c, i) => {
      const maxJ = Math.max(0, items[i]!.w / 2 - gapHalf)
      return c + hash01(`${node.id}|${items[i]!.k.id}`) * Math.min(maxJ, gap / 4)
    })
    const lo = deg - effSpan / 2 + gapHalf
    const hi = deg + effSpan / 2 - gapHalf
    for (let i = 1; i < jitter.length; i++) jitter[i] = Math.max(jitter[i]!, jitter[i - 1]! + gap)
    jitter[jitter.length - 1] = Math.min(jitter[jitter.length - 1]!, hi)
    for (let i = jitter.length - 2; i >= 0; i--) jitter[i] = Math.min(jitter[i]!, jitter[i + 1]! - gap)
    for (let i = 0; i < jitter.length; i++) jitter[i] = Math.max(lo, Math.min(hi, jitter[i]!))
    items.forEach((it, i) => place(it.k, jitter[i]!, it.w, depth + 1))
  }

  // 三根按需求比例分扇区，从平台那一支（-90°）顺时针铺开；
  // 三根需求相等时正好回到 -90 / 30 / 150 的老样子。
  let cursor = (BASE_DEG['sl-proj'] ?? -90) - ((360 * weights[0]!) / totalNeed) / 2
  present.forEach((node, i) => {
    const span = (360 * weights[i]!) / totalNeed
    if (node) place(node, cursor + span / 2, span, 1)
    cursor += span
  })
  if (dropped > 0) console.warn(`[layoutBig] 基础槽缺失 ${dropped} 个`)

  const links: BigLink[] = []
  const byId = new Map(out.map((n) => [n.id, n]))
  for (const n of out) {
    if (!n.parent) continue
    const p = byId.get(n.parent)
    if (!p) {
      dropped++
      console.warn('[layoutBig] 父节点缺失，丢线', n.id, '←', n.parent)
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
