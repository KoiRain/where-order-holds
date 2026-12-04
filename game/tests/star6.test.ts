import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, placeTower, rebuildField, stepGame, syncAssemble6 } from '../src/core/sim'
import { placePart } from '../src/core/assemble6'
import { canFill, defaultAssemble, linkOk, starOf, type Part6, type PartTable } from '../src/core/part6'
import { PARTS6 } from '../src/data/parts6'
import { composeForm } from '../src/core/vfx6'

// 51 号 A19/A21：星级只走 starOf，只影响表现，不许改数值/装载结论。
const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')

const byName = (t: PartTable, name: string): Part6 => {
  const p = t.parts.find((x) => x.name === name)
  if (!p) throw new Error('没有 ' + name)
  return p
}

/** 只改 stars/star，其他字段与名字全不动 */
const restar = (t: PartTable, stars: number[]): PartTable => ({
  ...t,
  parts: t.parts.map((p) => ({ ...p, stars: [...stars], star: stars[0] })),
})

describe('51 A19/A21 星级只影响表现', () => {
  it('A19：星级读取走 starOf，返回最小档', () => {
    const p = byName(table, '等离子体')
    expect(p.name).toBe('等离子体')
    expect(starOf({ ...p, stars: [6] })).toBe(6)
    expect(starOf({ ...p, stars: [2, 4, 3] })).toBe(2)
  })

  it('A21：同一件 stars 从 [1] 改成 [1..6]，能不能装、接不接得上完全一样', () => {
    const a = byName(table, '等离子体')
    const b = byName(restar(table, [1, 2, 3, 4, 5, 6]), '等离子体')
    for (const depth of [2, 3]) {
      expect(canFill(a, { depth, pos: 'body' })).toBe(canFill(b, { depth, pos: 'body' }))
    }
    const parent = byName(table, '集束电流')
    expect(linkOk(a, parent)).toBe(linkOk(b, parent))
    expect(composeForm(placePart(defaultAssemble(), table, 'c', parent.id).asm, table)).toEqual(
      composeForm(placePart(defaultAssemble(), restar(table, [6]), 'c', parent.id).asm, restar(table, [6])),
    )
  })

  it('A21：换星级后塔的数值面板（伤害/间隔/射程/结构）一个数都不变', () => {
    const s = createGame(cfg)
    s.energy = 100000
    s.towers.length = 0
    expect(placeTower(s, 5, 2)).toBe(true)
    rebuildField(s)
    const t = s.towers[s.towers.length - 1]
    let asm = placePart(defaultAssemble(), table, 'c', byName(table, '集束电流').id).asm
    asm = placePart(asm, table, 'c/0', byName(table, '等离子体').id).asm
    syncAssemble6(s, t, asm, table)
    const before = { ...t.stats }
    const mech = JSON.stringify(t.mech)

    const hi = restar(table, [6])
    syncAssemble6(s, t, asm, hi)
    expect({ ...t.stats }).toEqual(before)
    expect(JSON.stringify(t.mech)).toBe(mech)
    stepGame(s, TICK)
    expect({ ...t.stats }).toEqual(before)
  })
})

