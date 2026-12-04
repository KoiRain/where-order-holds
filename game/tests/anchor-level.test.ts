import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  createGame,
  forceMaxLevels,
  placeTower,
  upgradeAnchorLevel,
  upgradeTowerLevel,
} from '../src/core/sim'
import { MAX_LEVEL, levelColor, maxLevelOf } from '../src/core/upgrades'
import type { GameConfig, GameState } from '../src/core/types'

// T9.9.0-A：序锚等级与塔等级耦合（规则 / 数据）。
// 序号与派单一致：
//   1 序锚升级 · 2 塔被卡 · 3 满级优先 · 4 /god 顶满 · 5 maxLevel=6 通道

const cfg = makeConfig('0-1', 'balanced')

function fresh(conf: GameConfig = cfg): GameState {
  const s = createGame(conf)
  s.energy = 1_000_000
  return s
}

describe('T9.9.0 序锚等级', () => {
  it('升级扣序流、等级 +1；到上限报「已满级」', () => {
    const s = fresh()
    expect(s.anchorLevel).toBe(1)

    const before = s.energy
    const r1 = upgradeAnchorLevel(s)
    expect(r1.ok, r1.reason).toBe(true)
    expect(s.anchorLevel).toBe(2)
    expect(s.energy).toBe(before - (cfg.upgrades.anchorCost?.[1] ?? 0))

    const r2 = upgradeAnchorLevel(s)
    expect(r2.ok, r2.reason).toBe(true)
    expect(s.anchorLevel).toBe(3)
    expect(s.energy).toBe(before - (cfg.upgrades.anchorCost?.[1] ?? 0) - (cfg.upgrades.anchorCost?.[2] ?? 0))

    expect(upgradeAnchorLevel(s).ok).toBe(true)
    expect(s.anchorLevel).toBe(maxLevelOf(cfg.upgrades))

    const capped = upgradeAnchorLevel(s)
    expect(capped.ok).toBe(false)
    expect(capped.reason).toContain('已满级')
  })

  it('序流不足时拒绝，并报出差额', () => {
    const s = fresh()
    s.energy = 10
    const r = upgradeAnchorLevel(s)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('序流不足')
    expect(s.anchorLevel).toBe(1)
  })
})

describe('T9.9.0 塔等级被序锚卡住', () => {
  it('锚 Lv1 时塔升 2 被拒，提示含「序锚等级不足」', () => {
    const s = fresh()
    expect(s.anchorLevel).toBe(1)
    const t = s.towers[0]
    const r = upgradeTowerLevel(s, t.id)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('序锚等级不足')
    expect(t.level).toBe(1)
  })

  it('锚够级之后塔才能升；满级提示优先于序锚提示', () => {
    const s = fresh()
    const t = s.towers[0]
    // 锚 Lv2 → 塔才能从 1 升到 2
    expect(upgradeAnchorLevel(s).ok).toBe(true)
    expect(upgradeTowerLevel(s, t.id).ok).toBe(true)
    expect(t.level).toBe(2)

    // 把塔摆到满级：锚还是 2 级，但提示必须是「已满级」
    t.level = maxLevelOf(s.cfg.upgrades)
    const r = upgradeTowerLevel(s, t.id)
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('已满级')
    expect(r.reason).not.toContain('序锚')
  })
})

describe('T9.9.0 /god 一键顶满', () => {
  it('开 god 那一刻：已建塔与序锚 = maxLevel；之后新建的塔也是 maxLevel；off 不回退', () => {
    const s = fresh()
    const old = s.towers[0]
    expect(old.level).toBe(1)
    expect(s.anchorLevel).toBe(1)

    s.godLevelIgnore = true
    forceMaxLevels(s)

    const maxLevel = maxLevelOf(s.cfg.upgrades)
    expect(s.anchorLevel).toBe(maxLevel)
    expect(old.level).toBe(maxLevel)

    // 新键（god 期间新建）
    const cost = s.cfg.region.towerCost
    s.energy = cost * 2
    expect(placeTower(s, 4, 2)).toBe(true)
    const freshTower = s.towers[s.towers.length - 1]
    expect(freshTower.level).toBe(maxLevel)

    // off 不回退
    s.godLevelIgnore = false
    expect(old.level).toBe(maxLevel)
    expect(freshTower.level).toBe(maxLevel)
    expect(s.anchorLevel).toBe(maxLevel)
  })
})

describe('T9.9.0 为 6 级留通道', () => {
  it('maxLevel=6：锚能升到 6、塔能升到 6；颜色取到 levelColors[6] 且不崩', () => {
    const cfg6 = makeConfig('0-1', 'balanced')
    // 只换 upgrades 对象，不改共享 JSON
    cfg6.upgrades = { ...cfg6.upgrades, maxLevel: 6 }
    const s = fresh(cfg6)

    for (let lv = 1; lv < 6; lv++) {
      const r = upgradeAnchorLevel(s)
      expect(r.ok, `锚 Lv${lv}→${lv + 1}: ${r.reason}`).toBe(true)
    }
    expect(s.anchorLevel).toBe(6)

    const t = s.towers[0]
    for (let lv = 1; lv < 6; lv++) {
      const r = upgradeTowerLevel(s, t.id)
      expect(r.ok, `塔 Lv${lv}→${lv + 1}: ${r.reason}`).toBe(true)
    }
    expect(t.level).toBe(6)

    expect(maxLevelOf(cfg6.upgrades)).toBe(6)
    expect(levelColor(cfg6.upgrades, 6)).toBe('#ff9ecb')
    // 兜底不崩：没有第 5/6 档数值时沿用最后一档
    expect(MAX_LEVEL).toBe(4)
  })
})
