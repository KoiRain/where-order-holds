import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { BASE_SLOTS, defaultLoadout94, setSlot94, visibleNodes, type Part94 } from '../src/core/tree94'
import type { UpgradesData } from '../src/core/types'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const byId = (id: string): Part94 => {
  const p = data.parts.find((x) => x.id === id)
  if (!p) throw new Error('missing ' + id)
  return p
}
const l1 = (cls: string): Part94 => {
  const p = data.parts.find((x) => x.depth === 1 && x.cls === cls)
  if (!p) throw new Error('missing l1 ' + cls)
  return p
}

describe('T9.5 装载补充（槽实例）', () => {
  it('三个基础槽都能换 depth-1 件', () => {
    let lo = defaultLoadout94(data)
    for (const slotId of BASE_SLOTS) {
      const def = data.slots.find((s) => s.id === slotId)!
      const p = l1(def.accept[0])
      lo = setSlot94(lo, slotId, p.id, data)
      expect(lo[slotId]).toBe(p.id)
    }
  })

  it('depth-1 件换回默认件也成立', () => {
    let lo = setSlot94(defaultLoadout94(data), 'sl-proj', 'proj-heavy', data)
    lo = setSlot94(lo, 'sl-proj', byId('proj-arrow').id, data)
    expect(lo['sl-proj']).toBe('proj-arrow')
  })

  it('链式：重箭 → 双穿 → 三穿，一路到 depth 3', () => {
    const heavy = byId('proj-heavy')
    let lo = setSlot94(defaultLoadout94(data), 'sl-proj', heavy.id, data)
    const s2 = `${heavy.id}:sl-decay:0`
    lo = setSlot94(lo, s2, 'part-pierce-count-2', data)
    const s3 = 'part-pierce-count-2:sl-through:0'
    lo = setSlot94(lo, s3, 'part-pierce-count-3', data)
    const nodes = visibleNodes(lo, data)
    expect(Math.max(...nodes.filter((n) => n.partId).map((n) => n.depth))).toBe(3)
    expect(lo[s3]).toBe('part-pierce-count-3')
  })

  it('卸载基础件：子树键全清', () => {
    let lo = setSlot94({}, 'sl-proj', 'proj-heavy', data)
    const s2 = 'proj-heavy:sl-decay:0'
    lo = setSlot94(lo, s2, 'part-pierce-count-2', data)
    lo = setSlot94(lo, 'sl-proj', null, data)
    expect(lo[s2]).toBeUndefined()
    expect(visibleNodes(lo, data).length).toBe(4)
  })

  it('visibleNodes 的 parent 都在节点集合里', () => {
    let lo = setSlot94({}, 'sl-proj', 'proj-heavy', data)
    lo = setSlot94(lo, 'proj-heavy:sl-decay:0', 'part-pierce-count-2', data)
    const nodes = visibleNodes(lo, data)
    const ids = new Set(nodes.map((n) => n.id))
    for (const n of nodes) {
      if (n.kind !== 'slot') continue
      if (n.parent) expect(ids.has(n.parent), n.parent).toBe(true)
    }
  })
})
