import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, enemyDef, setGodMode } from '../src/core/sim'
import { emptyTunables, getRuntimeTunables, setRuntimeTunables } from '../src/core/tunables'
import { COMMANDS, parseCommand, suggestCommands } from '../src/ui/game/commands'
import { editResources, editStock } from '../src/ui/game/commandResources'
import { editAttribute } from '../src/ui/game/commandAttributes'

import { PARTS6 } from '../src/data/parts6'

const fresh = () => createGame(makeConfig('0-1', 'balanced'))

describe('分层指令', () => {
  it('唯一末级名称直接执行，重名不猜，旧别名仍可用', () => {
    expect(parseCommand('/speed 10')).toEqual(parseCommand('/game time speed 10'))
    expect(parseCommand('/SCALE speed 2')).toEqual(parseCommand('/world enemy scale speed 2'))
    expect(parseCommand('/reset global')).toEqual(parseCommand('/attr reset global'))
    expect(parseCommand('/jump 1').text).toContain('/world wave jump')
    expect(parseCommand('/list')).toEqual(parseCommand('/world enemy list'))
    expect(suggestCommands('/speed ', []).map(x => x.fill)).toContain('/speed 10')
  })

  it('只显示五个一级头，并能逐级补全', () => {
    expect(COMMANDS.map(c => c.name)).toEqual(['help', 'game', 'world', 'resource', 'attr'])
    expect(suggestCommands('/world enemy sp', []).map(x => x.fill)).toEqual(['/world enemy spawn '])
    expect(suggestCommands('/world enemy spawn mo', ['mote']).map(x => x.fill)).toEqual(['/world enemy spawn mote '])
    expect(suggestCommands('/attr set tower bolt ar', []).map(x => x.fill)).toEqual(['/attr set tower bolt armorPen '])
  })

  it('旧命令走同一条路，参数错误不落到另一个动作', () => {
    expect(parseCommand('/test map_editing')).toEqual(parseCommand('/game editor'))
    expect(parseCommand('/god on')).toEqual(parseCommand('/game mode god on'))
    expect(parseCommand('/test energy 120000')).toEqual(parseCommand('/resource set energy 120000'))
    expect(parseCommand('/world enemy clear all extra extra')).toHaveProperty('error', true)
    expect(parseCommand('/game time freeze typo')).toHaveProperty('error', true)
    expect(parseCommand('/resource').text).toContain('/resource set')
  })

  it('余额批量运算一次提交，失败不留下半笔', () => {
    const state = fresh()
    expect(editResources(state, 'set', ['energy=1.2M', 'ore=10', 'rare=7']).error).toBeUndefined()
    expect(editResources(state, 'add', ['all', '3']).error).toBeUndefined()
    expect(editResources(state, 'mul', ['ore', '1.5']).error).toBeUndefined()
    expect(editResources(state, 'sub', ['rare', '999']).error).toBeUndefined()
    expect(editResources(state, 'set', ['energy=10', 'ore=oops']).error).toBe(true)
    expect(editResources(state, 'set', ['all', '-1']).error).toBe(true)
    expect(editResources(state, 'add', ['ore=5', 'ore=6']).error).toBe(true)
    expect([state.energy, state.stock.ore, state.stock.rare]).toEqual([1200003, 19, 0])
    setGodMode(state, true)
    expect(editResources(state, 'set', ['all', '1']).error).toBe(true)
    expect(state.stock.rare).toBe(2147483647)
    expect(editResources(state, 'get', []).text).toContain('2147483647')
  })

  it('属性只写允许的字段，可读回和逐项取消覆盖', () => {
    const state = fresh()
    const data = emptyTunables()
    const set = editAttribute(state, data, 'set', ['tower', 'bolt', 'damage', '40'])
    expect(set.tunables?.upgrades['towerStat.bolt.damage']).toBe(40)
    expect(editAttribute(state, set.tunables!, 'get', ['tower', 'bolt', 'damage']).text).toContain('40')
    expect(editAttribute(state, set.tunables!, 'reset', ['tower', 'bolt', 'damage']).tunables).toEqual(data)
    expect(editAttribute(state, data, 'set', ['enemy', 'mote', '__proto__', '1']).error).toBe(true)
    expect(editAttribute(state, data, 'set', ['global', 'enemyHpMul', '0']).error).toBe(true)
    expect(editAttribute(state, data, 'set', ['global', 'startEnergy', '1M']).tunables?.economy.startEnergy).toBe(1000000)
    expect(editAttribute(state, data, 'set', ['global', 'enemyHpMul', '3']).balance?.globals?.enemyHpMul).toBe(3)
  })

  it('重开后清掉敌种覆盖也能立即恢复下一只的底表', () => {
    const prior = getRuntimeTunables()
    try {
      const base = enemyDef(fresh(), 'mote').hp
      setRuntimeTunables(editAttribute(fresh(), prior, 'set', ['enemy', 'mote', 'hp', '999']).tunables!)
      const restarted = fresh()
      expect(enemyDef(restarted, 'mote').hp).toBe(999)
      setRuntimeTunables(editAttribute(restarted, getRuntimeTunables(), 'reset', ['enemy', 'mote', 'hp']).tunables!)
      expect(enemyDef(restarted, 'mote').hp).toBe(base)
    } finally { setRuntimeTunables(prior) }
  })

  it('改真实配件库存，保留已有实付，新增件不退款', () => {
    const state = fresh()
    const { id } = PARTS6.parts[0]
    state.upgrades.stock6[id] = [{ energy: 40, ore: 1, rare: 0 }]
    editStock(state, true, [id, '2'])
    expect(state.upgrades.stock6[id]).toEqual([{ energy: 40, ore: 1, rare: 0 }, { energy: 0, ore: 0, rare: 0 }])
    editStock(state, true, [id, '0'])
    expect(state.upgrades.stock6[id]).toBeUndefined()
  })
})
