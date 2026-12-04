import { describe, expect, it } from 'vitest'
import { LEVEL_BOOK, makeConfig } from '../src/data'
import { TICK, createGame, forceEnd, makeSnapshot, stepGame } from '../src/core/sim'
import type { LevelDef } from '../src/core/types'

function run(s: ReturnType<typeof createGame>, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(s, TICK)
}

describe('T5：模式系统连根删除', () => {
  it('关卡数据里没有 modes，也没有按模式分家的 spawn', () => {
    const levels: LevelDef[] = LEVEL_BOOK.sectors.flatMap((s) => s.levels)
    expect(levels.length).toBeGreaterThan(0)
    for (const level of levels) {
      expect('modes' in level).toBe(false)
      expect(Array.isArray(level.spawn)).toBe(true)
    }
    expect('modes' in LEVEL_BOOK).toBe(false)
  })

  it('GameState 没有 mode 字段；config 也没有', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    expect('mode' in s).toBe(false)
    expect('mode' in s.cfg).toBe(false)
    // 快照也不再带 mode（界面上没有"模式"可显示）
    expect('mode' in makeSnapshot(s)).toBe(false)
  })

  it('胜利只因「撑到潮汐结束」：清空怪 + 污浊归零都赢不了', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.enemies = []
    s.spawnQueue = []
    s.wavesStarted = s.waves.length
    for (let i = 0; i < s.dirt.length; i++) s.dirt[i] = 0
    run(s, 0.5)
    expect(s.phase).toBe('running')
    expect(s.result).toBeNull()

    s.time = s.tide!.total - 0.2
    run(s, 2.5)
    expect(s.phase).toBe('won')
    expect(s.result?.won).toBe(true)
  })

  it('φ 只认「有没有被啃过」，与调试命令 /god 无关', () => {
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.integrity = 100
    s.maxIntegrity = -1
    forceEnd(s, true)
    expect(s.result?.phi).toBe(true)
  })
})
