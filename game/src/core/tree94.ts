// T9.4 递归树（41 号 §一）：节点只有 tower / slot；槽实例 id = 父件id:槽定义id:序。
import type { UpgradesData } from './types'

export interface SlotDef94 {
  id: string
  accept: string[]
}

export interface Part94 {
  id: string
  name: string
  cls: string
  depth: number
  star: number
  openSlots: string[]
  isDefault?: boolean
}

export interface TreeNode94 {
  kind: 'tower' | 'slot'
  id: string
  parent: string | null
  depth: number
  slotDef: string | null
  partId?: string
}

export const BASE_SLOTS = ['sl-proj', 'sl-launch', 'sl-base'] as const
export const MAX_DEPTH = 4

type Data94 = UpgradesData & { slots?: SlotDef94[]; parts: Part94[] }

export function part94ById(data: Data94, id: string | null | undefined): Part94 | null {
  if (!id) return null
  return data.parts.find((p) => p.id === id) ?? null
}

export function slotDefById(data: Data94, id: string): SlotDef94 | null {
  return (data.slots ?? []).find((s) => s.id === id) ?? null
}

/** 装在哪：默认件按 cls 装三基础槽 */
export function defaultLoadout94(data: Data94): Record<string, string> {
  const out: Record<string, string> = {}
  for (const slotId of BASE_SLOTS) {
    const def = slotDefById(data, slotId)
    const cls = def?.accept[0]
    const part = data.parts.find((p) => p.depth === 1 && p.cls === cls && p.isDefault)
    if (part) out[slotId] = part.id
  }
  return out
}

/** 递归可见节点（A1/A2/A3 的直接被测函数） */
export function visibleNodes(loadout: Record<string, string>, data: Data94): TreeNode94[] {
  const out: TreeNode94[] = [
    { kind: 'tower', id: 'tower', parent: null, depth: 0, slotDef: null },
  ]
  const walk = (parentSlot: string, partId: string, depth: number): void => {
    if (depth > MAX_DEPTH) return
    const part = part94ById(data, partId)
    if (!part) return
    part.openSlots.forEach((defId, i) => {
      const inst = `${partId}:${defId}:${i}`
      out.push({ kind: 'slot', id: inst, parent: parentSlot, depth, slotDef: defId, partId: loadout[inst] })
      const child = loadout[inst]
      if (child) walk(inst, child, depth + 1)
    })
  }
  for (const baseSlot of BASE_SLOTS) {
    out.push({ kind: 'slot', id: baseSlot, parent: 'tower', depth: 1, slotDef: baseSlot, partId: loadout[baseSlot] })
    const part = part94ById(data, loadout[baseSlot])
    if (part) walk(baseSlot, part.id, 2)
  }
  return out
}

/** 某槽可装的件：accept 匹配 + depth 匹配（内部过滤，界面不解释） */
export function partsForSlotDef(data: Data94, slotDefId: string, depth: number): Part94[] {
  const def = slotDefById(data, slotDefId)
  if (!def) return []
  return data.parts.filter((p) => p.depth === depth && def.accept.includes(p.cls))
}

/** 装/卸：返回新的 loadout；卸父件会清掉不再可见的子树键 */
export function setSlot94(
  loadout: Record<string, string>,
  slotId: string,
  partId: string | null,
  data: Data94,
): Record<string, string> {
  const next: Record<string, string> = { ...loadout }
  if (partId === null) delete next[slotId]
  else next[slotId] = partId
  const visible = new Set(visibleNodes(next, data).map((n) => n.id))
  for (const key of Object.keys(next)) {
    if (key !== slotId && !visible.has(key)) delete next[key]
  }
  return next
}
