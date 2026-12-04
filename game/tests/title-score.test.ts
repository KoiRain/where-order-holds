import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startTitleScore } from '../src/game/scheduleTitles'

describe('天潮标题配乐', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('document', { hidden: false })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it.each(['brief', 'grand', 'epic'] as const)('%s 短演出仍按顺序响完六行，停留期间不重复', tier => {
    const play = vi.fn()
    startTitleScore({ text: '黎明', tier, notes: Array(6).fill('附文'), durationSeconds: 1 }, play)
    vi.advanceTimersByTime(1000)
    expect(play.mock.calls.flat()).toEqual([{ kind: 'enter' }, { kind: 'sweep' },
      ...Array.from({ length: 6 }, (_, index) => ({ kind: 'note', index })), { kind: 'exit' }])
    expect(vi.getTimerCount()).toBe(0)
  })
  it('关闭预览撤销剩余拍点；后台不播放', () => {
    const play = vi.fn()
    const cue = { text: '黎明', tier: 'brief' } as const
    const stop = startTitleScore(cue, play)
    vi.advanceTimersByTime(1)
    stop()
    vi.runAllTimers()
    expect(play.mock.calls).toEqual([[{ kind: 'enter' }]])
    vi.stubGlobal('document', { hidden: true })
    startTitleScore(cue, play)
    vi.runAllTimers()
    expect(play).toHaveBeenCalledTimes(1)
  })
})
