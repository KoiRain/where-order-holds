import { afterEach, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, deploy, placeTower, refreshTowerStats, spawnEnemiesAt, stepGame, TICK } from '../src/core/sim'
import { emptyTunables, parseTunables, resetRuntimeTunables, serializeTunables, setEnemyOverride, setMechDamageKind, setMechOverride, setRuntimeTunables } from '../src/core/tunables'
import { navFixture } from './nav-fixtures'

afterEach(() => resetRuntimeTunables())
const map = () => navFixture(['############', '#S........A#', '############'])

it('已装配的配件修改射程、结构、实伤和命中分类；重置后回到原值', () => {
  const shot = (tuned: boolean) => {
    resetRuntimeTunables()
    const s = createGame(makeConfig('0-1', 'balanced'))
    const t = s.towers[0]
    const range = t.stats.range
    const structure = t.maxStructure
    if (tuned) {
      let data = setMechOverride(emptyTunables(), '训练箭矢', 'damageMul', 2)
      data = setMechOverride(data, '训练箭矢', 'stats.damage', 3)
      data = setMechOverride(data, '训练箭矢', 'stats.range', 1.75)
      data = setMechOverride(data, '训练箭矢', 'statsMul.range', 1.5)
      data = setMechOverride(data, '训练箭矢', 'stats.structure', 50)
      data = setMechDamageKind(data, '训练箭矢', 'ion')
      setRuntimeTunables(parseTunables(serializeTunables(data))!)
      refreshTowerStats(s)
    }
    expect(t.stats.range).toBeCloseTo(tuned ? (range + 1.75) * 1.5 : range)
    expect(t.maxStructure).toBeCloseTo(structure + (tuned ? 50 : 0))
    deploy(s)
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[0]
    e.x = (t.cx + 1.7) * s.cell
    e.y = (t.cy + 0.5) * s.cell
    e.defense = 0
    e.speed = 0
    e.hp = e.maxHp = 1000
    s.freezeT = 999
    for (let i = 0; i < 120 && !s.damageNumbers?.length; i++) stepGame(s, TICK)
    expect(s.damageNumbers?.[0]?.targetId).toBe(e.id)
    return { hpLost: 1000 - e.hp, kind: s.damageNumbers![0].kind }
  }
  const base = shot(false)
  const changed = shot(true)
  expect(base.kind).toBe('physical')
  expect(changed.kind).toBe('ion')
  expect(changed.hpLost).toBeCloseTo((base.hpLost + 3) * 2)
  expect(shot(false)).toEqual(base)
})

it.each([0, 56])('敌人每秒伤害 %s 同时用于拆塔和攻击序锚', (dps) => {
  const data = setEnemyOverride(emptyTunables(), 'clot', 'dps', dps)
  setRuntimeTunables(parseTunables(serializeTunables(data))!)
  for (const blocked of [false, true]) {
    const s = createGame(makeConfig('0-1', 'balanced'), map())
    deploy(s)
    if (blocked) expect(placeTower(s, 4, 1)).toBe(true)
    const t = s.towers[0]
    if (t) t.cooldown = 999
    const structure = t?.structure ?? 0
    const integrity = s.integrity
    spawnEnemiesAt(s, 'clot', 1, s.spawns[0])
    const e = s.enemies[0]
    expect(e.dps).toBe(dps)
    const attacked = () => blocked ? !!t.hitFlash : s.stats.anchorHits > 0
    for (let i = 0; i < 1800 && !attacked(); i++) stepGame(s, TICK)
    expect(attacked()).toBe(true)
    expect(blocked ? structure - t.structure : integrity - s.integrity).toBeCloseTo(dps * e.attackInterval)
  }
})
