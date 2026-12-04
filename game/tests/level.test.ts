import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  TICK,
  createGame,
  makeSnapshot,
  placeTower,
  spawnEnemiesAt,
  stepGame,
  upgradeTowerLevel,
} from '../src/core/sim'
import { composeTower } from '../src/core/parts'
import { LEVEL_STEPS, MAX_LEVEL, XP_STEPS, xpToNext } from '../src/core/upgrades'
import type { GameState, Tower } from '../src/core/types'

// T9.5.4 起：升级是**玩家手动花序流**（Q / 面板），不是刷经验自动升。
// 这一组原来按"击杀攒 XP 自动到 Lv5"写，产品已改，按现行口径重写：
//   · 击杀仍然记到塔头上（战果统计，不再换等级）
//   · 等级 1–4，花序流升，锚点表给数值，升满不再涨
const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades
const base = composeTower(cfg.parts).stats
const LEVEL_COST = data.levelCost ?? []

function creditKill(s: GameState, tower: Tower): void {
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  const e = s.enemies[s.enemies.length - 1]
  e.hp = -1
  e.hitBy = tower.id
  stepGame(s, TICK)
}

function freshGame(): { s: GameState; t: Tower } {
  const s = createGame(cfg)
  s.energy = 100000
  // T9.9.0：塔等级被序锚等级卡住。这组老测试关心的是"塔能升满"，
  // 所以先把锚顶满；锚与塔的耦合本身由 anchor-level.test.ts 覆盖。
  s.anchorLevel = s.cfg.upgrades.maxLevel ?? MAX_LEVEL
  stepGame(s, TICK)
  return { s, t: s.towers[0] }
}

describe('T9.1 等级 · 击杀记账', () => {
  it('最后一击记到塔头上：击杀数 +1（经验不再自动涨，等级靠手动升）', () => {
    const { s, t } = freshGame()
    const kills0 = t.kills
    const xp0 = t.xp
    creditKill(s, t)
    expect(t.kills).toBe(kills0 + 1)
    expect(s.stats.kills).toBe(kills0 + 1)
    // T9.5.4：XP 这条线停了，击杀不自动换等级
    expect(t.xp).toBe(xp0)
    expect(t.level).toBe(1)
  })

  it('别人打的击杀不算我的（两座塔分账）', () => {
    const { s, t } = freshGame()
    s.energy = 1000
    expect(placeTower(s, 4, 2)).toBe(true)
    const other = s.towers[s.towers.length - 1]
    creditKill(s, other)
    expect(other.kills).toBe(1)
    expect(t.kills).toBe(0)
  })

  it('没有塔参与的死亡不加击杀账', () => {
    const { s, t } = freshGame()
    const kills0 = t.kills
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    s.enemies[0].hp = -1
    stepGame(s, TICK)
    expect(t.kills).toBe(kills0) // 全局击杀 +1，但不算到任何塔头上
    expect(s.stats.kills).toBe(kills0 + 1)
  })
})

describe('T9.1 等级 · 存活波次不给经验', () => {
  it('打满一波：塔不白拿经验、不花序流，等级也不动', () => {
    const { s, t } = freshGame()
    t.stats.interval = 999
    const spent0 = s.stats.spent
    const xp0 = t.xp
    for (let i = 0; i < Math.round(45.5 / TICK); i++) stepGame(s, TICK)
    expect(t.kills).toBe(0)
    expect(t.xp).toBe(xp0)
    expect(t.level).toBe(1)
    expect(s.stats.spent).toBe(spent0)
  })
})

describe('T9.1 等级 · 手动升级那一刻重算数值', () => {
  it('花序流升一级，攻/速/程/结构按锚点表走', () => {
    const { s, t } = freshGame()
    const energy0 = s.energy
    const r = upgradeTowerLevel(s, t.id)
    expect(r.ok, r.reason).toBe(true)
    expect(s.energy).toBe(energy0 - LEVEL_COST[1])
    expect(t.level).toBe(2)
    expect(t.stats.damage).toBeCloseTo(base.damage * LEVEL_STEPS[1].damage, 6)
    expect(t.stats.interval).toBeCloseTo(base.interval / LEVEL_STEPS[1].rate, 6)
    expect(t.stats.range).toBeCloseTo(base.range * LEVEL_STEPS[1].rangeMul, 6)
    expect(t.maxStructure).toBeCloseTo(base.structure * LEVEL_STEPS[1].structure, 6)
    expect(s.events.some((e) => e.kind === 'level')).toBe(true)
  })

  it('升级保结构比例（不会因为升级白送一次满血）', () => {
    const { s, t } = freshGame()
    t.structure = t.maxStructure * 0.5
    expect(upgradeTowerLevel(s, t.id).ok).toBe(true)
    expect(t.level).toBe(2)
    expect(t.structure / t.maxStructure).toBeCloseTo(0.5, 6)
  })

  it('4 级封顶：升满之后再升被拒绝，序流不够也升不动', () => {
    const { s, t } = freshGame()
    for (let lv = 1; lv < MAX_LEVEL; lv++) {
      expect(upgradeTowerLevel(s, t.id).ok, `Lv${lv}`).toBe(true)
    }
    expect(t.level).toBe(MAX_LEVEL)
    expect(t.stats.damage).toBeCloseTo(base.damage * LEVEL_STEPS[MAX_LEVEL - 1].damage, 6)
    const capped = upgradeTowerLevel(s, t.id)
    expect(capped.ok).toBe(false)
    expect(capped.reason).toContain('已满级')

    const poor = freshGame()
    poor.s.energy = 0
    const denied = upgradeTowerLevel(poor.s, poor.t.id)
    expect(denied.ok).toBe(false)
    expect(denied.reason).toContain('序流不足')
    expect(poor.t.level).toBe(1)
  })
})

describe('T9.1 等级 · 快照把等级带给界面', () => {
  it('TowerSummary 里带上 level / xp / 还差多少', () => {
    const { s, t } = freshGame()
    expect(upgradeTowerLevel(s, t.id).ok).toBe(true)
    const snap = makeSnapshot(s)
    const row = snap.towers.find((x) => x.id === t.id)!
    expect(row.level).toBe(2)
    expect(row.xp).toBe(0)
    expect(row.xpNext).toBe(xpToNext(2, 0))
    expect(row.xpNext).toBe(XP_STEPS[1])
    expect(row.kills).toBe(0)
  })
})
