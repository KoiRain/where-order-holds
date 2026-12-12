import { describe, expect, it } from 'vitest'
import { normalizeScheduleTitle, tideDefFromDay } from '../src/core/schedule'
import type { ScheduleDef } from '../src/core/types'
import { loadSchedule, normalizeSchedule, saveSchedule, verifyScheduleReadback } from '../src/game/spawnPlan'
import { makeScheduleTitleCue, titlePlaybackTiming, scheduleTitlePosition, scheduleTitlesAt, type ScheduleTitleState } from '../src/game/scheduleTitles'

const schedule: ScheduleDef = { days: [
  { id: 'd1', name: '第一天', title: { text: '守夜', tier: 'brief', subtitle: '今夜，守住序锚' }, tides: [
    { id: 'prepare', name: '潮前', seconds: 0, color: '#7fe6ff', waves: [], title: { text: '不播放', tier: 'epic' } },
    { id: 'night', name: '涨潮', seconds: 20, color: '#a0509e', waves: [], title: { text: '夜潮将至', tier: 'grand' } },
    { id: 'ebb', name: '退潮', seconds: 10, color: '#35c6a8', waves: [], title: { text: '破晓之时', tier: 'epic', subtitle: '第一束光越过地平线', notes: ['时间轴显示', '满朝将尽'], durationSeconds: 6.5 } },
  ] },
  { id: 'd2', name: '第二天', title: { text: '余光', tier: 'grand' }, tides: [
    { id: 'night', name: '涨潮', seconds: 40, color: '#7fe6ff', waves: [] },
  ] },
] }

