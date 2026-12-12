import './tool-optics.css'
import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  ORE_ART_GRID,
  ORE_ART_REF,
  eraseOreArtBlocks,
  lineCells,
  oreArtCellAt,
  paintOreArtBlocks,
  type OreArtThickness,
} from '../../game/editor'

interface Props {
  /** 格子下标（存档键） */
  cell: number
  /** 地图上的显示坐标（已含 ox / oy） */
  col: number
  row: number
  /** 地块名，例如「矿产」 */
  tileName: string
  /** 这一格当前的格块；没画过时由父级预填程序生成的结果 */
  blocks: number[]
  /** 面板左上角（视口坐标） */
  pos: { x: number; y: number }
  /** 一次拖动结束才提交一次（撤销栈只记一笔） */
  onCommit(next: number[]): void
  onClear(): void
  onRandom(): void
  onCopy(): void
  onClose(): void
}

type Drag = {
  mode: 'draw' | 'erase'
  /** 上一次经过的小格下标；拖动时用它补线，快速划过也不留缝 */
  last: number
}

const CELL_PX = ORE_ART_REF / ORE_ART_GRID

/**
 * T11α-f · 纹样笔面板。
 *
 * 一张 12×12 的格子（映射到该地块 36×36 参考像素）：
 *   · 左键点 / 拖 = 把经过的格子填上（粗细可选 1 / 2 格）
 *   · 右键点 / 拖 = 擦掉经过的格子
 *   · 松手才提交，撤销栈一次只记一笔
 *
 * 打开时如果这一格还没有手绘数据，父级会把程序生成的结果当作 `blocks`
 * 传进来 —— 所以面板里看到的就是画布上的纹理，改动后才以手绘为准。
 */
export function OreArtPanel({
  cell,
  col,
  row,
  tileName,
  blocks,
  pos,
  onCommit,
  onClear,
  onRandom,
  onCopy,
  onClose,
}: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const workingRef = useRef<number[] | null>(null)
  const thicknessRef = useRef<OreArtThickness>(1)
  const [working, setWorking] = useState<number[] | null>(null)
  const [thickness, setThicknessState] = useState<OreArtThickness>(1)

  const setThickness = (t: OreArtThickness): void => {
    thicknessRef.current = t
    setThicknessState(t)
  }

  const cellAt = (e: ReactPointerEvent<SVGSVGElement>): number => {
    const svg = svgRef.current
    const r = svg?.getBoundingClientRect()
    if (!r || r.width <= 0 || r.height <= 0) return 0
    const x = ((e.clientX - r.left) / r.width) * ORE_ART_REF
    const y = ((e.clientY - r.top) / r.height) * ORE_ART_REF
    return oreArtCellAt(x, y)
  }

  const applyCells = (mode: 'draw' | 'erase', last: number, next: number): number[] => {
    const base = workingRef.current ?? blocks
    const fromX = last % ORE_ART_GRID
    const fromY = Math.floor(last / ORE_ART_GRID)
    const toX = next % ORE_ART_GRID
    const toY = Math.floor(next / ORE_ART_GRID)
    // 快速拖动时浏览器会跳事件：用 Bresenham 把中间经过的格子补齐
    const cells = lineCells(fromX, fromY, toX, toY).map((p) => p.y * ORE_ART_GRID + p.x)
    const out =
      mode === 'erase'
        ? eraseOreArtBlocks(base, cells)
        : paintOreArtBlocks(base, cells, thicknessRef.current)
    workingRef.current = out
    setWorking(out)
    return out
  }

  const endDrag = (): void => {
    if (!dragRef.current) return
    dragRef.current = null
    onCommit(workingRef.current ?? blocks)
    workingRef.current = null
    setWorking(null)
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    e.preventDefault()
    if (e.button !== 0 && e.button !== 2) return
    const at = cellAt(e)
    const mode = e.button === 2 ? 'erase' : 'draw'
    dragRef.current = { mode, last: at }
    workingRef.current = blocks
    applyCells(mode, at, at)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* 测试环境 / 老浏览器没有捕获也没关系 */
    }
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const drag = dragRef.current
    if (!drag) return
    const at = cellAt(e)
    if (at === drag.last) return
    applyCells(drag.mode, drag.last, at)
    drag.last = at
  }

  const onPointerUp = (): void => {
    endDrag()
  }

  const shown = working ?? blocks

  return (
    <div
      className="ore-art-panel"
      data-role="ore-art-panel" data-tool="ore"
      data-cell={cell}
      style={{ left: pos.x, top: pos.y }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="ore-art-head">
        <span className="ore-art-title">
          ({col}, {row}) · {tileName}
        </span>
        <button type="button" className="ore-art-close" aria-label="关闭纹样面板" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="ore-art-thick" role="group" aria-label="笔的粗细">
        <button
          type="button"
          className={thickness === 1 ? 'is-on' : ''}
          aria-pressed={thickness === 1}
          onClick={() => setThickness(1)}
        >
          粗细 1
        </button>
        <button
          type="button"
          className={thickness === 2 ? 'is-on' : ''}
          aria-pressed={thickness === 2}
          onClick={() => setThickness(2)}
        >
          粗细 2
        </button>
      </div>

      <div className="tool-caption">纹样底片 <small>{ORE_ART_GRID} × {ORE_ART_GRID} · 着墨 {shown.length}</small></div>
      <svg
        ref={svgRef}
        className="ore-art-grid"
        viewBox={`0 0 ${ORE_ART_REF} ${ORE_ART_REF}`}
        role="img"
        aria-label={`${tileName}格的纹样编辑区`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <rect className="ore-art-bg" x="0" y="0" width={ORE_ART_REF} height={ORE_ART_REF} />
        {Array.from({ length: ORE_ART_GRID - 1 }, (_, i) => {
          const at = (i + 1) * CELL_PX
          return (
            <g key={i} className="ore-art-gridlines">
              <line x1={at} y1="0" x2={at} y2={ORE_ART_REF} />
              <line x1="0" y1={at} x2={ORE_ART_REF} y2={at} />
            </g>
          )
        })}
        {shown.map((b) => (
          <rect
            key={b}
            className="ore-art-block"
            x={(b % ORE_ART_GRID) * CELL_PX}
            y={Math.floor(b / ORE_ART_GRID) * CELL_PX}
            width={CELL_PX}
            height={CELL_PX}
            shapeRendering="crispEdges"
          />
        ))}
      </svg>

      <div className="ore-art-actions">
        <button type="button" data-destructive onClick={onClear} title="删掉这一格所有手绘块，回到程序生成的样子">
          清空
        </button>
        <button type="button" onClick={onRandom} title="随手塞一段碎条，当个起手">
          随机一段
        </button>
        <button type="button" onClick={onCopy} title={`把这一格复制到地图上所有${tileName}`}>
          复制到同类格
        </button>
        <button type="button" onClick={onClose} title="关闭纹样面板">
          关闭
        </button>
      </div>
    </div>
  )
}
