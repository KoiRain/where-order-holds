import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  applyTowerTemplate6,
  createGame,
  forceMaxLevels,
  placeTower,
} from '../src/core/sim'
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type PartTable } from '../src/core/part6'
import { fitAsm6 } from '../src/core/template6'
import { maxLevelOf } from '../src/core/upgrades'
import parts6 from '../src/data/parts6.json'
import { loadout, mountPart } from './parts6-rig'

/**
 * T9.9.7（Terry 原话）：
 * 「对应等级的塔只能装在对应星级及以下的配件」
 *
 * 允许条件：part.star <= tower.level。
 * Lv1 只能 1★；Lv2 能 1~2★；Lv4 能 1~4★；5/6★ 要等 5/6 级开放。
 * 候选列表不显示超星件；硬装也要拒；模板套用跳过并写回执。
 */
const table = parts6 as unknown as PartTable
const cfg = makeConfig('0-1', 'balanced')
const byName = (name: string): string => {
  const p = table.parts.find((x) => x.name === name)
  if (!p) throw new Error(`parts6 里没有「${name}」`)
  return p.id
}

describe('T9.9.7 星级门槛：塔等级 ≥ 配件星级', () => {
  it('Lv1：1★ 能装，2★ 被拒（理由含 Lv1 / 2★）', () => {
    const ok = placePart(defaultAssemble(), table, 'c', byName('训练箭矢'), 1)
    expect(ok.errors).toEqual([])
    expect(ok.asm.roots.carrier).toBe(byName('训练箭矢'))

    const bad = placePart(defaultAssemble(), table, 'c', byName('制式箭矢'), 1)
    expect(bad.errors.length).toBeGreaterThan(0)
    expect(bad.errors[0]).toContain('Lv1')
    expect(bad.errors[0]).toContain('2★')
    // 拒绝后装配原样不动
    expect(bad.asm.roots.carrier).toBe(defaultAssemble().roots.carrier)
  })

  it('Lv2：2★ 能装，3★ 被拒', () => {
    const root = placePart(defaultAssemble(), table, 'c', byName('制式箭矢'), 2)
    expect(root.errors).toEqual([])

    const bad = placePart(root.asm, table, 'c/0', byName('连发'), 2)
    expect(bad.errors[0]).toContain('Lv2')
    expect(bad.errors[0]).toContain('3★')

    const ok = placePart(root.asm, table, 'c/0', byName('连发'), 3)
    expect(ok.errors).toEqual([])
  })

  it('Lv4：4★ 能装，5★ 被拒', () => {
    const powered = mountPart(mountPart(defaultAssemble(), 'c', null), 'w', '高压激光束')
    const root = placePart(powered, table, 'c', byName('集束电流'), 4)
    expect(root.errors).toEqual([])

    const bad = placePart(root.asm, table, 'c/0', byName('等离子体'), 4)
    expect(bad.errors[0]).toContain('Lv4')
    expect(bad.errors[0]).toContain('5★')

    const ok = placePart(root.asm, table, 'c/0', byName('等离子体'), 5)
    expect(ok.errors).toEqual([])
  })

  it('附槽同样受限：Lv1 塔的附槽装不了 3★', () => {
    const root = placePart(defaultAssemble(), table, 'c', byName('序流'), 1)
    expect(root.errors).toEqual([])

    const bad = placePart(root.asm, table, 'c#0', byName('弹道追踪-单次'), 1)
    expect(bad.errors[0]).toContain('Lv1')
    expect(bad.errors[0]).toContain('3★')

    const ok = placePart(root.asm, table, 'c#0', byName('弹道追踪-单次'), 3)
    expect(ok.errors).toEqual([])
  })

  it('模板套到低等级塔：超星件被跳过，回执写明「跳过 N 件（星级不够）」', () => {
    const high = loadout('高压激光束', '集束电流', [['c/0', '等离子体']])

    const fit = fitAsm6(high, 2, table)
    expect(fit.skipped).toBe(3)
    expect(fit.asm.roots.carrier).toBeNull()
    expect(fit.asm.tree['c/0']).toBeUndefined()
    // 1★ 的平台根保留。动力、载体和子件超星。
    expect(fit.asm.roots.platform).toBe(defaultAssemble().roots.platform)
    expect(fit.asm.roots.power).toBeNull()

    const s = createGame(cfg)
    s.energy = 999999
    s.towers.length = 0
    placeTower(s, 5, 2)
    const t = s.towers[0]
    t.level = 2
    s.upgrades.templates6 = [{ id: 'tpl-star', name: '四星树', asm: high, count: 4 }]

    const r = applyTowerTemplate6(s, 'tpl-star', t.id, table)
    expect(r.ok).toBe(true)
    expect(r.reason).toContain('跳过')
    expect(r.reason).toContain('星级不够')
    expect(t.assemble?.roots.carrier ?? null).toBeNull()
    expect(t.assemble?.tree['c/0']).toBeUndefined()
  })

  it('/god 把塔顶到 Lv4 后：1~4★ 都能装，5★ 仍装不了', () => {
    const s = createGame(cfg)
    s.energy = 999999
    s.towers.length = 0
    placeTower(s, 5, 2)
    s.godLevelIgnore = true
    forceMaxLevels(s)
    const level = s.towers[0].level
    expect(level).toBe(maxLevelOf(s.cfg.upgrades))

    expect(placePart(defaultAssemble(), table, 'c', byName('训练箭矢'), level).errors).toEqual([])
    const two = placePart(defaultAssemble(), table, 'c', byName('制式箭矢'), level)
    expect(two.errors).toEqual([])
    expect(placePart(two.asm, table, 'c/0', byName('连发'), level).errors).toEqual([])
    const powered = mountPart(mountPart(defaultAssemble(), 'c', null), 'w', '高压激光束')
    const four = placePart(powered, table, 'c', byName('集束电流'), level)
    expect(four.errors).toEqual([])

    const five = placePart(four.asm, table, 'c/0', byName('等离子体'), level)
    expect(five.errors[0]).toContain('5★')
  })
})
