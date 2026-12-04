// 接口类回归：Terry 点名的四个「必须不成立 / 必须成立」，外加「拦得住也要说得清」
// 口径见 塔防设定/52-接口类与树校验.md
import { describe, expect, it } from 'vitest'
import { buildView, placePart } from '../src/core/assemble6'
import { defaultAssemble, linkOk, rootLinkOk, type PartTable } from '../src/core/part6'
import { checkAsm6 } from '../src/core/template6'
import data from '../src/data/parts6.json'

const table = data as unknown as PartTable
const by = (n: string) => table.parts.find((p) => p.name === n)!

const arrow = by('制式箭矢')
const plasma = by('等离子体')
const beam = by('集束电流')
const crystal = by('蕴能晶体')
const burst = by('连发')
const pierce = by('穿透')
const base = by('制式基座')
const catapult = by('投石机')
const stone = by('重石')

describe('接口类：谁能接在谁后面', () => {
  it('箭矢 → 等离子体 不成立', () => {
    expect(linkOk(plasma, arrow)).toBe(false)
  })

  it('等离子体 → 等离子体 不成立', () => {
    expect(linkOk(plasma, plasma)).toBe(false)
  })

  it('集束电流 → 等离子体 成立', () => {
    expect(linkOk(plasma, beam)).toBe(true)
  })

  it('箭矢 → 连发 → 穿透 成立', () => {
    expect(linkOk(burst, arrow)).toBe(true)
    expect(linkOk(pierce, burst)).toBe(true)
  })

  it('基座 → 投石机 → 重石 成立（架 → 力 → 件）', () => {
    expect(linkOk(catapult, base)).toBe(true)
    expect(linkOk(stone, catapult)).toBe(true)
  })

  it('集束电流 → 蕴能晶体 → 等离子体 成立（场 → 场 → 场）', () => {
    expect(linkOk(crystal, beam)).toBe(true)
    expect(linkOk(plasma, crystal)).toBe(true)
  })

  it('基座 → 基座 不成立（架 接 架 没人收）', () => {
    expect(linkOk(base, base)).toBe(false)
  })

  it('need 留空 = 不设限', () => {
    expect(linkOk({ ...plasma, need: [] }, arrow)).toBe(true)
  })

  it('上树件都填了类；能当根的件都认塔心', () => {
    // 2026-11-13：只当附槽用的件不用填 self（附槽自己没有类）
    for (const p of table.parts) {
      const onlyAttach = (p.pos || []).every((x: string) => x === 'attach')
      if (!onlyAttach) expect(p.self.length, `${p.name} 没填 self`).toBeGreaterThan(0)
    }
    for (const p of table.parts) {
      if (p.pos.includes('base')) expect(rootLinkOk(p), `${p.name} 当不了根`).toBe(true)
    }
  })
})

describe('树上真的拦得住', () => {
  it('placePart：箭矢的口里放等离子体 → 报错，且说清缺什么', () => {
    const cur = placePart(defaultAssemble(), table, 'c', arrow.id).asm
    const r = placePart(cur, table, 'c/0', plasma.id)
    expect(r.errors.length).toBeGreaterThan(0)
    expect(r.errors[0]).toContain('场')
    expect(r.errors[0]).toContain('件')
    expect(r.asm.tree['c/0']).toBeUndefined()
  })

  it('buildView：接不上的仍然留在候选里，只是标了 blocked（不许静默消失）', () => {
    const cur = placePart(defaultAssemble(), table, 'c', arrow.id).asm
    const slot = buildView(cur, table).slots.find((s) => s.path === 'c/0')!
    expect(slot.candidates).toContain(plasma.id)
    expect(slot.blocked[plasma.id]).toContain('场')
    // 同一个口里，合法的那件不该被打灰
    expect(slot.blocked[burst.id]).toBeUndefined()
  })

  it('placePart：合法链装得上', () => {
    let cur = defaultAssemble()
    for (const [path, id] of [['c', null], ['w', table.parts.find(p => p.name === '高压激光束')!.id], ['c', beam.id], ['c/0', crystal.id], ['c/0/0', plasma.id]] as const) {
      const result = placePart(cur, table, path, id)
      expect(result.errors, path).toEqual([])
      cur = result.asm
    }
    expect(cur.tree['c/0']).toBe(crystal.id)
    expect(cur.tree['c/0/0']).toBe(plasma.id)
  })

  it('模板：过期链明说「模板已过期」，不静默丢件', () => {
    const asm = {
      roots: { platform: null, power: null, carrier: arrow.id },
      tree: { 'c/0': plasma.id },
      slots: {},
    }
    const r = checkAsm6(asm, table)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('模板已过期')
  })
})
