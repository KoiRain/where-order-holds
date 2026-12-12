import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { DeckTelemetry } from './DeckTelemetry'
import './wave-station.css'
import { play } from '../../audio/sfx'
import type { SectorView } from '../contracts'
import type { SurveyCamera } from './surveyTerrain'

interface Props {
  hidden?: boolean
  camera: SurveyCamera
  sectors: SectorView[]
  frontier: string | null
  selectedLevel: string | null
  onSelectLevel(id: string): void
  onOpenLevel(id: string): void
  canPlay(id: string): boolean
  blocked: boolean
  canManage: boolean
  onCommand(): void
  onSettings(): void
  onBack(): void
}

const limit = (value: number, count: number) => Math.min(Math.max(0, count - 1), Math.max(0, value))

export function SectorSurvey({
  camera, sectors, frontier, selectedLevel, onSelectLevel, onOpenLevel,
  hidden, canPlay, blocked, canManage, onCommand, onSettings, onBack,
}: Props) {
  // 侧栏遥测在进场后再挂：它自带两幅画布与计时器，进场那一帧撑不住
  const [telemetryReady, setTelemetryReady] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setTelemetryReady(true), 320)
    return () => window.clearTimeout(timer)
  }, [])
  const sectorFor = (levelId: string | null) => sectors.find(sector => sector.levels.some(level => level.id === levelId))
  const [sectorId, setSectorId] = useState(() => sectorFor(selectedLevel)?.id ?? sectorFor(frontier)?.id ?? sectors[0]?.id)
  const sector = sectors.find(candidate => candidate.id === sectorId) ?? sectors[0]
  const levels = sector?.levels ?? []
  const selectedIndex = levels.findIndex(level => level.id === selectedLevel)
  const guideIndex = levels.findIndex(level => level.id === frontier)
  const pins = useRef(new Map<number, HTMLButtonElement>())
  const drag = useRef<{ id: number; startX: number; startY: number; origin: number; lift: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const positionedSector = useRef<string | undefined>(undefined)
  const selected = levels[selectedIndex]

  useLayoutEffect(() => {
    camera.sector = sector ?? null
    if (positionedSector.current !== sector?.id) {
      positionedSector.current = sector?.id
      camera.pan = camera.target = Math.max(0, selectedIndex, selectedIndex < 0 ? guideIndex : -1)
      camera.lift = camera.targetLift = 0
    }
    if (levels.length) camera.target = limit(camera.target, levels.length)
    camera.place = (index, x, y) => {
      const pin = pins.current.get(index)
      if (!pin) return
      const transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0px) translate(-50%, -100%)`
      if (pin.style.transform !== transform) pin.style.transform = transform
    }
    camera.repaint?.()
    return () => { camera.place = null }
  }, [camera, sector, selectedIndex, guideIndex, levels.length])

  useEffect(() => () => {
    camera.dragging = false
  }, [camera])

  const locate = (index: number) => {
    const level = levels[index]
    if (!level) return
    onSelectLevel(level.id)
    camera.target = index
    camera.targetLift = 0
    camera.repaint?.()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (blocked || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return
      const number = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const index = number >= 0 ? number : step ? limit((selectedIndex < 0 ? Math.round(camera.target) : selectedIndex) + step, levels.length) : -1
      if (!levels[index]) return
      event.preventDefault()
      locate(index)
      pins.current.get(index)?.focus({ preventScroll: true })
      play('select')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (blocked || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, origin: camera.pan, lift: camera.lift }
    camera.target = camera.pan
    camera.targetLift = camera.lift
    camera.dragging = true
    setDragging(true)
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    const target = active.origin - (event.clientX - active.startX) / camera.spacing
    camera.target = levels.length ? limit(target, levels.length) : Math.max(-1, Math.min(1, target))
    const maxLift = Math.min(150, event.currentTarget.clientHeight * .17)
    camera.targetLift = Math.max(-maxLift, Math.min(maxLift, active.lift + event.clientY - active.startY))
    camera.repaint?.()
  }

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    camera.dragging = false
    setDragging(false)
  }

  const pinState = (index: number) => {
    const level = levels[index]
    if (!level.unlocked) return 'locked'
    return level.cleared ? 'clear' : 'front'
  }

  return <main className="sector-survey wave-station oc-shell" hidden={hidden} aria-label="扇区波面" data-dragging={dragging}>
    <div aria-hidden="true" className="survey-drag" onPointerDown={begin} onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
    {!hidden && telemetryReady && <DeckTelemetry/>}
    <header className="survey-header">
      <div className="survey-controls">
        <button onClick={onBack}>← 返回</button>
        <button onClick={onSettings}>设置</button>
        {canManage && <button onClick={onCommand}>编辑列表 /1</button>}
      </div>
      <div className="survey-title">
        <span>{sector?.name}</span>
        <h1>{sector?.title || '无扇区'}</h1>
      </div>
    </header>
    <nav className="survey-sectors" aria-label="切换扇区">
      {sectors.map((entry, index) => <button key={entry.id} aria-current={entry.id === sector?.id ? 'true' : undefined}
        onClick={() => {
          if (entry.id === sector?.id) return
          play('select')
          setSectorId(entry.id)
          const next = entry.levels.find(level => level.id === frontier) ?? entry.levels[0]
          if (next) onSelectLevel(next.id)
        }}>
        <small>{String(index).padStart(2, '0')}</small><span>{entry.title || entry.name}</span>
      </button>)}
    </nav>
    {!levels.length && <p className="survey-empty">{sector?.locked ? '扇区尚未开放' : '暂无关卡'}</p>}
    <div className="survey-pins" aria-label="关卡标记">
      {levels.map((level, index) => {
        const state = pinState(index)
        const label = state === 'locked' ? '未解锁' : state === 'clear' ? '已通关' : '前沿'
        return <button key={level.id} ref={node => {
          if (node) pins.current.set(index, node)
          else pins.current.delete(index)
        }} className="survey-pin" data-level={level.id} data-state={state} data-rank={level.clearRank || 0}
          aria-label={`${level.code} ${level.name} · ${label}`} aria-pressed={selectedIndex === index}
          onFocus={() => locate(index)} onClick={() => {
            locate(index)
            if (canPlay(level.id)) onOpenLevel(level.id)
            else play('reject')
          }}>
          <span className="survey-pin-flag">
            <span className="survey-pin-index"><strong>{level.code}</strong><span className="survey-pin-state">{label}</span></span>
            <span className="survey-pin-name" title={level.name}>{level.name}</span>
          </span>
          <span className="survey-pin-stem" aria-hidden="true" />
        </button>
      })}
    </div>
    <footer className="survey-footer"><div className="station-step" aria-label="定位相邻关卡"><button aria-label="上一关" disabled={levels.length===0 || selectedIndex===0} onClick={()=>locate(limit((selectedIndex<0 ? Math.round(camera.target) : selectedIndex)-1,levels.length))}>‹</button><button aria-label="下一关" disabled={!levels.length || selectedIndex===levels.length-1} onClick={()=>locate(limit((selectedIndex<0 ? Math.round(camera.target) : selectedIndex)+1,levels.length))}>›</button></div>
      <div className="survey-selection" aria-live="polite">
        {selected && <><strong>{selected.code} · {selected.name}</strong>
          {canPlay(selected.id) ? <button onClick={() => onOpenLevel(selected.id)}>关卡详情 →</button> : <span>尚未解锁</span>}</>}
      </div>
      <span>拖动波面 · 数字键 1–9 或 ← → 定位</span>
    </footer>
  </main>
}