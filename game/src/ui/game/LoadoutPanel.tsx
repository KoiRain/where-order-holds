import { useEffect, useMemo, useRef, useState } from 'react'
import type { LoadoutTemplate, PartDef, Tower, UpgradesData } from '../../core/types'
import { equippedCount, maxDepthForLevel, partById } from '../../core/upgrades'
import { partsForSlotDef } from '../../core/tree94'
import { Thumb } from './TowerStrip'
import { CANVAS_H, CANVAS_W, VIEW_MID_X, VIEW_MID_Y, radialLayout } from './radialLayout'
import { play } from '../../audio/sfx'

interface Props {
  tower: Tower
  data: UpgradesData
  level: number
  energy: number
  stock: Record<string, number>
  used: Record<string, number>
  templates: LoadoutTemplate[]
  lastTemplateId: string | null
  onEquip(key: string, partId: string | null): { ok: boolean; reason: string }
  onCraft(key: string, partId: string): { ok: boolean; reason: string }
  onSaveTemplate(name: string): { ok: boolean; reason: string; templateId?: string }
  onApplyTemplate(templateId: string): { ok: boolean; reason: string; applied?: number }
  onClose(): void
  god?: boolean
  onLevelUp(): { ok: boolean; reason: string }
}

// N11：星级只靠亮度 + 光晕强弱区分（1 星最暗，4 星最亮），色相仍只有序青一类。
const STAR = ['var(--star-1)', 'var(--star-2)', 'var(--star-3)', 'var(--star-4)']
const starColor = (n: number): string => STAR[Math.max(0, Math.min(3, n - 1))]

function effectText(part: PartDef): string {
  return part.desc ?? '无特殊效果'
}

