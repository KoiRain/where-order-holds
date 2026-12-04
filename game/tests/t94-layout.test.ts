import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { BASE_SLOTS, defaultLoadout94, setSlot94, visibleNodes, type Part94 } from '../src/core/tree94'
import { layout94, R94 } from '../src/ui/game/layout94'
import type { UpgradesData } from '../src/core/types'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const part = (name: string): Part94 => {
  const p = data.parts.find((x) => x.name === name)
  if (!p) throw new Error('missing ' + name)
  return p
}

function deepTree(): Record<string, string> {
  let lo = defaultLoadout94(data)
  const arrow = part('训练箭')
  lo = setSlot94(lo, BASE_SLOTS[0], arrow.id, data)
  const s2 = `${arrow.id}:sl-decay:${arrow.openSlots.indexOf('sl-decay')}`
  const dbl = part('双穿')
  lo = setSlot94(lo, s2, dbl.id, data)
  const s3 = `${dbl.id}:sl-through:0`
  const dull = part('钝穿')
  lo = setSlot94(lo, s3, dull.id, data)
  const s4 = `${dull.id}:sl-through:0`
  lo = setSlot94(lo, s4, part('透体').id, data)
  return lo
}

describe('T9.4 布局（A3/A4 的 r 部分）', () => {
  it('同 depth 半径严格等于 0/112/208/304/400，方差 0', () => {
    const { nodes } = layout94(visibleNodes(deepTree(), data))
    for (const n of nodes) expect(n.r).toBe(R94[n.depth])
    const byDepth = new Map<number, number[]>()
    for (const n of nodes) byDepth.set(n.depth, [...(byDepth.get(n.depth) ?? []), n.r])
    for (const rs of byDepth.values()) {
      const mean = rs.reduce((a, b) => a + b, 0) / rs.length
      expect(rs.reduce((a, b) => a + (b - mean) ** 2, 0) / rs.length).toBe(0)
    }
    expect(Math.max(...nodes.map((n) => n.depth))).toBe(4)
  })

  it('父子连线是父中心→子中心同向直线', () => {
    const { nodes, links } = layout94(visibleNodes(deepTree(), data))
    for (const l of links) {
      const to = nodes.find((n) => n.id === l.to)!
      const from = nodes.find((n) => n.id === l.from)!
      const cross = (to.x - from.x) * (l.y1 - from.y) - (to.y - from.y) * (l.x1 - from.x)
      expect(Math.abs(cross)).toBeLessThan(0.001)
    }
  })
})
