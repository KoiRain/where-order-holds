import { expect, it } from 'vitest'
import { lineCells } from '../src/game/editor'
import { createGame, spawnEnemiesAt, burstEnemiesAt } from '../src/core/sim'
import { makeConfig } from '../src/data'
import { normalizeBalance } from '../src/core/balance'

it('快速拖过 800 格仍画到终点', () => {
  expect(lineCells(-400, 0, 400, 0)).toHaveLength(801)
})
it('旧属性格式导入不截断作者填写的上限外数值', () => {
  const row = { id: 'mote', hp: 1e9, speed: 45, attackInterval: 80, defense: 9999, entropy: 200 }
  const globals = { anchorMax: 2e6, enemyHpMul: 50 }
  expect(normalizeBalance({ enemies: [row], globals })).toEqual({ enemies: [row], globals })
})
it('调试刷怪和涌现保留输入数量', () => {
  const s = createGame(makeConfig('0-1', 'balanced'))
  expect(spawnEnemiesAt(s, 'mote', 81, s.spawns[0])).toBe(81)
  expect(burstEnemiesAt(s, 'mote', 82, s.spawns[0])).toBe(82)
  expect(s.enemies).toHaveLength(163)
})
