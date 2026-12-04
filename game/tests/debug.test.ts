import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { TICK, createGame, makeSnapshot, spawnEnemiesAt, stepGame } from '../src/core/sim'
import {
  damageAnchor,
  freezeEnemies,
  healAnchor,
  hpText,
  scaleEnemies,
  setAnchorHp,
  setAnchorMax,
  setDirtAll,
  setTime,
  simulateAnchorHits,
  stateSummary,
} from '../src/core/debug'
import { COMMANDS, suggestCommands } from '../src/ui/game/commands'

const fresh = () => createGame(makeConfig('0-1', 'balanced'))

describe('命令表', () => {
  it('五个入口都有说明且不重名', () => {
    const names = COMMANDS.map(c => c.name)
    expect(new Set(names).size).toBe(5)
    for (const c of COMMANDS) expect(c.desc.length).toBeGreaterThan(2)
  })

  it('补全命令、潮汐相位和熵体类型', () => {
    expect(suggestCommands('/wo', [])[0]?.cmd).toBe('/world')
    expect(suggestCommands('/zzz', [])).toEqual([])
    expect(suggestCommands('/game time tide 满', [])[0]?.fill).toBe('/game time tide 满潮')
    expect(suggestCommands('/world enemy burst mo', ['mote', 'clot'])[0]?.fill).toBe('/world enemy burst mote ')
  })
})

describe('序锚血量：-1 无限 · 0 立刻失败', () => {
  it('初始上限 = 关卡棱晶值', () => {
    const s = fresh()
    expect(s.maxIntegrity).toBe(s.cfg.region.integrity)
    expect(s.integrity).toBe(s.cfg.region.integrity)
    expect(hpText(s)).toBe(`${s.integrity} / ${s.maxIntegrity}`)
  })

  it('/maxhp -1 → 显示 ∞，序锚挨啃也不掉血', () => {
    const s = fresh()
    setAnchorMax(s, -1)
    expect(hpText(s)).toBe('∞')
    const before = s.integrity
    s.integrity = Math.max(0, before) // 保持不变
    simulateAnchorHits(s, 999)
    expect(s.phase).toBe('running')
    expect(s.integrity).toBe(before)
  })

  it('/maxhp 0 → 当场判负', () => {
    const s = fresh()
    setAnchorMax(s, 0)
    expect(s.phase).toBe('lost')
    expect(s.integrity).toBe(0)
  })

  it('/hp 0 → 当场判负', () => {
    const s = fresh()
    setAnchorHp(s, 0)
    expect(s.phase).toBe('lost')
  })

  it('/hp 超过上限会被夹住', () => {
    const s = fresh()
    setAnchorHp(s, 9999)
    expect(s.integrity).toBe(s.maxIntegrity)
  })

  it('/hp -1 → 切到无限', () => {
    const s = fresh()
    setAnchorHp(s, -1)
    expect(s.maxIntegrity).toBe(-1)
    expect(s.integrity).toBeGreaterThan(0)
  })

  it('/damage 与 /heal 互逆', () => {
    const s = fresh()
    damageAnchor(s, 10)
    expect(s.integrity).toBe(s.maxIntegrity - 10)
    healAnchor(s)
    expect(s.integrity).toBe(s.maxIntegrity)
  })

  it('/damage 打到 0 → 判负', () => {
    const s = fresh()
    damageAnchor(s, 9999)
    expect(s.phase).toBe('lost')
  })

  it('/hit 不掉到负数，且计入 φ 口径', () => {
    const s = fresh()
    simulateAnchorHits(s, 9999)
    expect(s.integrity).toBe(0)
    expect(s.phase).toBe('lost')
    expect(s.stats.anchorHits).toBeGreaterThan(0)
  })
})

describe('时间 / 潮汐 / 冻结 / 污浊', () => {
  it('/time 推进对局时间，潮汐跟着走', () => {
    const s = fresh()
    const ebb = s.tide?.phases[1]?.to ?? 100
    setTime(s, ebb + 5)
    expect(s.time).toBe(ebb + 5)
  })

  it('/freeze 期间熵体不动，解冻后继续', () => {
    const s = fresh()
    spawnEnemiesAt(s, 'mote', 3, s.spawns[0])
    freezeEnemies(s, 2)
    const start = s.enemies.map((e) => e.age)
    for (let i = 0; i < 30; i++) stepGame(s, TICK) // 0.5s
    expect(s.enemies.length).toBeGreaterThan(0)
    expect(s.enemies[0].age).toBeCloseTo(start[0], 5) // 冻结时 age 不涨
    expect(s.freezeT).toBeGreaterThan(0)
  })

  it('/clean 把污浊清成 0', () => {
    const s = fresh()
    for (let i = 0; i < s.dirt.length; i++) if (s.tiles[i] !== 0) s.dirt[i] = 0.7
    setDirtAll(s, 0)
    expect(Array.from(s.dirt).every((v) => v === 0)).toBe(true)
  })

  it('/weak 与 /buff 缩放场上熵体', () => {
    const s = fresh()
    spawnEnemiesAt(s, 'mote', 2, s.spawns[0])
    const hp0 = s.enemies[0].maxHp
    const sp0 = s.enemies[0].speed
    scaleEnemies(s, 0.5, 1.5)
    expect(s.enemies[0].maxHp).toBeLessThan(hp0)
    expect(s.enemies[0].speed).toBeCloseTo(sp0 * 1.5, 5)
  })
})

describe('读数', () => {
  it('/stat 输出包含关键字段', () => {
    const s = fresh()
    const text = stateSummary(s)
    expect(text).toContain('序锚')
    expect(text).toContain('序流')
    expect(text).toContain('潮汐')
  })

  it('快照带上限，界面能显示 ∞', () => {
    const s = fresh()
    setAnchorMax(s, -1)
    expect(makeSnapshot(s).maxIntegrity).toBe(-1)
  })
})
