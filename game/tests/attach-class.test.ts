import { describe, expect, it } from 'vitest'
import { buildView } from '../src/core/assemble6'
import { canAttachClass, migratePart, type Assemble, type Part6, type PartTable } from '../src/core/part6'
import data from '../src/data/parts6.json'

/** 一件宿主（载体根，身上 1 个附槽），attachClasses 由用例给 */
function hostWith(attachClasses: string[]): Part6 {
  return migratePart({
    id: 'host',
    name: '宿主',
    pos: ['base'],
    axes: ['carrier'],
    portsBy: { base: 0 },
    attachBy: { base: 1 },
    self: ['力'],
    need: ['心'],
    tags: [],
    slotTags: [],
    slotParts: [],
    attachClasses,
  })
}

// 用真件的类：弹道追踪-持续 self=['件']，反曲 self=['力']
const tracking = migratePart({
  id: 'track',
  name: '弹道追踪-持续',
  pos: ['attach'],
  axes: ['carrier'],
  self: ['件'],
  need: ['件'],
  slotParts: ['tip'],
  tags: [],
  slotTags: [],
})
const recurve = migratePart({
  id: 'curve',
  name: '反曲',
  pos: ['attach'],
  axes: ['power'],
  self: ['力'],
  need: ['力'],
  slotParts: ['root'],
  tags: [],
  slotTags: [],
})

/** 只有宿主这一棵树：根 = 载体，另外两轴空着 */
function viewWith(host: Part6): string[] {
  const table: PartTable = { version: 1, parts: [host, tracking, recurve] }
  const asm: Assemble = { roots: { platform: null, power: null, carrier: host.id }, tree: {}, slots: {} }
  const slot = buildView(asm, table).slots.find((s) => s.path === 'c#0')
  if (!slot) throw new Error('宿主没有长出附槽')
  return slot.candidates.filter(id => !slot.blocked[id])
}

describe('附槽的接口类约束', () => {
  it('宿主写 ["件"]：only 件 能进，力 被挡在候选外', () => {
    const host = hostWith(['件'])
    expect(canAttachClass(tracking, host)).toBe(true)
    expect(canAttachClass(recurve, host)).toBe(false)

    const ids = viewWith(host)
    expect(ids).toContain('track')
    expect(ids).not.toContain('curve')
  })

  it('宿主写 []：向后兼容，任何类都能进', () => {
    const host = hostWith([])
    expect(canAttachClass(tracking, host)).toBe(true)
    expect(canAttachClass(recurve, host)).toBe(true)

    const ids = viewWith(host)
    expect(ids).toContain('track')
    expect(ids).toContain('curve')
  })

  it('宿主写 ["力","件"]：两类都能进', () => {
    const host = hostWith(['力', '件'])
    expect(canAttachClass(tracking, host)).toBe(true)
    expect(canAttachClass(recurve, host)).toBe(true)

    const ids = viewWith(host)
    expect(ids).toContain('track')
    expect(ids).toContain('curve')
  })

  it('数据层：parts6.json 每件都有 attachClasses 数组（缺省 = []）', () => {
    const table = data as unknown as PartTable
    expect(table.parts.length).toBeGreaterThan(0)
    for (const p of table.parts) {
      expect(Array.isArray(p.attachClasses)).toBe(true)
    }
    // 老件（没有这个字段）读进来也是 []
    expect(migratePart({ id: 'old', name: '旧件' }).attachClasses).toEqual([])
  })
})
