// T10.1：全局调参层的四条底线
//   1. 覆盖值写进去 → 取数接口返回覆盖值；清掉 → 回到默认
//   2. 序列化 / 反序列化一圈，值不丢
//   3. 配件数值覆盖只影响被改的那一件
//   4. 关卡参数覆盖按 code 隔离，A 关不影响 B 关

import { describe, expect, it } from 'vitest'
import type { EnemyDef, LevelDef } from '../src/core/types'
import type { Part6, PartTable } from '../src/core/part6'
import {
  applyEnemyTunables,
  applyLevelTunables,
  applyMechTunables,
  applyPartTunables,
  emptyTunables,
  normalizeTunables,
  parseTunables,
  serializeTunables,
  setEnemyOverride,
  setLevelOverride,
  setMechOverride,
  setMechDamageKind,
  setPartOverride,
  tunedPartTable,
} from '../src/core/tunables'

const enemy = (id: string, hp: number): EnemyDef =>
  ({
    id,
    name: `敌 ${id}`,
    hp,
    speed: 1.2,
    radius: 10,
    bounty: 3,
    dps: 6,
    attackInterval: 1,
    defense: 0,
    traits: '',
    color: '#fff',
    core: '#000',
    entropy: 0.3,
  }) satisfies EnemyDef

const part = (id: string, name: string, basePorts = 1, star = 1): Part6 => ({
  id,
  name,
  v: 6,
  axes: ['power'],
  pos: ['base'],
  slotParts: ['root'],
  portsBy: { base: basePorts, body: 0 },
  attachBy: { base: 0, body: 0 },
  stars: [star],
  self: ['件'],
  need: [],
  tags: [],
  slotTags: [],
  attachClasses: [],
  effects: {},
})

const level = (code: string, total: number): LevelDef => ({
  id: code,
  code,
  name: code,
  subtitle: '',
  region: 'marsh-edge',
  enemies: ['mote'],
  boss: false,
  tide: { total, phases: [{ name: '涨潮', to: Math.floor(total / 2) }, { name: '满潮', to: total }] },
  spawn: [],
})

describe('tunables 覆盖 → 取数 → 恢复默认', () => {
  it('敌人数值覆盖生效，清掉后回到原值', () => {
    const base = enemy('mote', 64)
    const off = emptyTunables()
    expect(applyEnemyTunables(base, off).hp).toBe(64)

    const on = setEnemyOverride(off, 'mote', 'hp', 999)
    expect(applyEnemyTunables(base, on).hp).toBe(999)
    expect(applyEnemyTunables(base, on).speed).toBe(base.speed)

    const cleared = setEnemyOverride(on, 'mote', 'hp', null)
    expect(applyEnemyTunables(base, cleared).hp).toBe(64)
    expect(cleared.enemies.mote).toBeUndefined()
  })

  it('机制数值覆盖只改指定路径，且不会污染默认对象', () => {
    const base = { pierce: { count: 2, falloff: 0.2 } }
    const on = setMechOverride(emptyTunables(), '标枪', 'pierce.count', 5)
    const tuned = applyMechTunables('标枪', base, on)
    expect(tuned.pierce?.count).toBe(5)
    expect(tuned.pierce?.falloff).toBe(0.2)
    expect(base.pierce.count).toBe(2)
  })

  it('配件伤害倍率与类型覆盖可保存并进入生效机制', () => {
    const base = { damageMul: 1, damageKind: 'physical' as const }
    const on = setMechOverride(emptyTunables(), '标枪', 'damageMul', 1.5)
    const typed = setMechDamageKind(on, '标枪', 'energy')
    const tuned = applyMechTunables('标枪', base, typed)
    expect(tuned.damageMul).toBe(1.5)
    expect(tuned.damageKind).toBe('energy')
    expect(parseTunables(serializeTunables(typed))?.mechKinds['标枪']).toBe('energy')
  })
})

describe('序列化 / 反序列化', () => {
  it('导出再导入一圈，所有覆盖值不丢', () => {
    let data = emptyTunables()
    data = setEnemyOverride(data, 'clot', 'hp', 360)
    data = setPartOverride(data, 'p1', 'star', 4)
    data = setMechOverride(data, '穿透', 'pierce.count', 3)
    data = setLevelOverride(data, '0-1', 'tide.total', 90)

    const text = serializeTunables(data)
    const back = parseTunables(text)
    expect(back).not.toBeNull()
    expect(normalizeTunables(back)).toEqual(normalizeTunables(data))
    expect(back!.enemies.clot.hp).toBe(360)
    expect(back!.parts.p1.star).toBe(4)
    expect(back!.mech['穿透']['pierce.count']).toBe(3)
    expect(back!.levels['0-1']['tide.total']).toBe(90)
  })

  it('损坏的 JSON 不会抛出，只会得到空表', () => {
    expect(parseTunables('{ 不是 json')).toBeNull()
    expect(normalizeTunables(null)).toEqual(emptyTunables())
  })
})

describe('配件覆盖隔离', () => {
  it('只影响被改的那一件', () => {
    const a = part('p1', '穿透', 1, 1)
    const b = part('p2', '连发', 2, 2)
    const table: PartTable = { version: 1, parts: [a, b] }
    const data = setPartOverride(emptyTunables(), 'p1', 'ports.base', 3)

    const tuned = tunedPartTable(table, data)
    const ta = tuned.parts.find((p) => p.id === 'p1')!
    const tb = tuned.parts.find((p) => p.id === 'p2')!
    expect(ta.portsBy.base).toBe(3)
    expect(tb.portsBy.base).toBe(2)
    expect(tb.stars).toEqual([2])

    expect(applyPartTunables(a, data).portsBy.base).toBe(3)
    expect(applyPartTunables(b, data).portsBy.base).toBe(2)
    // 原表不能被改
    expect(a.portsBy.base).toBe(1)
  })
})

describe('关卡覆盖按 code 隔离', () => {
  it('A 关的潮汐改动不影响 B 关', () => {
    const a = level('A', 110)
    const b = level('B', 110)
    const data = setLevelOverride(emptyTunables(), 'A', 'tide.total', 70)

    const ta = applyLevelTunables(a, data)
    const tb = applyLevelTunables(b, data)
    expect(ta.tide.total).toBe(70)
    expect(tb.tide.total).toBe(110)
    expect(applyLevelTunables(a, emptyTunables()).tide.total).toBe(110)
  })

  it('起始资源 / 敌种 / boss 也只落在指定关', () => {
    let data = emptyTunables()
    data = setLevelOverride(data, 'A', 'startEnergy', 250)
    data = setLevelOverride(data, 'A', 'enemies', 'mote,clot')
    data = setLevelOverride(data, 'A', 'boss', true)

    const ta = applyLevelTunables(level('A', 100), data)
    const tb = applyLevelTunables(level('B', 100), data)
    expect(ta.enemies).toEqual(['mote', 'clot'])
    expect(ta.boss).toBe(true)
    expect(tb.enemies).toEqual(['mote'])
    expect(tb.boss).toBe(false)
    expect(data.levels.A.startEnergy).toBe(250)
    expect(data.levels.B).toBeUndefined()
  })
})