describe('天与潮的入场标题', () => {
  it('各档演出共用主题色；没有潮可随时沿用天／潮的默认色', () => {
    for (const tier of ['brief', 'grand', 'epic'] as const) {
      const title = { text: '曙光', tier }
      expect(makeScheduleTitleCue(title, 'day', '第 1 天', undefined).themeColor).toBe('#aef4ff')
      expect(makeScheduleTitleCue(title, 'tide', '满潮', undefined).themeColor).toBe('#d8929e')
      expect(makeScheduleTitleCue(title, 'tide', '满潮', '#a0509e').themeColor).toBe('#a0509e')
      expect(makeScheduleTitleCue({ ...title, color: '#426dc2' }, 'tide', '满潮', '#a0509e').themeColor).toBe('#426dc2')
    }
  })
  it('按天和潮回读标题，写丢主标题、小标题或演出等级时报告失败', () => {
    const map = new Map<string, string>()
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value) },
      removeItem: (key: string) => { map.delete(key) },
    }
    expect(saveSchedule('test', schedule, storage)).toEqual({ ok: true, errors: [] })
    expect(loadSchedule('test', storage)).toEqual(schedule)
    const damaged = structuredClone(schedule)
    delete damaged.days[0]!.title
    damaged.days[0]!.tides[1]!.title!.tier = 'brief'
    delete damaged.days[0]!.tides[2]!.title!.subtitle
    expect(verifyScheduleReadback(schedule, damaged).errors).toEqual([
      '第 1 天入场标题不一致', '第 1 天第 2 潮入场标题不一致', '第 1 天第 3 潮入场标题不一致',
    ])
  })

  it('附文保序、去空行；旧标题维持原时长，短时长也能播完全部附文', () => {
    const base = { text: '曙光初现', tier: 'epic' } as const
    expect(normalizeScheduleTitle({ ...base, notes: [null, ' \t ', '  时间轴显示 ', '满朝将尽'], durationSeconds: NaN }))
      .toEqual({ ...base, notes: ['时间轴显示', '满朝将尽'] })
    expect(titlePlaybackTiming(base).duration).toBe(3700)
    expect(titlePlaybackTiming({ ...base, notes: ['满朝将尽'] }).duration).toBeGreaterThan(3700)
    const short = normalizeScheduleTitle({ ...base, durationSeconds: .2, notes: Array(6).fill('附文') })!
    const t = titlePlaybackTiming(short)
    expect(t.duration).toBe(1000)
    expect(t.noteStart + 5 * t.noteStep + t.noteFall).toBeLessThan(t.duration - t.fade)
    const damaged = structuredClone(schedule)
    damaged.days[0]!.tides[2]!.title!.notes!.reverse()
    expect(verifyScheduleReadback(schedule, damaged).ok).toBe(false)
    damaged.days[0]!.tides[2]!.title!.notes!.reverse()
    delete damaged.days[0]!.tides[2]!.title!.durationSeconds
    expect(verifyScheduleReadback(schedule, damaged).ok).toBe(false)
  })

  it('天、潮可独立指定字色，保存后不丢失，移除或非法值时恢复随潮', () => {
    const edited = structuredClone(schedule)
    const day = edited.days[0]!
    day.title!.color = '#F89144'
    day.tides[1]!.title!.color = '#123456'
    const map = new Map<string, string>()
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value) },
      removeItem: (key: string) => { map.delete(key) },
    }
    expect(saveSchedule('test', edited, storage).ok).toBe(true)
    const loaded = loadSchedule('test', storage)!
    const restored = loaded.days[0]!
    expect(restored.title?.color).toBe('#f89144')
    expect(restored.tides[1]!.title?.color).toBe('#123456')

    restored.tides[1]!.color = '#125578'
    const state: ScheduleTitleState = {
      schedule: loaded, phase: 'running', day: 1, tide: tideDefFromDay(restored), time: 0, deployPending: false,
    }
    const position = scheduleTitlePosition(state)
    const colors = () => scheduleTitlesAt(state, position, null).map(cue => cue.themeColor)
    expect(colors()).toEqual(['#f89144', '#123456'])
    const damaged = structuredClone(loaded)
    delete damaged.days[0]!.title!.color
    expect(verifyScheduleReadback(loaded, damaged).errors).toContain('第 1 天入场标题不一致')
    delete restored.title!.color
    restored.tides[1]!.title!.color = 'invalid'
    expect(colors()).toEqual(['#125578', '#125578'])
  })

  it('旧版、空标题和未知等级有兼容行为', () => {
    const json = structuredClone(schedule)
    delete json.days[0]!.title
    const [prep] = json.days[0]!.tides
    prep!.title!.text = '  \t '
    const fallback = { text: `  ${'星'.repeat(33)} `, tier: 'future' }
    const raw = JSON.parse(JSON.stringify(json))
    raw.days[0].tides[1].title = { ...fallback, subtitle: '  \t  ' }
    raw.days[0].tides[2].title.subtitle = `  黎明\t${'🌅'.repeat(65)}  `
    const day = normalizeSchedule(raw)!.days[0]!
    expect(day.title).toBeUndefined()
    expect(day.tides[0]!.title).toBeUndefined()
    expect(day.tides[1]!.title).toEqual({ text: '星'.repeat(32), tier: 'brief' })
    expect(day.tides[2]!.title?.subtitle).toBe(`黎明 ${'🌅'.repeat(61)}`)
  })

  it('切天时播天标题，完成部署后才播有效潮的标题，持续同一潮时不重播', () => {
    const state: ScheduleTitleState = {
      schedule, phase: 'running', day: 1, tide: tideDefFromDay(schedule.days[0]!), time: 0, deployPending: true,
    }
    const entering = scheduleTitlePosition(state)
    expect(scheduleTitlesAt(state, entering, null)).toMatchObject([{ scope: 'day', text: '守夜', subtitle: '今夜，守住序锚', themeColor: '#a0509e' }])
    state.deployPending = false
    const firstTide = scheduleTitlePosition(state)
    expect(scheduleTitlesAt(state, firstTide, entering)).toMatchObject([{ scope: 'tide', text: '夜潮将至', caption: '涨潮', themeColor: '#a0509e' }])
    state.time = 19.9
    expect(scheduleTitlesAt(state, scheduleTitlePosition(state), firstTide)).toEqual([])
    state.time = 20
    const ebb = scheduleTitlePosition(state)
    expect(scheduleTitlesAt(state, ebb, firstTide)).toMatchObject([{ scope: 'tide', text: '破晓之时', subtitle: '第一束光越过地平线', themeColor: '#35c6a8' }])
    Object.assign(state, { day: 2, time: 0, tide: tideDefFromDay(schedule.days[1]!), deployPending: true })
    expect(scheduleTitlesAt(state, scheduleTitlePosition(state), ebb)).toMatchObject([{ scope: 'day', text: '余光' }])
  })
})