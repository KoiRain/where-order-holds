import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  applyTemplateToTowers,
  createGame,
  equipTower,
  placeTower,
  saveTemplate,
  stockAvailable,
  stockUsed,
} from '../src/core/sim'
import { defaultLoadout } from '../src/core/upgrades'
import type { GameState, Tower } from '../src/core/types'

// T9.1 模板：整份自由组合（含 root 键）存成命名模板；新塔自动套最近一套；套同类全部。
const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades

function game(): GameState {
  const s = createGame(cfg)
  s.energy = 10000
  return s
}

function threeTowers(): GameState {
  const s = game()
  expect(placeTower(s, 4, 2)).toBe(true)
  expect(placeTower(s, 10, 2)).toBe(true)
  for (const t of s.towers) t.level = 4
  return s
}

/** T9.4 的树逐层长：装一件深件要先有中间节，所以整棵树都得有货（测模板，不测库存） */
function stockAll(s: GameState, n: number): void {
  for (const p of data.parts) if (!p.isDefault) s.upgrades.stock[p.id] = n
}

// 一条满配枝：三根 + 第 2 层双穿 + 第 3 层三穿（键 = 树上真实的槽实例）
const FULL_LINE: [string, string][] = [
  ['sl-proj', 'proj-heavy'],
  ['sl-launch', 'launch-twin'],
  ['sl-base', 'base-stone'],
  ['proj-heavy:sl-decay:0', 'part-pierce-count-2'],
  ['part-pierce-count-2:sl-through:0', 'part-pierce-count-3'],
]

function arm(s: GameState, t: Tower): void {
  for (const [key, id] of FULL_LINE) {
    expect(equipTower(s, t.id, key, id).ok, `${key} ← ${id}`).toBe(true)
  }
}