/** T9.4：塔 → 槽 → 槽（递归）。件装在槽里，界面只有件名。 */
export function LoadoutPanel({
  tower,
  data,
  level,
  energy,
  stock,
  used,
  templates,
  lastTemplateId,
  onEquip,
  onCraft,
  onSaveTemplate,
  onApplyTemplate,
  onClose,
  god = false,
  onLevelUp,
}: Props) {
  const [tab, setTab] = useState<string | null>(null)
  const [cursor, setCursor] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [tplName, setTplName] = useState('')
  const [tplMsg, setTplMsg] = useState('')
  const [tplSel, setTplSel] = useState<string | null>(lastTemplateId)
  const [just, setJust] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [rev, setRev] = useState(0)
  const [view, setView] = useState<'info' | 'templates'>('info')
  const [saving, setSaving] = useState(false)
  const fitRef = useRef(0)
  const layout = useMemo(() => radialLayout(data, tower.loadout, level, god), [data, tower.loadout, level, god, rev])
  if (!fitRef.current) fitRef.current = layout.scale
  const viewRef = useRef<HTMLDivElement | null>(null)
  const glowCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const mouseRef = useRef({ x: -999, y: -999 })
  const panRef = useRef({ x: 0, y: 0 })
  const zoomRef = useRef(1)
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const wheelRef = useRef<HTMLDivElement | null>(null)
  const tplInputRef = useRef<HTMLInputElement | null>(null)

  const close = (): void => {
    if (closing) return
    setClosing(true)
    window.setTimeout(onClose, 160)
  }

  const applyView = (): void => {
    const el = viewRef.current
    if (!el) return
    const s = fitRef.current * zoomRef.current
    el.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${s})`
    el.classList.toggle('is-small', s < 0.8)
  }
  useEffect(applyView, [tab])

  // 原生非 passive 滚轮：preventDefault 才拦得住浏览器缩放
  useEffect(() => {
    const el = wheelRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      zoomRef.current = Math.max(0.55, Math.min(2.2, zoomRef.current * (e.deltaY < 0 ? 1.08 : 1 / 1.08)))
      applyView()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 大团鼠标光晕 + 拖尾：canvas rAF，圆心严格贴住光标，不再是一串小点
  useEffect(() => {
    const canvas = glowCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // canvas 不认 CSS 变量，先把序青 token 读成 "r, g, b"（取不到时退回旧值）
    const orderRgb =
      getComputedStyle(document.documentElement).getPropertyValue('--order-rgb').trim() ||
      '127, 230, 255'
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const resize = (): void => {
      canvas.width = Math.floor(window.innerWidth * dpr)
      canvas.height = Math.floor(window.innerHeight * dpr)
      canvas.style.width = `${window.innerWidth}px`
      canvas.style.height = `${window.innerHeight}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)
    const pts = Array.from({ length: 5 }, () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 }))
    let raf = 0
    const tick = (): void => {
      const m = mouseRef.current
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
      let px = m.x
      let py = m.y
      pts.forEach((p, i) => {
        const k = i === 0 ? 0.55 : 0.35
        p.x += (px - p.x) * k
        p.y += (py - p.y) * k
        const r = i === 0 ? 150 : 110 - i * 16
        const a = i === 0 ? 0.11 : 0.05 - i * 0.007
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
        g.addColorStop(0, `rgba(${orderRgb}, ${a})`)
        g.addColorStop(0.45, `rgba(${orderRgb}, ${(a * 0.4).toFixed(3)})`)
        g.addColorStop(1, `rgba(${orderRgb}, 0)`)
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()
        px = p.x
        py = p.y
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  const switchSlot = (dx: number, dy: number): void => {
    const origin =
      (tab ? layout.nodes.find((n) => n.id === tab) : null) ??
      layout.nodes.find((n) => n.kind === 'tower') ??
      null
    if (!origin) return
    let best: (typeof layout.nodes)[number] | null = null
    let bestDist = Infinity
    let bestTheta = Infinity
    for (const n of layout.nodes) {
      if (n.kind !== 'slot' || n.id === tab) continue
      const vx = n.x - origin.x
      const vy = n.y - origin.y
      const len = Math.hypot(vx, vy)
      if (len < 1) continue
      const cos = Math.max(-1, Math.min(1, (vx * dx + vy * dy) / len))
      const theta = (Math.acos(cos) * 180) / Math.PI
      if (theta > 50) continue
      if (len < bestDist - 0.001 || (Math.abs(len - bestDist) <= 0.001 && theta < bestTheta)) {
        best = n
        bestDist = len
        bestTheta = theta
      }
    }
    if (!best) return
    setView('info')
    setTab(best.id)
    setCursor(0)
    setMsg(null)
  }

  useEffect(() => {
    if (!tab) return
    const v = viewRef.current
    const canvas = v?.closest('.lo4-canvas') as HTMLElement | null
    const el = v?.querySelector('.lo4-slot.is-sel') as HTMLElement | null
    if (!v || !canvas || !el) return
    const b = el.getBoundingClientRect()
    const c = canvas.getBoundingClientRect()
    const mx = c.width * 0.15
    const my = c.height * 0.15
    let ddx = 0
    let ddy = 0
    if (b.left < c.left + mx) ddx = c.left + mx - b.left
    else if (b.right > c.right - mx) ddx = c.right - mx - b.right
    if (b.top < c.top + my) ddy = c.top + my - b.top
    else if (b.bottom > c.bottom - my) ddy = c.bottom - my - b.bottom
    if (ddx !== 0 || ddy !== 0) {
      panRef.current.x += ddx
      panRef.current.y += ddy
      applyView()
    }
  }, [tab, rev, level, god])

  useEffect(() => {
    play('open')
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      const openSave = (): void => {
        e.preventDefault()
        e.stopPropagation()
        setSaving(true)
        setView('templates')
        setTab(null)
        setTplMsg('')
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        openSave()
        return
      }
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (saving) setSaving(false)
        else if (tab) setTab(null)
        else close()
        return
      }
      if (e.key === '0') {
        openSave()
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'q') {
        e.preventDefault()
        e.stopPropagation()
        const r = onLevelUp()
        if (r.ok) { setMsg(null); setRev((v) => v + 1) } else setMsg(r.reason)
        return
      }
      if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
        e.preventDefault()
        e.stopPropagation()
        switchSlot(
          k === 'a' ? -1 : k === 'd' ? 1 : 0,
          k === 'w' ? -1 : k === 's' ? 1 : 0,
        )
        return
      }
      if (e.key === 'Enter' && tab && list[cursor]) {
        e.preventDefault()
        if (!list[cursor].check.ok) { setMsg(list[cursor].check.reason); return }
        install(list[cursor].part)
        return
      }
      const n = Number(e.key)
      if (n >= 1 && n <= 9) {
        e.preventDefault()
        if (tab) {
          const item = list[n - 1]
          if (item) {
            if (!item.check.ok) setMsg(item.check.reason)
            else install(item.part)
          }
        } else {
          const slots = layout.nodes.filter((x) => x.kind === 'slot')
          const node = slots[n - 1]
          if (node) {
            setView('info')
            setTab(node.id)
            setCursor(0)
            setMsg(null)
          }
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      play('close')
    }
  }, [tab, view, saving, cursor, rev, layout.nodes, onClose])

  useEffect(() => {
    if (saving) tplInputRef.current?.focus()
  }, [saving])

  const saveTemplate = (): void => {
    const name = tplName.trim()
    if (!name) {
      setTplMsg('先给模板起个名字')
      return
    }
    const r = onSaveTemplate(name)
    if (!r.ok) {
      setTplMsg(r.reason)
      return
    }
    setTplSel(r.templateId ?? null)
    setTplName('')
    setTplMsg('已保存')
    setSaving(false)
  }

  const applyTemplate = (id: string): void => {
    const r = onApplyTemplate(id)
    setTplMsg(r.ok ? `已套到 ${r.applied ?? 0} 座` : r.reason)
    if (r.ok) {
      setTplSel(id)
      setView('info')
    }
  }

  const slot = tab ? layout.nodes.find((n) => n.id === tab) ?? null : null
  const maxDepth = maxDepthForLevel(level)
  const checkPartUi = (part: PartDef): { ok: boolean; reason: string } => {
    if (!god && part.depth > maxDepth) return { ok: false, reason: `需 Lv${part.depth}` }
    const avail = part.isDefault ? 1 : (stock[part.id] ?? 0) - (used[part.id] ?? 0)
    if (avail > 0) return { ok: true, reason: '' }
    if ((stock[part.id] ?? 0) > 0) return { ok: false, reason: '已被占用' }
    if (energy < part.craft.cost) return { ok: false, reason: `序流不足 · 差 ${Math.ceil(part.craft.cost - energy)}` }
    return { ok: true, reason: '' }
  }
  const list = (slot && slot.slotDef ? partsForSlotDef(data, slot.slotDef, slot.depth) : [])
    .map((p) => partById(data, p.id))
    .filter((p): p is PartDef => !!p)
    .map((part) => ({ part, check: checkPartUi(part) }))
    .sort((a, b) => Number(b.check.ok) - Number(a.check.ok))

  const installed = useMemo(() => {
    const ids = Array.from(new Set(Object.values(tower.loadout)))
    return ids.map((id) => partById(data, id)).filter((p): p is PartDef => !!p)
  }, [tower.loadout, data])
  const structurePct = tower.maxStructure > 0 ? Math.round((tower.structure / tower.maxStructure) * 100) : 0

  const install = (part: PartDef): void => {
    if (!tab) return
    const check = checkPartUi(part)
    if (!check.ok) {
      setMsg(check.reason)
      return
    }
    const enough = part.isDefault || (stock[part.id] ?? 0) > (used[part.id] ?? 0)
    const r = enough ? onEquip(tab, part.id) : onCraft(tab, part.id)
    if (!r.ok) {
      setMsg(r.reason)
      return
    }
    setMsg(null)
    setRev((v) => v + 1)
    setJust(tab)
    window.setTimeout(() => setJust(null), 220)
    if (!enough) play('build')
    play('equip')
    if (part.openSlots.length > 0) play('grow')
  }

  return (
    <div className="lo4-layer" onPointerDown={(e) => e.stopPropagation()}>
      <i className="lo4-stars" aria-hidden />
      <div className={`lo4-panel${closing ? ' is-closing' : ''}${tab ? ' is-list' : ''}`} role="dialog" aria-modal="true" aria-label="配件装配台">
        <header className="lo4-head">
          <small className="bo-code">ASSEMBLY / 分线台</small>
          <span className="lo4-status">
            序流 {Math.floor(energy)} · 已装 {equippedCount(tower.loadout)} · Lv{level}
          </span>
          <span className="lo4-title">弹射塔 · 生长</span>
          <button type="button" className="bo-return" onClick={close}>返回战场</button>
        </header>

        <div
          ref={wheelRef}
          className="lo4-canvas"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            dragRef.current = { x: e.clientX, y: e.clientY, px: panRef.current.x, py: panRef.current.y }
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
            setTab(null)
          }}
          onPointerMove={(e) => {
            mouseRef.current = { x: e.clientX, y: e.clientY }
            const d = dragRef.current
            if (!d) return
            panRef.current = {
              x: Math.max(-220, Math.min(220, d.px + e.clientX - d.x)),
              y: Math.max(-180, Math.min(180, d.py + e.clientY - d.y)),
            }
            applyView()
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerLeave={() => {
            dragRef.current = null
            mouseRef.current = { x: -999, y: -999 }
          }}
          onDoubleClick={() => {
            panRef.current = { x: 0, y: 0 }
            zoomRef.current = 1
            applyView()
          }}
        >
          <div ref={viewRef} className="lo4-view" style={{ width: CANVAS_W, height: CANVAS_H }}>
            <svg width={CANVAS_W} height={CANVAS_H} className="lo4-svg" aria-hidden>
              {layout.links.map((l) => {
                const parent = layout.nodes.find((n) => n.id === l.from)
                const child = layout.nodes.find((n) => n.id === l.to)
                const star = parent?.star ?? child?.star ?? 1
                const color = starColor(star)
                const width = Math.max(1, 2.6 - Math.min(3, parent?.depth ?? 0) * 0.5)
                const dur = 2.4 - (star - 1) * 0.35
                return (
                  <g key={`${l.from}-${l.to}`}>
                    <line
                      className="lo4-link"
                      x1={VIEW_MID_X + l.x1}
                      y1={VIEW_MID_Y + l.y1}
                      x2={VIEW_MID_X + l.x2}
                      y2={VIEW_MID_Y + l.y2}
                      vectorEffect="non-scaling-stroke"
                      style={{ stroke: color, strokeWidth: width }}
                    />
                    <line
                      className="lo4-pulse"
                      x1={VIEW_MID_X + l.x1}
                      y1={VIEW_MID_Y + l.y1}
                      x2={VIEW_MID_X + l.x2}
                      y2={VIEW_MID_Y + l.y2}
                      vectorEffect="non-scaling-stroke"
                      style={{ stroke: color, strokeWidth: width, animationDuration: `${dur}s` }}
                    />
                  </g>
                )
              })}
            </svg>
            <button
              type="button"
              className="lo4-tower"
              style={{ left: VIEW_MID_X, top: VIEW_MID_Y }}
              onClick={() => {
                setView('templates')
                setSaving(false)
                setTab(null)
                setTplMsg('')
              }}
              aria-label="模板"
            >
              <Thumb name="弹射塔" poor={false} />
            </button>
            {layout.nodes.map((n) => {
              if (n.kind === 'tower') return null
              const filled = !!n.partId
              return (
                <button
                  key={n.id}
                  type="button"
                  className={`lo4-slot lo4-d${Math.min(2, n.depth)}${filled ? ' is-filled' : ' is-empty'} is-star${n.star ?? 1}${tab === n.id ? ' is-sel' : ''}${just === n.id ? ' is-just' : ''}`}
                  style={{
                    left: VIEW_MID_X + n.x,
                    top: VIEW_MID_Y + n.y,
                    borderColor: filled ? starColor(n.star ?? 1) : undefined,
                    ['--star' as string]: starColor(n.star ?? 1),
                    ['--d' as string]: n.depth,
                    color: filled ? starColor(n.star ?? 1) : undefined,
                  } as React.CSSProperties}
                  onClick={(e) => {
                    e.stopPropagation()
                    setTab(n.id)
                    setMsg(null)
                  }}
                >
                  {filled ? <i className="lo4-aura" aria-hidden /> : null}
                  {filled ? (
                    <span
                      className="lo4-label"
                      style={{
                        color: starColor(n.star ?? 1),
                        fontSize:
                          n.depth <= 1
                            ? n.label.length >= 4
                              ? 17
                              : n.label.length === 3
                                ? 20
                                : 22
                            : n.label.length >= 4
                              ? 11
                              : n.label.length === 3
                                ? 13
                                : 15,
                      }}
                    >
                      {n.label}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <aside className="lo4-list">
          {tab ? (
            <>
              <header className="lo4-side-head">换件</header>
              {god ? <p className="lo4-god">GOD · 等级门槛已关</p> : null}
              {msg ? <p className="lo4-msg">{msg}</p> : null}
              <ul className="lo4-items">
                {list.map(({ part, check }, i) => (
                  <li key={part.id}>
                    <button
                      type="button"
                      className={`lo4-item${check.ok ? '' : ' is-poor'}${cursor === i ? ' is-cur' : ''}`}
                      style={{ [`--i`]: i } as React.CSSProperties}
                      aria-disabled={!check.ok}
                      onMouseEnter={() => setCursor(i)}
                      onClick={() => install(part)}
                    >
                  <span className="lo4-row">
                    <i className="lo4-bar" style={{ background: starColor(part.star) }} />
                    <span className="lo4-name">{part.name}</span>
                    <span className={`lo4-cost${check.ok ? '' : ' is-red'}`}>
                      {part.craft.cost > 0 ? `${part.craft.cost} 序流` : '免费'}
                    </span>
                  </span>
                  <span className="lo4-desc">{effectText(part)}</span>
                  {!check.ok ? <span className="lo4-reason">{check.reason}</span> : null}
                </button>
              </li>
            ))}
              </ul>
            </>
          ) : view === 'templates' ? (
            <div className="lo4-tpls">
              <header className="lo4-side-head">模板</header>
              {saving ? (
                <div className="lo4-save">
                  <input
                    ref={tplInputRef}
                    className="lo4-input"
                    value={tplName}
                    maxLength={16}
                    placeholder="给模板起名"
                    onChange={(e) => setTplName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        saveTemplate()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setSaving(false)
                      }
                    }}
                  />
                  <div className="lo4-save-btns">
                    <button type="button" className="lo4-btn" onClick={saveTemplate}>
                      保存
                    </button>
                    <button type="button" className="lo4-btn" onClick={() => setSaving(false)}>
                      取消
                    </button>
                  </div>
                  {tplMsg ? <p className={`lo4-msg${tplMsg.startsWith('已') ? ' is-ok' : ''}`}>{tplMsg}</p> : null}
                </div>
              ) : (
                <button type="button" className="lo4-save-open" onClick={() => setSaving(true)}>
                  保存当前（0 / Ctrl+S）
                </button>
              )}
              {!saving && tplMsg ? <p className={`lo4-msg${tplMsg.startsWith('已') ? ' is-ok' : ''}`}>{tplMsg}</p> : null}
              <p className="lo4-tpl-hint">点名字套到所有同类塔</p>
              <ul className="lo4-tpl-list">
                {templates.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className={`lo4-tpl-row${tplSel === t.id ? ' is-sel' : ''}`}
                      onClick={() => applyTemplate(t.id)}
                    >
                      {t.name}
                    </button>
                  </li>
                ))}
                {templates.length === 0 ? <li className="lo4-none">还没有模板</li> : null}
              </ul>
              <button type="button" className="lo4-back" onClick={() => setView('info')}>
                返回属性
              </button>
            </div>
          ) : (
            <div className="lo4-info">
              <div className="lo4-info-name">弹射塔</div>
              <div className="lo4-info-lv">
                Lv{level}
                <span>{level >= 4 ? '已满级' : `→ Lv${level + 1} · Q 升级 · ${data.levelCost?.[level] ?? 0} 序流`}</span>
              </div>
              <dl className="lo4-stats">
                <div>
                  <dt>攻击</dt>
                  <dd>{tower.stats.damage.toFixed(1)}</dd>
                </div>
                <div>
                  <dt>攻速</dt>
                  <dd>
                    {tower.stats.interval.toFixed(2)}
                    <span>秒/发</span>
                  </dd>
                </div>
                <div>
                  <dt>射程</dt>
                  <dd>
                    {tower.stats.range.toFixed(1)}
                    <span>格</span>
                  </dd>
                </div>
                <div>
                  <dt>结构</dt>
                  <dd>{structurePct}%</dd>
                </div>
              </dl>
              <div className="lo4-abil">
                <h4>特殊能力</h4>
                {installed.length > 0 ? (
                  <div className="lo4-chips">
                    {installed.map((p) => (
                      <span
                        key={p.id}
                        className="lo4-chip"
                        style={{ borderColor: starColor(p.star), color: starColor(p.star) }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="lo4-none">无</p>
                )}
              </div>
              {tplMsg ? (
                <p className={`lo4-msg${tplMsg.startsWith('已') ? ' is-ok' : ''}`}>{tplMsg}</p>
              ) : null}
              <p className="lo4-tip">点中央塔图标：模板 · 点一个槽：换件</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
