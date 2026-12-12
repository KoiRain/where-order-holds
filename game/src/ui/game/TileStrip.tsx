import { BRUSHES, type BrushId } from '../../game/editor'

/** 图编底部地块条的两段。数字键按**段内**序号算，不按内部笔刷 id 算。 */
export type TileSectionId = 'map' | 'play'

export interface TileSectionDef {
  id: TileSectionId
  label: string
  /** 段内顺序 = 数字键 1、2、3…；这里存的是内部笔刷 id（存档兼容，不许改） */
  brushes: BrushId[]
}

export const TILE_SECTIONS: TileSectionDef[] = [
  { id: 'map', label: '地图搭建', brushes: [1, 2, 6, 7, 9, 10] },
  { id: 'play', label: '功能玩法', brushes: [3, 4, 5, 8] },
]

/** 某个笔刷属于哪一段（点格子 / 数字键选笔刷时用它同步当前段） */
export function sectionOfBrush(id: BrushId): TileSectionId {
  return TILE_SECTIONS.find((s) => s.brushes.includes(id))?.id ?? 'map'
}

/** 笔刷在段内的第几颗（0 起）；不在该段返回 -1 */
export function brushIndexOf(section: TileSectionId, id: BrushId): number {
  return TILE_SECTIONS.find((s) => s.id === section)?.brushes.indexOf(id) ?? -1
}

/** 段内数字键 → 笔刷。越界（如功能玩法段按 5）返回 null，不报错。 */
export function brushForKey(section: TileSectionId, key: number): BrushId | null {
  if (!Number.isInteger(key) || key < 1) return null
  return TILE_SECTIONS.find((s) => s.id === section)?.brushes[key - 1] ?? null
}

interface Props {
  brush: BrushId
  /** 当前段：只影响数字键的作用域与段首淡亮，不改已选中的笔刷 */
  section: TileSectionId
  /** 当前段里被键盘光标点亮的第几颗（0 起）；Tab 切段后回 0 */
  cursor: number
  onPick(id: BrushId): void
  /** 点上方页签切段 */
  onSection(id: TileSectionId): void
}

/**
 * 色板引用 N01 token（不再写裸色值）；色相仍只有灰 / 序青 / 熵红三组。
 * 地形明度与画布保持一致；SVG 用 style 而不是属性，才能吃到 var(--…)。
 */
const C = {
  normal: 'var(--panel-4)',
  /** 路面亮灰（T5.1：比普通地块更亮，拉开明度差） */
  path: 'var(--line-soft)',
  pathDot: 'var(--gray-400)',
  dirt: 'color-mix(in srgb, var(--danger) 22%, var(--bg-deep))',
  dirtSpeck: 'color-mix(in srgb, var(--danger) 48%, var(--bg-deep))',
  /** 刷怪点的亮红（画布上就是 --danger-strong） */
  spawn: 'var(--danger-strong)',
  order: 'var(--order)',
  /** T11α：矿地块 = 普通灰底 + 序青纹样 */
  oreDot: 'color-mix(in srgb, var(--order) 70%, transparent)',
  oreStripe: 'color-mix(in srgb, var(--order) 75%, transparent)',
  wallFill: 'var(--panel-2)',
  wallLine: 'var(--gray-600)',
  /** 岔口：原来的绿并入序青，守住全屏 3 色相 */
  branch: 'var(--order)',
  empty: 'var(--line-soft)',
}

const S = 30

