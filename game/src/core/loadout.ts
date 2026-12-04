// ⚠ T8 起**退场**：物品槽（7 槽 × 纯数值）已被升级树取代，
// 运行路径只认 `core/upgrades.ts`（`PartDef` / `applyParts` / `setSlot`）。
// 这个文件按"不许删文件"保留作回退参考，**新代码一行都不要 import 它**。
//
// T6.1 物品槽结算：loadout（槽 id → 物品 id）→ 塔的有效数值。
// 纯函数，不碰 DOM、不读 localStorage。
import type { ItemDef, ItemsData, TowerStats } from './types'

export function itemById(data: ItemsData, id: string | null | undefined): ItemDef | null {
  if (!id) return null
  return data.items.find((it) => it.id === id) ?? null
}

export function slotName(data: ItemsData, slotId: string): string {
  return data.slots.find((s) => s.id === slotId)?.name ?? slotId
}

/** 这个槽能被哪些物品填（右侧列表就列这些） */
export function itemsForSlot(data: ItemsData, slotId: string): ItemDef[] {
  return data.items.filter((it) => it.slot === slotId)
}

/** 能不能把 itemId 装进 slotId。只查形状，不管父槽有没有长出来（那是 canOpen） */
export function canFit(slotId: string, itemId: string, data: ItemsData): boolean {
  const item = itemById(data, itemId)
  return item !== null && item.slot === slotId
}

/**
 * 默认装载：只有带 `isDefault` 的物品会被填进它自己的槽。
 * 三条 L1 槽（弹射物 / 弹射器 / 基座）= 箭矢 / 皮筋 / 木块。
 */
export function defaultLoadout(data: ItemsData): Record<string, string> {
  const out: Record<string, string> = {}
  for (const item of data.items) {
    if (!item.isDefault) continue
    if (out[item.slot]) continue
    out[item.slot] = item.id
  }
  return out
}

/** 所有物品声明过的子槽（= 需要父槽装了东西才存在的槽） */
function childSlotIds(data: ItemsData): Set<string> {
  const set = new Set<string>()
  for (const item of data.items) for (const c of item.children) set.add(c)
  return set
}

/**
 * 当前看得见的槽，按 data.slots 的顺序：
 *   · 根槽（没有任何物品把它当 children）= 永远在
 *   · 子槽 = 父槽里装着的物品声明了它，才长出来
 */
export function visibleSlots(loadout: Record<string, string>, data: ItemsData): string[] {
  const child = childSlotIds(data)
  const out: string[] = []
  for (const slot of data.slots) {
    if (!child.has(slot.id)) {
      out.push(slot.id)
      continue
    }
    for (const slotId of Object.keys(loadout)) {
      const item = itemById(data, loadout[slotId])
      if (item && item.slot === slotId && item.children.includes(slot.id)) {
        out.push(slot.id)
        break
      }
    }
  }
  return out
}

/** 这个槽现在是不是长出来了（根槽永远算长出来） */
export function canOpen(slotId: string, loadout: Record<string, string>, data: ItemsData): boolean {
  return visibleSlots(loadout, data).includes(slotId)
}

/** 根槽：没有任何物品把它声明成子槽 */
export function rootSlots(data: ItemsData): string[] {
  const child = childSlotIds(data)
  return data.slots.filter((s) => !child.has(s.id)).map((s) => s.id)
}

/**
 * 装 / 换 / 卸（itemId 传 null = 卸下），返回**新的** loadout。
 * 父槽换了之后不再产出某个子槽时，子槽里装的物品一并卸掉（递归到稳定）。
 */
export function setSlot(
  loadout: Record<string, string>,
  slotId: string,
  itemId: string | null,
  data: ItemsData,
): Record<string, string> {
  const next: Record<string, string> = { ...loadout }
  if (itemId === null) delete next[slotId]
  else next[slotId] = itemId

  // 最多 8 轮：数据里槽的层级就两层，给够余量
  for (let guard = 0; guard < 8; guard++) {
    const visible = new Set(visibleSlots(next, data))
    let pruned = false
    for (const key of Object.keys(next)) {
      if (visible.has(key)) continue
      delete next[key]
      pruned = true
    }
    if (!pruned) break
  }
  return next
}

/** 已装槽数（底部「已装 x / y 槽」用） */
export function equippedCount(loadout: Record<string, string>): number {
  return Object.keys(loadout).length
}

/**
 * 所有属性都从这里出：base 由 composeTower 得到。
 * 默认 loadout 的 mods 全空，所以必须逐项等于 base（测试兜底）。
 */
export function effectiveFromLoadout(
  base: TowerStats,
  loadout: Record<string, string>,
  data: ItemsData,
): TowerStats {
  let range = base.range
  let structure = base.structure
  let interval = base.interval
  let damage = base.damage
  let speed = base.projectileSpeed
  // 按 data.slots 的顺序结算，结果与 Object.keys 的顺序无关
  for (const slot of data.slots) {
    const item = itemById(data, loadout[slot.id])
    if (!item) continue
    const m = item.mods
    if (m.rangeAdd) range += m.rangeAdd
    if (m.rangeMul) range *= m.rangeMul
    if (m.structureMul) structure *= m.structureMul
    if (m.intervalMul) interval *= m.intervalMul
    if (m.damageMul) damage *= m.damageMul
    if (m.speedMul) speed *= m.speedMul
  }
  return {
    range,
    turn: base.turn,
    interval,
    damage,
    projectileSpeed: speed,
    structure,
  }
}

/** 副弹丸伤害系数（没有就 0） */
export function secondaryFromLoadout(loadout: Record<string, string>, data: ItemsData): number {
  for (const slot of data.slots) {
    const item = itemById(data, loadout[slot.id])
    if (item && item.mods.secondary) return item.mods.secondary
  }
  return 0
}
