import { projectStorage } from '../../save/fileStorage'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { NumField } from './NumField'
import { BalancePanel, type BalancePanelProps } from './BalancePanel'
import { Tip } from './Tip'
import { ScheduleTitleField } from './ScheduleTitle'
import type { ScheduleTitleCue } from '../../game/scheduleTitles'
import { WaveChipRow, type WaveChipItem } from './WaveChipRow'
import { findEnemy, findLevel } from '../../data'
import {
  TIDE_MIN_SECONDS,
  TIDE_NEW_SECONDS,
  TIDE_PRESET_COLORS,
  completePhases,
  fillDayTables,
  nextTideColor,
  nextTideName,
  parseDayPhases,
  phaseColor,
  phaseSeconds,
  samePhaseTables,
  serializeDayPhases,
} from '../../core/tide'
import { daySeconds, scheduleFromPlan, tideStarts, validateSchedule } from '../../core/schedule'
import { useTunables } from './TunablesContext'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import type {
  BatchNode,
  DayNode,
  Junction,
  ScheduleDef,
  SpawnGroupDef,
  SpawnPlan,
  TideNode,
  TidePhaseDef,
  WaveNode,
} from '../../core/types'
import {
  emptyGroup,
  loadOrMigrateSchedule,
  loadSchedule,
  PANEL_MIN_H,
  PANEL_MIN_W,
  type PanelBox,
  type PanelPrefs,
  saveSchedule,
  type ScheduleSaveResult,
  validatePlan,
} from '../../game/spawnPlan'
import './spawnPanel.css'

/* ==================================================================
   T10.0.12 窗口化：页签拖出 / 共用 z 序 / 拖出窗口的几何记忆
   ================================================================== */

/** 拖出阈值：和顶部引导条的字块同一手感（超过 24px 才算拖） */
export const FLOAT_DRAG_THRESHOLD = 24
/** 松手吸附网格 */
export const FLOAT_SNAP = 32

const FLOAT_Z_KEY = '__cxFloatZOrder'
const FLOAT_Z_EVENT = 'cx-float-z'
const FLOAT_Z_TOP = 39

function floatOrder(): string[] {
  const g = globalThis as unknown as Record<string, string[]>
  return Array.isArray(g[FLOAT_Z_KEY]) ? g[FLOAT_Z_KEY]! : []
}

function floatRank(id: string): number {
  const order = floatOrder()
  return FLOAT_Z_TOP - order.length + 1 + order.indexOf(id)
}

function setFloatOrder(next: string[]): void {
  const g = globalThis as unknown as Record<string, string[]>
  g[FLOAT_Z_KEY] = next
  window.dispatchEvent(new CustomEvent(FLOAT_Z_EVENT))
}

const WINDOW_CONTROLS = [
  'button', 'input', 'textarea', 'select', 'label', 'a[href]', '[contenteditable]',
  '[role="button"]', '[role="slider"]', '.spawn-resize', '.cx-win-resize', '[data-role="tide-seg"]',
].join(',')

function isWindowSurface(target: EventTarget | null): boolean {
  return target instanceof Element && !target.closest(WINDOW_CONTROLS)
}

export function useWindowZ(id: string) {
  const [z, setZ] = useState(() => floatRank(id))
  const press = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  useEffect(() => {
    const sync = () => setZ(floatRank(id))
    const track = (e: PointerEvent) => {
      const p = press.current
      if (p?.id === e.pointerId && (e.clientX !== p.x || e.clientY !== p.y)) p.moved = true
    }
    const cancel = (e: PointerEvent) => {
      if (press.current?.id === e.pointerId) press.current = null
    }
    window.addEventListener(FLOAT_Z_EVENT, sync)
    window.addEventListener('pointermove', track, true)
    window.addEventListener('pointerup', track, true)
    window.addEventListener('pointercancel', cancel, true)
    // 从页签拖出或从字块恢复时，不能改变已打开窗口的 z-index。
    const order = floatOrder()
    if (!order.includes(id)) setFloatOrder([id, ...order])
    else sync()
    return () => {
      window.removeEventListener(FLOAT_Z_EVENT, sync)
      window.removeEventListener('pointermove', track, true)
      window.removeEventListener('pointerup', track, true)
      window.removeEventListener('pointercancel', cancel, true)
    }
  }, [id])

  return {
    z,
    activate: {
      onPointerDownCapture(e: ReactPointerEvent) {
        press.current = e.button === 0 && isWindowSurface(e.target)
          ? { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
          : null
      },
      onClickCapture(e: ReactMouseEvent) {
        const p = press.current
        press.current = null
        if (!p || p.moved || e.detail === 0 || !isWindowSurface(e.target)) return
        const order = floatOrder()
        if (order.at(-1) !== id) setFloatOrder([...order.filter((key) => key !== id), id])
      },
    },
  }
}

export interface FloatBox {
  x: number
  y: number
  w?: number
  h?: number
}

interface PersistedFloat extends FloatBox {
  open: boolean
}

const FLOAT_STORE_PREFIX = 'cunxu.win.v1.'

/* T10.1.02：「-」收成的窄条状态（和游戏属性控制器同一套手感）。 */
const SPAWN_MIN_KEY = 'cunxu.spawn.min.v1'

function loadSpawnMinimized(): boolean {
  try {
    if (!projectStorage()) return false
    return projectStorage()!.getItem(SPAWN_MIN_KEY) === '1'
  } catch {
    return false
  }
}

function saveSpawnMinimized(v: boolean): void {
  try {
    if (!projectStorage()) return
    if (v) projectStorage()!.setItem(SPAWN_MIN_KEY, '1')
    else projectStorage()!.removeItem(SPAWN_MIN_KEY)
  } catch {
    /* ignore */
  }
}

const floatStorage = projectStorage

/** 读某个页签上次拖出时的位置 / 大小；open=false 表示已经收回 */
export function loadFloat(key: string): PersistedFloat | null {
  const store = floatStorage()
  if (!store) return null
  try {
    const raw = store.getItem(FLOAT_STORE_PREFIX + key)
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<PersistedFloat>
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return null
    const w = typeof p.w === 'number' && Number.isFinite(p.w) && p.w >= 120 ? p.w : undefined
    const h = typeof p.h === 'number' && Number.isFinite(p.h) && p.h >= 80 ? p.h : undefined
    return { x: p.x, y: p.y, w, h, open: p.open === true }
  } catch {
    return null
  }
}

export function saveFloat(key: string, box: FloatBox, open: boolean): void {
  const store = floatStorage()
  if (!store) return
  try {
    store.setItem(FLOAT_STORE_PREFIX + key, JSON.stringify({ ...box, open }))
  } catch {
    /* 存不进去不影响窗口本身 */
  }
}

/**
 * 不让窗口整块拖出屏幕：左右至少留 80px，上沿不许跑到屏幕上方，
 * 下沿至少留 80px（标题栏还能抓回来）。
 */
export function clampFloatBox(
  x: number,
  y: number,
  w: number,
  h: number,
): { x: number; y: number } {
  void h
  const vw = typeof window === 'undefined' ? 1600 : window.innerWidth
  const vh = typeof window === 'undefined' ? 1000 : window.innerHeight
  const width = Math.max(160, w)
  const nx = Math.max(80 - width, Math.min(vw - 80, x))
  const ny = Math.max(0, Math.min(vh - 80, y))
  return { x: Math.round(nx), y: Math.round(ny) }
}

/** 拖出瞬间的落点：吸附 32px 网格，并夹回屏幕内 */
export function placeFloatBox(px: number, py: number, w: number, h: number): FloatBox {
  const snap = (v: number): number => Math.round(v / FLOAT_SNAP) * FLOAT_SNAP
  const { x, y } = clampFloatBox(snap(px - 48), snap(py - 14), w, h)
  return { x, y, w, h }
}

interface PageDragRef {
  key: string
  label: string
  x: number
  y: number
  id: number
  moved: boolean
  el: HTMLButtonElement | null
}

/**
 * 页签拖动会话。
 *
 * 和引导条上的字块同款手感：按住不动 = 普通点击；位移超过 24px 才算拖出，
 * 拖动时跟着一个半透明拖影，松手交给 onDetach 生成独立窗口。
 * 拖完那一下的 click 必须吃掉，否则会顺带把页面也切过去。
 */
export function usePageDetach(
  onDetach: (key: string, clientX: number, clientY: number) => void,
): {
  bind(key: string, label: string): {
    onPointerDown(e: ReactPointerEvent<HTMLButtonElement>): void
    onPointerMove(e: ReactPointerEvent<HTMLButtonElement>): void
    onPointerUp(e: ReactPointerEvent<HTMLButtonElement>): void
    onPointerCancel(e: ReactPointerEvent<HTMLButtonElement>): void
  }
  guarded(fn: () => void): () => void
  ghost: ReactNode
} {
  const ref = useRef<PageDragRef | null>(null)
  const suppressRef = useRef(false)
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null)

  const bind = (key: string, label: string) => ({
    onPointerDown(e: ReactPointerEvent<HTMLButtonElement>): void {
      if (e.button !== 0) return
      suppressRef.current = false
      ref.current = {
        key,
        label,
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        moved: false,
        el: e.currentTarget,
      }
      e.currentTarget.setPointerCapture?.(e.pointerId)
    },
    onPointerMove(e: ReactPointerEvent<HTMLButtonElement>): void {
      const d = ref.current
      if (!d || d.id !== e.pointerId) return
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > FLOAT_DRAG_THRESHOLD) {
        d.moved = true
      }
      if (d.moved) setGhost({ x: e.clientX + 14, y: e.clientY + 10, label: d.label })
    },
    onPointerUp(e: ReactPointerEvent<HTMLButtonElement>): void {
      const d = ref.current
      if (!d || d.id !== e.pointerId) return
      ref.current = null
      setGhost(null)
      e.currentTarget.releasePointerCapture?.(e.pointerId)
      if (!d.moved) return
      suppressRef.current = true
      // click 紧跟 pointerup 同步派发；定时器排到它后面才解除拦截
      window.setTimeout(() => {
        suppressRef.current = false
      }, 0)
      onDetach(d.key, e.clientX, e.clientY)
    },
    onPointerCancel(e: ReactPointerEvent<HTMLButtonElement>): void {
      const d = ref.current
      if (!d || d.id !== e.pointerId) return
      ref.current = null
      setGhost(null)
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    },
  })

  const guarded = (fn: () => void) => () => {
    if (suppressRef.current) return
    fn()
  }

  const ghostEl = ghost ? (
    <div className="cx-drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
      {ghost.label}
    </div>
  ) : null

  return { bind, guarded, ghost: ghostEl }
}

/** 原窗口里「这一页已经拖出去」的占位；点一下收回 */
export function DetachedSlot({
  label,
  onReturn,
}: {
  label: string
  onReturn(): void
}) {
  return (
    <button
      type="button"
      className="cx-detached-slot"
      data-role="detached-slot"
      title={`${label} 已经拖出为独立窗口；点一下收回`}
      onClick={onReturn}
    >
      <b>{label}</b>
      <span>已拖出</span>
      <em>点一下收回</em>
    </button>
  )
}

export interface DetachedWindowProps {
  scope: 'spawn' | 'tune'
  page: string
  title: string
  box: FloatBox
  minW?: number
  minH?: number
  onBox(patch: Partial<FloatBox>): void
  onClose(): void
  children: ReactNode
}

/**
 * 拖出来的独立窗口：标题栏拖动 / 右下角缩放 / × 收回。
 * 位置和大小由父层记（按页签名存 localStorage），组件本身只管手势。
 */
export function DetachedWindow({
  scope,
  page,
  title,
  box,
  minW = 320,
  minH = 200,
  onBox,
  onClose,
  children,
}: DetachedWindowProps) {
  const winId = `${scope}-${page}`
  const { z, activate } = useWindowZ(winId)
  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: number; dx: number; dy: number } | null>(null)
  const resizeRef = useRef<{ id: number; x: number; y: number; w: number; h: number } | null>(null)

  const rect = (): DOMRect | undefined => rootRef.current?.getBoundingClientRect()

  const headDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const r = rect()
    if (!r) return
    dragRef.current = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const headMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    const r = rect()
    const w = r?.width ?? box.w ?? 480
    const h = r?.height ?? box.h ?? 320
    onBox(clampFloatBox(e.clientX - d.dx, e.clientY - d.dy, w, h))
  }
  const headUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (dragRef.current?.id !== e.pointerId) return
    dragRef.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }

  const resizeDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const r = rect()
    if (!r) return
    resizeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, w: r.width, h: r.height }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const resizeMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const s = resizeRef.current
    if (!s || s.id !== e.pointerId) return
    const left = rect()?.left ?? box.x
    const top = rect()?.top ?? box.y
    const maxW = Math.max(minW, window.innerWidth - left)
    const maxH = Math.max(minH, window.innerHeight - top)
    onBox({
      w: Math.round(Math.max(minW, Math.min(maxW, s.w + (e.clientX - s.x)))),
      h: Math.round(Math.max(minH, Math.min(maxH, s.h + (e.clientY - s.y)))),
    })
  }
  const resizeUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (resizeRef.current?.id !== e.pointerId) return
    resizeRef.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }

  return (
    <div
      ref={rootRef}
      className="cx-win"
      data-win={scope}
      data-page={page}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, zIndex: z }}
      {...activate}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="cx-win-head"
        onPointerDown={headDown}
        onPointerMove={headMove}
        onPointerUp={headUp}
        onPointerCancel={headUp}
      >
        <span className="cx-win-grip" aria-hidden>
          ⠿
        </span>
        <span className="cx-win-title">{title}</span>
        <span className="cx-win-tag">已拖出</span>
        <button
          type="button"
          className="cx-win-x"
          data-role="cx-close"
          title="收回原窗口"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="cx-win-body">{children}</div>
      <div
        className="cx-win-resize"
        title="拖动改大小"
        onPointerDown={resizeDown}
        onPointerMove={resizeMove}
        onPointerUp={resizeUp}
        onPointerCancel={resizeUp}
      />
    </div>
  )
}