describe('T9.1 模板 · 存 / 套到同类全部', () => {
  it('存成命名模板后套给 3 座同类塔：三座装配完全一致', () => {
    const s = threeTowers()
    stockAll(s, 3)
    const [a, b, c] = s.towers
    arm(s, a)

    const saved = saveTemplate(s, a.id, '重箭套')
    expect(saved.ok).toBe(true)
    expect(saved.template?.name).toBe('重箭套')
    expect(s.upgrades.templates).toHaveLength(1)
    expect(s.upgrades.lastTemplateId).toBe(saved.template?.id)

    const r = applyTemplateToTowers(s, saved.template!.id, a.id)
    expect(r.ok, r.reason).toBe(true)
    expect(r.applied).toBe(3)
    expect(b.loadout).toEqual(a.loadout)
    expect(c.loadout).toEqual(a.loadout)
    const used = stockUsed(s)
    for (const [, id] of FULL_LINE) expect(used[id]).toBe(3)
    expect(stockAvailable(s, 'proj-heavy')).toBe(0)
    expect(c.mech.pierce?.count).toBe(3)
  })

  it('缺件时整批失败：报「库存不够 · 还需 1 件重箭」，三座塔一座都不改', () => {
    const s = threeTowers()
    stockAll(s, 3)
    s.upgrades.stock['proj-heavy'] = 2
    const [a, b, c] = s.towers
    expect(equipTower(s, a.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    const saved = saveTemplate(s, a.id, '只有弹射物')
    expect(saved.ok).toBe(true)

    const before = s.towers.map((t) => JSON.stringify(t.loadout))
    const r = applyTemplateToTowers(s, saved.template!.id, a.id)
    expect(r.ok).toBe(false)
    expect(r.applied).toBe(0)
    expect(r.reason).toContain('还需 1 件重箭')
    expect(r.missing).toEqual([{ partId: 'proj-heavy', name: '重箭', count: 1 }])
    expect(s.towers.map((t) => JSON.stringify(t.loadout))).toEqual(before)
    expect(stockUsed(s)['proj-heavy']).toBe(1)
    expect(b.loadout['sl-proj']).toBe('proj-arrow')
    expect(c.loadout['sl-proj']).toBe('proj-arrow')
  })

  it('等级不够时整批失败：不会为了套模板把维度件硬塞进低等级塔', () => {
    const s = threeTowers()
    stockAll(s, 3)
    const [a, b, c] = s.towers
    arm(s, a)
    const saved = saveTemplate(s, a.id, '满配')
    b.level = 1
    const before = s.towers.map((t) => JSON.stringify(t.loadout))
    const r = applyTemplateToTowers(s, saved.template!.id, a.id)
    expect(r.ok).toBe(false)
    // 文案由 planTemplateApply 给：说清是哪件、在这个等级装不上（不写死 Lv4 字样）
    expect(r.reason).toContain('这个等级装不上')
    expect(s.towers.map((t) => JSON.stringify(t.loadout))).toEqual(before)
    expect(c.loadout).toEqual(defaultLoadout(data))
  })

  it('只套同类塔：三段零件不同的塔不在目标里', () => {
    const s = threeTowers()
    stockAll(s, 3)
    const [a, b, c] = s.towers
    arm(s, a)
    const saved = saveTemplate(s, a.id, '重箭套')
    c.parts = { ...c.parts, baseId: 'base-other' }
    const beforeC = JSON.stringify(c.loadout)
    const r = applyTemplateToTowers(s, saved.template!.id, a.id)
    expect(r.ok).toBe(true)
    expect(r.applied).toBe(2)
    expect(b.loadout).toEqual(a.loadout)
    expect(JSON.stringify(c.loadout)).toBe(beforeC)
  })
})

describe('T9.1 模板 · 新塔自动套最近一套', () => {
  it('新塔 Lv1 只套根件；维度件因为深度不够被裁掉', () => {
    const s = game()
    const source = s.towers[0]
    source.level = 4
    stockAll(s, 2)
    arm(s, source)
    expect(saveTemplate(s, source.id, '重箭套').ok).toBe(true)

    expect(placeTower(s, 4, 2)).toBe(true)
    const fresh = s.towers[s.towers.length - 1]
    expect(fresh.level).toBe(1)
    expect(fresh.loadout['sl-proj']).toBe('proj-heavy')
    expect(fresh.loadout['sl-launch']).toBe('launch-twin')
    expect(fresh.loadout['sl-base']).toBe('base-stone')
    // 维度件（depth ≥ 2）一件都没套上：级不够，整份裁掉
    const depths = Object.values(fresh.loadout).map(
      (id) => data.parts.find((p) => p.id === id)?.depth ?? 0,
    )
    expect(Math.max(...depths)).toBe(1)
    expect(fresh.mech.pierce?.count).toBe(2)
  })

  it('库存不够时新塔不半套：整份退回默认装配', () => {
    const s = game()
    const source = s.towers[0]
    source.level = 4
    s.upgrades.stock['proj-heavy'] = 1
    expect(equipTower(s, source.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    expect(saveTemplate(s, source.id, '唯一重箭').ok).toBe(true)
    expect(placeTower(s, 4, 2)).toBe(true)
    const fresh = s.towers[s.towers.length - 1]
    expect(fresh.loadout).toEqual(defaultLoadout(data))
    expect(stockAvailable(s, 'proj-heavy')).toBe(0)
  })

  it('最近一套才生效：换模板后新塔跟着换', () => {
    const s = game()
    const source = s.towers[0]
    source.level = 4
    s.upgrades.stock['proj-heavy'] = 1
    s.upgrades.stock['proj-crack'] = 2
    expect(equipTower(s, source.id, 'sl-proj', 'proj-heavy').ok).toBe(true)
    expect(saveTemplate(s, source.id, '穿透套').ok).toBe(true)
    expect(equipTower(s, source.id, 'sl-proj', 'proj-crack').ok).toBe(true)
    expect(saveTemplate(s, source.id, '溅射套').ok).toBe(true)
    expect(placeTower(s, 4, 2)).toBe(true)
    const fresh = s.towers[s.towers.length - 1]
    expect(fresh.loadout['sl-proj']).toBe('proj-crack')
    expect(fresh.mech.splash?.radius).toBeCloseTo(0.8, 6)
  })
})

describe('T9.1 模板 · 数量与命名', () => {
  it('允许保存超过 8 个模板', () => {
    const s = game()
    const t = s.towers[0]
    for (let i = 0; i < 24; i++) expect(saveTemplate(s, t.id, `套${i + 1}`).ok).toBe(true)
    expect(s.upgrades.templates).toHaveLength(24)
  })

  it('空名 / 重名被拒绝，模板表不动', () => {
    const s = game()
    const t = s.towers[0]
    expect(saveTemplate(s, t.id, '   ').ok).toBe(false)
    expect(saveTemplate(s, t.id, '穿透套').ok).toBe(true)
    const dup = saveTemplate(s, t.id, '穿透套')
    expect(dup.ok).toBe(false)
    expect(dup.reason).toContain('同名')
    expect(s.upgrades.templates).toHaveLength(1)
  })
})
