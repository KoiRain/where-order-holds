import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ROOTS,
  attachListed,
  canAttachHard,
  canFill,
  defaultAssemble,
  formOf,
  migrateAssemble,
  migratePart,
  parseTags,
  portOf,
  starOf,
  trunkState,
} from '../src/core/part6'
import data from '../src/data/parts6.json'

const parts = (data as { parts: { id: string; note?: string; stars: number[] }[] }).parts
const byId = (id: string) => parts.find((p) => p.id === id)

describe('T9.6 配件数据层', () => {
  it('A1 旧装配 r/baseId → c/roots.carrier', () => {
    const a = migrateAssemble({ baseId: 'x', tree: { r: 'x', 'r/0': 'y' }, slots: { 'r/0': ['z'] } })
    expect(a.roots.carrier).toBe('x')
    expect(a.tree['c/0']).toBe('y')
    expect(a.slots['c/0']).toEqual(['z'])
  })

  it('A2 旧件补新字段', () => {
    const p = migratePart({ id: 'old', name: '旧', kind: 'base', axis: 'carrier', ports: 2, attach: 1, star: 3 })
    expect(p.pos).toEqual(['base'])
    expect(p.axes).toEqual(['carrier'])
    expect(p.portsBy.base).toBe(2)
    expect(p.attachBy.base).toBe(1)
    expect(p.stars).toEqual([3])
    expect(p.tags).toEqual([])
    expect(formOf(p)).toBe('fork')
  })

  it('A3 空 ≠ 0', () => {
    const p = migratePart({ id: 'x', name: 'x', pos: ['body'], portsBy: { base: 0 } })
    expect(portOf(p, 'base')).toBe(0)
    expect(portOf(p, 'body')).toBeUndefined()
  })

  it('A4 兼容位不参与判定', () => {
    const p = migratePart({ id: 'x', name: 'x', pos: ['body'], portsBy: { body: 1 } })
    const before = canFill(p, { depth: 2, pos: 'body' })
    const q = { ...p, kind: 'attach' as const, form: 'end' as const, axis: 'platform' as const }
    expect(canFill(q, { depth: 2, pos: 'body' })).toBe(before)
  })

  it('A5 大数原样', () => {
    const n = 2147483647
    const p = migratePart({ id: 'x', name: 'x', pos: ['body'], portsBy: { body: n } })
    expect(portOf(p, 'body')).toBe(n)
    expect((JSON.parse(JSON.stringify(p)) as { portsBy: { body: number } }).portsBy.body).toBe(n)
  })

  it('A13/A14 星级/效果不拦装载', () => {
    const p = migratePart({ id: 'x', name: 'x', pos: ['body'], portsBy: { body: 1 } })
    const a = canFill(p, { depth: 2, pos: 'body' })
    expect(canFill({ ...p, stars: [1] }, { depth: 2, pos: 'body' })).toBe(a)
    expect(canFill({ ...p, stars: [1, 2, 3, 4, 5, 6] }, { depth: 2, pos: 'body' })).toBe(a)
    expect(canFill({ ...p, effects: {} }, { depth: 2, pos: 'body' })).toBe(a)
  })

  it('A18 口数 ≠ 发数', () => {
    const p = migratePart({
      id: 'x',
      name: 'x',
      pos: ['body'],
      portsBy: { body: 3 },
      effects: { 发射: { t: '4发', n: '4', u: '发' } },
    })
    expect(portOf(p, 'body')).toBe(3)
  })

  it('A25/A26 默认 = 训练三件', () => {
    const a = defaultAssemble()
    expect(a.roots).toEqual(DEFAULT_ROOTS)
    for (const id of Object.values(DEFAULT_ROOTS)) expect(byId(id)?.note).toBe('默认')
  })

  it('V5 部位硬拦 / 标签软过滤', () => {
    const p = migratePart({ id: 'x', name: 'x', pos: ['attach'], slotParts: ['tip'], tags: ['晶核'] })
    expect(canAttachHard(p, ['tip'])).toBe(true)
    expect(canAttachHard(p, ['mid'])).toBe(false)
    const host = migratePart({ id: 'h', name: 'h', pos: ['base'], slotTags: ['火'] })
    expect(attachListed(p, host)).toBe(false)
    expect(attachListed({ ...p, tags: ['火'] }, host)).toBe(true)
  })

  it('主干缺件', () => {
    expect(trunkState({ platform: null, power: 'p', carrier: 'c' }).missing).toEqual(['平台'])
    expect(trunkState(DEFAULT_ROOTS).ok).toBe(true)
  })

  it('星级只从 stars[0] 取', () => {
    const p = migratePart({ id: 'x', name: 'x', pos: ['body'], stars: [2, 4] })
    expect(starOf(p)).toBe(2)
    expect(p.star).toBe(2)
  })

  it('标签解析', () => {
    expect(parseTags('晶核，火、冰/雷 火')).toEqual(['晶核', '火', '冰', '雷'])
  })
})
