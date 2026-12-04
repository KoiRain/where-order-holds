import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  BASE_SLOTS,
  defaultLoadout94,
  part94ById,
  setSlot94,
  visibleNodes,
  type Part94,
} from '../src/core/tree94'
import type { UpgradesData } from '../src/core/types'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const part = (name: string): Part94 => {
  const p = data.parts.find((x) => x.name === name)
  if (!p) throw new Error('missing ' + name)
  return p
}

describe('T9.4 · 递归树（A1/A2/A3）', () => {
  it('A1 装一件长槽的件，节点数增加 openSlots.length；卸下精确减回', () => {
    const empty: Record<string, string> = {}
    const n0 = visibleNodes(empty, data).length
    const arrow = part('训练箭')
    const lo = { ...empty, [BASE_SLOTS[0]]: arrow.id }
    const n1 = visibleNodes(lo, data).length
    expect(n1 - n0).toBe(arrow.openSlots.length)
    const back = setSlot94(lo, BASE_SLOTS[0], null, data)
    expect(visibleNodes(back, data).length).toBe(n0)
  })

  it('A2 训练箭 → 双穿 → 钝穿 → 透体，四层可达', () => {
    let lo = defaultLoadout94(data)
    const arrow = part('训练箭')
    lo = setSlot94(lo, BASE_SLOTS[0], arrow.id, data)
    const decayIdx = arrow.openSlots.indexOf('sl-decay')
    expect(decayIdx).toBeGreaterThanOrEqual(0)
    const s2 = `${arrow.id}:sl-decay:${decayIdx}`
    const dbl = part('双穿')
    lo = setSlot94(lo, s2, dbl.id, data)
    const s3 = `${dbl.id}:sl-through:0`
    const dull = part('钝穿')
    lo = setSlot94(lo, s3, dull.id, data)
    const s4 = `${dull.id}:sl-through:0`
    const through = part('透体')
    lo = setSlot94(lo, s4, through.id, data)
    const nodes = visibleNodes(lo, data)
    expect(Math.max(...nodes.map((n) => n.depth))).toBe(4)
    for (const d of [1, 2, 3, 4]) expect(nodes.some((n) => n.depth === d)).toBe(true)
  })

  it('A3 每个槽 depth = 到塔的边数；卸父件子树键被清掉', () => {
    let lo = defaultLoadout94(data)
    const arrow = part('训练箭')
    lo = setSlot94(lo, BASE_SLOTS[0], arrow.id, data)
    const dbl = part('双穿')
    const s2 = `${arrow.id}:sl-decay:${arrow.openSlots.indexOf('sl-decay')}`
    lo = setSlot94(lo, s2, dbl.id, data)
    const nodes = visibleNodes(lo, data)
    for (const n of nodes) {
      const parent = n.parent ? nodes.find((x) => x.id === n.parent) : null
      if (n.kind === 'slot') expect(n.depth).toBe((parent?.depth ?? 0) + 1)
    }
    const removed = setSlot94(lo, BASE_SLOTS[0], null, data)
    expect(removed[s2]).toBeUndefined()
    expect(part94ById(data, dbl.id)?.name).toBe('双穿')
  })

  it('T9.5 同槽换件：重箭 → 训练箭，节点数收回初始', () => {
    let lo = defaultLoadout94(data)
    const base = visibleNodes(lo, data).length
    const heavy = part('重箭')
    lo = setSlot94(lo, BASE_SLOTS[0], heavy.id, data)
    expect(visibleNodes(lo, data).length).toBeGreaterThan(base)
    const arrow = part('训练箭')
    lo = setSlot94(lo, BASE_SLOTS[0], arrow.id, data)
    expect(visibleNodes(lo, data).length).toBe(base)
  })
})
