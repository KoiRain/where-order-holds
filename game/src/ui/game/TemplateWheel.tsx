// T11.11.0：长按 T 的「八分圆盘」模板盘（Terry 定的第 7 条）。
//
//   · 按住 T：圆盘贴着鼠标出现，8 个等分切片；光标所在的切片放大、向外亮起。
//   · 切片有模板 → 显示模板名，颜色取「模板里最高级配件」（多级配件按最低级算）。
//   · 切片空着 → 显示「+」；在空切片上松手 = 给它选一个模板（弹出模板库）。
//   · 已设置的切片：按住 Shift 松手 = 重设；直接松手 = 弹出预览（树结构 + 造价），
//     空格确认、ESC 取消。
//   · 中间的同心圆 = 取消区：在这里松手什么都不弹。
//
// 这个组件自己管长按/松手的时序；宿主只回答「确认之后干什么」和「短按 T 干什么」。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PartTable } from '../../core/part6'
import { PART_RESOURCES, RESOURCE_LABELS, addCost6, partCost6, zeroPartCost, type PartCost } from '../../core/partStock6'
import { occupiedSlots } from '../../core/portableTemplate'
import type { LibraryTemplate } from '../../save/portableTemplates'
import { loadTemplateLibrary } from '../../save/portableTemplates'
import { loadTemplateSlots, saveTemplateSlot, SLOT_COUNT } from './templateSlots'
import { TemplateTreeGraphic } from './PortableTemplatePanel'
import './templateWheel.css'

const R_OUT = 122
const R_IN = 46
/** 按住多久算「长按」（短于此时间是原来的单按 T） */
const HOLD_MS = 240

const STAR_COLOR = (n: number): string => {
  const i = Math.max(1, Math.min(6, n))
  return i <= 3 ? `var(--star-${i})` : `var(--star-${i}-line)`
}

/**
 * 模板的「级」= 模板里最高级的那件配件；一件配件有多级星时按最低级算（Terry 定的）。
 * 没有任何配件 = 1 级（灰青）。
 */
export function templateTier(entry: LibraryTemplate): number {
  let best = 1
  for (const part of Object.values(entry.snapshot.parts)) {
    if (!part.stars.length) continue
    best = Math.max(best, Math.min(...part.stars))
  }
  return best
}

/** 这套模板整套买下来要多少资源（按现行单价，不计库存） */
export function templateCost(entry: LibraryTemplate, table: PartTable): PartCost {
  const cost = zeroPartCost()
  const catalog = new Map(table.parts.map((p) => [p.id, p]))
  const counts = new Map<string, number>()
  for (const [, id] of occupiedSlots(entry.snapshot.asm)) counts.set(id, (counts.get(id) ?? 0) + 1)
  if (entry.snapshot.asm.baseId) counts.set(entry.snapshot.asm.baseId, (counts.get(entry.snapshot.asm.baseId) ?? 0) + 1)
  for (const [id, n] of counts) {
    const part = catalog.get(id)
    if (part) addCost6(cost, partCost6(part), n)
  }
  return cost
}

const costText = (cost: PartCost): string => PART_RESOURCES.map((k) => `${RESOURCE_LABELS[k]} ${cost[k]}`).join(' / ')

/** 第 i 个切片的扇环路径（-90° 起，顺时针 8 等分） */
function slicePath(i: number, out: number, inside: number): string {
  const step = 360 / SLOT_COUNT
  const a0 = (-90 + i * step) * (Math.PI / 180)
  const a1 = (-90 + (i + 1) * step) * (Math.PI / 180)
  const p = (deg: number, r: number): string => `${(Math.cos(deg) * r).toFixed(2)},${(Math.sin(deg) * r).toFixed(2)}`
  const large = step > 180 ? 1 : 0
  return `M ${p(a0, out)} A ${out} ${out} 0 ${large} 1 ${p(a1, out)} L ${p(a1, inside)} A ${inside} ${inside} 0 ${large} 0 ${p(a0, inside)} Z`
}

interface Props {
  table: PartTable
  /** 预览里按空格确认后：宿主决定这件模板怎么落地 */
  onConfirm(entry: LibraryTemplate, slot: number): void
  /** 短按 T：保留宿主原来的行为（例如打开模板列表） */
  onTap?(): void
  /** 圆盘开合通知（宿主要临时屏蔽自己的快捷键） */
  onOpenChange?(open: boolean): void
  /** 完全不接管 T（例如输入框里打字） */
  disabled?: boolean
}

