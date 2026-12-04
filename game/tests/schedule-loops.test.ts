import { describe, expect, it } from 'vitest'
import { createGame, deploy, jumpToWave, stepGame } from '../src/core/sim'
import { flattenScheduleDay, validateSchedule } from '../src/core/schedule'
import { loadSchedule, saveSchedule, verifyScheduleReadback, type ScheduleStore } from '../src/game/spawnPlan'
import { makeConfig } from '../src/data'
import type { ScheduleDef } from '../src/core/types'

const schedule = (): ScheduleDef => ({ days: [{ id: 'day', name: '一天', tides: [
  { id: 'full', name: '满潮', seconds: 28, color: '#7fe6ff', waves: [{
    id: 'w', label: '波次 1', at: 1, repeatEvery: 10, batches: [
      { id: 'stream', enemy: 'mote', count: 10, mode: 'stream', interval: 1, groups: ['g'] },
      { id: 'burst', enemy: 'mote', count: 5, mode: 'burst', delay: 2, repeatEvery: 5, groups: ['g'] },
      { id: 'offset', enemy: 'mote', count: 1, mode: 'burst', delay: 4, repeatEvery: 5, groups: ['g'] },
    ],
  }] },
  { id: 'next', name: '涨潮', seconds: 30, color: '#7fe6ff', waves: [] },
] }] })

function gameFor(s: ScheduleDef) {
  const game = createGame(makeConfig('0-1', 'balanced'), undefined, undefined, undefined, { schedule: s })
  game.towers = []
  game.freezeT = 100
  deploy(game)
  return game
}

function runTo(game: ReturnType<typeof gameFor>, time: number) {
  while (game.time + .125 <= time && game.phase !== 'won' && game.phase !== 'lost') stepGame(game, .125)
  return game.enemies.length
}

describe('潮内两级循环', () => {
  it('不预展开波次；每轮重放逐只流和各自带偏移的定时爆发，下一潮停止', () => {
    const s = schedule()
    expect(flattenScheduleDay(s, 0)).toHaveLength(1)
    const game = gameFor(s)
    expect(runTo(game, .875)).toBe(0)
    expect(runTo(game, 1)).toBe(1)
    expect(runTo(game, 2.875)).toBe(2)
    expect(runTo(game, 3)).toBe(8)
    expect(runTo(game, 5)).toBe(11)
    expect(runTo(game, 8)).toBe(19)
    expect(runTo(game, 10)).toBe(22)
    expect(runTo(game, 11)).toBe(23)
    expect(runTo(game, 13)).toBe(30)
    expect(runTo(game, 42)).toBe(57)
  })

  it('只有批次循环时，独立持续到本潮结束', () => {
    const s = schedule()
    const w = s.days[0].tides[0].waves[0]
    delete w.repeatEvery
    w.batches = [w.batches[1]]
    const game = gameFor(s)
    expect(runTo(game, 2.875)).toBe(0)
    expect(runTo(game, 3)).toBe(5)
    expect(runTo(game, 8)).toBe(10)
    expect(runTo(game, 42)).toBe(25)
  })

  it('波次重开和潮尾都会截断尚未出生的旧轮流式敌人', () => {
    const s = schedule()
    const w = s.days[0].tides[0].waves[0]
    w.batches = [{ ...w.batches[0], count: 30 }]
    const game = gameFor(s)
    expect(runTo(game, 10)).toBe(10)
    expect(runTo(game, 11)).toBe(11)
    expect(runTo(game, 40)).toBe(27)
    expect(game.spawnQueue).toHaveLength(0)
  })

  it('跳波清空旧循环，按选中波重新开始', () => {
    const s = schedule()
    const w = s.days[0].tides[0].waves[0]
    s.days[0].tides[0].waves.push({ ...w, id: 'jump', at: 9, repeatEvery: undefined, batches: [{ id: 'only', enemy: 'mote', count: 2, groups: ['g'] }] })
    const game = gameFor(s)
    expect(runTo(game, 6)).toBeGreaterThan(2)
    expect(jumpToWave(game, 2)).toBe(true)
    expect(runTo(game, 20)).toBe(2)
  })

  it('循环、偏移和独立副本参数可保存回读，写丢任一字段报错', () => {
    const s = schedule()
    const map = new Map<string, string>()
    const store: ScheduleStore = { getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v) }, removeItem: k => { map.delete(k) } }
    expect(saveSchedule('0-1', s, store).ok).toBe(true)
    expect(loadSchedule('0-1', store)).toEqual(s)
    const broken = structuredClone(s)
    const wave = broken.days[0].tides[0].waves[0]
    delete wave.repeatEvery
    delete wave.batches[1].repeatEvery
    wave.batches[2].delay = 0
    expect(verifyScheduleReadback(s, broken).errors).toHaveLength(3)
  })

  it('无效的周期只报明确校验，不重复执行或卡死', () => {
    const s = schedule()
    const w = s.days[0].tides[0].waves[0]
    w.repeatEvery = 0
    w.batches[1].repeatEvery = -1
    expect(validateSchedule(s).filter(i => i.message.includes('循环间隔'))).toHaveLength(2)
    expect(runTo(gameFor(s), 10)).toBeLessThan(25)
  })
})
