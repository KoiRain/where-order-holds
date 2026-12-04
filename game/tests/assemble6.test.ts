import { describe, expect, it } from 'vitest'
import { buildView, placePart } from '../src/core/assemble6'
import { defaultAssemble } from '../src/core/part6'
import { PARTS6 as table } from '../src/data/parts6'
import { loadout, mountPart } from './parts6-rig'


const training = defaultAssemble()
const hv = table.parts.find((x) => x.name === '高压激光束')!
// 2026-11-10 起树上有「谁能接在谁后面」的判定，测试链必须是真的合法链：
// 高压激光束（场）→ 蕴能晶体（场）→ 等离子体（件）→ 连发（件）

const burst = table.parts.find((x) => x.name === '连发')!

describe('T9.6 装配树', () => {
  it('A6 三根同时存在', () => {
    const v = buildView(training, table)
    expect(v.ok).toBe(true)
    expect(v.nodes.filter((n) => n.depth === 1)).toHaveLength(3)
    expect(v.missing).toEqual([])
  })

  it('A7 根按轴分流', () => {
    const v = buildView(training, table)
    const p = v.slots.find((s) => s.path === 'p')!
    expect(p.candidates).toContain('pmw7iglaf0iv')
    expect(p.candidates).not.toContain(hv.id)
  })

  it('A8 多轴件出现在多个根槽候选', () => {
    const v = buildView(training, table)
    expect(v.slots.find((s) => s.path === 'w')!.candidates).toContain(hv.id)
    expect(v.slots.find((s) => s.path === 'c')!.candidates).toContain(hv.id)
  })

  it('A9 同一型号的两份可占兼容根槽', () => {
    const r1 = placePart(mountPart(training, 'c', null), table, 'w', hv.id)
    expect(r1.errors).toEqual([])
    const r2 = placePart(r1.asm, table, 'c', hv.id)
    expect(r2.errors).toEqual([])
    expect(r2.asm.roots).toMatchObject({power:hv.id, carrier:hv.id})
  })

  it('A30 缺主干明写', () => {
    const asm = { ...training, roots: { ...training.roots, carrier: null } }
    const v = buildView(asm, table)
    expect(v.ok).toBe(false)
    expect(v.missing).toEqual(['载体'])
  })

  it('A10/A12 第 4 层到底，三态可分', () => {
    const cur = loadout('高压激光束', '棱镜座')
    const ports = buildView(cur, table, 'bolt', 4).slots.filter((s) => s.host === 'w' && s.kind === 'port')
    expect(ports).toHaveLength(3)
    const deep = loadout('制式长弦', '制式箭矢', [['c/0', '分裂'], ['c/0/0', '穿透'], ['c/0/0/0', '连发']])
    expect(deep.tree['c/0/0/0']).toBe(burst.id)
    const v = buildView(deep, table, 'bolt', 4)
    const l4 = v.slots.find((s) => s.path === 'c/0/0/0' && s.kind === 'port')
    expect(l4?.state).toBe('end')
    expect(v.slots.some((s) => s.state === 'filled')).toBe(true)
    expect(v.slots.some((s) => s.state === 'empty')).toBe(true)
  })

  it('A11 换件清子树', () => {
    const cur = loadout('序流', '高压激光束', [['c/0', '蕴能晶体'], ['c/0/0', '等离子体']])
    const next = mountPart(cur, 'c', '棱镜座')
    expect(next.tree['c/0']).toBeUndefined()
    expect(next.tree['c/0/0']).toBeUndefined()
  })

  it('缺平台/动力', () => {
    const asm = { ...training, roots: { ...training.roots, platform: null, power: null } }
    expect(buildView(asm, table).missing).toEqual(['平台', '动力'])
  })
})