/** 每种地块的缩略纹理：和画布上的画法对齐，让玩家一眼认出哪一种 */
function Swatch({ id }: { id: BrushId }) {
  const s = S

  if (id === 1)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.normal }} />
      </svg>
    )

  // 路面：亮灰底 + 四个点（与画布同款碎石纹理）
  if (id === 2)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.path }} />
        <rect x="6" y="7" width="2" height="2" style={{ fill: C.pathDot }} />
        <rect x="17" y="11" width="2" height="2" style={{ fill: C.pathDot }} />
        <rect x="11" y="18" width="2" height="2" style={{ fill: C.pathDot }} />
        <rect x="21" y="22" width="2" height="2" style={{ fill: C.pathDot }} />
      </svg>
    )

  if (id === 3)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.dirt }} />
        <rect x="7" y="8" width="2" height="2" style={{ fill: C.dirtSpeck }} />
        <rect x="18" y="5" width="2" height="2" style={{ fill: C.dirtSpeck }} />
        <rect x="11" y="17" width="2" height="2" style={{ fill: C.dirtSpeck }} />
        <rect x="21" y="20" width="2" height="2" style={{ fill: C.dirtSpeck }} />
        <rect x="5" y="23" width="2" height="2" style={{ fill: C.dirtSpeck }} />
      </svg>
    )

  // 刷怪点：暗红底 + 亮红外框 + 四角刻痕 + 中心空心方块 + 中心实点（与画布完全一致）
  if (id === 4) {
    const k = 6
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.dirt }} />
        <rect
          x="1"
          y="1"
          width={s - 2}
          height={s - 2}
          fill="none"
          style={{ stroke: C.spawn }}
          strokeWidth="1.2"
        />
        {/* 四角刻痕：每角一横一竖 */}
        <path
          d={`M1 ${1 + k} V1 H${1 + k} M${s - 1 - k} 1 H${s - 1} V${1 + k}
              M1 ${s - 1 - k} V${s - 1} H${1 + k} M${s - 1 - k} ${s - 1} H${s - 1} V${s - 1 - k}`}
          style={{ stroke: C.spawn }}
          strokeWidth="1.5"
          fill="none"
        />
        <rect
          x={s / 2 - 4}
          y={s / 2 - 4}
          width="8"
          height="8"
          fill="none"
          style={{ stroke: C.spawn }}
          strokeWidth="1.1"
        />
        <rect x={s / 2 - 1} y={s / 2 - 1} width="2" height="2" style={{ fill: C.spawn }} />
      </svg>
    )
  }

  // 序锚：路面亮灰底（不压暗）→ 双菱形 + 中心实点（画法与画布完全一致）
  if (id === 5)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.path }} />
        <path
          d={`M${s / 2} 2.5 L${s - 2.5} ${s / 2} L${s / 2} ${s - 2.5} L2.5 ${s / 2} Z`}
          style={{ fill: C.order, fillOpacity: 0.08, stroke: C.order }}
          strokeWidth="1.3"
        />
        <path
          d={`M${s / 2} ${s / 2 - 5.5} L${s / 2 + 5.5} ${s / 2} L${s / 2} ${s / 2 + 5.5} L${s / 2 - 5.5} ${s / 2} Z`}
          fill="none"
          style={{ stroke: C.order }}
          strokeOpacity="0.45"
          strokeWidth="1"
        />
        <rect x={s / 2 - 1.5} y={s / 2 - 1.5} width="3" height="3" style={{ fill: C.order }} />
      </svg>
    )

  if (id === 6)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} fill="transparent" />
        <rect
          x="2.5"
          y="2.5"
          width={s - 5}
          height={s - 5}
          fill="none"
          style={{ stroke: C.empty }}
          strokeDasharray="3 3"
        />
      </svg>
    )

  if (id === 7)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.wallFill }} />
        <path
          d={`M7 7 L${s - 7} ${s - 7} M${s - 7} 7 L7 ${s - 7}`}
          style={{ stroke: C.wallLine }}
          strokeWidth="1.4"
        />
      </svg>
    )

  // T11α 矿产：普通灰底 + 五个序青小点（与画布同款）
  if (id === 9)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.normal }} />
        <rect x="6" y="7" width="2" height="2" style={{ fill: C.oreDot }} />
        <rect x="17" y="10" width="2" height="2" style={{ fill: C.oreDot }} />
        <rect x="11" y="17" width="2" height="2" style={{ fill: C.oreDot }} />
        <rect x="21" y="22" width="2" height="2" style={{ fill: C.oreDot }} />
        <rect x="5" y="24" width="2" height="2" style={{ fill: C.oreDot }} />
      </svg>
    )

  // T11α 矿脉：同一灰底 + 三道横向序青条（上下叠、粗细不等，和画布一致）
  if (id === 10)
    return (
      <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
        <rect width={s} height={s} style={{ fill: C.normal }} />
        <rect x="4" y="6" width="9" height="2" style={{ fill: C.oreStripe }} />
        <rect x="17" y="13" width="11" height="2" style={{ fill: C.oreStripe }} />
        <rect x="7" y="21" width="8" height="2" style={{ fill: C.oreStripe }} />
        <rect x="21" y="27" width="7" height="2" style={{ fill: C.oreStripe }} />
      </svg>
    )

  // 岔口：一道门分两路
  return (
    <svg viewBox={`0 0 ${s} ${s}`} className="tile-svg">
      <rect width={s} height={s} style={{ fill: C.wallFill }} />
      <path
        d={`M6 ${s / 2} H14 M14 ${s / 2} L24 8 M14 ${s / 2} L24 ${s - 8}`}
        style={{ stroke: C.branch }}
        strokeWidth="1.4"
        fill="none"
      />
      <circle cx="24" cy="8" r="2" style={{ fill: C.branch }} />
      <circle cx="24" cy={s - 8} r="2" style={{ fill: C.branch }} />
    </svg>
  )
}

const BRUSH_BY_ID = new Map(BRUSHES.map((b) => [b.id, b]))

/**
 * 编辑器底部的地块引导条：纹理 + 编号 + 名字，点一下切换笔刷。
 *
 * T11α-d：分成「地图搭建」「功能玩法」两段，段内角标各从 1 排号。
 * 角标只是界面编号，内部笔刷 id / 存档不受影响。
 */
export function TileStrip({ brush, section, cursor, onPick, onSection }: Props) {
  const active = TILE_SECTIONS.find((s) => s.id === section) ?? TILE_SECTIONS[0]!
  return (
    <div className="tile-strip" aria-label="地块工具" role="region">
      {/* T11α-j：两段做成框上方的横页签，点一下换下方那一排地块 */}
      <div className="tile-tabs" role="tablist" aria-label="地块分组">
        {TILE_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            role="tab"
            aria-selected={section === sec.id}
            data-tab={sec.id}
            className={`tile-tab${section === sec.id ? ' is-on' : ''}`}
            onClick={() => onSection(sec.id)}
          >
            {sec.label}
          </button>
        ))}
      </div>
      <div
        className="tile-row"
        role="radiogroup"
        aria-label={active.label}
        data-section={active.id}
      >
        {active.brushes.map((id, i) => {
            const b = BRUSH_BY_ID.get(id)
            if (!b) return null
            const on = brush === id
            const lit = section === active.id && cursor === i
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${b.name}，${active.label}第 ${i + 1} 键`}
                title={b.hint}
                className={`tile-item${on ? ' is-on' : ''}`}
                onClick={() => onPick(id)}
              >
                <span className="tile-swatch">
                  <Swatch id={id} />
                  <span className={`tile-key${lit ? ' is-cursor' : ''}`}>{i + 1}</span>
                </span>
                <span className="tile-name">{b.name}</span>
              </button>
            )
        })}
      </div>
    </div>
  )
}
