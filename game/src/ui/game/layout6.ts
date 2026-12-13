// T9.6 的树 = T9.5.4 的那棵树，只换了配件表。
//
// 2026-11-09 Terry：「我只不过是让你们改了下已有的配件类型，这在升级树页面里不就是改几个字的事？
// 至于直接把整个树结构全部重写？？」—— 所以坐标算法一行不自己写，直接喂给 T9.5.4 的 layoutBig：
// 塔心在中心、平台/动力/载体三条支从塔心扇形放射、每个口按叶子数分角度。
// 这里只做两件事：① 把 T9.6 的装配（三根/口）翻成 layoutBig 认识的节点  ② 给附槽算「宿主右侧一格」的位置。
import type { Assemble, PartTable, TowerType } from '../../core/part6'
import { buildView } from '../../core/assemble6'
import type { AsmSlotView, AsmView } from '../../core/assemble6'
import type { TreeNode94 } from '../../core/tree94'
import { layoutBig } from './layoutBig'

export const VIEW_W = 1280
export const VIEW_H = 860
export const MID_X = VIEW_W / 2
export const MID_Y = VIEW_H / 2

/** layoutBig 只认这三个 baseSlot id 来定三根的角度（-90 / 150 / 30），别改 */
export const ROOT_SLOTDEF: Record<string, string> = { p: 'sl-proj', w: 'sl-launch', c: 'sl-base' }

/** 卡片半宽（跟 loadoutPanel.css 的 80 / 56 对得上） */
const halfOf = (depth: number): number => (depth <= 1 ? 40 : 28)
/** 附槽格子 40px、贴着宿主右缘留 8px、上下彼此隔 4px */
export const ATTACH_SIZE = 40
const ATTACH_HALF = ATTACH_SIZE / 2
const ATTACH_PAD = 8
const ATTACH_GAP = 4

export interface L6Node {
  /** layoutBig 里的 id：根是 sl-proj/sl-launch/sl-base，口是装配 path */
  id: string
  /** 真实的装配 path（p / w / c / c/0 …），面板用它认槽 */
  path: string
  kind: 'tower' | 'slot'
  depth: number
  x: number
  y: number
  slot: AsmSlotView | null
}

export interface L6Attach {
  /** 宿主路径（p / w / c / c/0 …） */
  host: string
  /** 这一格是宿主的第几个附槽 */
  index: number
  /** 宿主一共几个附槽 */
  count: number
  x: number
  y: number
  depth: number
  slot: AsmSlotView
}

