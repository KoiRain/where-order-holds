import { describe, expect, it } from 'vitest'
import { buildView, placePart } from '../src/core/assemble6'
import { defaultAssemble, type Assemble } from '../src/core/part6'
import { checkAsm6 } from '../src/core/template6'
import { PARTS6 } from '../src/data/parts6'

const id = (name: string) => PARTS6.parts.find(p => p.name === name)!.id
const roots = (power: string, carrier: string, platform = '制式基座'): Assemble => ({
  ...defaultAssemble(), roots: { platform: id(platform), power: id(power), carrier: id(carrier) },
})

function put(asm: Assemble, path: string, name: string) {
  return placePart(asm, PARTS6, path, id(name), undefined, 'bolt')
}

function rejects(asm: Assemble, path: string, name: string, reason: RegExp) {
  const r = put(asm, path, name)
  expect(r.errors.join(' · ')).toMatch(reason)
  expect(r.asm).toEqual(asm)
  const preview = buildView(asm, PARTS6, 'bolt').slots.find(s => s.path === path)
  if (path !== 'c') expect(preview?.candidates.includes(id(name)) && !preview.blocked[id(name)]).not.toBe(true)
}

describe('配件通道：候选、实际装入和模板不得各走一套', () => {
  it('弦只能推箭，抛臂投重物，激光导电流', () => {
    const bow = roots('制式长弦', '制式箭矢')
    for (const name of ['捕网', '高压激光束', '集束电流']) rejects(bow, 'c', name, /长弦/)
    rejects(roots('钟摆臂', '重石'), 'c', '高压激光束', /钟摆臂/)
    const electric = roots('高压激光束', '集束电流')
    rejects(electric, 'c', '燃油罐', /高压激光束/)
    expect(checkAsm6(electric, PARTS6, 'bolt').ok).toBe(true)
    expect(checkAsm6(roots('投石机', '燃油罐'), PARTS6, 'bolt').ok).toBe(true)
    expect(checkAsm6(roots('气压风箱', '捕网'), PARTS6, 'bolt').ok).toBe(true)
  })

  it('基座的开口不是发射通道，钢珠只能装进弹头', () => {
    const electric = roots('高压激光束', '集束电流')
    for (const name of ['高压激光束', '投石机']) rejects(electric, 'p/0', name, /平台|基座/)
    rejects(electric, 'w#0', '钢珠', /附槽/)
    rejects(electric, 'c#0', '钢珠', /附槽/)
    const loaded = put(roots('制式长弦', '制式箭矢'), 'c/0', '装药弹头').asm
    const powder = put(loaded, 'c/0#0', '火药')
    expect(powder.errors).toEqual([])
    const pellet = put(powder.asm, 'c/0#1', '钢珠')
    expect(pellet.errors).toEqual([])
    expect(checkAsm6(pellet.asm, PARTS6, 'bolt').ok).toBe(true)
  })

  it('电流能穿透、分裂，也可以继续装下游分裂件', () => {
    const arc = roots('高压激光束', '集束电流')
    const pierce = put(arc, 'c/0', '穿透')
    expect(pierce.errors).toEqual([])
    const fork = put(pierce.asm, 'c/0/0', '分裂')
    expect(fork.errors).toEqual([])
    expect(put(fork.asm, 'c/0/0/0', '分裂').errors).toEqual([])
    expect(checkAsm6(fork.asm, PARTS6, 'bolt').ok).toBe(true)
  })

  it('模板和放置都拒绝虚构的口、越界附槽以及断枝', () => {
    const a = roots('制式长弦', '制式箭矢')
    for (const [path, part] of [['c/9', '穿透'], ['c/1/0', '穿透'], ['c#4', '抑制器']]) {
      expect(put(a, path, part).errors[0]).toMatch(/口|宿主|附槽/)
    }
    const invalid = { ...a, slots: { w: [id('钢珠')] }, tree: { 'c/15': id('穿透') } }
    expect(checkAsm6(invalid, PARTS6, 'bolt').ok).toBe(false)
    const unknown = placePart(a, PARTS6, 'c#0', 'missing-part-test-id', undefined, 'bolt')
    expect(unknown.errors[0]).toBe('没有这件配件')
    expect(unknown.asm).toEqual(a)
  })

  it('载体候选保留被弦限制的件，并预报会卸下哪个根', () => {
    const bow = roots('制式长弦', '制式箭矢')
    const net = id('捕网')
    const slot = buildView(bow, PARTS6, 'bolt', 4).slots.find(s => s.path === 'c')!
    expect(slot.candidates).toContain(net)
    expect(slot.blocked[net]).toBeUndefined()
    expect(slot.removals[net].map(p => p.path)).toEqual(['w'])
  })
})