/** 波次视图：四行芯片 + 右栏编辑器 + 顶部总览，要比普通页宽 */
const WAVES_W = 980

type Focus = 'day' | 'tide' | 'wave' | 'batch'

interface Sel {
  dayId?: string
  tideId?: string
  waveId?: string
  batchId?: string
  focus: Focus
}

/** 秒数显示：整数不带小数点，非整数留一位 */
const fmtSec = (t: number): string =>
  Number.isInteger(t) ? String(t) : (Math.round(t * 10) / 10).toFixed(1)

const round3 = (v: number): number => Math.round(v * 1000) / 1000

const enemyLabel = (id: string): string => findEnemy(id)?.name ?? id

let uidSeq = 0
/** 新节点的唯一 id：schema 要求天 / 潮 / 波 / 批 的 id 全局不撞 */
const uid = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${(uidSeq++).toString(36)}`

const copyWaveWithFreshIds = (wave: WaveNode): WaveNode => ({
  ...wave,
  id: uid('wave'),
  batches: wave.batches.map((b) => ({ ...b, id: uid('batch'), groups: [...b.groups], mix: b.mix?.map((m) => ({ ...m })) })),
})

const cloneSchedule = (s: ScheduleDef): ScheduleDef =>
  JSON.parse(JSON.stringify(s)) as ScheduleDef

/** 一批按「数量×」之后实际会出多少只（引擎最少出 1 只） */
const batchCount = (b: BatchNode, w: WaveNode | undefined): number => {
  const raw = Number.isFinite(b.count) ? b.count : 1
  return Math.max(1, Math.round(raw * (w?.countMul ?? 1)))
}

const dayWaveCount = (day: DayNode): number =>
  day.tides.reduce((n, t) => n + t.waves.length, 0)

const dayBatchCount = (day: DayNode): number =>
  day.tides.reduce((n, t) => n + t.waves.reduce((m, w) => m + w.batches.length, 0), 0)

/**
 * T10.0.10：只有玩家自己改过 `name` 才显示名字；没改过一律按本潮内序号显示
 * 「波次 N」。旧 `label`（`第 2 波 · 满潮`）只是迁移备注，不再被当成波名。
 */
const waveChipLabel = (w: WaveNode, index: number): string => {
  const name = (w.name ?? '').trim()
  return name || `波次 ${index + 1}`
}

/** 潮节点 → 旧潮表行（存 tunables 时仍用这个口径） */
const tidePhaseRows = (day: DayNode): TidePhaseDef[] => {
  let acc = 0
  return day.tides.map((t) => {
    const sec = Math.max(0, Number.isFinite(t.seconds) ? t.seconds : 0)
    acc += sec
    return { id: t.id, name: t.name, seconds: round3(sec), color: t.color, to: round3(acc) }
  })
}

/** 潮表的形状签名：只比较「结构 / 名字 / 时长 / 颜色」，不看波 */
const tablesSignature = (tables: TidePhaseDef[][]): string =>
  JSON.stringify(
    tables.map((row) => {
      let prev = 0
      return row.map((p, i) => {
        const sec = round3(phaseSeconds(p, prev))
        prev += sec
        return [p.id ?? '', p.name, sec, phaseColor(p, i)]
      })
    }),
  )

const sameTideMeta = (a: TideNode, b: TideNode): boolean =>
  a.id === b.id && a.name === b.name && a.seconds === b.seconds && a.color === b.color

/**
 * 把 tunables 里的潮表（外部改过）对回 schedule：
 * 按 id 找回原来的潮，波跟着潮走；新潮从空开始。
 */
function reconcileSchedule(schedule: ScheduleDef, tables: TidePhaseDef[][]): ScheduleDef {
  let changed = false
  const days: DayNode[] = []
  tables.forEach((row, di) => {
    const old = schedule.days[di]
    let prevTo = 0
    const tides = row.map((p, ti) => {
      const seconds = round3(phaseSeconds(p, prevTo))
      prevTo += seconds
      const id = p.id || `tide-${di + 1}-${ti + 1}`
      const matched = old?.tides.find((t) => t.id === id)
      const prev = matched ?? old?.tides[ti]
      const next: TideNode = {
        id,
        name: p.name,
        seconds,
        color: phaseColor(p, ti),
        ...(matched?.title && { title: matched.title }),
        waves: prev?.waves ?? [],
      }
      if (!prev || !sameTideMeta(prev, next)) changed = true
      return next
    })
    if (old) {
      if (old.tides.length !== tides.length) changed = true
      days.push({ ...old, tides })
    } else {
      changed = true
      days.push({ id: `day-${di + 1}`, name: `第 ${di + 1} 天`, tides })
    }
  })
  if (schedule.days.length !== tables.length) changed = true
  return changed ? { ...schedule, days } : schedule
}

/** 进波次页的默认落点：第一个「有波」的潮 → 它的第一波 → 第一波的第一批 */
function firstContentSel(s: ScheduleDef): Sel {
  const day = s.days[0]
  if (!day) return { focus: 'day' }
  const ti = day.tides.findIndex((t) => t.waves.length > 0)
  const tideIndex = ti >= 0 ? ti : 0
  const tide = day.tides[tideIndex]
  const wave = tide?.waves[0]
  const batch = wave?.batches[0]
  const focus: Focus = batch ? 'batch' : wave ? 'wave' : tide ? 'tide' : 'day'
  return {
    dayId: day.id,
    tideId: tide?.id,
    waveId: wave?.id,
    batchId: batch?.id,
    focus,
  }
}

/** 从四级下标取一串稳定 id；-1 表示「这一层没选，取第一个」 */
function selAt(
  s: ScheduleDef,
  di: number,
  ti: number,
  wi: number,
  bi: number,
  focus: Focus,
): Sel {
  const day = s.days[di]
  const tide = ti >= 0 ? day?.tides[ti] : day?.tides[0]
  const wave = wi >= 0 ? tide?.waves[wi] : tide?.waves[0]
  const batch = bi >= 0 ? wave?.batches[bi] : wave?.batches[0]
  return {
    dayId: day?.id,
    tideId: tide?.id,
    waveId: wave?.id,
    batchId: batch?.id,
    focus,
  }
}

export interface TidePreview {
  schedule: ScheduleDef
  dayIndex: number
}

interface Props {
  plan: SpawnPlan
  onTidePreview(preview: TidePreview | null): void
  spawnCells: number[]
  ox: number
  oy: number
  enemies: string[]
  onChange(plan: SpawnPlan): void
  onApply(): void
  onScheduleDraft(next: ScheduleDef): void
  onTitlePreview(cue: ScheduleTitleCue): void
  onReset(): void
  onExport(): void
  onImport(file: File): void
  /** 岔口（手绘路线） */
  junctions: Junction[]
  selJunction: number
  selGroup: number
  onNewJunction(): void
  onDiscoverJunctions(): void
  /** 参数是「哪张岔口卡片上的按钮」——不传就按全局选中算，会加错岔口 */
  onAddGroup(id: number): void
  onRemoveGroup(id: number): void
  onRemoveJunction(): void
  onSelectJunction(id: number, gi: number): void
  onGroupWeight(delta: number): void
  onClearGroup(): void
  /** 切笔刷（进岔口页 / 点组时自动切到 8） */
  onBrush(id: 8): void
  /** 「刷怪控制」下最后停留的分页，切回来时直接回到它 */
  rememberedSub: 'cells' | 'waves' | 'tide'
  onRememberSub(t: 'cells' | 'waves' | 'tide'): void
  /** T10.0.10b：实时演算（只影响运行时，不改存档） */
  realtime: boolean
  onToggleRealtime(v: boolean): void
  /** 当前倍速（图编 1~10） */
  speed: number
  onSpeed(v: number): void
  /** 演算里触及序锚消散的累计数 / 场上熵体数 */
  vanished: number
  alive: number
  /** T11α-j：演算时能一键停下看画面（用现有暂停机制） */
  paused: boolean
  onTogglePause(): void
  /** T5 G：属性页（熵体 / 全局）+ 标题旁「已改」 */
  allowGlobalAttributes?: boolean
  balance: BalancePanelProps
  /** 折叠状态由外部控制：折叠后整个面板不渲染，入口留在上方操作条 */
  collapsed: boolean
  onCollapse(v: boolean): void
  /**
   * 窗口的位置与大小（**受控**）。
   *
   * 为什么提到父层：拖动会话要在"窗口 ↔ 字块"之间**实时**切换，
   * 这段状态必须活在两个组件之外（GameScreen），否则子组件一卸载
   * 拖动就断了。子组件只负责把尺寸报上去。
   */
  box: PanelBox
  onBox(patch: Partial<PanelBox>): void
  /** 外观设置（透明度 / 缩放 / 记住位置） */
  prefs: PanelPrefs
  onPrefs(patch: Partial<PanelPrefs>): void
  /** 标题栏按下：交由父层开始拖动会话（窗口 ↔ 字块实时切换） */
  onDragStart(e: PointerEvent): void
}

const clone = (p: SpawnPlan): SpawnPlan => JSON.parse(JSON.stringify(p)) as SpawnPlan

export function SpawnPanel({
  plan,
  onTidePreview,
  spawnCells,
  ox,
  oy,
  enemies,
  onChange,
  onApply,
  onScheduleDraft,
  onTitlePreview,
  onReset,
  onExport,
  onImport,
  junctions,
  selJunction,
  selGroup,
  onNewJunction,
  onDiscoverJunctions,
  onAddGroup,
  onRemoveGroup,
  onRemoveJunction,
  onSelectJunction,
  onGroupWeight,
  onClearGroup,
  onBrush,
  rememberedSub,
  onRememberSub,
  realtime,
  onToggleRealtime,
  speed,
  onSpeed,
  vanished,
  alive,
  paused,
  onTogglePause,
  collapsed,
  onCollapse,
  box,
  onBox,
  prefs,
  onPrefs,
  onDragStart,
  balance,
  allowGlobalAttributes = true,
}: Props) {
  const [tab, setTab] = useState<'cells' | 'waves' | 'fork' | 'attrs'>('cells')
  const [groupId, setGroupId] = useState<string>(plan.groups[0]?.id ?? '')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const cellSweep = useRef<{ id: number; select: boolean; x: number; y: number; seen: Set<number> } | null>(null)

  const paintPicked = (cells: readonly number[], select: boolean) => {
    setPicked(prev => {
      const next = new Set(prev)
      for (const cell of cells) {
        if (select) next.add(cell)
        else next.delete(cell)
      }
      return next
    })
  }

  const advanceCellSweep = (event: ReactPointerEvent<HTMLDivElement>) => {
    const sweep = cellSweep.current
    const list = event.currentTarget
    if (!sweep || sweep.id !== event.pointerId || !list.hasPointerCapture(event.pointerId)) return
    const dx = event.clientX - sweep.x
    const dy = event.clientY - sweep.y
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3))
    const cells: number[] = []
    for (let i = 1; i <= steps; i++) {
      const hit = document.elementFromPoint(sweep.x + dx * i / steps, sweep.y + dy * i / steps)
        ?.closest<HTMLButtonElement>('button[data-spawn-cell]')
      if (!hit || !list.contains(hit)) continue
      const cell = Number(hit.dataset.spawnCell)
      if (sweep.seen.has(cell)) continue
      sweep.seen.add(cell)
      cells.push(cell)
    }
    sweep.x = event.clientX
    sweep.y = event.clientY
    if (cells.length) paintPicked(cells, sweep.select)
  }

  const endCellSweep = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (cellSweep.current?.id === event.pointerId) cellSweep.current = null
  }
  /** 最近一次选过的敌种：新增一波 / 一批时沿用它当默认值 */
  const [lastEnemy, setLastEnemy] = useState<string>(enemies[0] ?? 'mote')
  /** 设置条是否展开 */
  const [showSettings, setShowSettings] = useState(false)
  /** T10.1.02：「-」收成的 28px 窄条（不是关闭；状态记盘） */
  const [minimized, setMinimized] = useState<boolean>(() => loadSpawnMinimized())
  const panelRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /** 缩放起点：按下把手时记下当时的宽高与鼠标位置 */
  const resizeStart = useRef<{ w: number; h: number; x: number; y: number; id: number } | null>(null)

  /**
   * T10.0.12：已经拖出去的页（key = cells / attr / fork）。
   * 刷新后按 localStorage 里的 open 标记自动重新打开。
   */
  const [detached, setDetached] = useState<Record<string, FloatBox>>(() => {
    const out: Record<string, FloatBox> = {}
    for (const key of ['cells', 'attr', 'fork']) {
      const s = loadFloat(`spawn.${key}`)
      if (s?.open) out[key] = { x: s.x, y: s.y, w: s.w, h: s.h }
    }
    return out
  })
  /** 存盘防抖：拖动时不要每一帧都写 localStorage */
  const detachTimers = useRef<Record<string, number>>({})
  const { z: winZ, activate } = useWindowZ('spawn-main')

  const detachPage = (key: string, clientX: number, clientY: number): void => {
    const w = key === 'cells' ? 980 : key === 'attr' ? 620 : 520
    const h = key === 'cells' ? 620 : 480
    const box = placeFloatBox(clientX, clientY, w, h)
    setDetached((prev) => ({ ...prev, [key]: box }))
    saveFloat(`spawn.${key}`, box, true)
    if (key === 'cells') setTab(rememberedSub === 'waves' ? 'waves' : 'cells')
    else if (key === 'attr') setTab('attrs')
    else setTab('fork')
  }

  const returnPage = (key: string): void => {
    // 先掐掉还没落盘的拖动防抖，否则它会在「收回」之后又把 open 写回 true
    if (detachTimers.current[key]) {
      window.clearTimeout(detachTimers.current[key])
      delete detachTimers.current[key]
    }
    setDetached((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      saveFloat(`spawn.${key}`, next[key]!, false)
      delete next[key]
      return next
    })
    if (key === 'cells') setTab(rememberedSub === 'waves' ? 'waves' : 'cells')
    else if (key === 'attr') setTab('attrs')
    else setTab('fork')
  }

  const updateDetached = (key: string, patch: Partial<FloatBox>): void => {
    setDetached((prev) => {
      const cur = prev[key]
      if (!cur) return prev
      const next = { ...cur, ...patch }
      if (detachTimers.current[key]) window.clearTimeout(detachTimers.current[key])
      detachTimers.current[key] = window.setTimeout(() => {
        delete detachTimers.current[key]
        saveFloat(`spawn.${key}`, next, true)
      }, 200)
      return { ...prev, [key]: next }
    })
  }

  const pageDetach = usePageDetach(detachPage)

  const tune = useTunables()

  // ---------------------------------------------------------------- 天 / 潮 数据
  //
  // 潮表按天存在 tunables 的 `levels[code]` 里（两个键：tide.days / tide.dayPhases）。
  // 旧关卡只有 `to`，这里统一走 completePhases 反推时长、补潮前 / 退潮；
  // 不要求磁盘上的关卡数据先迁移。
  const rawLevel = findLevel(tune.levelId)
  const levelRow = rawLevel ? tune.data.levels[rawLevel.code] ?? {} : {}
  const rawDays = Math.max(1, Math.floor(rawLevel?.days ?? 1))
  const daysOverride =
    rawLevel && typeof levelRow['tide.days'] === 'number' && Number.isFinite(levelRow['tide.days'])
      ? Math.max(1, Math.floor(levelRow['tide.days'] as number))
      : rawDays
  const storedTables = parseDayPhases(levelRow['tide.dayPhases'])
  const fallbackPhases = completePhases(
    rawLevel?.dayPhases?.[0] ?? rawLevel?.tide.phases ?? [],
    { preTide: rawLevel?.tide?.preTide, ebbTide: rawLevel?.tide?.ebbTide },
  )
  const dayCount = Math.max(1, daysOverride, storedTables?.length ?? 0)
  const sourceTables = storedTables ?? rawLevel?.dayPhases ?? []
  const tables = fillDayTables(sourceTables, dayCount, fallbackPhases).map((row) =>
    completePhases(row, { preTide: rawLevel?.tide?.preTide, ebbTide: rawLevel?.tide?.ebbTide }),
  )

  /**
   * T10.0.06：波次系统的真身是这一份嵌套结构，**存盘以它为准**。
   *
   * 第一次进来先读 `cunxu.schedule.v1.<关卡>`；没有存档才迁移旧关卡 / 旧方案，
   * 迁移结果立刻写盘 —— 之后每次进来都直接命中存档，不重算。
   */
  const bootRef = useRef<{ schedule: ScheduleDef; save: ScheduleSaveResult } | null>(null)
  if (!bootRef.current) {
    const boot = loadOrMigrateSchedule(tune.levelId, () => {
      if (rawLevel?.schedule) return rawLevel.schedule
      return scheduleFromPlan(plan, {
        tide: rawLevel?.tide ?? null,
        dayPhases: tables,
        days: tables.length,
      })
    })
    bootRef.current = { schedule: boot.schedule, save: boot.save }
  }
  const boot = bootRef.current
  const [schedule, setSchedule] = useState<ScheduleDef>(boot.schedule)
  /** 最近一次写盘的回读结果：ok=false 时界面必须显示「未保存」 */
  const [saveState, setSaveState] = useState<ScheduleSaveResult>(boot.save)
  const [sel, setSel] = useState<Sel>(() => firstContentSel(boot.schedule))
  /** 最后一次读到的 plan：用来分辨「自己写的」和「外部重置 / 导入」 */
  const lastPlanRef = useRef(plan)
  const tableSig = tablesSignature(tables)
  const previousTableSig = useRef(tableSig)

  /** 写盘 + 回读校验；失败立刻切换到「未保存」 */
  const persistSchedule = (next: ScheduleDef): void => {
    onScheduleDraft(next)
    setSaveState(saveSchedule(tune.levelId, next))
  }

  // tunables 里的潮表被外部改过（属性页 / 导入）→ 对回 schedule，波跟着潮 id 走。
  // 初次挂载时存档是真源，只有潮表真的改变才回灌。
  useEffect(() => {
    if (tableSig === previousTableSig.current) return
    previousTableSig.current = tableSig
    setSchedule((cur) => {
      const next = reconcileSchedule(cur, tables)
      if (next !== cur) persistSchedule(next)
      return next
    })
    // tables 每次渲染都是新数组，用形状签名做依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableSig])

  // plan 被外部换掉（恢复默认 / 导入）：重建 schedule 并落盘。
  // 只改组 / 格子不动波次时保持现状；存档被清掉（恢复默认）也强制重建。
  useEffect(() => {
    if (plan === lastPlanRef.current) return
    const prev = lastPlanRef.current
    lastPlanRef.current = plan
    // 只比「两边都有的组」的波：新建组 / 改组名 / 改格子不该重置波次选中；
    // 恢复默认 / 导入会换掉同一组里的波，那才重建。
    const prevWaves = new Map(prev.groups.map((g) => [g.id, g.waves]))
    const common = plan.groups.filter((g) => prevWaves.has(g.id))
    const sameWaves =
      common.length > 0 &&
      common.every((g) => JSON.stringify(prevWaves.get(g.id)) === JSON.stringify(g.waves))
    if (sameWaves && loadSchedule(tune.levelId)) return
    const rebuilt = scheduleFromPlan(plan, {
      tide: rawLevel?.tide ?? null,
      dayPhases: tables,
      days: tables.length,
    })
    setSchedule(rebuilt)
    setSel(firstContentSel(rebuilt))
    persistSchedule(rebuilt)
    // 只在 plan 变化时跑；tables / rawLevel 用当帧的值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan])

  // 组被删掉后把选中收回合法值
  useEffect(() => {
    if (plan.groups.length > 0 && !plan.groups.some((g) => g.id === groupId)) {
      setGroupId(plan.groups[0].id)
    }
  }, [plan.groups, groupId])

  const group = plan.groups.find((g) => g.id === groupId) ?? plan.groups[0]
  /** 波次真源里的总数（plan 只剩格子，不能再拿它算） */
  const total = schedule.days.reduce(
    (n, d) =>
      n +
      d.tides.reduce(
        (m, t) => m + t.waves.reduce((k, w) => k + w.batches.reduce((j, b) => j + batchCount(b, w), 0), 0),
        0,
      ),
    0,
  )
  // 波 / 批已经没有放进 SpawnPlan：这里只校验「刷怪格归组」，波次问题走 validateSchedule
  const check = validatePlan(plan, spawnCells, { cellsOnly: true })

  // ---------------------------------------------------------------- 派生选中链
  const dayIndex = Math.max(
    0,
    schedule.days.findIndex((d) => d.id === sel.dayId),
  )
  useEffect(() => {
    onTidePreview({ schedule, dayIndex })
  }, [schedule, dayIndex, onTidePreview])
  useEffect(() => () => onTidePreview(null), [onTidePreview])
  const dayNode = schedule.days[dayIndex]
  const tides = dayNode?.tides ?? []
  const tideIndex = Math.max(
    0,
    tides.findIndex((t) => t.id === sel.tideId),
  )
  const tideNode = tides[tideIndex]
  const waves = tideNode?.waves ?? []
  const waveIndex = Math.max(
    0,
    waves.findIndex((w) => w.id === sel.waveId),
  )
  const waveNode = waves[waveIndex]
  const batches = waveNode?.batches ?? []
  const batchIndex = Math.max(
    0,
    batches.findIndex((b) => b.id === sel.batchId),
  )
  const batchNode = batches[batchIndex]

  /** 右栏：选中的那一层；深层没了就自动退到还能编辑的最近一层 */
  let pane: Focus = sel.focus
  if (pane === 'batch' && !batchNode) pane = 'wave'
  if (pane === 'wave' && !waveNode) pane = 'tide'
  if (pane === 'tide' && !tideNode) pane = 'day'

  const dayTotal = dayNode ? daySeconds(dayNode) : 0
  const tideStart = dayNode ? (tideStarts(dayNode.tides)[tideIndex] ?? 0) : 0
  const tideSeconds = tideNode?.seconds ?? 0
  const waveAt = Math.max(0, waveNode?.at ?? 0)
  const waveAbs = tideStart + waveAt

  const allIssues = validateSchedule(schedule, plan.groups.map((g) => g.id))
  const errorCount = allIssues.filter((i) => i.level === 'error').length
  const warnCount = allIssues.filter((i) => i.level === 'warn').length
  const totalWaves = schedule.days.reduce((n, d) => n + dayWaveCount(d), 0)
  const totalBatches = schedule.days.reduce((n, d) => n + dayBatchCount(d), 0)

  // ---------------------------------------------------------------- 写 schedule
  const commitTables = (nextTables: TidePhaseDef[][], nextDays = nextTables.length): void => {
    if (!rawLevel) return
    const defaults = fillDayTables(
      rawLevel.dayPhases ?? [],
      rawDays,
      completePhases(rawLevel.tide.phases, {
        preTide: rawLevel.tide.preTide,
        ebbTide: rawLevel.tide.ebbTide,
      }),
    ).map((row) =>
      completePhases(row, { preTide: rawLevel.tide.preTide, ebbTide: rawLevel.tide.ebbTide }),
    )
    const same = nextDays === rawDays && samePhaseTables(nextTables, defaults)
    tune.setLevels({
      'tide.days': nextDays === rawDays ? null : nextDays,
      'tide.dayPhases': same ? null : serializeDayPhases(nextTables),
    })
  }

  /** 改波 / 批：只动 schedule，并立刻落盘（回读校验失败会显示「未保存」） */
  const mutateSchedule = (fn: (s: ScheduleDef) => void): void => {
    const next = cloneSchedule(schedule)
    fn(next)
    setSchedule(next)
    persistSchedule(next)
  }

  /** 改天 / 潮结构：schedule + tunables 潮表一起写，schedule 仍是真源 */
  const mutateTideStructure = (fn: (s: ScheduleDef) => void): void => {
    const next = cloneSchedule(schedule)
    fn(next)
    setSchedule(next)
    commitTables(next.days.map(tidePhaseRows), next.days.length)
    persistSchedule(next)
  }

  const defaultGroups = (): string[] => {
    const ids = plan.groups.map((g) => g.id)
    const cur = batchNode?.groups.filter((id) => ids.includes(id)) ?? []
    return cur.length > 0 ? [...cur] : ids.slice(0, 1)
  }

  // ---------------------------------------------------------------- 选中 / 增删
  const selectDay = (di: number): void => setSel(selAt(schedule, di, -1, -1, -1, 'day'))
  const selectTide = (ti: number): void => setSel(selAt(schedule, dayIndex, ti, -1, -1, 'tide'))
  const selectWave = (wi: number): void => setSel(selAt(schedule, dayIndex, tideIndex, wi, -1, 'wave'))
  const selectBatch = (bi: number): void => setSel(selAt(schedule, dayIndex, tideIndex, waveIndex, bi, 'batch'))

  const addDay = (): void => {
    if (!dayNode) return
    const next = cloneSchedule(schedule)
    const source = next.days[dayIndex]
    if (!source) return
    const copy: DayNode = JSON.parse(JSON.stringify(source)) as DayNode
    copy.id = uid('day')
    copy.name = `第 ${next.days.length + 1} 天`
    copy.tides.forEach((t) => {
      t.id = uid('tide')
      t.waves.forEach((w) => {
        w.id = uid('wave')
        w.batches.forEach((b) => {
          b.id = uid('batch')
        })
      })
    })
    next.days.splice(dayIndex + 1, 0, copy)
    mutateTideStructure((s) => {
      s.days.splice(dayIndex + 1, 0, copy)
    })
    setSel(selAt(next, dayIndex + 1, -1, -1, -1, 'day'))
  }

  const deleteDay = (di: number): void => {
    if (schedule.days.length <= 1) return
    const next = cloneSchedule(schedule)
    next.days.splice(di, 1)
    mutateTideStructure((s) => {
      s.days.splice(di, 1)
    })
    setSel(selAt(next, Math.min(di, next.days.length - 1), -1, -1, -1, 'day'))
  }

  const moveDay = (from: number, to: number): void => {
    if (from === to) return
    const next = cloneSchedule(schedule)
    const [row] = next.days.splice(from, 1)
    if (!row) return
    next.days.splice(to, 0, row)
    mutateTideStructure((s) => {
      const [r] = s.days.splice(from, 1)
      if (r) s.days.splice(to, 0, r)
    })
    setSel(selAt(next, to, -1, -1, -1, 'day'))
  }

  const addTide = (): void => {
    if (!dayNode) return
    const next = cloneSchedule(schedule)
    const day = next.days[dayIndex]
    if (!day) return
    const phases = tidePhaseRows(day)
    const tide: TideNode = {
      id: uid('tide'),
      name: nextTideName(phases),
      seconds: TIDE_NEW_SECONDS,
      color: nextTideColor(phases),
      waves: [],
    }
    const at = Math.min(tideIndex + 1, day.tides.length)
    mutateTideStructure((s) => {
      s.days[dayIndex]?.tides.splice(at, 0, tide)
    })
    next.days[dayIndex]!.tides.splice(at, 0, tide)
    setSel(selAt(next, dayIndex, at, -1, -1, 'tide'))
  }

  const deleteTide = (ti: number): void => {
    const day = dayNode
    if (!day || day.tides.length <= 1) return
    const next = cloneSchedule(schedule)
    next.days[dayIndex]!.tides.splice(ti, 1)
    mutateTideStructure((s) => {
      s.days[dayIndex]?.tides.splice(ti, 1)
    })
    setSel(selAt(next, dayIndex, Math.min(ti, next.days[dayIndex]!.tides.length - 1), -1, -1, 'tide'))
  }

  /** 按「第几个潮」改，不依赖当前选中：时间轴拖右边界时拖的是被拖的那一段 */
  const patchTideAt = (ti: number, patch: { name?: string; seconds?: number; color?: string }): void => {
    mutateTideStructure((s) => {
      const t = s.days[dayIndex]?.tides[ti]
      if (!t) return
      if (patch.name !== undefined) t.name = patch.name
      if (patch.seconds !== undefined) {
        t.seconds = Math.max(
          TIDE_MIN_SECONDS,
          Number.isFinite(patch.seconds) ? round3(patch.seconds) : TIDE_MIN_SECONDS,
        )
      }
      if (patch.color !== undefined) t.color = patch.color
    })
  }

  const patchTide = (patch: { name?: string; seconds?: number; color?: string }): void => {
    patchTideAt(tideIndex, patch)
  }

  const addWave = (): void => {
    if (!tideNode) return
    const next = cloneSchedule(schedule)
    const tide = next.days[dayIndex]?.tides[tideIndex]
    if (!tide) return
    const cur = tide.waves[waveIndex]
    const at = cur ? Math.min(tide.seconds, round3((cur.at ?? 0) + 10)) : 0
    const batch: BatchNode = {
      id: uid('batch'),
      enemy: lastEnemy,
      count: 10,
      mode: 'burst',
      interval: 1,
      spread: 1.4,
      delay: 0,
      groups: defaultGroups(),
    }
    const wave: WaveNode = {
      id: uid('wave'),
      label: `波次 ${tide.waves.length + 1}`,
      at,
      speedMul: 1,
      hpMul: 1,
      countMul: 1,
      batches: [batch],
    }
    const atIndex = cur ? waveIndex + 1 : tide.waves.length
    mutateSchedule((s) => {
      s.days[dayIndex]?.tides[tideIndex]?.waves.splice(atIndex, 0, wave)
    })
    next.days[dayIndex]!.tides[tideIndex]!.waves.splice(atIndex, 0, wave)
    setSel(selAt(next, dayIndex, tideIndex, atIndex, -1, 'wave'))
  }

  const deleteWave = (wi: number): void => {
    const tide = tideNode
    if (!tide) return
    const next = cloneSchedule(schedule)
    next.days[dayIndex]!.tides[tideIndex]!.waves.splice(wi, 1)
    mutateSchedule((s) => {
      s.days[dayIndex]?.tides[tideIndex]?.waves.splice(wi, 1)
    })
    const rest = next.days[dayIndex]!.tides[tideIndex]!.waves
    setSel(selAt(next, dayIndex, tideIndex, rest.length > 0 ? Math.min(wi, rest.length - 1) : -1, -1, rest.length > 0 ? 'wave' : 'tide'))
  }

  const moveWave = (from: number, to: number): void => {
    if (from === to) return
    const next = cloneSchedule(schedule)
    const tide = next.days[dayIndex]?.tides[tideIndex]
    if (!tide) return
    const [wave] = tide.waves.splice(from, 1)
    if (!wave) return
    tide.waves.splice(to, 0, wave)
    mutateSchedule((s) => {
      const t = s.days[dayIndex]?.tides[tideIndex]
      const [w] = t?.waves.splice(from, 1) ?? []
      if (t && w) t.waves.splice(to, 0, w)
    })
    setSel(selAt(next, dayIndex, tideIndex, to, -1, 'wave'))
  }

  const patchWave = (fn: (w: WaveNode) => void): void => {
    mutateSchedule((s) => {
      const w = s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
      if (w) fn(w)
    })
  }

  const duplicateWave = (wi: number): void => {
    const next = cloneSchedule(schedule)
    const tide = next.days[dayIndex]?.tides[tideIndex]
    const source = tide?.waves[wi]
    if (!tide || !source) return
    const wave = copyWaveWithFreshIds(source)
    const at = wi + 1
    tide.waves.splice(at, 0, wave)
    mutateSchedule((s) => { s.days[dayIndex]?.tides[tideIndex]?.waves.splice(at, 0, wave) })
    setSel(selAt(next, dayIndex, tideIndex, at, -1, 'wave'))
  }

  const patchDayName = (name: string): void => {
    mutateSchedule((s) => {
      const d = s.days[dayIndex]
      if (d) d.name = name
    })
  }

  const addBatch = (): void => {
    if (!waveNode) return
    const next = cloneSchedule(schedule)
    const wave = next.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
    if (!wave) return
    const batch: BatchNode = {
      id: uid('batch'),
      enemy: lastEnemy,
      count: 10,
      mode: 'burst',
      interval: 1,
      spread: 1.4,
      delay: 0,
      groups: defaultGroups(),
    }
    const at = batchNode ? batchIndex + 1 : wave.batches.length
    mutateSchedule((s) => {
      s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]?.batches.splice(at, 0, batch)
    })
    wave.batches.splice(at, 0, batch)
    setSel(selAt(next, dayIndex, tideIndex, waveIndex, at, 'batch'))
  }

  const deleteBatch = (bi: number): void => {
    if (!waveNode) return
    const next = cloneSchedule(schedule)
    const wave = next.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
    if (!wave) return
    wave.batches.splice(bi, 1)
    mutateSchedule((s) => {
      s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]?.batches.splice(bi, 1)
    })
    const rest = wave.batches
    setSel(
      selAt(
        next,
        dayIndex,
        tideIndex,
        waveIndex,
        rest.length > 0 ? Math.min(bi, rest.length - 1) : -1,
        rest.length > 0 ? 'batch' : 'wave',
      ),
    )
  }

  const moveBatch = (from: number, to: number): void => {
    if (from === to) return
    const next = cloneSchedule(schedule)
    const wave = next.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
    if (!wave) return
    const [batch] = wave.batches.splice(from, 1)
    if (!batch) return
    wave.batches.splice(to, 0, batch)
    mutateSchedule((s) => {
      const w = s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
      const [b] = w?.batches.splice(from, 1) ?? []
      if (w && b) w.batches.splice(to, 0, b)
    })
    setSel(selAt(next, dayIndex, tideIndex, waveIndex, to, 'batch'))
  }

  const patchBatch = (fn: (b: BatchNode) => void): void => {
    mutateSchedule((s) => {
      const b = s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]?.batches[batchIndex]
      if (b) fn(b)
    })
  }

  const duplicateBatch = (bi: number): void => {
    const next = cloneSchedule(schedule)
    const wave = next.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]
    const source = wave?.batches[bi]
    if (!wave || !source) return
    const batch = { ...source, id: uid('batch'), groups: [...source.groups], mix: source.mix?.map((m) => ({ ...m })) }
    const at = bi + 1
    wave.batches.splice(at, 0, batch)
    mutateSchedule((s) => { s.days[dayIndex]?.tides[tideIndex]?.waves[waveIndex]?.batches.splice(at, 0, batch) })
    setSel(selAt(next, dayIndex, tideIndex, waveIndex, at, 'batch'))
  }

  /** 校验问题 → 选中对应芯片 */
  const jumpToIssue = (path: string[]): void => {
    const di = path[0] === 'day' ? schedule.days.findIndex((d) => d.id === path[1]) : -1
    const dayI = di >= 0 ? di : 0
    const day = schedule.days[dayI]
    const ti =
      path[2] === 'tide' ? (day?.tides.findIndex((t) => t.id === path[3]) ?? -1) : -1
    const tideI = ti >= 0 ? ti : 0
    const tide = day?.tides[tideI]
    const wi =
      path[4] === 'wave' ? (tide?.waves.findIndex((w) => w.id === path[5]) ?? -1) : -1
    const waveI = wi >= 0 ? wi : 0
    const wave = tide?.waves[waveI]
    const bi =
      path[6] === 'batch' ? (wave?.batches.findIndex((b) => b.id === path[7]) ?? -1) : -1
    const focus: Focus =
      path[6] === 'batch' ? 'batch' : path[4] === 'wave' ? 'wave' : path[2] === 'tide' ? 'tide' : 'day'
    setSel(selAt(schedule, dayI, tideI, waveI, bi, focus))
  }

  // ---------------------------------------------------------------- 旧计划表的编辑
  // 刷怪点 / 岔口仍直接改 SpawnPlan；波次页的 schedule 会通过
  // 上面的 `plan` 变化效应自动重建。

  const update = (fn: (p: SpawnPlan) => void): void => {
    const next = clone(plan)
    fn(next)
    onChange(next)
  }

  const updateGroup = (fn: (g: SpawnGroupDef) => void): void => {
    if (!group) return
    update((p) => {
      const g = p.groups.find((x) => x.id === group.id)
      if (g) fn(g)
    })
  }

  const pickedCells = (): number[] => [...picked].sort((a, b) => a - b)

  const createGroup = (): void => {
    if (picked.size === 0) return
    update((p) => {
      for (const g of p.groups) g.cells = g.cells.filter((c) => !picked.has(c))
      const name = `组 ${String.fromCharCode(65 + p.groups.length)}`
      const g = emptyGroup(name)
      g.cells = pickedCells()
      p.groups.push(g)
    })
    setPicked(new Set())
  }

  const removeCellFromGroup = (c: number): void => {
    updateGroup((g) => {
      g.cells = g.cells.filter((x) => x !== c)
    })
  }

  const dissolve = (id: string): void => {
    update((p) => {
      p.groups = p.groups.filter((g) => g.id !== id)
    })
  }

  // ---------------------------------------------------------------- 缩放 / 收起

  /** 当前缩放倍率（CSS zoom 会放大 rect，读尺寸时要除掉它） */
  const z = prefs.zoom

  /** 右下角拉伸：同时改宽高。尺寸报给父层（父层负责存盘） */
  const startResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return
    // rect 是缩放后的尺寸，换算回"缩放为 1"的基准值
    resizeStart.current = { w: rect.width / z, h: rect.height / z, x: e.clientX, y: e.clientY, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const st = resizeStart.current
    if (!st || st.id !== e.pointerId) return
    e.stopPropagation()
    // 鼠标位移也要除以缩放倍率，才是缩放为 1 的基准尺寸
    const dx = (e.clientX - st.x) / z
    const dy = (e.clientY - st.y) / z
    const maxW = Math.max(PANEL_MIN_W, window.innerWidth - 8)
    const w = Math.max(PANEL_MIN_W, Math.min(maxW, st.w + dx))
    // 窗口在右侧时往右拉会顶到屏幕边 —— 这时把窗口一起往左推，
    // 否则贴右边的面板只能缩不能放大（用户要的是"可以缩放"）。
    const x = Math.max(0, Math.min(box.x, window.innerWidth - 8 - w))
    const maxH = Math.max(PANEL_MIN_H, window.innerHeight - box.y - 8)
    onBox({ x, w, h: Math.max(PANEL_MIN_H, Math.min(maxH, st.h + dy)) })
  }
  const endResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const st = resizeStart.current
    resizeStart.current = null
    if (!st) return
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    // 落下时按 DOM 的真实尺寸存一次：最后一次 pointermove 可能还没提交，
    // 那样存下来会比屏幕上小一截（刷新后窗口"缩回去"一点）。
    const rect = panelRef.current?.getBoundingClientRect()
    if (rect) {
      onBox({
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width / z),
        h: Math.round(rect.height / z),
      })
    }
  }

  /** 「-」：收成 28px 窄条，再点一下展开；状态记盘，刷新后保持 */
  const toggleMinimized = (): void => {
    setMinimized((v) => {
      const next = !v
      saveSpawnMinimized(next)
      return next
    })
  }

  /**
   * 「×」：关进顶部引导条（不是窄条）。
   * 先把窄条状态清掉，点引导条芯片回来时是完整窗口 —— 和游戏属性控制器一致。
   */
  const closePanel = (): void => {
    if (minimized) {
      setMinimized(false)
      saveSpawnMinimized(false)
    }
    onCollapse(true)
  }

  // 折叠只收起主窗口；已经拖出去的独立窗口照常留着。
  // （真正的 return 在最后统一处理，避免这里提前返回把拖出窗口一起吞掉）

  // ---------------------------------------------------------------- 右栏用的派生值
  const enemyChoices = (b: BatchNode): string[] => {
    const base = enemies.length > 0 ? enemies : [lastEnemy]
    const extra = [b.enemy, ...(b.mix?.map((m) => m.enemy) ?? [])].filter(
      (id): id is string => !!id && !base.includes(id),
    )
    return [...base, ...new Set(extra)]
  }

  const toggleMix = (): void => {
    patchBatch((b) => {
      if (b.mix && b.mix.length > 0) {
        b.mix = undefined
        b.enemy = lastEnemy
      } else {
        const list = enemies.length > 0 ? enemies : [lastEnemy]
        b.mix = list.map((e) => ({ enemy: e, weight: 1 }))
        b.enemy = undefined
      }
    })
  }

  const equalize = (): void => {
    patchBatch((b) => {
      const list = b.mix && b.mix.length > 0 ? b.mix : [{ enemy: lastEnemy, weight: 1 }]
      b.mix = list.map((m) => ({ ...m, weight: 1 }))
    })
  }

  const toggleGroup = (gid: string, checked: boolean): void => {
    patchBatch((b) => {
      const known = new Set(plan.groups.map((g) => g.id))
      const extra = b.groups.filter((id) => !known.has(id))
      b.groups = [
        ...plan.groups
          .map((g) => g.id)
          .filter((id) => (id === gid ? checked : b.groups.includes(id))),
        ...extra,
      ]
    })
  }

  /** 校验消息只带局部名字；多天 / 多层同名时补上「第几天/哪个潮/第几波」 */
  const issueLabel = (path: string[]): string => {
    const di = schedule.days.findIndex((d) => d.id === path[1])
    const day = di >= 0 ? schedule.days[di] : undefined
    const ti = path[2] === 'tide' ? (day?.tides.findIndex((t) => t.id === path[3]) ?? -1) : -1
    const tide = ti >= 0 ? day?.tides[ti] : undefined
    const wi = path[4] === 'wave' ? (tide?.waves.findIndex((w) => w.id === path[5]) ?? -1) : -1
    const parts: string[] = []
    if (schedule.days.length > 1 && di >= 0) parts.push(`第 ${di + 1} 天`)
    if (path[6] === 'batch' && tide) parts.push(tide.name || `第 ${ti + 1} 潮`)
    if (path[6] === 'batch' && wi >= 0) parts.push(`第 ${wi + 1} 波`)
    return parts.length > 0 ? `${parts.join(' · ')} · ` : ''
  }

  const dayChips: WaveChipItem[] = schedule.days.map((d, i) => ({
    id: d.id,
    label: d.name || `第 ${i + 1} 天`,
    title: `第 ${i + 1} 天 · ${d.tides.length} 潮 · ${dayWaveCount(d)} 波`,
    deletable: schedule.days.length > 1,
  }))
  const waveChips: WaveChipItem[] = waves.map((w, i) => ({
    id: w.id,
    label: waveChipLabel(w, i),
    title: `第 ${i + 1} 波 · 本潮 ${fmtSec(w.at ?? 0)}s · ${w.batches.length} 批${w.repeatEvery && w.repeatEvery > 0 ? ` · 每 ${w.repeatEvery}s 重放` : ''}`,
    deletable: true,
  }))
  const batchChips: WaveChipItem[] = batches.map((b, i) => ({
    id: b.id,
    label: `批次 ${i + 1}`,
    title: `${enemyLabel(b.mix ? '混编' : b.enemy ?? '未选')} · ${batchCount(b, waveNode)} 只 · ${b.groups.length} 组 · 起始偏移 ${b.delay ?? 0}s${b.repeatEvery && b.repeatEvery > 0 ? ` · 每 ${b.repeatEvery}s 重放` : ''}`,
    deletable: true,
  }))

  const renderChipRows = (
    <div className="spawn-chip-pane">
      <WaveChipRow
        kind="day"
        tag="天"
        items={dayChips}
        selectedId={dayNode?.id ?? null}
        addTitle="在当前天后面插入一天（复制当前天的潮表与波）"
        onSelect={(id) => {
          const di = schedule.days.findIndex((d) => d.id === id)
          if (di >= 0) selectDay(di)
        }}
        onAdd={addDay}
        onDelete={(id) => {
          const di = schedule.days.findIndex((d) => d.id === id)
          if (di >= 0) deleteDay(di)
        }}
        onMove={moveDay}
      />
      <TideTimeline
        tides={tides}
        selectedId={tideNode?.id ?? null}
        minSeconds={TIDE_MIN_SECONDS}
        onSelect={selectTide}
        onAdd={addTide}
        onResize={(ti, seconds) => patchTideAt(ti, { seconds })}
      />
      <WaveChipRow
        kind="wave"
        tag="波"
        items={waveChips}
        selectedId={waveNode?.id ?? null}
        addTitle="在当前波后面插入一波（默认带一批）"
        emptyHint="本潮还没有波，点 ＋ 加一个"
        onSelect={(id) => {
          const wi = waves.findIndex((w) => w.id === id)
          if (wi >= 0) selectWave(wi)
        }}
        onAdd={addWave}
        onDuplicate={(_id, wi) => duplicateWave(wi)}
        onDelete={(id) => {
          const wi = waves.findIndex((w) => w.id === id)
          if (wi >= 0) deleteWave(wi)
        }}
        onMove={moveWave}
      />
      <WaveChipRow
        kind="batch"
        tag="批"
        items={batchChips}
        selectedId={batchNode?.id ?? null}
        addTitle="在当前批后面插入一批"
        emptyHint={waveNode ? '这一波还没有批，点 ＋ 加一个' : '先选一波'}
        onSelect={(id) => {
          const bi = batches.findIndex((b) => b.id === id)
          if (bi >= 0) selectBatch(bi)
        }}
        onAdd={addBatch}
        onDuplicate={(_id, bi) => duplicateBatch(bi)}
        onDelete={(id) => {
          const bi = batches.findIndex((b) => b.id === id)
          if (bi >= 0) deleteBatch(bi)
        }}
        onMove={moveBatch}
      />
    </div>
  )

  /** T10.0.12：某一页的正文 —— 主窗口和拖出的独立窗口共用，避免两套 UI 走样 */
  const bodyFor = (t: 'cells' | 'waves' | 'fork' | 'attrs'): ReactNode => (
    <>
        {t === 'cells' && (
          <section className="spawn-sec">
            <p className="spawn-hint">单击切换，按住滑过多格可批量选择；从已选格开始滑则批量取消。选好后点「合并为组」。</p>
            <div
              className="spawn-chips"
              onPointerMove={advanceCellSweep}
              onPointerUp={event => { advanceCellSweep(event); endCellSweep(event) }}
              onPointerCancel={endCellSweep}
              onLostPointerCapture={endCellSweep}
            >
              {spawnCells.map((c) => {
                const x = (c % plan.cols) + ox
                const y = Math.floor(c / plan.cols) + oy
                const on = picked.has(c)
                return (
                  <button
                    key={c}
                    type="button"
                    className={on ? 'spawn-chip is-on' : 'spawn-chip'}
                    data-spawn-cell={c}
                    aria-pressed={on}
                    onKeyDown={event => {
                      if (event.code === 'Space') event.stopPropagation()
                    }}
                    onPointerDown={event => {
                      if (!event.isPrimary || event.button !== 0) return
                      const list = event.currentTarget.parentElement!
                      list.setPointerCapture(event.pointerId)
                      cellSweep.current = { id: event.pointerId, select: !on, x: event.clientX, y: event.clientY, seen: new Set([c]) }
                      paintPicked([c], !on)
                    }}
                    onClick={event => {
                      // 鼠标和触控已在 pointerdown 处理；键盘仍走原生 click。
                      if (event.detail === 0) paintPicked([c], !on)
                    }}
                  >
                    ({x}, {y})
                  </button>
                )
              })}
              {spawnCells.length === 0 && <p className="spawn-warn">地图上还没有刷怪格（用笔刷 4 画）</p>}
            </div>
            <div className="spawn-row">
              <button type="button" className="spawn-btn" onClick={createGroup} disabled={picked.size === 0}>
                合并为组（{picked.size}）
              </button>
              <button type="button" className="spawn-btn" onClick={() => update((p) => p.groups.push(emptyGroup(`组 ${String.fromCharCode(65 + p.groups.length)}`)))}>
                新建空组
              </button>
            </div>
            {plan.groups.map((g) => (
              <div key={g.id} className={g.id === group?.id ? 'spawn-group is-on' : 'spawn-group'}>
                <div className="spawn-group-head">
                  <input
                    className="spawn-input"
                    value={g.name}
                    onChange={(e) => update((p) => { const x = p.groups.find((z) => z.id === g.id); if (x) x.name = e.target.value })}
                    onFocus={() => setGroupId(g.id)}
                  />
                  <button type="button" className="spawn-icon" onClick={() => setGroupId(g.id)}>选</button>
                  <button type="button" className="spawn-icon" onClick={() => dissolve(g.id)}>解散</button>
                </div>
                <div className="spawn-chips">
                  {g.cells.map((c) => (
                    <button key={c} type="button" className="spawn-chip is-on" onClick={() => removeCellFromGroup(c)} title="点掉移出">
                      ({(c % plan.cols) + ox}, {Math.floor(c / plan.cols) + oy}) ×
                    </button>
                  ))}
                  {g.cells.length === 0 && <span className="spawn-warn">空组</span>}
                </div>
              </div>
            ))}
          </section>
        )}

        {t === 'waves' && (
          <section className="spawn-sec spawn-waves-sec">
            {/* 顶部一行只读总览 */}
            <div className="spawn-overview" data-role="schedule-overview">
              <span className="spawn-overview-item">共 {schedule.days.length} 天</span>
              <span className="spawn-overview-item">
                每天潮数 {schedule.days.map((d) => d.tides.length).join('/')}
              </span>
              <span className="spawn-overview-item">
                合计 {totalWaves} 波 · {totalBatches} 批
              </span>
              <span className="spawn-overview-item" data-role="day-total">
                第 {dayIndex + 1} 天 {fmtSec(dayTotal)}s
              </span>
              <span
                className={`spawn-overview-item${allIssues.length > 0 ? ' is-bad' : ' is-ok'}`}
                data-role="schedule-check"
              >
                {allIssues.length > 0
                  ? `波次校验 ${errorCount} 错 · ${warnCount} 警`
                  : '波次校验通过'}
              </span>
            </div>

            {!saveState.ok ? (
              <p className="spawn-err" data-role="schedule-save-error">
                未保存：{saveState.errors[0] ?? '写盘后回读校验失败'}
              </p>
            ) : null}

            {/* 校验问题：点一下跳到对应芯片 */}
            {allIssues.length > 0 ? (
              <div className="spawn-issue-row" data-role="schedule-issues">
                {allIssues.map((issue, i) => (
                  <button
                    key={`${issue.path.join('/')}-${i}`}
                    type="button"
                    className={`spawn-issue is-${issue.level}`}
                    title={`${issueLabel(issue.path)}${issue.message}（点一下跳到对应芯片）`}
                    onClick={() => jumpToIssue(issue.path)}
                  >
                    {issueLabel(issue.path)}
                    {issue.message}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="spawn-waves-split">
              {renderChipRows}

              {/* 右栏：编辑当前选中的那一层 */}
              <div className="spawn-editor-pane" data-pane={pane}>
                {pane === 'day' && dayNode ? (
                  <>
                    <div className="spawn-pane-head">
                      <b>{dayNode.name || `第 ${dayIndex + 1} 天`}</b>
                      <span className="spawn-pane-meta">
                        {dayNode.tides.length} 潮 · {dayWaveCount(dayNode)} 波 ·{' '}
                        {dayBatchCount(dayNode)} 批 · {fmtSec(dayTotal)}s
                      </span>
                    </div>
                    <div className="spawn-editor-fields">
                      <label className="spawn-field">
                        <span className="spawn-lbl">天名</span>
                        <input
                          className="spawn-input spawn-day-name"
                          data-role="day-name"
                          value={dayNode.name}
                          placeholder={`第 ${dayIndex + 1} 天`}
                          title="这一天的显示名，只影响调试面板。"
                          onChange={(e) => patchDayName(e.target.value)}
                          onBlur={(e) => {
                            if (!e.currentTarget.value.trim()) patchDayName(`第 ${dayIndex + 1} 天`)
                          }}
                        />
                        <Tip text="天名：只影响调试面板的芯片和标题，不影响出怪。留空失焦会回填「第 N 天」。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">总时长</span>
                        <input
                          className="spawn-input spawn-readonly"
                          data-role="day-seconds"
                          value={fmtSec(dayTotal)}
                          readOnly
                          title="自动算：这一天所有潮的时长之和。"
                        />
                        <span>秒</span>
                        <Tip text="这天的总时长 = 各潮时长累加，自动计算、不能直接改。改某个潮的时长，这里立刻跟着变。" />
                      </label>
                    </div>
                    <ScheduleTitleField
                      key={dayNode.id}
                      scope="day"
                      caption={`第 ${dayIndex + 1} 天`}
                      value={dayNode.title}
                      onChange={(title) => mutateSchedule((s) => { s.days[dayIndex]!.title = title })}
                      onPreview={onTitlePreview}
                    />
                    <p className="spawn-hint">
                      潮数 {dayNode.tides.length} · 波数 {dayWaveCount(dayNode)} · 批数{' '}
                      {dayBatchCount(dayNode)}。第 {dayIndex + 1} 天用自己的潮表；换天会整排换潮。
                    </p>
                  </>
                ) : null}

                {pane === 'tide' && tideNode ? (
                  <>
                    <div className="spawn-pane-head">
                      <span className="spawn-tide-dot" style={{ background: tideNode.color }} />
                      <b>{tideNode.name || `第 ${tideIndex + 1} 潮`}</b>
                      <span className="spawn-pane-meta">
                        {fmtSec(tideStart)}s–{fmtSec(tideStart + tideSeconds)}s · 本潮{' '}
                        {fmtSec(tideSeconds)}s · 当天合计 {fmtSec(dayTotal)}s
                      </span>
                      {tides.length > 1 ? (
                        <button
                          type="button"
                          className="spawn-icon"
                          title="删掉这个潮（它下面的波会一起消失）"
                          onClick={() => deleteTide(tideIndex)}
                        >
                          删
                        </button>
                      ) : null}
                    </div>
                    <div className="spawn-editor-fields">
                      <label className="spawn-field">
                        <span className="spawn-lbl">名称</span>
                        <input
                          className="spawn-input spawn-tide-name-input"
                          data-role="tide-name"
                          value={tideNode.name}
                          placeholder={`第 ${tideIndex + 1} 潮`}
                          title="这个潮在芯片和右栏上显示的名字。"
                          onChange={(e) => patchTide({ name: e.target.value })}
                          onBlur={(e) => {
                            if (!e.currentTarget.value.trim()) {
                              patchTide({ name: `第 ${tideIndex + 1} 潮` })
                            }
                          }}
                        />
                        <Tip text="潮名：只影响面板显示，不影响出怪。空名失焦会回填「第 N 潮」。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">时长</span>
                        <NumField
                          value={tideNode.seconds}
                          step={0.1}
                          min={TIDE_MIN_SECONDS}
                          title="潮时长（秒）：这个潮持续多少秒。"
                          onChange={(v) => patchTide({ seconds: v })}
                        />
                        <span>秒</span>
                        <Tip text="潮时长：影响这一段持续多久、后面潮何时开始。改大 = 节奏更慢；最小 1 秒。当天的总时长在右上方立刻更新。" />
                      </label>
                    </div>
                    <div className="spawn-color-row">
                      <span className="spawn-lbl">主题色</span>
                      {TIDE_PRESET_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`spawn-swatch${tideNode.color.toLowerCase() === c.toLowerCase() ? ' is-on' : ''}`}
                          style={{ background: c }}
                          title={c}
                          onClick={() => patchTide({ color: c })}
                        />
                      ))}
                      <ColorHex
                        value={tideNode.color}
                        onChange={(c) => patchTide({ color: c })}
                      />
                      <Tip
                        text="主题色：只影响潮芯片、右栏和波刻度的颜色，不改玩家对局里的三色相。先点预设，或在右侧填 #rrggbb。"
                        className="tip-right"
                      />
                    </div>
                    <ScheduleTitleField
                      key={tideNode.id}
                      scope="tide"
                      caption={tideNode.name || `第 ${tideIndex + 1} 潮`}
                      value={tideNode.title}
                      onChange={(title) => mutateSchedule((s) => { s.days[dayIndex]!.tides[tideIndex]!.title = title })}
                      onPreview={onTitlePreview}
                    />
                    <p className="spawn-hint">
                      改时长后当天总时长 = 各潮时长之和，后面所有潮顺延；波跟着本潮起点走，
                      相对秒数不变，落到区间外会在顶部报校验。
                    </p>
                  </>
                ) : null}

                {pane === 'wave' && waveNode ? (
                  <>
                    <div className="spawn-pane-head">
                      <b>
                        第 {waveIndex + 1} 波
                        {waveNode.name ? ` · ${waveNode.name}` : ''}
                      </b>
                      <button type="button" className="spawn-btn" data-action="duplicate-wave" title="复制整波及其所有批次" onClick={() => duplicateWave(waveIndex)}>复制波</button>
                      <span className="spawn-pane-meta">
                        本潮 {fmtSec(waveAt)}s · 绝对 {fmtSec(waveAbs)}s
                      </span>
                    </div>
                    <div className="spawn-editor-fields">
                      <label className="spawn-field">
                        <span className="spawn-lbl">波名</span>
                        <input
                          className="spawn-input spawn-wave-name"
                          data-role="wave-name"
                          value={waveNode.name ?? ''}
                          placeholder={`波次 ${waveIndex + 1}`}
                          title="这一波的显示名，只影响面板。"
                          onChange={(e) => patchWave((w) => { w.name = e.target.value })}
                        />
                        <Tip text="波名：只影响芯片与右栏标题，不影响出怪。空名会退回「第 N 波 / 波次 N」。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">本潮秒数</span>
                        <NumField
                          value={waveNode.at ?? 0}
                          step={0.1}
                          min={0}
                          title="这一波相对本潮起点的秒数。"
                          onChange={(v) => patchWave((w) => { w.at = Math.max(0, v) })}
                        />
                        <span>秒</span>
                        <Tip text="相对本潮起点的秒数：0 = 潮一开始就出。改潮时长 / 拖潮顺序时，这一波跟着潮走，不用手改。" />
                      </label>
                      <label className="spawn-field" data-role="wave-loop-every">
                        <span className="spawn-lbl">整波循环</span>
                        <NumField value={waveNode.repeatEvery} placeholder="关闭" title="填大于 0 的秒数；留空则只执行一次。" onChange={(v) => patchWave((w) => { w.repeatEvery = v })} onClear={() => patchWave((w) => { delete w.repeatEvery })} />
                        <span>秒</span>
                        <Tip text="整波循环。批次也能单独设置自己的循环间隔；空着就是只执行一次。循环只在本潮内有效。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">绝对时刻</span>
                        <input
                          className="spawn-input spawn-readonly"
                          data-role="wave-abs"
                          value={`${fmtSec(waveAbs)} 秒`}
                          readOnly
                          title="本潮起点 + 相对秒数，自动算。"
                        />
                        <Tip text="绝对时刻 = 本潮起点 + 相对秒数，只读。它随潮的顺序 / 时长自动变。" />
                      </label>
                    </div>
                    <div className="spawn-wave-mults">
                      <label>
                        <span className="spawn-lbl">速度×</span>
                        <NumField
                          step={0.05}
                          min={0}
                          value={waveNode.speedMul ?? 1}
                          title="这一波所有怪的整体移速倍率。"
                          onChange={(v) => patchWave((w) => { w.speedMul = v })}
                        />
                        <Tip text="速度倍率：这一波所有怪整体乘多少移速。1 = 正常，1.2 = 快 20%；改大 = 更快摸到序锚。" />
                      </label>
                      <label>
                        <span className="spawn-lbl">血量×</span>
                        <NumField
                          step={0.05}
                          min={0}
                          value={waveNode.hpMul ?? 1}
                          title="这一波所有怪的整体血量倍率。"
                          onChange={(v) => patchWave((w) => { w.hpMul = v })}
                        />
                        <Tip text="血量倍率：这一波所有怪整体乘多少生命。1 = 正常，1.5 = 硬一半；改大 = 清场更慢。" />
                      </label>
                      <label>
                        <span className="spawn-lbl">数量×</span>
                        <NumField
                          step={0.05}
                          min={0}
                          value={waveNode.countMul ?? 1}
                          title="这一波的总数量倍率。"
                          onChange={(v) => patchWave((w) => { w.countMul = v })}
                        />
                        <Tip text="数量倍率：这一波每一批的数量都乘这个值，引擎最少仍出 1 只。1.5 = 每批多一半。" />
                      </label>
                    </div>
                    {waveAt > tideSeconds ? (
                      <p className="spawn-err">
                        这一波排在 {fmtSec(waveAt)}s，超出本潮的 {fmtSec(tideSeconds)}s。
                      </p>
                    ) : null}
                  </>
                ) : null}

                {pane === 'batch' && batchNode ? (
                  <>
                    <div className="spawn-pane-head">
                      <b>批次 {batchIndex + 1}</b>
                      <button type="button" className="spawn-btn" data-action="duplicate-batch" title="复制本批，保留敌种、数量、组和循环设置" onClick={() => duplicateBatch(batchIndex)}>复制批次</button>
                      <span className="spawn-pane-meta">
                        {batchCount(batchNode, waveNode)} 只 · 来自 {batchNode.groups.length} 组
                      </span>
                    </div>
                    <div className="spawn-editor-fields">
                      <label className="spawn-field" data-role="batch-loop-every">
                        <span className="spawn-lbl">批次循环</span>
                        <NumField value={batchNode.repeatEvery} placeholder="关闭" title="填大于 0 的秒数；留空则不独立循环。" onChange={(v) => patchBatch((b) => { b.repeatEvery = v })} onClear={() => patchBatch((b) => { delete b.repeatEvery })} />
                        <span>秒</span>
                        <Tip text="从本批的起始偏移算起，每隔这段时间重放。留空则每轮波次只执行一次。整波重开时，偏移从新一轮波次重新算。" />
                      </label>
                      <p className="spawn-hint spawn-field-wide" data-role="batch-loop-summary">
                        {batchNode.repeatEvery ? `每 ${fmtSec(batchNode.repeatEvery)} 秒重复 · 本轮偏移 ${fmtSec(batchNode.delay ?? 0)} 秒` : waveNode?.repeatEvery ? `跟随整波每 ${fmtSec(waveNode.repeatEvery)} 秒 · 本轮偏移 ${fmtSec(batchNode.delay ?? 0)} 秒` : `单次批次 · 本轮偏移 ${fmtSec(batchNode.delay ?? 0)} 秒`}
                      </p>
                      {/* T10.0.11：批次属于这一波 —— 在这里也能直接改波名，芯片立刻跟着变 */}
                      <label className="spawn-field">
                        <span className="spawn-lbl">波名</span>
                        <input
                          className="spawn-input spawn-wave-name"
                          data-role="wave-name"
                          value={waveNode?.name ?? ''}
                          placeholder={`波次 ${waveIndex + 1}`}
                          title="这一波的显示名；改完芯片立刻更新，空名退回「波次 N」。"
                          onChange={(e) => patchWave((w) => { w.name = e.target.value })}
                        />
                        <Tip text="波名：只影响芯片与右栏标题，不影响出怪。空名会退回「波次 N」。" />
                      </label>
                      <label className="spawn-field spawn-field-wide">
                        <span className="spawn-lbl">敌人</span>
                        <select
                          className="spawn-input"
                          data-role="batch-enemy"
                          value={batchNode.mix ? 'mix' : batchNode.enemy ?? ''}
                          title="这一批出什么怪。「混编」= 按权重混着来。"
                          onChange={(e) => {
                            const v = e.target.value
                            if (v === 'mix') {
                              toggleMix()
                              return
                            }
                            setLastEnemy(v)
                            patchBatch((b) => { b.enemy = v; b.mix = undefined })
                          }}
                        >
                          {!batchNode.mix && !batchNode.enemy && <option value="">（未选）</option>}
                          {enemyChoices(batchNode).map((id) => (
                            <option key={id} value={id}>{enemyLabel(id)}</option>
                          ))}
                          <option value="mix">混编</option>
                        </select>
                        <Tip text="这一批出什么怪。选「混编」会按下面每个敌种的权重混着出；一个都没勾组时这批不会出怪。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">数量</span>
                        <NumField
                          className={`spawn-input${!(batchNode.count >= 1) ? ' is-bad' : ''}`}
                          integer
                          min={1}
                          value={batchNode.count}
                          title="这一批出多少只（还会乘这一波的「数量×」）。"
                          onChange={(v) => patchBatch((b) => { b.count = v })}
                        />
                        <Tip text="数量：这一批出多少只，还会乘上面的「数量×」。0 或负数会按 1 只出并报校验。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">方式</span>
                        <select
                          className="spawn-input"
                          data-role="batch-mode"
                          value={batchNode.mode ?? 'burst'}
                          title="爆发 = 一次放出来；流 = 每隔「间隔」放一只。"
                          onChange={(e) => patchBatch((b) => { b.mode = e.target.value as 'burst' | 'stream' })}
                        >
                          <option value="burst">爆发</option>
                          <option value="stream">流</option>
                        </select>
                        <Tip text="方式：爆发 = 一次放出来（多于 6 只时按间隔分组）；流 = 每隔「间隔」放一只（逐只出）。做长线压力用流。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">间隔</span>
                        <NumField
                          step={0.1}
                          min={0}
                          value={batchNode.interval ?? 0}
                          title="爆发：每 6 只一组的组间隔；逐只：相邻两只的间隔。"
                          onChange={(v) => patchBatch((b) => { b.interval = v })}
                        />
                        <span>秒</span>
                        <Tip text="间隔（秒）：爆发 = 每 6 只一组的组间隔；逐只 = 相邻两只的间隔（0 时引擎按 0.8 秒）。改小 = 出得更密。" />
                      </label>
                      <label className="spawn-field">
                        <span className="spawn-lbl">散布</span>
                        <NumField
                          step={0.1}
                          min={0}
                          value={batchNode.spread ?? 1.4}
                          title="生成点离刷怪格中心的半径（格）。"
                          onChange={(v) => patchBatch((b) => { b.spread = v })}
                        />
                        <span>格</span>
                        <Tip text="散布（格）：生成点离刷怪格中心的半径。1 = 挤在中心，3 = 摊开一大片；改大 = 更难被范围伤害一锅端。" />
                      </label>
                      <label className="spawn-field" data-role="batch-offset">
                        <span className="spawn-lbl">起始偏移</span>
                        <NumField
                          step={0.1}
                          min={0}
                          value={batchNode.delay ?? 0}
                          title="这一批比整波晚几秒开始。"
                          onChange={(v) => patchBatch((b) => { b.delay = v })}
                        />
                        <span>秒</span>
                        <Tip text="延迟（秒）：这一批比整波晚几秒开始，用来做前后脚。改大 = 更晚出门。" />
                      </label>
                    </div>

                    {batchNode.mix && batchNode.mix.length > 0 ? (
                      <div className="spawn-mix-row">
                        <span className="spawn-mix-lbl">混编权重</span>
                        {batchNode.mix.map((m, mi) => (
                          <label key={m.enemy} title="混编权重：数字越大这种怪出现得越多（只看比例，和总数量无关）。">
                            {enemyLabel(m.enemy)}
                            <NumField
                              integer
                              min={0}
                              value={m.weight}
                              title="混编权重：这种怪在混编里占的相对比例。"
                              onChange={(v) => patchBatch((b) => { if (b.mix) b.mix[mi].weight = v })}
                            />
                          </label>
                        ))}
                        <button type="button" className="spawn-icon" onClick={equalize} title="所有敌种权重都设为 1">均分</button>
                      </div>
                    ) : null}

                    <div className="spawn-editor-sec">
                      <span className="spawn-editor-sec-title">从哪些组刷</span>
                      <div className="spawn-group-picker">
                        {plan.groups.map((g, gi) => (
                          <label
                            key={g.id}
                            className={`spawn-group-check${batchNode.groups.includes(g.id) ? ' is-on' : ''}`}
                          >
                            <input
                              type="checkbox"
                              data-role="batch-group"
                              data-group-id={g.id}
                              checked={batchNode.groups.includes(g.id)}
                              onChange={(e) => toggleGroup(g.id, e.target.checked)}
                            />
                            <span>{g.name || `组 ${gi + 1}`}</span>
                            <em>{g.cells.length} 格</em>
                          </label>
                        ))}
                        {plan.groups.length === 0 ? (
                          <span className="spawn-warn">还没有刷怪组，去「刷怪点」页建组</span>
                        ) : null}
                      </div>
                      {batchNode.groups.length === 0 ? (
                        <p className="spawn-err" data-role="batch-groups-empty">
                          这批不会出怪：一个刷怪组都没勾。
                        </p>
                      ) : null}
                    </div>
                  </>
                ) : null}

                {!dayNode ? <p className="spawn-warn">这一天还没有潮，点「潮」那行的 ＋ 加一个</p> : null}
              </div>
            </div>
          </section>
        )}

        {t === 'fork' && (
          <section className="spawn-sec">
            <p className="spawn-hint">
              路面由浅到深表示窄路、宽路、广场，亮色表示岔口。点「识别岔口」生成权重卡，也可用 8 号笔刷标出口。权重为 0 时禁行。
            </p>
            <div className="spawn-row">
              <button type="button" className="spawn-btn" onClick={onDiscoverJunctions}>识别岔口</button>
              <button
                type="button"
                className="spawn-btn"
                onClick={() => {
                  onNewJunction()
                  onBrush(8)
                }}
                title="新建一个岔口分界，自动带 A、B 两组"
              >
                + 新建岔口
              </button>
              <button type="button" className="spawn-btn" onClick={onRemoveJunction} disabled={junctions.length === 0} title="删掉当前选中的岔口">
                删掉这个
              </button>
            </div>
            {junctions.length === 0 ? (
              <p className="spawn-warn">还没有权重卡 · 默认均分，再叠加敌种偏好</p>
            ) : (
              junctions.map((j, ji) => (
                <div key={j.id} className={j.id === selJunction ? 'spawn-group is-on' : 'spawn-group'}>
                  <div className="spawn-row">
                    <b>岔口 {ji + 1}</b>
                    <span className="spawn-hint">{j.groups.length} 组</span>
                  </div>
                  {j.groups.map((g, gi) => (
                    <div key={gi} className="spawn-row">
                      <button
                        type="button"
                        className={j.id === selJunction && gi === selGroup ? 'spawn-chip is-on' : 'spawn-chip'}
                        title="选中这一组，并自动切到第 8 号笔刷，可以直接在图上画门口"
                        onClick={() => {
                          onSelectJunction(j.id, gi)
                          onBrush(8)
                        }}
                      >
                        组 {String.fromCharCode(65 + gi)}（{g.cells.length} 格）
                      </button>
                      {j.id === selJunction && gi === selGroup ? (
                        <>
                          <button type="button" className="spawn-icon" onClick={() => onGroupWeight(-1)} title="这组的权重 −1">−</button>
                          <b title="基础分流权重。普通敌人按比例选路；敌种偏好另算。">{g.weight}</b>
                          <button type="button" className="spawn-icon" onClick={() => onGroupWeight(1)} title="这组的权重 +1">+</button>
                          <button type="button" className="spawn-icon" onClick={onClearGroup} title="清空这一组里画过的格子（不会删组）">清格子</button>
                        </>
                      ) : null}
                    </div>
                  ))}
                  <div className="spawn-row">
                    <button type="button" className="spawn-btn" onClick={() => onAddGroup(j.id)} title="给这个岔口再加一组（分三条以上路时用）">+ 加一组</button>
                    <button type="button" className="spawn-icon" onClick={() => onRemoveGroup(j.id)} disabled={j.groups.length <= 2} title="删掉当前选中的那一组（至少留两组）">删这组</button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {t === 'attrs' && <BalancePanel {...balance} />}
    </>
  )

  /** 顶层页签 → 拖出用的稳定 key */
  const topKey: 'cells' | 'attr' | 'fork' = tab === 'attrs' ? 'attr' : tab === 'fork' ? 'fork' : 'cells'
  const TOP_LABEL: Record<'cells' | 'attr' | 'fork', string> = {
    cells: '刷怪控制',
    attr: '调试参数',
    fork: '岔口',
  }

  // 面板宽：波次视图要放下左芯片 + 右栏。手动缩放过就尊重用户的尺寸；屏幕太窄时按屏宽收。
  const viewW = typeof window === 'undefined' ? 1600 : window.innerWidth
  const renderW =
    tab === 'waves' && !detached.cells && !box.w
      ? Math.max(PANEL_MIN_W, Math.min(WAVES_W, viewW - 8))
      : undefined
  const renderLeft = renderW ? Math.max(0, Math.min(box.x, viewW - 8 - renderW)) : box.x

  /** 拖出去的独立窗口：内容仍然是同一份 bodyFor，状态共享 */
  const detachedWindows = (
    <>
      {(Object.keys(detached) as Array<'cells' | 'attr' | 'fork'>).map((key) => {
        const b = detached[key]
        if (!b || (key === 'attr' && !allowGlobalAttributes)) return null
        return (
          <DetachedWindow
            key={key}
            scope="spawn"
            page={key}
            title={TOP_LABEL[key]}
            box={b}
            minW={key === 'cells' ? PANEL_MIN_W : 320}
            minH={key === 'cells' ? PANEL_MIN_H : 200}
            onBox={(patch) => updateDetached(key, patch)}
            onClose={() => returnPage(key)}
          >
            {key === 'cells' ? (
              <>
                <div className="spawn-tabs spawn-tabs-sub cx-win-subtabs">
                  <button
                    type="button"
                    className={rememberedSub === 'waves' ? 'is-on' : ''}
                    onClick={() => onRememberSub('cells')}
                  >
                    刷怪点
                  </button>
                  <button
                    type="button"
                    className={rememberedSub === 'waves' ? 'is-on' : ''}
                    onClick={() => onRememberSub('waves')}
                  >
                    波次
                  </button>
                </div>
                {bodyFor(rememberedSub === 'waves' ? 'waves' : 'cells')}
              </>
            ) : key === 'attr' ? (
              <BalancePanel {...balance} />
            ) : (
              bodyFor('fork')
            )}
          </DetachedWindow>
        )
      })}
    </>
  )

  return (
    <>
      {collapsed ? null : minimized ? (
        /* T10.1.02：「-」收成的 28px 窄条 —— 标题 + 展开 / 关闭，位置和属性控制器一致 */
        <div
          ref={panelRef}
          className="spawn-panel is-min"
          data-role="spawn-min-bar"
          style={{
            top: box.y,
            left: renderLeft,
            ...(box.w ? { width: box.w } : renderW ? { width: renderW } : null),
            height: 28,
            ...(z !== 1 ? { transform: `scale(${z})`, transformOrigin: 'top left' } : null),
            ...(prefs.alpha < 1 ? { ['--panel-alpha' as string]: prefs.alpha } : null),
            zIndex: winZ,
          }}
          {...activate}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="spawn-head spawn-min-head"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              onDragStart(e.nativeEvent)
            }}
          >
            <span className="spawn-title">调试中心</span>
            <span className="spawn-min-hint">窄条</span>
            <button
              type="button"
              className="spawn-icon"
              data-role="spawn-min"
              title="展开回完整窗口"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleMinimized}
            >
              ▢
            </button>
            <button
              type="button"
              className="spawn-icon"
              data-role="spawn-close"
              title="关闭（收进顶部引导条）"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={closePanel}
            >
              ×
            </button>
          </div>
        </div>
      ) : (
    <div
      ref={panelRef}
      className={`spawn-panel${tab === 'waves' ? ' is-waves' : ''}`}
      style={{
        top: box.y,
        left: renderLeft,
        // 只有手动缩放过才写死宽高；没缩过就按 CSS 默认宽度、高度自适应内容
        ...(box.w ? { width: box.w } : renderW ? { width: renderW } : null),
        ...(box.h ? { height: box.h, maxHeight: 'none' } : null),
        // 界面缩放：整个面板连内容一起缩。
        // 用 transform 而不是 CSS zoom —— zoom 会把 left/top 也一起缩放，
        // 拖动时的坐标换算就乱了；transform 从左上角缩放，位置不变。
        ...(z !== 1 ? { transform: `scale(${z})`, transformOrigin: 'top left' } : null),
        // 背景不透明度：只让底色变淡，文字始终清晰
        ...(prefs.alpha < 1 ? { ['--panel-alpha' as string]: prefs.alpha } : null),
        // T10.0.12：和所有浮动窗口共用一个 z 序，最后点的那扇在最上面
        zIndex: winZ,
      }}
      {...activate}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="spawn-head"
        onPointerDown={(e) => {
          // 拖动交给父层（GameScreen）统一处理：要在"窗口 ↔ 字块"之间实时切换。
          // 波次视图默认会往左让出一点空间（为了放下两栏），父层按 box.x 算偏移会跳一下，
          // 所以这里把 clientX 换算成"视觉左边界"坐标系再交出去。
          if (e.button !== 0) return
          onDragStart(
            renderLeft === box.x
              ? e.nativeEvent
              : ({
                  button: e.button,
                  clientX: e.clientX + box.x - renderLeft,
                  clientY: e.clientY,
                } as PointerEvent),
          )
        }}
      >
        <span className="spawn-title">调试中心</span>
        <span className="spawn-total">
          {tab === 'fork'
            ? `${junctions.length} 个岔口`
            : tab === 'attrs'
              ? '调试参数'
              : `共 ${total} 只`}
        </span>
        {/* 存盘状态：写盘后立刻回读比对，不一致就红字「未保存」，不弹假成功 */}
        <span
          className={`spawn-save${saveState.ok ? ' is-ok' : ' is-bad'}`}
          data-role="schedule-save-state"
          title={
            saveState.ok
              ? '排程已写入本机存储，并已回读比对'
              : `未保存：${saveState.errors.slice(0, 2).join('；') || '回读校验失败'}`
          }
        >
          {saveState.ok ? '已保存' : '未保存'}
        </span>
        <button
          type="button"
          className={`spawn-icon${showSettings ? ' is-on' : ''}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setShowSettings((v) => !v)}
          title="调试中心设置（透明度 / 缩放 / 记住位置）"
        >
          ⚙
        </button>
        <button
          type="button"
          className="spawn-icon"
          data-role="spawn-min"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={toggleMinimized}
          title="收成一条窄条（再点一下展开；不是关闭）"
        >
          —
        </button>
        <button
          type="button"
          className="spawn-icon"
          data-role="spawn-close"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={closePanel}
          title="关闭（收进顶部引导条）"
        >
          ×
        </button>
      </div>

      {/* 设置条：透明度 / 缩放 / 记住位置 */}
      {showSettings ? (
        <div className="spawn-settings">
          <label className="spawn-set">
            <span>透明度</span>
            <input
              type="range"
              min={0.35}
              max={1}
              step={0.05}
              value={prefs.alpha}
              onChange={(e) => onPrefs({ alpha: Number(e.target.value) })}
              onPointerDown={(e) => e.stopPropagation()}
            />
            <em>{Math.round(prefs.alpha * 100)}%</em>
          </label>
          <label className="spawn-set">
            <span>缩放</span>
            <input
              type="range"
              min={0.85}
              max={1.3}
              step={0.05}
              value={prefs.zoom}
              onChange={(e) => onPrefs({ zoom: Number(e.target.value) })}
              onPointerDown={(e) => e.stopPropagation()}
            />
            <em>{Math.round(prefs.zoom * 100)}%</em>
          </label>
          <label className="spawn-set spawn-set-check">
            <input
              type="checkbox"
              checked={prefs.remember}
              onChange={(e) => onPrefs({ remember: e.target.checked })}
              onPointerDown={(e) => e.stopPropagation()}
            />
            <span title="关掉后每次都回到默认位置（透明度 / 缩放 / 大小照旧记住）">记住位置</span>
          </label>
        </div>
      ) : null}

      {/* T10.0.10b：实时演算 —— 图编里快速看一波怪怎么走、塔扛不扛得住 */}
      <div className="spawn-settings" data-role="realtime-bar">
        <label className="spawn-set spawn-set-check">
          <input
            type="checkbox"
            data-role="realtime-toggle"
            checked={realtime}
            onChange={(e) => onToggleRealtime(e.target.checked)}
            onPointerDown={(e) => e.stopPropagation()}
          />
          <span title="打开后世界照常推进；熵体碰到序锚直接消散，不啃、不扣血、不判负。只影响运行时。">
            实时演算
          </span>
        </label>
        <label className="spawn-set">
          <span>速度</span>
          <input
            type="range"
            data-role="realtime-speed"
            min={1}
            max={10}
            step={1}
            value={speed}
            onChange={(e) => onSpeed(Number(e.target.value))}
            onPointerDown={(e) => e.stopPropagation()}
          />
          <em data-role="realtime-speed-value">{speed}×</em>
        </label>
        <button
          type="button"
          className={`spawn-btn${paused ? ' is-on' : ''}`}
          data-role="realtime-stop"
          onClick={onTogglePause}
          onPointerDown={(e) => e.stopPropagation()}
          title={paused ? '继续推进（世界从停下的地方接着走）' : '立刻停下看画面，再点继续'}
        >
          {paused ? '继续' : '停止'}
        </button>
        <p className="spawn-hint" data-role="realtime-count">
          已消失 {vanished} 只 / 场上 {alive} 只
        </p>
      </div>

      {/* 一级：刷怪控制 / 属性 / 岔口 —— 三个页签都能拖出成独立窗口 */}
      <div className="spawn-tabs spawn-tabs-top">
        <button
          type="button"
          data-role="spawn-top-tab"
          data-tab="cells"
          {...pageDetach.bind('cells', '刷怪控制')}
          className={`${tab !== 'fork' && tab !== 'attrs' ? 'is-on' : ''}${detached.cells ? ' is-detached' : ''}`}
          onClick={pageDetach.guarded(() => setTab(rememberedSub === 'tide' ? 'waves' : rememberedSub))}
          title="熵体什么时候来、从哪些格子来（按住往外拖可变成独立窗口）"
        >
          刷怪控制
        </button>
        {allowGlobalAttributes && <button
          type="button"
          data-role="spawn-top-tab"
          data-tab="attr"
          {...pageDetach.bind('attr', '调试参数')}
          className={`${tab === 'attrs' ? 'is-on' : ''}${detached.attr ? ' is-detached' : ''}`}
          onClick={pageDetach.guarded(() => setTab('attrs'))}
          title="本关等级、全局敌血倍率与旧属性文件（按住往外拖可独立显示）"
        >
          调试参数
        </button>}
        <button
          type="button"
          data-role="spawn-top-tab"
          data-tab="fork"
          {...pageDetach.bind('fork', '岔口')}
          className={`${tab === 'fork' ? 'is-on' : ''}${detached.fork ? ' is-detached' : ''}`}
          onClick={pageDetach.guarded(() => {
            setTab('fork')
            // 进岔口页自动切到岔口笔刷，省一步
            onBrush(8)
          })}
          title="路线在哪里分开、各走多少 —— 手绘岔口（按住往外拖可变成独立窗口）"
        >
          岔口
        </button>
      </div>

      {/* 二级：只在「刷怪控制」且没被拖出时出现 */}
      {!detached.cells && tab !== 'fork' && tab !== 'attrs' && (
        <div className="spawn-tabs spawn-tabs-sub">
          <button type="button" className={tab === 'cells' ? 'is-on' : ''} onClick={() => { setTab('cells'); onRememberSub('cells') }}>刷怪点</button>
          <button type="button" className={tab === 'waves' ? 'is-on' : ''} onClick={() => { setTab('waves'); onRememberSub('waves') }}>波次</button>
        </div>
      )}

      <div className="spawn-body">
        {detached[topKey] ? (
          <DetachedSlot label={TOP_LABEL[topKey]} onReturn={() => returnPage(topKey)} />
        ) : (
          bodyFor(tab)
        )}
      </div>

      <div className="spawn-foot">
        {tab !== 'attrs' ? check.errors.map((e) => <p key={e} className="spawn-err">{e}</p>) : null}
        {tab !== 'attrs' ? check.warnings.map((w) => <p key={w} className="spawn-warn">{w}</p>) : null}
        <div className="spawn-row">
          {tab !== 'attrs' ? (
            <>
              <button type="button" className="spawn-btn" onClick={onReset}>恢复默认</button>
              <button type="button" className="spawn-btn" onClick={onExport}>导出</button>
              <button type="button" className="spawn-btn" onClick={() => fileRef.current?.click()}>导入</button>
            </>
          ) : null}
          <button
            type="button"
            className="spawn-btn is-primary"
            onClick={onApply}
            disabled={tab !== 'attrs' && check.errors.length > 0}
          >
            完成
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onImport(f)
            e.target.value = ''
          }}
        />
      </div>

      {/* 右下角拉伸：调试窗口可以缩放，尺寸记在 localStorage，下次还是这么大 */}
      <div
        className="spawn-resize"
        title="拖动缩放调试窗口（双击恢复默认大小）"
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onDoubleClick={() => onBox({ w: undefined, h: undefined })}
      />
    </div>
      )}
      {detachedWindows}
      {pageDetach.ghost}
    </>
  )
}