export interface L6Link {
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Layout6 {
  nodes: L6Node[]
  links: L6Link[]
  attach: L6Attach[]
  /** 参与布局的槽（给键盘和右栏查槽用） */
  slots: AsmSlotView[]
  /** buildView 的原始结果（缺件 / 全部候选 / 树深 都从这里读） */
  view: AsmView
  scale: number
}

/**
 * 装配 → 节点 + 连线 + 附槽。
 *
 * 2026-11-09 修：以前「节点」只从 view.slots 推，而 view.slots 里没有「已装的口」——
 * 于是第 2 层装了件之后既画不出来、也点不开换件（Terry：「非达到特定等级不会出现枝」）。
 * 现在已装的件和空口一起并成一张表，再按等级滤：等级没放开的**空口**不画，已装的件永远画。
 */
export function layout6(
  asm: Assemble,
  table: PartTable,
  level: number,
  god = false,
  tower?: TowerType,
): Layout6 {
  // T11α-b：候选件按塔型过滤；已装件仍照常画（不偷偷把旧件变没）。
  const view = buildView(asm, table, tower, level)
  const maxDepth = level
  const visible = (depth: number, filled: boolean): boolean => god || filled || depth <= maxDepth

  // ---- ① 一张表：已装的件（带 parent）+ 空着的口 ----
  interface Entry {
    path: string
    parent: string | null
    depth: number
    filled: boolean
  }
  const byPath = new Map<string, Entry>()
  for (const n of view.nodes) {
    byPath.set(n.path, { path: n.path, parent: n.parent, depth: n.depth, filled: true })
  }
  for (const s of view.slots) {
    if (s.kind === 'attach' || byPath.has(s.path)) continue
    byPath.set(s.path, { path: s.path, parent: s.host, depth: s.kind === 'root' ? 1 : s.depth, filled: false })
  }
  const shown = [...byPath.values()].filter((e) => visible(e.depth, e.filled))
  const shownPaths = new Set(shown.map((e) => e.path))
  // 父没画出来，子也不画（父只可能是空口，空口的子本来就不存在，这里只是兜底）
  const kept = shown.filter((e) => !e.parent || shownPaths.has(e.parent))

  // ---- ② 翻成 layoutBig 的节点：根用槽定义名当 id（layoutBig 靠它认角度），path 另存 ----
  const idOf = (path: string): string => ROOT_SLOTDEF[path] ?? path
  const pathById = new Map<string, string>()
  const tree: TreeNode94[] = kept.map((e) => {
    const id = idOf(e.path)
    pathById.set(id, e.path)
    return {
      kind: 'slot',
      id,
      parent: e.parent ? idOf(e.parent) : 'tower',
      depth: e.depth,
      slotDef: ROOT_SLOTDEF[e.path] ?? null,
    }
  })

  // ---- ③ 坐标交给 T9.5.4 的 layoutBig，一行不改 ----
  const big = layoutBig(tree)
  const slotByPath = new Map<string, AsmSlotView>()
  for (const s of view.slots) if (!slotByPath.has(s.path)) slotByPath.set(s.path, s)

  const nodes: L6Node[] = big.nodes.map((n) => {
    const path = n.kind === 'tower' ? 'tower' : pathById.get(n.id) ?? n.id
    return {
      id: n.id,
      path,
      kind: n.kind,
      depth: n.depth,
      x: n.x,
      y: n.y,
      slot: slotByPath.get(path) ?? null,
    }
  })

  // ---- ④ 附槽：宿主右边竖着排，有几格画几格（Terry：「多附槽无法正常显示」）----
  // 横着排会顶进宿主自己的口扇（宿主在 r=170、口在 r=320，横排五格正好穿过那一圈），
  // 所以贴着宿主右缘往下摞：位置不变、又不跟口打架。
  const posOf = new Map(nodes.filter((n) => n.kind !== 'tower').map((n) => [n.path, n]))
  const counts = new Map<string, number>()
  for (const s of view.slots) {
    if (s.kind !== 'attach' || !s.host) continue
    counts.set(s.host, (counts.get(s.host) ?? 0) + 1)
  }
  const attach: L6Attach[] = []
  for (const s of view.slots) {
    if (s.kind !== 'attach' || !s.host) continue
    const h = posOf.get(s.host)
    if (!h) continue
    const idx = Number(s.path.split('#')[1] ?? 0)
    const count = counts.get(s.host) ?? 1
    attach.push({
      host: s.host,
      index: idx,
      count,
      x: h.x + halfOf(h.depth) + ATTACH_PAD + ATTACH_HALF,
      y: h.y + (idx - (count - 1) / 2) * (ATTACH_SIZE + ATTACH_GAP),
      depth: h.depth,
      slot: s,
    })
  }

  // ---- ⑤ 缩放：按树的外接框算，附槽也算进去，别让它跑出画布 ----
  let maxX = 0
  let maxY = 0
  for (const n of nodes) {
    const h = n.kind === 'tower' ? 46 : halfOf(n.depth) + 4
    maxX = Math.max(maxX, Math.abs(n.x) + h)
    maxY = Math.max(maxY, Math.abs(n.y) + h)
  }
  for (const a of attach) {
    maxX = Math.max(maxX, Math.abs(a.x) + ATTACH_HALF)
    maxY = Math.max(maxY, Math.abs(a.y) + ATTACH_HALF)
  }
  // T11.11.0：同级一多，外接框会变大；旧版下限 0.5 会把它顶出画布（「显示不完整」），
  // 现在放宽到 0.34 —— 再大就让玩家用滚轮/缩放自己看，绝不裁掉节点。
  const scale = Math.max(
    0.34,
    Math.min(0.92, (VIEW_W / 2 - 40) / Math.max(1, maxX), (VIEW_H / 2 - 34) / Math.max(1, maxY)),
  )

  const visSlots = view.slots.filter((s) => {
    if (s.kind === 'attach') return !!s.host && posOf.has(s.host)
    return shownPaths.has(s.path)
  })

  return { nodes, links: big.links, attach, slots: visSlots, view, scale }
}
