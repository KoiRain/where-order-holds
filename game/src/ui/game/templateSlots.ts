// T11.11.0：升级树页面长按 T 调出的「八分圆盘」——8 个模板位。
//
// 存的是模板库里的条目 id（loadTemplateLibrary 的 LibraryTemplate.id）。
// 库里的条目被删掉之后，这里读出来会自动变成「空位」，不会指向不存在的模板。
import { projectStorage } from '../../save/fileStorage'
import { loadTemplateLibrary } from '../../save/portableTemplates'

export const TEMPLATE_SLOTS_KEY = 'cunxu.templateSlots.v1'
export const SLOT_COUNT = 8

const empty = (): (string | null)[] => Array.from({ length: SLOT_COUNT }, () => null)

/** 读 8 个模板位；坏数据一律当空位处理（绝不因为一段脏 JSON 把界面打挂） */
export function loadTemplateSlots(): (string | null)[] {
  const store = projectStorage()
  if (!store) return empty()
  try {
    const raw = store.getItem(TEMPLATE_SLOTS_KEY)
    if (!raw) return empty()
    const doc = JSON.parse(raw) as { version?: number; slots?: unknown[] }
    if (doc?.version !== 1 || !Array.isArray(doc.slots)) return empty()
    const alive = new Set(loadTemplateLibrary().map((e) => e.id))
    return Array.from({ length: SLOT_COUNT }, (_, i) => {
      const id = doc.slots?.[i]
      return typeof id === 'string' && alive.has(id) ? id : null
    })
  } catch {
    return empty()
  }
}

export function saveTemplateSlot(index: number, id: string | null): (string | null)[] {
  const slots = loadTemplateSlots()
  if (index < 0 || index >= SLOT_COUNT) return slots
  slots[index] = id
  const store = projectStorage()
  if (store) store.setItem(TEMPLATE_SLOTS_KEY, JSON.stringify({ version: 1, slots }))
  return slots
}
