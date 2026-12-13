import './tool-optics.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { BrushId } from '../../game/editor'
import { TunablesPanel, type TunablesPanelProps } from './TunablesPanel'
import {
  loadTunePanel,
  loadTunePrefs,
  saveTunePanel,
  saveTunePrefs,
  type TunePanelBox,
  type TunePanelPrefs,
} from './tunablesStore'

interface Props {
  balance: TunablesPanelProps['balance']
  anchor: TunablesPanelProps['anchor']
  allowGlobalAttributes: boolean
  brush: BrushId
  errors: string[]
  canFinish: boolean
  canUndo: boolean
  /** Ctrl 选区正在拉的矩形 */
  sel: { x0: number; y0: number; x1: number; y1: number } | null
  /** T11α-e：纹样笔是否激活（激活时地块笔刷暂时失效） */
  pattern: boolean
  onTogglePattern(): void
  onBrush(id: BrushId): void
  onUndo(): void
  onFit(): void
  onExport(): void
  onImport(file: File): void
  onWorkshop(): void
  onPublish(): void
  onCancel(): void
  onDone(): void
  /**
   * 调试中心的折叠入口（折叠后就在这一行里，是个可拖的芯片）。
   *
   * 拖动交给父层统一处理：要在"窗口 ↔ 字块"之间实时切换，
   * 子组件自己管会断（切过去时这个组件就没了）。
   */
  /** 属性控制器（游戏属性窗口）的开合：父层 ESC 排序用 */
  onTuneApi?(api: { isOpen(): boolean; collapse(): void }): void
  panel: {
    collapsed: boolean
    /** 按下芯片：开始拖动会话（离开引导条就变回窗口）。传原生事件 */
    onDragStart(e: PointerEvent): void
    /** 点一下芯片：原地把窗口要回来（拖不动也一定能回来） */
    onExpand(): void
  }
}

/** 手势速查：全部塞进一个 ? 的悬停提示，不再占一整条横栏 */
const GESTURES = [
  '左键铺设 · 右键擦除，可拖动连画',
  'Shift+左键 / 中键 平移',
  '按住 Ctrl 显示网格 · Ctrl+左/右键两点填充 · 触控板双指平移',
  '滚轮 / 加减号 / 双指捏合 缩放',
  '数字 1-6 / 1-4 换笔刷（Tab 切段）· X 删塔 · Z 撤销',
].join('\n')

/**
 * 调试模式顶部的**操作条**（只有按钮，没有引导文字）。
 *
 * 原来这里有一条「调试模式」标题 + 一排笔刷 + 一整行手势说明。
 * 笔刷已经集成到底部的地块引导条（带纹理缩略图），说明改成 ? 的悬停提示，
 * 所以这里只留真正需要点的东西。
 */
