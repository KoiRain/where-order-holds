import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { defaultLoadout94, setSlot94, visibleNodes, type Part94 } from '../src/core/tree94'
import type { UpgradesData } from '../src/core/types'
import { BIG_R, layoutBig } from '../src/ui/game/layoutBig'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const part = (name: string): Part94 => {
  const p = data.parts.find((x) => x.name === name)
  if (!p) throw new Error('missing ' + name)
  return p
}

describe('T9.5 树结构（T9.4 等价）', () => {
  it('数据：21 槽 / 52 件 / 11-9-18-14', () => {
    expect(data.slots).toHaveLength(21)
    expect(data.parts).toHaveLength(52)
    expect([1, 2, 3, 4].map((d) => data.parts.filter((p) => p.depth === d).length)).toEqual([11, 9, 18, 14])
  })

  it('默认三基础槽', () => {
    expect(Object.keys(defaultLoadout94(data)).sort()).toEqual(['sl-base', 'sl-launch', 'sl-proj'])
  })

  it('训练箭 → 双穿 → 钝穿 → 透体 四层', () => {
    const arrow = part('训练箭')
    let lo = setSlot94(defaultLoadout94(data), 'sl-proj', arrow.id, data)
    const s2 = `${arrow.id}:sl-decay:0`
    lo = setSlot94(lo, s2, part('双穿').id, data)
    const dbl = part('双穿')
    const s3 = `${dbl.id}:sl-through:0`
    lo = setSlot94(lo, s3, part('钝穿').id, data)
    const dull = part('钝穿')
    const s4 = `${dull.id}:sl-through:0`
    lo = setSlot94(lo, s4, part('透体').id, data)
    expect(Math.max(...visibleNodes(lo, data).map((n) => n.depth))).toBe(4)
  })

  it('卸父件整棵子树收起', () => {
    const arrow = part('训练箭')
    let lo = setSlot94({}, 'sl-proj', arrow.id, data)
    const s2 = `${arrow.id}:sl-decay:0`
    lo = setSlot94(lo, s2, part('双穿').id, data)
    lo = setSlot94(lo, 'sl-proj', null, data)
    expect(lo[s2]).toBeUndefined()
    expect(visibleNodes(lo, data).length).toBe(4)
  })

  it('layoutBig：同层共圆 + 连线落在父子中心连线上', () => {
    const arrow = part('训练箭')
    let lo = setSlot94(defaultLoadout94(data), 'sl-proj', arrow.id, data)
    const s2 = `${arrow.id}:sl-decay:0`
    lo = setSlot94(lo, s2, part('双穿').id, data)
    const { nodes, links } = layoutBig(visibleNodes(lo, data))
    for (const n of nodes) expect(n.r).toBe(BIG_R[n.depth])
    for (const l of links) {
      const from = nodes.find((n) => n.id === l.from)!
      const to = nodes.find((n) => n.id === l.to)!
      const cross = (to.x - from.x) * (l.y1 - from.y) - (to.y - from.y) * (l.x1 - from.x)
      expect(Math.abs(cross)).toBeLessThan(0.001)
    }
  })
})