/**
 * T10.0.07：潮这一行的时间轴。
 *
 * 和天 / 波 / 批的页签条不同 —— 潮有真实时长，所以按秒数切分一条横贯的色带：
 *   · 段宽 = 本潮秒数 / 当天总秒数（比例就是时长比例）；
 *   · 段色 = 潮自己的主题色；
 *   · 点哪段选哪段；拖段右边界改这个潮的时长（最小 1 秒）；
 *   · 色带最右端一个 ＋ 追加新潮；上方显示当天总时长。
 *
 * 拖动时只在本地记「临时秒数」做实时预览，**松手才落盘** ——
 * 否则 pointermove 每帧都会写一次 localStorage。
 */
interface TideTimelineProps {
  tides: TideNode[]
  selectedId: string | null
  minSeconds: number
  onSelect(index: number): void
  onAdd(): void
  onResize(index: number, seconds: number): void
}

function TideTimeline({
  tides,
  selectedId,
  minSeconds,
  onSelect,
  onAdd,
  onResize,
}: TideTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    index: number
    pointerId: number
    startX: number
    startSeconds: number
    currentSeconds: number
    pxPerSec: number
  } | null>(null)
  const [drag, setDrag] = useState<{ index: number; seconds: number } | null>(null)

  const secondsOf = (t: TideNode, index: number): number => {
    if (drag && drag.index === index) return drag.seconds
    const sec = Number.isFinite(t.seconds) ? t.seconds : minSeconds
    return Math.max(minSeconds, sec)
  }
  const total = tides.reduce((n, t, i) => n + secondsOf(t, i), 0)
  let acc = 0
  const ranges = tides.map((t, i) => {
    const seconds = secondsOf(t, i)
    const from = acc
    acc += seconds
    return { from, seconds }
  })

  const startDrag = (e: ReactPointerEvent<HTMLSpanElement>, index: number): void => {
    if (e.button !== 0) return
    // 别让段上的点击选中抢先触发，也别让父层收到拖拽
    e.preventDefault()
    e.stopPropagation()
    const track = trackRef.current
    if (!track) return
    const startSeconds = secondsOf(tides[index]!, index)
    // px/秒：轨道宽度按总秒数均分；拖动过程中这个比例是近似值（总时长也在变），
    // 但位移量很小，手感足够跟手。
    const pxPerSec = track.getBoundingClientRect().width / Math.max(0.001, total)
    dragRef.current = {
      index,
      pointerId: e.pointerId,
      startX: e.clientX,
      startSeconds,
      currentSeconds: startSeconds,
      pxPerSec,
    }
    setDrag({ index, seconds: startSeconds })
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const moveDrag = (e: ReactPointerEvent<HTMLSpanElement>): void => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    e.preventDefault()
    const seconds = Math.max(
      minSeconds,
      Math.round((d.startSeconds + (e.clientX - d.startX) / Math.max(0.001, d.pxPerSec)) * 10) / 10,
    )
    d.currentSeconds = seconds
    setDrag({ index: d.index, seconds })
  }

  const endDrag = (e: ReactPointerEvent<HTMLSpanElement>, commit: boolean): void => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    dragRef.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    if (commit && Math.abs(d.currentSeconds - d.startSeconds) > 1e-6) {
      onResize(d.index, d.currentSeconds)
    }
    setDrag(null)
  }

  // T10.0.10b：潮行是「选中哪一段」的引导条，不是时间进度轴。
  // 只亮被点中的那一段（底部 2px 亮线），其它段一律压暗 ——
  // 不再按「已过去 / 未到」分亮暗；对局 HUD 的那条才走时间进度语义。
  return (
    <div className="spawn-tide-timeline" data-chips="tide">
      <span className="spawn-chip-tag">潮</span>
      <div className="spawn-tide-main">
        <div className="spawn-tide-total" data-role="tide-total" title="当天所有潮的时长之和">
          {fmtSec(total)}s
        </div>
        <div className="spawn-tide-rail">
          <div className={`spawn-tide-track${tides.length === 0 ? ' is-empty' : ''}`} data-role="tide-track" ref={trackRef}>
            {tides.map((t, i) => {
              const { from, seconds } = ranges[i]!
              const selected = t.id === selectedId
              return (
                <div
                  key={t.id}
                  className={`spawn-tide-seg${selected ? ' is-on' : ''}`}
                  data-role="tide-seg"
                  data-chip-id={t.id}
                  data-chip-index={i}
                  data-seconds={round3(seconds)}
                  data-start={round3(from)}
                  style={{
                    width: `${total > 0 ? (seconds / total) * 100 : 0}%`,
                    background: t.color,
                    opacity: selected ? 1 : 0.55,
                    boxShadow: selected ? 'inset 0 -2px 0 0 var(--order)' : 'none',
                  }}
                  title={`${t.name || `第 ${i + 1} 潮`} · ${fmtSec(seconds)}s · ${t.waves.length} 波`}
                  onClick={() => onSelect(i)}
                >
                  <span className="spawn-tide-name">{t.name || `第 ${i + 1} 潮`}</span>
                  <span className="spawn-tide-sec">{fmtSec(seconds)}s</span>
                  <span
                    className="spawn-tide-handle"
                    data-role="tide-handle"
                    data-index={i}
                    title="拖动改这个潮的时长（最小 1 秒）"
                    onPointerDown={(e) => startDrag(e, i)}
                    onPointerMove={moveDrag}
                    onPointerUp={(e) => endDrag(e, true)}
                    onPointerCancel={(e) => endDrag(e, false)}
                  />
                </div>
              )
            })}
          </div>
          <button
            type="button"
            className="spawn-tide-add"
            title="在末尾追加一个新潮（默认 20 秒）"
            onClick={onAdd}
          >
            ＋
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * 十六进制颜色输入：输入过程中不打断，失焦才提交；
 * 非法值恢复成当前颜色。不做取色器（规格明确不要）。
 */
function ColorHex({ value, onChange }: { value: string; onChange(c: string): void }) {
  const [text, setText] = useState(value)
  const focused = useRef(false)

  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])

  const commit = (raw: string): void => {
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) onChange(raw)
    else setText(value)
  }

  return (
    <input
      className="spawn-input spawn-color-hex"
      value={text}
      spellCheck={false}
      maxLength={7}
      title="十六进制颜色（#rrggbb）。改这个潮的主题色，只影响面板。"
      data-tip="十六进制颜色（#rrggbb）。只影响这个潮在面板上的颜色，不改玩家对局里的三色相。"
      onFocus={(e) => {
        focused.current = true
        e.currentTarget.select()
      }}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        if (/^#[0-9a-fA-F]{6}$/.test(raw)) onChange(raw)
      }}
      onBlur={() => {
        focused.current = false
        commit(text.trim())
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
