import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { PARTS6 } from '../src/data/parts6'
import { buildView, placePart } from '../src/core/assemble6'
import { cellCenterOf } from '../src/core/map'
import { TICK, createGame, placeTower, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { checkAsm6 } from '../src/core/template6'
import { composeForm } from '../src/core/vfx6'
import type { Assemble, Part6 } from '../src/core/part6'
import { installLoadout, loadout, partId } from './parts6-rig'
import officialData from '../data/game-data.json'

function setup(asm: Assemble, table = PARTS6) {
  const state = createGame(makeConfig('0-1', 'balanced'))
  state.stock = { ore: 100, rare: 100 }
  state.energy = 999999
  state.spawnQueue = []
  const tower = state.towers.find(t => t.cx === 5 && t.cy === 2) ?? (() => {
    expect(placeTower(state, 5, 2)).toBe(true)
    return state.towers.at(-1)!
  })()
  tower.level = 6
  installLoadout(state, tower, asm, table)
  tower.stats.interval = 999
  tower.aim = 0
  state.freezeT = 1e9
  const center = cellCenterOf(tower.cy * state.cols + tower.cx, state.cols, state.cell)
  function enemy(dx: number, dy: number, hp = 10_000) {
    spawnEnemiesAt(state, 'mote', 1, state.spawns[0]!)
    const e = state.enemies.at(-1)!
    e.x = center.x + dx
    e.y = center.y + dy
    e.hp = e.maxHp = hp
    return e
  }
  function until(test: () => boolean) {
    for (let i = 0; i < 120 && !test(); i++) stepGame(state, TICK)
    expect(test()).toBe(true)
  }
  return { state, tower, enemy, until }
}

describe('攻击形态与下游装配', () => {
  it('激光的多发经过装配候选、正式校验，发出四束不同方向且各自命中的激光', () => {
    const base = loadout('序流', '高压激光束')
    const candidate = buildView(base, PARTS6, 'bolt', 4).slots.find(s => s.path === 'c/0')!
    expect(candidate.candidates).toContain(partId('多发'))
    expect(candidate.blocked[partId('多发')]).toBeUndefined()
    const asm = loadout('序流', '高压激光束', [['c/0', '多发']])
    expect(checkAsm6(asm, PARTS6, 'bolt').ok).toBe(true)
    const { state, tower, enemy, until } = setup(asm)
    const target = enemy(100, 0)
    until(() => state.stats.fired === 4)
    const rays = state.projectiles.filter(p => p.towerId === tower.id)
    expect(rays).toHaveLength(4)
    expect(rays.every(p => p.form?.glow === 'pulse')).toBe(true)
    expect(new Set(rays.map(p => Math.atan2(p.vy, p.vx).toFixed(4))).size).toBe(4)
    let hits = 0
    for (let tick = 0; tick < 30; tick++) {
      stepGame(state, TICK)
      hits += state.fx.filter(f => f.kind === 'beam').length
      state.fx.length = 0
    }
    expect(hits).toBe(4)
    expect(target.hp).toBeLessThan(target.maxHp)
  })

  it('形态件保留光学接口，实体和光束都不能充当其第二载体，激光可选敌但不可装飞行舵', () => {
    const beam = loadout('序流', '高压激光束', [['c/0', '多发'], ['c/0/0', '聚焦环']])
    expect(placePart(beam, PARTS6, 'c/0#0', partId('重瞄锤'), 6, 'bolt').errors).toEqual([])
    expect(placePart(beam, PARTS6, 'c/0#0', partId('弹道追踪-持续'), 6, 'bolt').errors[0]).toMatch(/可转向/)
    expect(placePart(beam, PARTS6, 'c/0/0', partId('高压激光束'), 6, 'bolt').errors[0]).toMatch(/更换载体/)
    const rock = loadout('投石机', '重石', [['c/0', '多发'], ['c/0/0', '序流']])
    expect(placePart(rock, PARTS6, 'c/0/0/0', partId('重石'), 6, 'bolt').errors[0]).toMatch(/更换载体/)
    const arrow = loadout('制式长弦', '制式箭矢', [['c/0', '多发'], ['c/0#0', '弹道追踪-持续']])
    expect(composeForm(arrow, PARTS6).homing).toBe('continuous')
  })

  it('分裂 → 多发 / 穿透只修改对应裂束，交换两个开口会交换生效位置', () => {
    for (const port of [0, 1]) {
      const asm = loadout('序流', '高压激光束', [
        ['c/0', '分裂'], [`c/0/${port}`, '多发'], [`c/0/${port}/0`, '穿透'],
      ])
      const { state, tower, enemy, until } = setup(asm)
      enemy(70, 0)
      until(() => state.projectiles.some(p => p.splitDepth === 1))
      const rays = state.projectiles.filter(p => p.splitDepth === 1)
      expect(state.stats.fired).toBe(1)
      expect(tower.mech.pierce).toBeUndefined()
      expect(rays).toHaveLength(5)
      expect(rays.every(p => p.form?.glow === 'pulse')).toBe(true)
      const modified = rays.filter(p => p.pierceLeft === 2)
      expect(modified).toHaveLength(4)
      expect(modified.every(p => Math.sign(p.vy) === (port === 0 ? -1 : 1))).toBe(true)
      expect(rays.find(p => p.pierceLeft === 0)?.damage).toBeCloseTo(modified.reduce((sum, p) => sum + p.damage, 0))
    }
  })

  it('分裂附槽重瞄高血量敌人，主发照常选择，裂弹跳过原命中目标', () => {
    const asm = loadout('制式长弦', '制式箭矢', [
      ['c/0', '分裂'], ['c/0#0', '重瞄锤'],
    ])
    const { state, tower, enemy, until } = setup(asm)
    const first = enemy(78, 0, 20_000)
    const low = enemy(115, -30, 100)
    const high = enemy(115, 30, 9000)
    expect(tower.mech.targeting).toBeUndefined()
    until(() => state.projectiles.some(p => p.splitDepth === 1))
    expect(first.hp).toBeLessThan(first.maxHp)
    expect(state.projectiles.filter(p => p.splitDepth === 1).every(p => p.vy > 0 && p.hitIds.includes(first.id))).toBe(true)
    until(() => high.hp < high.maxHp)
    expect(low.hp).toBe(low.maxHp)
  })

  it('电流分裂后的连发按拍出手，有效目标较少时后续拍仍可命中', () => {
    const asm = loadout('高压激光束', '集束电流', [
      ['c/0', '分裂'], ['c/0/0', '连发'],
    ])
    const { state, enemy, until } = setup(asm)
    enemy(70, 0)
    enemy(83, 22)
    const last = enemy(93, 24)
    until(() => state.projectiles.some(p => p.splitDepth === 1 && p.launchDelay))
    const shots = state.projectiles.filter(p => p.splitDepth === 1 && p.arcTargetId === last.id)
    expect(shots).toHaveLength(4)
    expect(shots.map(p => p.launchDelay)).toEqual([0, 0.12, 0.24, 0.36])
    const total = shots.reduce((sum, p) => sum + p.damage, 0)
    const before = last.hp
    until(() => state.projectiles.every(p => p.splitDepth !== 1))
    expect(before - last.hp).toBeCloseTo(total)
  })

  it('读取正式数据后，维度坍缩奇点可以进入载体根，低能晶核可以为箭矢减速', () => {
    const saved = officialData.data['cunxu.parts.v1']
    const overrides: Part6[] = typeof saved === 'string' ? JSON.parse(saved) : saved as unknown as Part6[]
    const parts = new Map(PARTS6.parts.map(p => [p.id, p]))
    for (const part of overrides) parts.set(part.id, part)
    const table = { ...PARTS6, parts: [...parts.values()] }
    const singularity = loadout('高压激光束', '维度坍缩奇点', [], table)
    expect(checkAsm6(singularity, table, 'bolt').ok).toBe(true)
    const arrow = loadout('制式长弦', '制式箭矢', [['c#0', '属性晶核-低能']], table)
    const { tower } = setup(arrow, table)
    expect(tower.mech.slow?.pct).toBe(0.2)
    expect(tower.mech.haste?.mul).toBe(1.08)
  })
})
