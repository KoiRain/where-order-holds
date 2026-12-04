import { normalizeScheduleTitle } from '../core/schedule'
import { tidePhaseIndexAt } from '../core/sim'
import type { GameState, ScheduleTitle } from '../core/types'

export interface ScheduleTitleCue extends ScheduleTitle {
  scope: 'day' | 'tide'
  caption: string
}

const baseDuration = { brief: 2200, grand: 3000, epic: 3700 }

/** Wall-clock milliseconds, independent of simulation speed. Compress entrances for short cues,
 * never stretch them for long cues: the extra time is for reading. */
export function titlePlaybackTiming(title: ScheduleTitle) {
  const count = title.notes?.length ?? 0
  const automatic = baseDuration[title.tier] + count * 550
  const duration = title.durationSeconds === undefined ? automatic : title.durationSeconds * 1000
  const speedScale = Math.min(1, duration / automatic)
  const noteStart = { brief: 300, grand: 640, epic: 920 }[title.tier] * speedScale
  const noteStep = 340 * speedScale
  const noteFall = 470 * speedScale
  const fade = Math.min(360, duration * .14)
  return { duration, speedScale, noteStart, noteStep, noteFall, fade }
}

export type TitleSoundBeat = { kind: 'enter' | 'sweep' | 'exit' } | { kind: 'note'; index: number }

/** Follow the horizon sweep and the 80% touchdown keyframe of each note, not sim ticks. */
export function startTitleScore(title: ScheduleTitle, play: (beat: TitleSoundBeat) => void): () => void {
  const { duration, fade, speedScale, noteStart, noteFall, noteStep } = titlePlaybackTiming(title)
  const start = performance.now()
  const timers: ReturnType<typeof setTimeout>[] = []
  const at = (ms: number, beat: TitleSoundBeat) => timers.push(setTimeout(() => {
    // Do not dump a backlog of chimes after a background tab wakes up.
    if (!document.hidden && performance.now() - start - ms < 150) play(beat)
  }, ms))
  at(0, { kind: 'enter' })
  at(270 * speedScale, { kind: 'sweep' })
  title.notes?.forEach((_, index) => at(noteStart + noteStep * index + noteFall * .8, { kind: 'note', index }))
  at(duration - fade, { kind: 'exit' })
  return () => timers.forEach(clearTimeout)
}

export interface ScheduleTitlePosition {
  day: number
  tide: number
}

export type ScheduleTitleState = Pick<GameState, 'day' | 'schedule' | 'tide' | 'time' | 'deployPending' | 'phase'>

export function scheduleTitlePosition(state: ScheduleTitleState): ScheduleTitlePosition {
  return {
    day: state.day,
    // 由「部署完毕」进入第一段有效潮，0 秒的潮不触发演出。
    tide: state.deployPending ? -1 : tidePhaseIndexAt(state.tide, state.time),
  }
}

export function scheduleTitlesAt(
  state: ScheduleTitleState,
  current: ScheduleTitlePosition,
  previous: ScheduleTitlePosition | null,
): ScheduleTitleCue[] {
  if (state.phase !== 'running') return []
  const day = state.schedule?.days[current.day - 1]
  if (!day) return []
  const cues: ScheduleTitleCue[] = []
  const newDay = current.day !== previous?.day
  if (newDay) {
    const title = normalizeScheduleTitle(day.title)
    if (title) cues.push({ ...title, scope: 'day', caption: `第 ${current.day} 天` })
  }
  if (newDay || current.tide !== previous?.tide) {
    const tide = day.tides[current.tide]
    const title = normalizeScheduleTitle(tide?.title)
    if (title) cues.push({ ...title, scope: 'tide', caption: tide?.name || `第 ${current.tide + 1} 潮` })
  }
  return cues
}