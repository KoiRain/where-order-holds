import { describe, expect, it } from 'vitest'
import {
  checkAsm6,
  cloneAsm,
  countAsm,
  depthOf,
  describeAsm6,
  fitAsmToLevel,
  saveTemplate6,
} from '../src/core/template6'
import { defaultAssemble, type Assemble, type PartTable } from '../src/core/part6'
import type { Template6 } from '../src/core/types'
import data from '../src/data/parts6.json'
import { loadout, mountPart } from './parts6-rig'

const table = data as unknown as PartTable
const find = (name: string): string => table.parts.find((p) => p.name === name)!.id
const seq = find('序流')

/** 造一棵有深度的树：载体换序流（8 口）→ 填一个口 → 再填一层 */
function deepTree(): Assemble {
  return loadout('训练皮筋', '序流', [['c/0', '穿透'], ['c/0/0', '分裂'], ['c/0#0', '抑制器']])
}

describe('T9.6 装配模板', () => {
  it('path 层数：根 1 层，口按斜杠数', () => {
    expect(depthOf('c')).toBe(1)
    expect(depthOf('c/0')).toBe(2)
    expect(depthOf('c/0/3')).toBe(3)
  })

  it('数件：三根算 3 件，附槽和口都算', () => {
    expect(countAsm(defaultAssemble())).toBe(3)
    expect(countAsm(deepTree())).toBe(6)
  })

  it('存下来的模板是深拷贝，改原树不影响模板', () => {
    const src = defaultAssemble()
    const r = saveTemplate6([], '一份', src)
    expect(r.ok).toBe(true)
    src.roots.carrier = null
    expect(r.template!.asm.roots.carrier).not.toBeNull()
  })

  it('cloneAsm 不共享 slots 数组', () => {
    const src: Assemble = { ...defaultAssemble(), slots: { c: ['a', 'b'] } }
    const copy = cloneAsm(src)
    copy.slots.c[0] = 'z'
    expect(src.slots.c[0]).toBe('a')
  })

  it('空名 / 重名 / 空树都拒绝，各给一句人话', () => {
    expect(saveTemplate6([], '  ', defaultAssemble()).reason).toContain('起个名')
    const one: Template6[] = []
    const first = saveTemplate6(one, '甲', defaultAssemble())
    one.push(first.template!)
    expect(saveTemplate6(one, '甲', defaultAssemble()).reason).toContain('同名')
    const empty: Assemble = { roots: { platform: null, power: null, carrier: null }, tree: {}, slots: {}, baseId: null }
    expect(saveTemplate6([], '乙', empty).reason).toContain('没东西可存')
  })

  it('允许超过 8 个模板及 16 字模板名', () => {
    const list: Template6[] = []
    for (let i = 0; i < 24; i++) {
      const r = saveTemplate6(list, `T${i}`, defaultAssemble())
      expect(r.ok).toBe(true)
      list.push(r.template!)
    }
    expect(saveTemplate6(list, '长'.repeat(24), defaultAssemble()).ok).toBe(true)
  })

  it('id 不重复（连续保存不会撞）', () => {
    const list: Template6[] = []
    const ids = new Set<string>()
    for (let i = 0; i < 24; i++) {
      const r = saveTemplate6(list, `T${i}`, defaultAssemble())
      ids.add(r.template!.id)
      list.push(r.template!)
    }
    expect(ids.size).toBe(24)
  })

  it('按等级裁层：Lv1 只留三根，Lv4 全留', () => {
    const asm = deepTree()
    const lv1 = fitAsmToLevel(asm, 1)
    expect(Object.keys(lv1.tree)).toHaveLength(0)
    expect(lv1.roots.carrier).toBe(seq)
    const lv4 = fitAsmToLevel(asm, 4)
    expect(Object.keys(lv4.tree)).toEqual(Object.keys(asm.tree))
  })

  it('裁层不会把附槽留在被裁掉的宿主上', () => {
    const asm = mountPart(deepTree(), 'c/0#0', '弹道追踪-持续')
    const lv1 = fitAsmToLevel(asm, 1)
    expect(lv1.slots['c/0']).toBeUndefined()
    expect(lv1.slots.c).toEqual(asm.slots.c)
  })

  it('配件表里没这件了 → 明说哪一件不行，不静默丢', () => {
    const bad: Assemble = { ...defaultAssemble(), roots: { platform: '不存在', power: null, carrier: null } }
    const r = checkAsm6(bad, table)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('已不在配件表里')
  })

  it('件还在但装不回原位（口数被改小）→ 报出来', () => {
    // 拿一件只能当实体的件（pos 不含 base）硬塞进根槽
    const bodyOnly = table.parts.find((p) => !p.pos.includes('base') && p.pos.includes('body'))!
    const bad: Assemble = { ...defaultAssemble(), roots: { platform: bodyOnly.id, power: null, carrier: null } }
    const r = checkAsm6(bad, table)
    expect(r.ok).toBe(false)
  })

  it('正常树通过校验', () => {
    expect(checkAsm6(defaultAssemble(), table).ok).toBe(true)
    expect(checkAsm6(deepTree(), table).ok).toBe(true)
  })

  it('列表摘要：件数 + 最高层', () => {
    expect(describeAsm6(defaultAssemble())).toBe('3 件 · 第 1 层')
    expect(describeAsm6(deepTree())).toContain('第 3 层')
  })
})
