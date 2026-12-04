// T11β-a：属性页的敌人覆盖必须一路生效，读敌人的地方不许再绕过它。
import { describe, expect, it, afterEach } from 'vitest'
import { createGame, enemyDef } from '../src/core/sim'
import { effectiveEnemy, findEnemy, makeConfig } from '../src/data'
import { emptyTunables, getRuntimeTunables, resetRuntimeTunables, setRuntimeTunables } from '../src/core/tunables'

afterEach(() => resetRuntimeTunables())

describe('T11β-a · 敌人属性单一真源', () => {
  it('改覆盖后 findEnemy 立刻返回新血量与速度', () => {
    const base = findEnemy('mote')!
    expect(base.hp).toBeGreaterThan(0)

    const t = emptyTunables()
    t.enemies.mote = { hp: 999, speed: 0.9 }
    setRuntimeTunables(t)

    expect(findEnemy('mote')!.hp).toBe(999)
    expect(findEnemy('mote')!.speed).toBe(0.9)
  })

  it('引擎配置与 UI 读的是同一份数值', () => {
    const t = emptyTunables()
    t.enemies.clot = { hp: 777 }
    setRuntimeTunables(t)

    const cfg = makeConfig('0-1', 'balanced')
    const engine = enemyDef(createGame(cfg), 'clot')
    expect(engine.hp).toBe(777)
    expect(findEnemy('clot')!.hp).toBe(777)
  })

  it('两层覆盖叠加：属性页 balance 改 999，图鉴读到的也是 999', () => {
    const bal = { enemies: [{ id: 'mote', hp: 999 }] } as never
    expect(effectiveEnemy('mote', bal)!.hp).toBe(999)
    // 不传 balance 时退回原值，不会莫名变小
    expect(effectiveEnemy('mote')!.hp).not.toBe(999)
  })

  it('恢复默认后回到原值', () => {
    const t = emptyTunables()
    t.enemies.mote = { hp: 1 }
    setRuntimeTunables(t)
    expect(findEnemy('mote')!.hp).toBe(1)

    resetRuntimeTunables()
    expect(getRuntimeTunables().enemies).toEqual({})
    expect(findEnemy('mote')!.hp).not.toBe(1)
  })
})
