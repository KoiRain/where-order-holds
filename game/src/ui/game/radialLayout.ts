// T8 尺寸：全屏舞台的布局包装（大卡）。布局坐标由 layoutBig 给。
import type { UpgradesData } from '../../core/types'
import { maxDepthForLevel, partById } from '../../core/upgrades'
import { visibleNodes } from '../../core/tree94'
import { layoutBig } from './layoutBig'

export const CANVAS_W = 1280
export const CANVAS_H = 860
export const VIEW_MID_X = CANVAS_W / 2
export const VIEW_MID_Y = CANVAS_H / 2

export interface RadialNode {
  id: string
  kind: 'tower' | 'slot'
  parent: string | null
  depth: number
  x: number
  y: number
  label: string
  star: number | null
  partId?: string
  slotDef: string | null
  equipped?: boolean
}

export interface RadialLink {
  from: string
  to: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface RadialLayout {
  nodes: RadialNode[]
  links: RadialLink[]
  scale: number
}

export function radialLayout(
  data: UpgradesData,
  loadout: Record<string, string>,
  level: number,
  god = false,
): RadialLayout {
  const maxDepth = maxDepthForLevel(level)
  const visible = visibleNodes(loadout, data as never).filter(
    (n) => n.kind === 'tower' || god || n.depth <= maxDepth || !!loadout[n.id],
  )
  const defOf = new Map(visible.map((n) => [n.id, n.slotDef]))
  const { nodes, links, maxX, maxY } = layoutBig(visible)
  const out: RadialNode[] = nodes.map((n) => {
    const part = n.kind === 'tower' ? null : partById(data, loadout[n.id])
    return {
      id: n.id,
      kind: n.kind,
      parent: n.parent,
      depth: n.depth,
      x: n.x,
      y: n.y,
      label: part?.name ?? '',
      star: part?.star ?? null,
      partId: part?.id,
      slotDef: defOf.get(n.id) ?? null,
      equipped: !!part,
    }
  })
  const scale = Math.max(
    0.5,
    Math.min(0.9, (CANVAS_W / 2 - 60) / Math.max(1, maxX), (CANVAS_H / 2 - 50) / Math.max(1, maxY)),
  )
  return { nodes: out, links, scale }
}