export function TemplateWheel({ table, onConfirm, onTap, onOpenChange, disabled = false }: Props) {
  const [entries, setEntries] = useState<LibraryTemplate[]>([])
  const [slots, setSlots] = useState<(string | null)[]>(() => loadTemplateSlots())
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<number | 'center' | null>(null)
  const [preview, setPreview] = useState<{ entry: LibraryTemplate; slot: number } | null>(null)
  const [picking, setPicking] = useState<number | null>(null)
  const [pickIndex, setPickIndex] = useState(0)

  const cursorRef = useRef({ x: 0, y: 0 })
  const holdRef = useRef<{ timer: number; opened: boolean } | null>(null)
  const openRef = useRef(false)
  openRef.current = open
  const hoverRef = useRef<number | 'center' | null>(null)
  hoverRef.current = hover

  const reload = useCallback(() => {
    try {
      setEntries(loadTemplateLibrary())
      setSlots(loadTemplateSlots())
    } catch {
      setEntries([])
      setSlots(loadTemplateSlots())
    }
  }, [])

  useEffect(() => {
    reload()
    window.addEventListener('storage', reload)
    return () => window.removeEventListener('storage', reload)
  }, [reload])

  const bySlot = useMemo(
    () => slots.map((id) => (id ? entries.find((e) => e.id === id) ?? null : null)),
    [slots, entries],
  )

  const openWheel = useCallback(() => {
    reload()
    setCursor(cursorRef.current)
    setHover(null)
    setOpen(true)
    onOpenChange?.(true)
  }, [reload, onOpenChange])

  const closeWheel = useCallback(() => {
    setOpen(false)
    setHover(null)
    onOpenChange?.(false)
  }, [onOpenChange])

  // 指针位置（圆盘跟着鼠标走；判定切片也用同一份坐标）
  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      cursorRef.current = { x: e.clientX, y: e.clientY }
      if (!openRef.current) return
      setCursor({ x: e.clientX, y: e.clientY })
    }
    window.addEventListener('pointermove', onMove, true)
    return () => window.removeEventListener('pointermove', onMove, true)
  }, [])

  // 切片判定：给顶层的 SVG 用
  const hitTest = useCallback((clientX: number, clientY: number, center: { x: number; y: number }): number | 'center' | null => {
    const dx = clientX - center.x
    const dy = clientY - center.y
    const r = Math.hypot(dx, dy)
    if (r <= R_IN) return 'center'
    if (r > R_OUT + 24) return null
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI
    const rel = (deg + 90 + 360) % 360
    return Math.floor(rel / (360 / SLOT_COUNT)) % SLOT_COUNT
  }, [])

  const resolve = useCallback((shift: boolean) => {
    const index = hoverRef.current
    closeWheel()
    if (index === null || index === 'center') return
    const entry = bySlot[index] ?? null
    if (!entry || shift) {
      // 空位 / Shift 重设：打开模板库挑一个
      setPicking(index)
      setPickIndex(0)
      return
    }
    setPreview({ entry, slot: index })
  }, [bySlot, closeWheel])

  // T 的长按 / 短按
  useEffect(() => {
    if (disabled) return
    const isT = (e: KeyboardEvent): boolean => e.code === 'KeyT' || e.key === 't' || e.key === 'T'
    const typing = (e: Event): boolean => {
      const t = e.target as HTMLElement | null
      return !!t?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!isT(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (typing(e)) return
      if (openRef.current || preview || picking !== null) return
      e.preventDefault()
      e.stopPropagation()
      const timer = window.setTimeout(() => {
        if (holdRef.current) holdRef.current.opened = true
        openWheel()
      }, HOLD_MS)
      holdRef.current = { timer, opened: false }
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (!isT(e)) return
      const hold = holdRef.current
      if (!hold) return
      window.clearTimeout(hold.timer)
      holdRef.current = null
      e.preventDefault()
      e.stopPropagation()
      if (hold.opened) resolve(e.shiftKey)
      else onTap?.()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [disabled, onTap, openWheel, resolve, preview, picking])

  // 预览窗：空格确认、ESC 取消
  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat) return
        const { entry, slot } = preview
        setPreview(null)
        onConfirm(entry, slot)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setPreview(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [preview, onConfirm])

  // 选模板：↑↓ 选、回车/点击确定、ESC 取消
  useEffect(() => {
    if (picking === null) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setPicking(null)
        return
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        setPickIndex((i) => Math.max(0, Math.min(entries.length - 1, i + delta)))
        return
      }
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault()
        e.stopPropagation()
        const pick = entries[pickIndex]
        if (!pick) return
        setSlots(saveTemplateSlot(picking, pick.id))
        setPicking(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picking, entries, pickIndex])

  const hoverEntry = typeof hover === 'number' ? bySlot[hover] ?? null : null

  return (
    <>
      {open ? (
        <div className="tw-layer" role="dialog" aria-label="模板盘">
          <svg
            className="tw-wheel"
            width={R_OUT * 2 + 40}
            height={R_OUT * 2 + 40}
            viewBox={`${-R_OUT - 20} ${-R_OUT - 20} ${R_OUT * 2 + 40} ${R_OUT * 2 + 40}`}
            style={{ left: cursor.x, top: cursor.y }}
            onPointerMove={(e) => setHover(hitTest(e.clientX, e.clientY, cursor))}
          >
            {Array.from({ length: SLOT_COUNT }, (_, i) => {
              const entry = bySlot[i]
              const on = hover === i
              const color = entry ? STAR_COLOR(templateTier(entry)) : 'var(--star-empty)'
              const step = 360 / SLOT_COUNT
              const mid = (-90 + i * step + step / 2) * (Math.PI / 180)
              const push = on ? 7 : 0
              return (
                <g
                  key={i}
                  className={`tw-slice${on ? ' is-on' : ''}${entry ? '' : ' is-empty'}`}
                  transform={`translate(${(Math.cos(mid) * push).toFixed(2)} ${(Math.sin(mid) * push).toFixed(2)})`}
                >
                  <path d={slicePath(i, R_OUT, R_IN)} style={{ stroke: color, fill: on ? 'var(--tw-on-fill)' : 'var(--tw-fill)' }} />
                  <text
                    className="tw-label"
                    x={Math.cos(mid) * (R_OUT + R_IN) / 2}
                    y={Math.sin(mid) * (R_OUT + R_IN) / 2 + 4}
                    textAnchor="middle"
                    style={{ fill: entry ? color : 'var(--muted-foreground)' }}
                  >
                    {entry ? (entry.snapshot.name.length > 5 ? `${entry.snapshot.name.slice(0, 4)}…` : entry.snapshot.name) : '＋'}
                  </text>
                </g>
              )
            })}
            <circle className={`tw-core${hover === 'center' ? ' is-on' : ''}`} r={R_IN - 6} />
            <text className="tw-core-label" y={4} textAnchor="middle">取消</text>
          </svg>
          {hoverEntry ? (
            <div className="tw-hint" style={{ left: cursor.x + R_OUT + 26, top: cursor.y - 16 }}>
              {hoverEntry.snapshot.name} · {hoverEntry.snapshot.tower === 'ore' ? '资源塔' : '弹射塔'} Lv{hoverEntry.snapshot.level}
            </div>
          ) : null}
        </div>
      ) : null}

      {preview ? (
        <div className="tw-mask" role="dialog" aria-label="模板预览">
          <div className="tw-preview">
            <header>
              <b>{preview.entry.snapshot.name}</b>
              <small>
                {preview.entry.snapshot.tower === 'ore' ? '资源塔' : '弹射塔'} · Lv{preview.entry.snapshot.level} · {preview.entry.format}
              </small>
            </header>
            <div className="tw-preview-body">
              <div className="tw-graphic">
                <TemplateTreeGraphic entry={preview.entry} table={table} />
              </div>
              <dl className="tw-stats">
                <dt>造价</dt>
                <dd>{costText(templateCost(preview.entry, table))}</dd>
                <dt>配件</dt>
                <dd>{Object.keys(preview.entry.snapshot.parts).length} 种</dd>
                <dt>最高级</dt>
                <dd style={{ color: STAR_COLOR(templateTier(preview.entry)) }}>{templateTier(preview.entry)} 级</dd>
              </dl>
            </div>
            <footer>
              <span>空格 / 回车 确认 · ESC 取消</span>
              <div>
                <button type="button" onClick={() => setPreview(null)}>取消</button>
                <button type="button" className="tw-ok" onClick={() => { const p = preview; setPreview(null); onConfirm(p.entry, p.slot) }}>确认</button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}

      {picking !== null ? (
        <div className="tw-mask" role="dialog" aria-label="选择模板">
          <div className="tw-picker">
            <header>
              <b>给第 {picking + 1} 格选模板</b>
              <small>{entries.length} 条在本机模板库</small>
            </header>
            <div className="tw-picker-list">
              {entries.length === 0 ? <p className="tw-dim">本机模板库是空的：先在图编里存一套升级树。</p> : null}
              {entries.map((entry, i) => (
                <button
                  type="button"
                  key={entry.id}
                  className={i === pickIndex ? 'is-on' : ''}
                  onMouseEnter={() => setPickIndex(i)}
                  onClick={() => { setSlots(saveTemplateSlot(picking, entry.id)); setPicking(null) }}
                >
                  <i style={{ background: STAR_COLOR(templateTier(entry)) }} aria-hidden />
                  <span>{entry.snapshot.name}</span>
                  <small>{entry.snapshot.tower === 'ore' ? '资源塔' : '弹射塔'} · Lv{entry.snapshot.level}</small>
                </button>
              ))}
            </div>
            <footer>
              <span>↑↓ 选 · 回车确定 · ESC 取消</span>
              {slots[picking] ? (
                <button type="button" onClick={() => { setSlots(saveTemplateSlot(picking, null)); setPicking(null) }}>清空这一格</button>
              ) : null}
            </footer>
          </div>
        </div>
      ) : null}
    </>
  )
}
