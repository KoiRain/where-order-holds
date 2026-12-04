import { describe, expect, it } from 'vitest'
import { assemblyMap, buildView, placePart, previewPlacement } from '../src/core/assemble6'
import { assemblyIssues, profileError } from '../src/core/partRules6.mjs'
import { defaultAssemble, type Part6 } from '../src/core/part6'
import { partCounts6, planParts6, partCost6 } from '../src/core/partStock6'
import { PARTS6 } from '../src/data/parts6'

const id = (name: string) => PARTS6.parts.find(p => p.name === name)!.id
const laser = id('高压激光束'), catapult = id('投石机'), pierce = id('穿透')
const roots = (power: string, carrier: string) => ({ ...defaultAssemble(), roots: {
  platform: id('制式基座'), power: id(power), carrier: id(carrier),
} })

describe('最新点选优先', () => {
  it('两个根各装一件激光，不挪用原来那件', () => {
    const before = roots('高压激光束', '集束电流')
    const next = placePart(before, PARTS6, 'c', laser, 4, 'bolt')
    expect(next.errors).toEqual([])
    expect(partCounts6(next.asm).get(laser)).toBe(2)
    const plan = planParts6({}, before, {}, next.asm, PARTS6)
    expect(plan.cost).toEqual(partCost6(PARTS6.parts.find(p => p.id === laser)!))
    expect(plan.paid[laser]).toHaveLength(2)
    expect(plan.stock[before.roots.carrier]).toHaveLength(1)
  })

  it('预览抛臂标出箭矢和下游，留下基座；试装不修改原树', () => {
    const before = { ...roots('制式长弦', '制式箭矢'), tree: {'c/0': pierce} }
    const trial = previewPlacement(before, PARTS6, 'w', catapult, 4, 'bolt')
    expect(trial.errors).toEqual([])
    expect(trial.removed.map(p => p.path)).toEqual(expect.arrayContaining(['c', 'c/0']))
    expect(trial.asm.roots).toEqual({ ...before.roots, power: catapult, carrier: null })
    expect(trial.asm.tree).toEqual({})
    expect(before.tree['c/0']).toBe(pierce)
    expect(before.roots.carrier).toBe(id('制式箭矢'))
    expect(assemblyIssues(trial.asm, assemblyMap(PARTS6), {level:4,tower:'bolt'})).toEqual([])
    expect(buildView(before, PARTS6, 'bolt', 4).slots.find(s => s.path === 'w')?.removals[catapult]).toEqual(trial.removed)
  })

  it('先切载体也能换；同通道换载体时保留仍能接的下游', () => {
    const bow = roots('制式长弦', '制式箭矢')
    const fuel = previewPlacement(bow, PARTS6, 'c', id('燃油罐'), 4, 'bolt')
    expect(fuel.errors).toEqual([])
    expect(fuel.asm.roots.power).toBeNull()
    expect(fuel.asm.roots.carrier).toBe(id('燃油罐'))
    const arc = { ...roots('高压激光束', '集束电流'), tree:{'c/0':pierce} }
    const beam = previewPlacement(arc, PARTS6, 'c', laser, 4, 'bolt')
    expect(beam.errors).toEqual([])
    expect(beam.asm.tree['c/0']).toBe(pierce)
    expect(beam.removed).toEqual([])
  })

  it('哨戒装进制式基座的专用附槽，不占普通选敌槽', () => {
    const before = roots('制式长弦', '制式箭矢')
    const sentry = id('哨戒')
    const r = previewPlacement(before, PARTS6, 'p#0', sentry, 4, 'bolt')
    expect(r.errors).toEqual([])
    expect(r.asm.slots.p[0]).toBe(sentry)
    expect(assemblyIssues(r.asm, assemblyMap(PARTS6), {level:4,tower:'bolt'})).toEqual([])
    expect(previewPlacement(before, PARTS6, 'c#0', sentry, 4, 'bolt').errors).not.toEqual([])
  })

  it('新增冷却件无需加 ID 特判，可以与引火件装在同一宿主', () => {
    const body = PARTS6.parts.find(p => p.name === '装药弹头')!
    const powder = PARTS6.parts.find(p => p.name === '火药')!
    const cold: Part6 = { ...powder, id:'test-cold', name:'冷却芯', fit6:{ kind:'attachment', attach:'core', attachClass:'件' }, mech6:{slow:{pct:0.3,time:1}} }
    expect(profileError(cold.fit6)).toBe('')
    expect(profileError({attachClass:'错误接口'})).not.toBe('')
    const table = { ...PARTS6, parts:[...PARTS6.parts, cold] }
    let a = roots('制式长弦','制式箭矢') as ReturnType<typeof defaultAssemble>
    for (const [path, pid] of [['c/0',body.id], ['c/0#0',powder.id], ['c/0#1',cold.id]]) {
      const next = previewPlacement(a, table, path, pid, 4, 'bolt')
      expect(next.errors).toEqual([])
      expect(next.removed).toEqual([])
      a = next.asm
    }
    expect(a.slots['c/0']).toEqual([powder.id, cold.id])
  })

  it('低等级和没有对应的附槽仍拒绝，不会借机卸掉宿主', () => {
    const before = roots('制式长弦', '制式箭矢')
    for (const [path, candidate, level] of [['w', laser, 1], ['c#0', id('火药'), 4]] as const) {
      const trial = previewPlacement(before, PARTS6, path, candidate, level, 'bolt')
      expect(trial.errors.length).toBeGreaterThan(0)
      expect(trial.asm).toBe(before)
      expect(trial.removed).toEqual([])
    }
  })
})
