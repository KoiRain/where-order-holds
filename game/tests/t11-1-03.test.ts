import { describe, expect, it } from 'vitest'
import { normalizeBalance } from '../src/core/balance'
import { createGame, sellTower, setEnergy, setGodMode, upgradeAnchorLevel, upgradeTowerLevel } from '../src/core/sim'
import { makeConfig } from '../src/data'
import { formatResourceAmount } from '../src/ui/game/resourceAmount'

describe('资源读数', () => {
  it.each([
    [0, '0'], [999, '999'], [1000, '1000'], [1001, '1K'], [1234, '1.2K'],
    [98000, '98K'], [999999, '999K'], [1000000, '1M'], [2500000, '2.5M'],
    [2147483647, '2.1B'], [1000000000000, '1T'], [1e120, '1e120'],
  ])('以原值 %s 生成简写 %s', (value, label) => {
    expect(formatResourceAmount(value)).toBe(label)
  })

  it('当前序流与起始序流超过 99999 时保留全额，神模式仍锁定', () => {
    const st = createGame(makeConfig('0-1', 'balanced'))
    const amount = 123456789
    expect(normalizeBalance({ enemies: [], globals: { startEnergy: amount } }).globals?.startEnergy).toBe(amount)
    setEnergy(st, amount)
    expect(st.energy).toBe(amount)
    setEnergy(st, Infinity)
    expect(st.energy).toBe(amount)
    setGodMode(st, true)
    setEnergy(st, 0)
    expect(st.energy).toBe(2147483647)
    setGodMode(st, false)
    expect(st.energy).toBe(amount)
  })
})

describe('操作成功音效', () => {
  it('序锚、塔升级各排一条音效，升级失败无提示音', () => {
    const st = createGame(makeConfig('0-1', 'balanced'))
    const tower = st.towers.find(t => t.type !== 'ore')!
    st.energy = 0
    expect(upgradeAnchorLevel(st).ok).toBe(false)
    expect(upgradeTowerLevel(st, tower.id).ok).toBe(false)
    expect(st.sfx).toEqual([])
    st.energy = 10000
    expect(upgradeAnchorLevel(st).ok).toBe(true)
    expect(upgradeTowerLevel(st, tower.id).ok).toBe(true)
    expect(st.sfx.map(c => c.kind)).toEqual(['upgrade', 'upgrade'])
  })

  it('普通出售和连配件出售有不同提示，不能重复出售', () => {
    for (const withParts of [false, true]) {
      const st = createGame(makeConfig('0-1', 'balanced'))
      const tower = st.towers[0]
      expect(sellTower(st, tower.id, withParts).ok).toBe(true)
      expect(sellTower(st, tower.id, withParts).ok).toBe(false)
      expect(st.sfx.map(c => c.kind)).toEqual([withParts ? 'sellAll' : 'sell'])
    }
  })
})
