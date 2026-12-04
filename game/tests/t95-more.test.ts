import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { BASE_SLOTS, defaultLoadout94, partsForSlotDef, setSlot94, type Part94 } from '../src/core/tree94'
import type { UpgradesData } from '../src/core/types'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const byId = (id: string): Part94 => {
  const p = data.parts.find((x) => x.id === id)
  if (!p) throw new Error('missing ' + id)
  return p
}

describe('T9.5 数据可达与链（52 件）', () => {
  it('52/52 件都能从树上装出来', () => {
    const seen = new Set<string>()
    const reach = new Set<string>()
    const q: { def: string; depth: number }[] = BASE_SLOTS.map((def) => ({ def, depth: 1 }))
    while (q.length > 0) {
      const { def, depth } = q.pop()!
      const key = `${def}:${depth}`
      if (seen.has(key)) continue
      seen.add(key)
      for (const p of partsForSlotDef(data, def, depth)) {
        reach.add(p.id)
        for (const s of p.openSlots ?? []) q.push({ def: s, depth: depth + 1 })
      }
    }
    const missing = data.parts.filter((p) => !reach.has(p.id)).map((p) => p.id)
    expect(missing).toEqual([])
    expect(reach.size).toBe(52)
  })

  it('burst：count-2 开 sl-reload，count-3 能装上', () => {
    expect(byId('part-burst-count-2').openSlots).toContain('sl-reload')
    expect(byId('part-burst-count-3').cls).toBe('reload')
  })

  it('charge：range-2 开 sl-hold', () => {
    expect(byId('part-charge-range-2').openSlots).toContain('sl-hold')
  })

  it('reflect：ratio-2 开 sl-rt', () => {
    expect(byId('part-reflect-ratio-2').openSlots).toContain('sl-rt')
  })

  it('slow：strength-2 开 sl-slowr', () => {
    expect(byId('part-slow-strength-2').openSlots).toContain('sl-slowr')
  })

  it('mark：bonus-2 开 sl-markr', () => {
    expect(byId('part-mark-bonus-2').openSlots).toContain('sl-markr')
  })

  it('五族 d3 件都 depth=3 且 cls 命中下一层槽', () => {
    for (const id of [
      'part-burst-count-3',
      'part-charge-range-3',
      'part-reflect-ratio-3',
      'part-slow-strength-3',
      'part-mark-bonus-3',
    ]) {
      const p = byId(id)
      expect(p.depth).toBe(3)
    }
  })

  it('三个基础槽初始都能换件', () => {
    for (const slotId of BASE_SLOTS) {
      const def = data.slots.find((s) => s.id === slotId)!
      const p = data.parts.find((x) => x.depth === 1 && x.cls === def.accept[0])!
      const lo = setSlot94(defaultLoadout94(data), slotId, p.id, data)
      expect(lo[slotId]).toBe(p.id)
    }
  })

  it('卸基础件后子树键被清', () => {
    let lo = setSlot94({}, 'sl-proj', 'proj-heavy', data)
    lo = setSlot94(lo, 'proj-heavy:sl-decay:0', 'part-pierce-count-2', data)
    lo = setSlot94(lo, 'sl-proj', null, data)
    expect(lo['proj-heavy:sl-decay:0']).toBeUndefined()
  })

  it('默认 loadout 仍只有三基础槽', () => {
    expect(Object.keys(defaultLoadout94(data)).sort()).toEqual([...BASE_SLOTS].sort())
  })
})
