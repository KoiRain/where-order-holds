// T10.2：多天作战。守六件事——
//   1. 进关是 deployPending（等价 /stop）：时间不走、怪不刷、资源不变
//   2. 潮前不刷怪，按「部署完毕」之后才开始
//   3. 退潮 = 不再有新怪：场上熵体继续走向序锚、到锚照扣（不是倒流）
//   4. 一天走完：塔结构恢复、序锚恢复、天数 +1、**不吐息**
//   5. 最后一天走完才吐息一次
//   6. 单天老关卡（days 缺省）行为不变

import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, deploy, placeTower, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { TILE_PATH, type GameState } from '../src/core/types'

// opts.deploy = true 表示"开局就冻结等部署"，和 GameScreen 传的一样
function makeTwoDays(frozen = false): GameState {
  // 深拷一份再改：makeConfig 可能把同一份关卡对象给你，改它会污染别的用例
  const cfg = structuredClone(makeConfig('0-1', 'balanced'))
  cfg.level.days = 2
  return createGame(cfg, undefined, undefined, undefined, { deploy: frozen } as any)
}

function unkillable(s: GameState): void {
  s.integrity = 1e9
  s.maxIntegrity = 1e9
}

function run(s: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

describe('T10.2 多天作战', () => {
  it('进关先停着：时间不走、怪不刷、资源不变', () => {
    const s = makeTwoDays(true)
    expect(s.deployPending).toBe(true)
    const t0 = s.time
    const e0 = s.energy
    run(s, 5)
    expect(s.time).toBe(t0)
    expect(s.enemies).toHaveLength(0)
    expect(s.energy).toBe(e0)
  })

  it('按「部署完毕」之后才开始走时间', () => {
    const s = makeTwoDays(true)
    expect(s.deployPending).toBe(true)
    deploy(s)
    expect(s.deployPending).toBe(false)
    run(s, 3)
    expect(s.time).toBeGreaterThan(0)
  })

  it('潮前不刷怪，涨潮才开始出怪', () => {
    const s = makeTwoDays()
    deploy(s)
    const pre = s.cfg.level.tide.phases.find((p) => p.name === '潮前')
    const preLen = pre ? pre.to : 20
    run(s, Math.max(1, preLen - 2))
    expect(s.enemies.length, '潮前不该有怪').toBe(0)
    run(s, 12)
    expect(s.enemies.length, '涨潮该出怪了').toBeGreaterThan(0)
  })

  it('退潮：场上熵体继续走向序锚、到锚照扣，且不再有新怪', () => {
    const s = makeTwoDays()
    unkillable(s)
    deploy(s)

    // 用引擎自己的接口造怪。挑一段离序锚 ≥3 格的路面，才看得出"还在往前走"。
    const acx = s.anchorCell % s.cols
    const acy = Math.floor(s.anchorCell / s.cols)
    let cell = -1
    let bestD = Infinity
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i] !== TILE_PATH) continue
      const d = Math.abs((i % s.cols) - acx) + Math.abs(Math.floor(i / s.cols) - acy)
      if (d >= 3 && d < bestD) {
        cell = i
        bestD = d
      }
    }
    expect(cell).toBeGreaterThanOrEqual(0)
    expect(spawnEnemiesAt(s, 'mote', 1, cell)).toBe(1)
    const e = s.enemies[0]!
    const dist0 = Math.hypot(e.x - s.anchor.x, e.y - s.anchor.y)

    // 推到退潮起点：不用旧 `cfg.level.tide`（运行表已按天归一化）
    const phases = s.tide!.phases
    const ebbIndex = phases.findIndex((p) => p.name.includes('退潮'))
    expect(ebbIndex).toBeGreaterThanOrEqual(0)
    const ebbStart = ebbIndex > 0 ? phases[ebbIndex - 1]!.to : 0
    // 直接跳时钟会把前面所有波一次性排出来；这个用例只关心"退潮后还有没有新怪"，
    // 先清空波表，场上只留刚才那一只。
    s.planWaves = []
    s.waves = []
    s.spawnQueue = []
    s.time = Math.max(s.time, ebbStart - 0.05)
    run(s, 0.2)

    expect(s.retreating, '进退潮了').toBe(true)
    const countAtEbb = s.enemies.length
    const hits0 = s.stats.anchorHits
    const sink0 = s.sinkEntropy
    expect(countAtEbb).toBe(1)

    run(s, 16)

    // 没有新怪：场上数量不增加（这只也没被"送出图"）
    expect(s.enemies.length).toBe(countAtEbb)
    // 继续走向序锚：到锚的距离变小
    const still = s.enemies[0]
    expect(still).toBeDefined()
    const dist1 = Math.hypot(still!.x - s.anchor.x, still!.y - s.anchor.y)
    expect(dist1, '退潮后仍应向序锚前进').toBeLessThan(dist0)
    // 该扣的照扣：走到锚边会开始啃
    expect(s.stats.anchorHits).toBeGreaterThan(hits0)
    expect(s.sinkEntropy).toBe(sink0)
  })

  it('一天走完：塔结构恢复、天数 +1、不吐息', () => {
    const s = makeTwoDays()
    unkillable(s)
    deploy(s)
    run(s, 1)
    // 放一座塔并压坏它，验证下一天开始前会被修好
    const spot = s.tiles.findIndex((t, i) => t === 1 && Math.abs((i % s.cols) - s.anchor.x / s.cell) > 3)
    if (spot >= 0) {
      placeTower(s, spot % s.cols, Math.floor(spot / s.cols))
      const t = s.towers[s.towers.length - 1]
      if (t) {
        t.structure = Math.max(0, t.maxStructure - 1)
      }
    }
    const dayBefore = s.day
    // 直接把时钟推到本日结束前，避免"没建塔被拆光"干扰时间线判定
    s.time = s.cfg.level.tide.total - 0.5
    run(s, 2)
    expect(s.day).toBe(dayBefore + 1)
    expect(s.breathDone, '第一天结束不许吐息').toBe(false)
    expect(s.towers.every((t) => t.structure === t.maxStructure), '塔结构该全恢复').toBe(true)
  })

  it('最后一天走完才吐息一次', () => {
    const s = makeTwoDays()
    unkillable(s)
    deploy(s)
    s.day = s.days          // 直接当成最后一天
    s.time = s.cfg.level.tide.total - 0.5
    run(s, 3)
    expect(s.breathDone || s.phase === 'won').toBe(true)
  })

  it('单天老关卡行为不变', () => {
    const s = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, undefined, { deploy: false } as any)
    expect(s.days).toBe(1)
    unkillable(s)
    run(s, s.cfg.level.tide.total + 2)
    expect(s.breathDone || s.phase === 'won').toBe(true)
  })
})
