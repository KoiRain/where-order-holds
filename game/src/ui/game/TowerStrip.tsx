import type { TowerType } from '../../core/part6'
import type { TowerDef } from '../../core/types'

interface Props {
  towers: TowerDef[]
  /** 正在放置的塔 id（null = 没在放置态） */
  placingId: string | null
  energy: number
  onPick(id: string): void
}

/**
 * 塔的几何缩略图：全部用代码画（不用图片）。
 * 直角 = 序：菱形塔身 + 一根炮口 + 淡淡的射程弧。
 * T6.1：生长面板的中心图标也用它，所以抽成导出组件（画法一个字没改）。
 */
export function Thumb({
  name,
  poor,
  kind = 'bolt',
}: {
  name: string
  poor: boolean
  /** T11α-b：资源塔用另一套几何（方口 + 向上跳的矿块），不画炮口 */
  kind?: TowerType
}) {
  const s = 34
  // 序流不够 → 整个图标转红（熵红）。钱不够不是"选错了"，只是买不起。
  // N11：颜色改吃 token（SVG 用 style，var() 才会生效）。
  const hue = poor ? 'var(--danger)' : 'var(--order)'
  const bodyFill = poor
    ? 'color-mix(in srgb, var(--danger) 16%, var(--bg-deep))'
    : 'color-mix(in srgb, var(--order) 10%, var(--bg-deep))'
  return (
    <svg viewBox={`0 0 ${s} ${s}`} className="tower-svg" role="img" aria-label={`${name}示意`}>
      <title>{name}</title>
      <rect width={s} height={s} style={{ fill: 'var(--panel)' }} />
      <circle
        cx={s / 2}
        cy={s / 2}
        r={s * 0.42}
        fill="none"
        style={{ stroke: hue }}
        strokeOpacity="0.16"
      />
      {kind === 'ore' ? (
        <>
          {/* 资源塔：方形塔身 + 井口 + 顶上两块矿（直角 = 序） */}
          <rect
            x={s * 0.24}
            y={s * 0.3}
            width={s * 0.52}
            height={s * 0.44}
            style={{ fill: bodyFill, stroke: hue }}
            strokeWidth="1.2"
          />
          <rect
            x={s * 0.39}
            y={s * 0.42}
            width={s * 0.22}
            height={s * 0.2}
            fill="none"
            style={{ stroke: hue }}
            strokeOpacity="0.7"
          />
          <rect x={s * 0.43} y={s * 0.15} width="3" height="3" style={{ fill: hue }} />
          <rect x={s * 0.55} y={s * 0.2} width="2.2" height="2.2" style={{ fill: hue }} opacity="0.65" />
        </>
      ) : (
        <>
          <path
            d={`M${s / 2} ${s * 0.2} L${s * 0.78} ${s / 2} L${s / 2} ${s * 0.8} L${s * 0.22} ${s / 2} Z`}
            style={{ fill: bodyFill, stroke: hue }}
            strokeWidth="1.2"
          />
          <line
            x1={s / 2}
            y1={s / 2}
            x2={s * 0.9}
            y2={s * 0.3}
            style={{ stroke: hue }}
            strokeWidth="1.2"
          />
          <rect x={s * 0.88} y={s * 0.28} width="2.4" height="2.4" style={{ fill: hue }} />
        </>
      )}
    </svg>
  )
}

/**
 * 局内右侧竖排塔引导条（T5 B1）。
 * 与调试模式的地块引导条同一套：缩略图 + 数字键 + 名称 + 造价，选中的描青边。
 */
export function TowerStrip({ towers, placingId, energy, onPick }: Props) {
  return (
    <div className="tower-strip" role="radiogroup" aria-label="塔">
      <span className="bo-code bo-rack-id" aria-hidden="true">RACK / {String(towers.length).padStart(2, '0')}</span>
      {towers.map((t, i) => {
        const key = t.hotkey || String(i + 1)
        const poor = energy < t.cost
        const on = placingId === t.id
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            title={`${key} · ${t.name} · ${t.cost} 序流${on ? '（再次点击或按 Esc 取消）' : ''}`}
            className={`tower-item${on ? ' is-on' : ''}${poor ? ' is-poor' : ''}`}
            onClick={() => onPick(t.id)}
          >
            <span className="tower-key">{key}</span>
            <Thumb name={t.name} poor={poor} kind={t.type ?? 'bolt'} />
            <span className="tower-name">{t.name}</span>
            <span className="tower-cost">
              <b className="g-num">{t.cost}</b> 序流
            </span>
          </button>
        )
      })}
    </div>
  )
}