export function MapEditorBar({
  balance,
  anchor,
  allowGlobalAttributes,
  errors,
  canFinish,
  canUndo,
  sel,
  pattern,
  onTogglePattern,
  onUndo,
  onFit,
  onExport,
  onImport,
  onWorkshop,
  onPublish,
  onCancel,
  onDone,
  panel,
  onTuneApi,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null)

  // ---------------------------------------------------------- 游戏属性控制器窗口
  //
  // 和调试中心一样：窗口 / 字块两种形态，拖到顶部引导条上立刻收起，
  // 把字块拖下来立刻变回窗口。位置与外观单独存一份键，互不打架。
  const [tuneBox, setTuneBox] = useState<TunePanelBox>(() => {
    const p = loadTunePanel()
    return p ? { x: p.x, y: p.y, w: p.w, h: p.h } : { x: 12, y: 92, w: 560 }
  })
  const [tuneCollapsed, setTuneCollapsed] = useState(() => loadTunePanel()?.collapsed === true)
  const [tunePrefs, setTunePrefs] = useState<TunePanelPrefs>(() => loadTunePrefs())
  const tuneBoxRef = useRef(tuneBox)
  tuneBoxRef.current = tuneBox
  const tuneCollapsedRef = useRef(tuneCollapsed)
  tuneCollapsedRef.current = tuneCollapsed
  useEffect(() => {
    onTuneApi?.({ isOpen: () => !tuneCollapsedRef.current, collapse: () => setTuneCollapsed(true) })
  }, [onTuneApi])

  const dragRef = useRef<{
    kind: 'window' | 'chip'
    offX: number
    offY: number
    moved: boolean
  } | null>(null)

  const barBottom = (): number => {
    const row = document.querySelector('.g-editor-row')
    return row ? row.getBoundingClientRect().bottom : 56
  }

  const persistTune = useCallback((): void => {
    saveTunePanel({ ...tuneBoxRef.current, collapsed: tuneCollapsedRef.current })
  }, [])

  const startTuneDrag = useCallback((e: PointerEvent, kind: 'window' | 'chip'): void => {
    if (e.button !== 0) return
    const b = tuneBoxRef.current
    dragRef.current = {
      kind,
      offX: kind === 'window' ? e.clientX - b.x : Math.min(90, (b.w ?? 560) / 2),
      offY: kind === 'window' ? e.clientY - b.y : 14,
      moved: false,
    }
  }, [])

  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      const d = dragRef.current
      if (!d) return
      d.moved = true
      const bottom = barBottom()
      if (d.kind === 'window') {
        const nx = Math.max(0, Math.min(window.innerWidth - 220, e.clientX - d.offX))
        const ny = Math.max(0, Math.min(window.innerHeight - 70, e.clientY - d.offY))
        if (ny <= bottom) {
          d.kind = 'chip'
          setTuneBox((b) => ({ ...b, x: nx, y: ny }))
          setTuneCollapsed(true)
          tuneCollapsedRef.current = true
          return
        }
        setTuneBox((b) => ({ ...b, x: nx, y: ny }))
      } else if (e.clientY > bottom) {
        d.kind = 'window'
        d.offX = Math.min(90, (tuneBoxRef.current.w ?? 560) / 2)
        d.offY = 14
        setTuneCollapsed(false)
        tuneCollapsedRef.current = false
        setTuneBox((b) => ({
          ...b,
          x: Math.max(0, Math.min(window.innerWidth - 220, e.clientX - d.offX)),
          y: Math.max(0, Math.min(window.innerHeight - 70, e.clientY - d.offY)),
        }))
      }
    }
    const onUp = (): void => {
      const d = dragRef.current
      dragRef.current = null
      if (d && d.kind === 'chip' && !d.moved) {
        setTuneCollapsed(false)
        tuneCollapsedRef.current = false
      }
      persistTune()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [persistTune])

  const updateTuneBox = useCallback((patch: Partial<TunePanelBox>): void => {
    const next = { ...tuneBoxRef.current, ...patch }
    tuneBoxRef.current = next
    setTuneBox(next)
    saveTunePanel({ ...next, collapsed: tuneCollapsedRef.current })
  }, [])

  const updateTunePrefs = useCallback((patch: Partial<TunePanelPrefs>): void => {
    setTunePrefs((cur) => {
      const next = { ...cur, ...patch }
      saveTunePrefs(next)
      return next
    })
  }, [])

  const collapseTune = useCallback(
    (v: boolean): void => {
      setTuneCollapsed(v)
      tuneCollapsedRef.current = v
      persistTune()
    },
    [persistTune],
  )

  return (
    <>
    <div data-tool="map" className="g-editor" role="region" aria-label="调试模式操作">
      <div className="g-editor-row">
        <b className="tool-index">图编</b>
        <span className="g-editor-help" title={GESTURES} aria-label="操作说明">
          ?
        </span>
        <button
          type="button"
          className={`g-editor-pattern${pattern ? ' is-on' : ''}`}
          aria-pressed={pattern}
          onClick={onTogglePattern}
          title="纹样笔（P）：点一格矿产 / 矿脉，亲手摆那几段短线"
        >
          纹样
        </button>
        <button type="button" onClick={onUndo} disabled={!canUndo} title="撤销上一步（Z）">
          撤销
        </button>
        <button type="button" onClick={onFit} title="把整张图放回视口">
          全图
        </button>
        <button type="button" onClick={onExport} title="导出整张本地图：地块、刷怪点、岔口、矿脉纹样、天潮波批与敌人排程">
          导出整图
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} title="导入整图文件（地图 + 刷怪 + 排程）；改动立刻保存">
          导入整图
        </button>
        <button type="button" onClick={onWorkshop} title="地图工坊：浏览别人上传的图，一键下载到本关">
          工坊
        </button>
        <button type="button" onClick={onPublish} title="把当前这关的地图 + 刷怪 + 排程投稿到工坊（全自动校验）">
          投稿
        </button>

        {panel.collapsed ? (
          <button
            type="button"
            className="g-panel-chip"
            title="调试中心已收进引导条 · 按住往下拖就变回窗口"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              // 拖动会话由父层统一处理（离开引导条即变回窗口）
              panel.onDragStart(e.nativeEvent)
            }}
            onClick={() => panel.onExpand()}
          >
            <span className="g-panel-chip-grip" aria-hidden>
              ⠿
            </span>
            调试中心
          </button>
        ) : null}

        {allowGlobalAttributes && tuneCollapsed ? (
          <button
            type="button"
            className="g-panel-chip-tune"
            title="游戏属性控制器已收进引导条 · 按住往下拖就变回窗口"
            aria-label="游戏属性控制器（收起）"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              startTuneDrag(e.nativeEvent, 'chip')
            }}
            onClick={() => collapseTune(false)}
          >
            <span className="g-panel-chip-grip" aria-hidden>
              ⠿
            </span>
            游戏属性控制器
          </button>
        ) : null}

        {sel ? (
          <span className="g-editor-sel" title="按住 Ctrl 点击两个角，第二次左键填充、右键擦除">
            {sel.x1 - sel.x0 + 1} × {sel.y1 - sel.y0 + 1}
          </span>
        ) : null}

        {errors.length > 0 ? (
          <span className="g-editor-errors" title="通路校验没通过，先修好才能完成">
            {errors.join(' · ')}
          </span>
        ) : (
          <span className="g-editor-ok" title="每个刷怪点都能走到序锚">
            通路通过
          </span>
        )}

        <span className="g-editor-spacer" />

        <button type="button" onClick={onCancel} title="保留草稿并回到对局">
          取消
        </button>
        <button type="button" className="g-editor-done" disabled={!canFinish} onClick={onDone} title="回到对局（改动已实时保存）">
          完成
        </button>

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
    </div>

    {allowGlobalAttributes && <TunablesPanel
      balance={balance}
      anchor={anchor}
      collapsed={tuneCollapsed}
      onCollapse={collapseTune}
      box={tuneBox}
      onBox={updateTuneBox}
      prefs={tunePrefs}
      onPrefs={updateTunePrefs}
      onDragStart={(e) => startTuneDrag(e, 'window')}
    />}
    </>
  )
}
