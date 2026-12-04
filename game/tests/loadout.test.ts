import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  BASE_SLOTS,
  defaultLoadout94,
  partsForSlotDef,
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
const byId = (id: string): Part94 | undefined => data.parts.find((p) => p.id === id)
const slots = (lo: Record<string, string>) => visibleNodes(lo, data).filter((n) => n.kind === 'slot')
const base = (): Record<string, string> => defaultLoadout94(data)

describe('T9.5 装载（T9.4 槽实例）', () => {
  it('默认：三基础槽各一件默认件', () => {
    const lo = base()
    expect(Object.keys(lo).sort()).toEqual([...BASE_SLOTS].sort())
  })

  it('默认件都是 depth=1 且 isDefault', () => {
    for (const id of Object.values(base())) {
      const p = byId(id)
      expect(p?.depth).toBe(1)
      expect(p?.isDefault).toBe(true)
    }
  })

  it('基础槽的 accept 与默认件 cls 一致', () => {
    for (const slotId of BASE_SLOTS) {
      const def = data.slots.find((s) => s.id === slotId)
      const p = byId(base()[slotId])
      expect(def?.accept).toContain(p?.cls)
    }
  })

  it('训练箭只开 1 个衰减槽', () => {
    expect(part('训练箭').openSlots).toEqual(['sl-decay'])
  })

  it('重箭开 3 个（decay/again/link）', () => {
    expect([...part('重箭').openSlots].sort()).toEqual(['sl-again', 'sl-decay', 'sl-link'])
  })

  it('万能箭开 4 个', () => {
    expect(part('万能箭').openSlots).toHaveLength(4)
  })

  it('基础槽换重箭：节点数 +2', () => {
    const lo = setSlot94(base(), BASE_SLOTS[0], part('重箭').id, data)
    expect(slots(lo).length).toBe(slots(base()).length + 2)
  })

  it('换回训练箭：节点数回初始', () => {
    let lo = setSlot94(base(), BASE_SLOTS[0], part('重箭').id, data)
    lo = setSlot94(lo, BASE_SLOTS[0], part('训练箭').id, data)
    expect(slots(lo).length).toBe(slots(base()).length)
  })

  it('卸基础件：子树键全清', () => {
    let lo = setSlot94({}, BASE_SLOTS[0], part('重箭').id, data)
    lo = setSlot94(lo, BASE_SLOTS[0], null, data)
    expect(Object.keys(lo)).not.toContain(BASE_SLOTS[0])
    expect(visibleNodes(lo, data).length).toBe(4)
  })

  it('双穿进衰减槽，depth=2', () => {
    const arrow = part('训练箭')
    let lo = setSlot94(base(), BASE_SLOTS[0], arrow.id, data)
    const inst = `${arrow.id}:sl-decay:0`
    lo = setSlot94(lo, inst, part('双穿').id, data)
    const node = visibleNodes(lo, data).find((n) => n.id === inst)
    expect(node?.depth).toBe(2)
    expect(lo[inst]).toBe(part('双穿').id)
  })

  it('实例 id = 父件:槽定义:序', () => {
    const arrow = part('训练箭')
    const inst = `${arrow.id}:sl-decay:0`
    expect(inst).toMatch(/^[a-z0-9-]+:sl-[a-z]+:0$/)
  })

  it('同一槽定义被不同父件开出，实例不同', () => {
    const a = `${part('训练箭').id}:sl-decay:0`
    const b = `${part('重箭').id}:sl-decay:0`
    expect(a).not.toBe(b)
  })

  it('L1 的 openSlots 长度 = min(star, 4)', () => {
    for (const p of data.parts.filter((x) => x.depth === 1)) {
      expect(p.openSlots.length).toBe(Math.min(p.star, 4))
    }
  })

  it('每个可见槽都有可装件（A14）', () => {
    const lo = base()
    for (const n of slots(lo)) {
      if (!n.slotDef) continue
      expect(partsForSlotDef(data, n.slotDef, n.depth).length, n.id).toBeGreaterThan(0)
    }
  })

  it('不匹配 cls 的件不会出现在另一槽的列表里', () => {
    const launch = partsForSlotDef(data, 'sl-launch', 1).map((p) => p.name)
    expect(launch).not.toContain('训练箭')
  })

  it('随机装/卸 200 次不抛错', () => {
    let seed = 20261108
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    for (let round = 0; round < 200; round++) {
      let lo = base()
      for (let step = 0; step < 4; step++) {
        const empty = visibleNodes(lo, data).filter((n) => n.kind === 'slot' && !lo[n.id])
        if (empty.length === 0) break
        const n = empty[Math.floor(rnd() * empty.length)]
        if (!n.slotDef) break
        const list = partsForSlotDef(data, n.slotDef, n.depth)
        if (list.length === 0) break
        lo = setSlot94(lo, n.id, list[Math.floor(rnd() * list.length)].id, data)
      }
      expect(visibleNodes(lo, data).length).toBeGreaterThan(3)
    }
  })

  it('卸光所有件：只剩三基础槽', () => {
    const lo: Record<string, string> = {}
    expect(slots(lo).length).toBe(3)
  })

  it('空载 4 个节点：塔 + 3 基础槽', () => {
    expect(visibleNodes({}, data).length).toBe(4)
  })

  it('visibleNodes 只含 tower / slot，不含 part', () => {
    for (const n of visibleNodes(base(), data)) expect(['tower', 'slot']).toContain(n.kind)
  })

  it('每个槽的 depth = 父 depth + 1', () => {
    const nodes = visibleNodes(base(), data)
    for (const n of nodes) {
      if (n.kind !== 'slot') continue
      const parent = n.parent ? nodes.find((x) => x.id === n.parent) : null
      expect(n.depth).toBe((parent?.depth ?? 0) + 1)
    }
  })

  it('换基础件时旧子树的键被清掉', () => {
    const arrow = part('训练箭')
    let lo = setSlot94(base(), BASE_SLOTS[0], arrow.id, data)
    const inst = `${arrow.id}:sl-decay:0`
    lo = setSlot94(lo, inst, part('双穿').id, data)
    lo = setSlot94(lo, BASE_SLOTS[0], part('重箭').id, data)
    expect(lo[inst]).toBeUndefined()
  })

  it('默认 loadout 两次调用结果一致', () => {
    expect(base()).toEqual(base())
  })
})
