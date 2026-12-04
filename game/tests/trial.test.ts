import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, equipTower, placeTower, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { cellCenterOf } from '../src/core/map'
import type { Enemy, GameState, Tower } from '../src/core/types'

// T8.1 §11.8 / §9：换件后 600ms 内打一发**真弹道**。
// 口径：真 Projectile、零伤害、不记 stats.fired、不改冷却；面板开着时 0.1 倍速能看清。
const cfg = makeConfig('0-1', 'balanced')

function newGame(): { s: GameState; t: Tower } {
  const s = createGame(cfg)
  s.towers.length = 0
  s.energy = 100000
  expect(placeTower(s, 5, 2)).toBe(true)
  const t = s.towers[s.towers.length - 1]
  t.level = 4
  s.freezeT = 1e9
  return { s, t }
}

function put(s: GameState, t: Tower, dx: number, dy: number, hp = 4000): Enemy {
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  const e = s.enemies[s.enemies.length - 1]
  const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
  e.x = c.x + dx
  e.y = c.y + dy
  e.hp = hp
  e.maxHp = hp
  return e
}

/** 装一件，并立刻把冷却推远（避免"真开火"混进试射的账） */
function equipAndHold(s: GameState, t: Tower, key: string, partId: string): void {
  s.upgrades.stock[partId] = (s.upgrades.stock[partId] ?? 0) + 1
  const r = equipTower(s, t.id, key, partId)
  expect(r.ok, r.reason).toBe(true)
  t.cooldown = 999
}

describe('T8.1 试射 · 换件后 600ms 内看见真弹道', () => {
  it('换件瞬间出一枚 trial 弹丸，600ms 内确实存在（不是粒子假象）', () => {
    const { s, t } = newGame()
    put(s, t, 70, 0)
    equipAndHold(s, t, 'sl-proj', 'proj-heavy')

    const fresh = s.projectiles.filter((p) => p.trial)
    expect(fresh).toHaveLength(1)
    expect(fresh[0].damage).toBe(0)

    let seen = false
    for (let i = 0; i < 36; i++) {
      stepGame(s, TICK)
      if (s.projectiles.some((p) => p.trial)) seen = true
    }
    expect(seen).toBe(true)
    expect(s.fx.some((fx) => fx.kind === 'trial')).toBe(true)
  })

  it('试射是零伤害：不扣血、不抢击杀记账', () => {
    const { s, t } = newGame()
    const e = put(s, t, 70, 0, 4000)
    e.hitBy = -1
    equipAndHold(s, t, 'sl-proj', 'proj-heavy')

    for (let i = 0; i < 40; i++) stepGame(s, TICK)
    expect(e.hp).toBe(4000)
    expect(e.hitBy).toBe(-1)
  })

  it('试射不记 fired、不改冷却 —— 换件不能变成白嫖射速', () => {
    const { s, t } = newGame()
    put(s, t, 70, 0)
    s.upgrades.stock['launch-twin'] = 1
    const fired0 = s.stats.fired
    const cooldown0 = t.cooldown
    equipTower(s, t.id, 'sl-launch', 'launch-twin')
    expect(s.stats.fired).toBe(fired0)
    expect(t.cooldown).toBe(cooldown0)
  })

  it('溅射试射能看见「炸开」：命中点留下分叉短线（V8）', () => {
    const { s, t } = newGame()
    const main = put(s, t, 70, 0)
    put(s, t, 82, 12)
    equipAndHold(s, t, 'sl-proj', 'proj-crack')
    expect(s.projectiles.find((p) => p.trial)?.splash).toBeTruthy()

    for (let i = 0; i < 60; i++) stepGame(s, TICK)
    expect(s.fx.some((fx) => fx.kind === 'splitLine')).toBe(true)
    expect(main.hp).toBe(4000)
  })

  it('穿透试射能看见「穿过去」：弹丸命中后不消失并继续飞', () => {
    const { s, t } = newGame()
    put(s, t, 70, 0)
    equipAndHold(s, t, 'sl-proj', 'proj-heavy')

    let sawFree = false
    for (let i = 0; i < 60; i++) {
      stepGame(s, TICK)
      if (s.projectiles.some((p) => p.trial && p.free)) sawFree = true
    }
    expect(sawFree).toBe(true)
  })
})
