import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { normalizeScheduleTitle, normalizeTitleNotes, SCHEDULE_SUBTITLE_MAX, SCHEDULE_TITLE_MAX, TITLE_SECONDS_MIN, TITLE_SECONDS_MAX, TITLE_NOTE_LIMIT, TITLE_NOTE_LENGTH } from '../../core/schedule'
import type { ScheduleTitle, ScheduleTitleTier } from '../../core/types'
import { playTitleBeat } from '../../audio/sfx'
import { makeScheduleTitleCue, resolveScheduleTitleColor, startTitleScore, titlePlaybackTiming, type ScheduleTitleCue } from '../../game/scheduleTitles'

const TIERS = {
  brief: '简洁', grand: '隆重', epic: '史诗',
} satisfies Record<ScheduleTitleTier, string>

interface TitleFieldProps {
  value?: ScheduleTitle
  scope: ScheduleTitleCue['scope']
  caption: string
  tideColor: string | undefined
  onChange(title: ScheduleTitle | undefined): void
  onPreview(cue: ScheduleTitleCue): void
}

export function ScheduleTitleField({ value, scope, caption, tideColor, onChange, onPreview }: TitleFieldProps) {
  const [text, setText] = useState(value?.text ?? '')
  const [subtitle, setSubtitle] = useState(value?.subtitle ?? '')
  const [tier, setTier] = useState<ScheduleTitleTier>(value?.tier ?? 'brief')
  const [seconds, setSeconds] = useState(String(value?.durationSeconds ?? ''))
  const [lines, setLines] = useState(value?.notes?.join('\n') ?? '')
  const draft = { text, tier, subtitle, color: value?.color, durationSeconds: Number(seconds), notes: lines.split('\n') }
  const title = normalizeScheduleTitle(draft)
  const commit = (patch: Partial<ScheduleTitle>) => {
    const next = normalizeScheduleTitle({ ...draft, ...patch })
    if (JSON.stringify(next) !== JSON.stringify(normalizeScheduleTitle(value))) onChange(next)
  }
  return (
    <fieldset className="spawn-entry-title">
      <legend>入场标题</legend>
      <input
        className="spawn-input"
        aria-label="入场标题"
        placeholder="留空不播放"
        value={text}
        onChange={(event) => {
          const next = Array.from(event.target.value).slice(0, SCHEDULE_TITLE_MAX).join('')
          setText(next)
          if (!('isComposing' in event.nativeEvent && event.nativeEvent.isComposing)) commit({ text: next, tier, subtitle })
        }}
        onCompositionEnd={(event) => commit({ text: event.currentTarget.value, tier, subtitle })}
        onBlur={() => setText(title?.text ?? '')}
      />
      <select
        className="spawn-input"
        aria-label="演出等级"
        value={tier}
        onChange={(event) => {
          const next = event.target.value as ScheduleTitleTier
          setTier(next)
          commit({ text, tier: next, subtitle })
        }}
      >
        {Object.entries(TIERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button
        type="button"
        className="spawn-btn"
        disabled={!title}
        onClick={() => { if (title) onPreview(makeScheduleTitleCue(title, scope, caption, tideColor)) }}
      >预览</button>
      <div className="spawn-entry-color">
        <label>
          <span>演出主题色</span>
          <input type="color" disabled={!title}
            value={resolveScheduleTitleColor(scope, title?.color, tideColor)}
            onChange={(event) => commit({ color: event.currentTarget.value })} />
        </label>
        <span>{title?.color ? '自定义' : scope === 'day' ? '跟随首个有效潮' : '跟随本潮'}</span>
        {title?.color && <button type="button" className="spawn-btn"
          onClick={() => commit({ color: undefined })}>恢复跟随潮色</button>}
      </div>
      <label className="spawn-entry-subtitle">
        <span>小标题</span>
        <input
          className="spawn-input"
          placeholder={`留空显示「${caption}」`}
          value={subtitle}
          onChange={(event) => {
            const next = Array.from(event.target.value).slice(0, SCHEDULE_SUBTITLE_MAX).join('')
            setSubtitle(next)
            if (!('isComposing' in event.nativeEvent && event.nativeEvent.isComposing)) commit({ text, tier, subtitle: next })
          }}
          onCompositionEnd={(event) => commit({ text, tier, subtitle: event.currentTarget.value })}
          onBlur={() => setSubtitle(title ? title.subtitle ?? '' : subtitle.trim())}
        />
      </label>
      <label className="spawn-entry-subtitle">
        <span>显示时长（秒）</span>
        <input aria-label="显示时长（秒）" className="spawn-input" type="number" step="0.1"
          min={TITLE_SECONDS_MIN} max={TITLE_SECONDS_MAX} value={seconds}
          placeholder={`自动 · ${titlePlaybackTiming({ ...draft, durationSeconds: undefined, notes: normalizeTitleNotes(draft.notes) }).duration / 1000} 秒`}
          onChange={event => {
            setSeconds(event.target.value)
            if (event.target.value === '' || event.target.validity.valid) commit({ durationSeconds: Number(event.target.value) })
          }}
          onBlur={() => {
            commit({ durationSeconds: Number(seconds) })
            setSeconds(String(title?.durationSeconds ?? ''))
          }} />
      </label>
      <label className="spawn-entry-notes">
        <span>附文 · 每行一条（最多 {TITLE_NOTE_LIMIT} 条，每条 {TITLE_NOTE_LENGTH} 字）</span>
        <textarea className="spawn-input" aria-label="附文" rows={3} value={lines}
          placeholder={'全体防御塔伤害提升\n时间轴显示\n满朝将尽'}
          onChange={event => {
            setLines(event.target.value)
            if (!('isComposing' in event.nativeEvent && event.nativeEvent.isComposing)) commit({ notes: event.target.value.split('\n') })
          }}
          onCompositionEnd={event => commit({ notes: event.currentTarget.value.split('\n') })}
          onBlur={() => setLines(normalizeTitleNotes(lines.split('\n')).join('\n'))} />
      </label>
    </fieldset>
  )
}

export function ScheduleTitleOverlay({ cue, preview, onDone }: {
  cue: ScheduleTitleCue
  preview: boolean
  onDone(): void
}) {
  const { duration, speedScale, noteStart, noteStep, noteFall, fade } = titlePlaybackTiming(cue)
  useEffect(() => startTitleScore(cue, beat => playTitleBeat(cue, beat)), [cue])
  const noteList = useRef<HTMLOListElement>(null)
  // Use layout offsets, not a guessed line height: wrapped notes also start at the divider.
  useLayoutEffect(() => {
    const list = noteList.current
    if (!list) return
    const measure = () => {
      for (const row of list.children) if (row instanceof HTMLElement) {
        row.style.setProperty('--drop-from', `${-row.offsetTop - row.offsetHeight}px`)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [cue.notes])
  const length = Array.from(cue.text).length
  const displaySize = Math.min(1, 12 / Math.max(1, length))
  useEffect(() => {
    const timer = window.setTimeout(onDone, duration)
    return () => window.clearTimeout(timer)
  }, [duration, onDone])
  return (
    <div
      className={`schedule-title schedule-title--${cue.tier}${preview ? ' is-preview' : ''}`}
      style={{ '--title-time': `${duration}ms`, '--title-size': displaySize,
        '--cue-color': cue.themeColor, '--beat': `${speedScale}s`, '--fade': `${fade}ms`, '--note-fall': `${noteFall}ms` } as CSSProperties}
      role="status"
    >
      <div className="schedule-title__veil" aria-hidden="true" />
      {cue.tier === 'epic' && <div className="schedule-title__dawn" aria-hidden="true" />}
      {cue.tier !== 'brief' && (
        <div className="schedule-title__impact" aria-hidden="true">
          <div className="schedule-title__shockwave" />
          {cue.tier === 'epic' && <div className="schedule-title__shockwave schedule-title__shockwave--echo" />}
        </div>
      )}
      <div className="schedule-title__frame">
        <i className="bo-cue-mark" aria-hidden="true" />
        <div className="schedule-title__caption" dir="auto">{cue.subtitle ?? cue.caption}</div>
        <div className="schedule-title__text" dir="auto">
          {cue.tier !== 'brief' && <span className="title-engraving" data-ink={cue.text} aria-hidden="true" />}
          <span className="title-ink">{cue.text}</span>
          {cue.tier === 'epic' && <span className="title-glint" data-ink={cue.text} aria-hidden="true" />}
        </div>
        <div className="schedule-title__horizon" aria-hidden="true" />
        {cue.notes?.length ? (
          <ol className="schedule-title__notes" ref={noteList} aria-label="附文">
            {cue.notes.map((note, i) => <li key={i} dir="auto"
              style={{ animationDelay: `${noteStart + i * noteStep}ms` }}>{note}</li>)}
          </ol>
        ) : null}
      </div>
    </div>
  )
}