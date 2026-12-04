import { phaseColor } from '../../core/tide'
import type { Ref } from 'react'
import type { TopHudProps } from '../contracts'
import { formatResourceAmount } from './resourceAmount'
import './game.css'
import './hud-resources.css'

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(100, v))
}

function tideSpan(tide: NonNullable<TopHudProps['tide']>): number {
  const last = tide.phases.reduce((max, phase) => Math.max(max, phase.to), 0)
  return tide.total > 0 ? tide.total : Math.max(1, last)
}

function safeInt(v: number): number {
  return Math.max(0, Math.floor(Number.isFinite(v) ? v : 0))
}

function ResourceAmount({ amount }: { amount: number }) {
  const label = formatResourceAmount(amount)
  return label.length > 4 ? <span className="g-hud-resource-wide">{label}</span> : label
}

export function TopHud(props: TopHudProps & { fpsRef?: Ref<HTMLSpanElement> }) {
  const {
    levelIdentity,
    remaining,
    energy,
    stock,
    speed,
    tide,
    day,
    days,
  } = props

  const currentPhase = tide ? tide.phases[tide.phaseIndex] : undefined
  const total = tide ? tideSpan(tide) : 1
  const progress = tide ? clampPct((tide.now / total) * 100) : 0
  const snow = tide?.snow === true
  const count = String(safeInt(remaining))

  return (
    <header
      className="g-hud"
      data-role="hud-level-identity"
      aria-label={`${levelIdentity}；场上 ${safeInt(remaining)} 个熵体`}
    >
      <div className="g-hud-left">
        <div className="g-hud-wave" title={levelIdentity}>
          <span className="g-hud-wave-count">{levelIdentity}</span>
          <span className="g-hud-remaining" title={`场上 ${safeInt(remaining)} 个熵体`}>
            场上 <b className="g-num" style={{ fontSize: `${Math.min(12, 51 / count.length)}px` }}>{count}</b>
          </span>
        </div>

        <div className={`g-hud-tide${snow ? ' g-is-snow' : ''}`}>
          <div className="g-hud-tide-meta">
            {/* T10.2：天数沿用潮汐表这一行；读秒删掉了，进度由下面那条带子表达 */}
            <span className="g-hud-day" title={`第 ${day} 天 / 共 ${days} 天`}>
              第 <b className="g-num">{day}</b>/<b className="g-num">{days}</b> 天
            </span>
            {snow ? (
              <span className="g-hud-phase g-is-snow" aria-hidden>
                ▒▒▒
              </span>
            ) : (
              <span className="g-hud-phase">{currentPhase?.name ?? '未设置潮'}</span>
            )}
          </div>

          {snow ? (
            <div
              className="g-hud-tide-track g-is-snow"
              role="img"
              aria-label="潮汐信号丢失，相位不可读"
            >
              <span className="g-hud-snow" aria-hidden />
            </div>
          ) : (
            <div
              className={`g-hud-tide-track${tide ? '' : ' is-empty'}`}
              role="img"
              aria-label={tide ? `潮汐相位 ${currentPhase?.name ?? '未知'}` : '未设置潮'}
            >
              {tide?.phases.map((phase, index) => {
                const left = clampPct((phase.from / total) * 100)
                const width = clampPct(((phase.to - phase.from) / total) * 100)
                const classes = [
                  'g-hud-seg',
                  index < tide.phaseIndex ? 'g-is-done' : '',
                  index === tide.phaseIndex ? 'g-is-active' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <span
                    key={`${phase.name}-${index}`}
                    className={classes}
                    style={{
                      left: `${left}%`,
                      width: `${width}%`,
                      background: phaseColor(phase, index),
                    }}
                    aria-hidden
                  />
                )
              })}
              {tide ? <span className="g-hud-playhead" style={{ left: `${progress}%` }} aria-hidden /> : null}
            </div>
          )}
        </div>
      </div>

      <div
        className={`g-hud-energy${props.testMode && props.onEditEnergy ? ' is-editable' : ''}`}
        aria-label={props.testMode ? `序流 ${energy}，点击修改` : `序流 ${energy}`}
        role={props.testMode && props.onEditEnergy ? 'button' : undefined}
        tabIndex={props.testMode && props.onEditEnergy ? 0 : undefined}
        title={`序流 ${energy}${props.testMode ? ' · 点击修改' : ''}`}
        onClick={props.testMode ? props.onEditEnergy : undefined}
        onKeyDown={(e) => {
          if (props.testMode && props.onEditEnergy && e.key === 'Enter') {
            e.preventDefault()
            props.onEditEnergy()
          }
        }}
      >
        <span className="g-hud-energy-label">序流</span>
        <b className="g-hud-energy-value g-num"><ResourceAmount amount={energy} /></b>
      </div>

      {/* T11α：序流右边的资源读数。没采到也显示 0，不隐藏（不然玩家以为系统没做） */}
      <div
        className="g-hud-stock"
        aria-label={`基础矿物 ${stock.ore}，高阶矿产 ${stock.rare}`}
      >
        <span className="g-hud-stock-item" title={`基础矿物 ${stock.ore}`}>
          <i className="g-hud-ore-icon is-common" aria-hidden />
          <span className="g-hud-stock-label">基础矿物</span>
          <b className="g-hud-stock-value g-num"><ResourceAmount amount={stock.ore} /></b>
        </span>
        <span className="g-hud-stock-item" title={`高阶矿产 ${stock.rare}`}>
          <i className="g-hud-ore-icon is-rare" aria-hidden />
          <span className="g-hud-stock-label">高阶矿产</span>
          <b className="g-hud-stock-value g-num"><ResourceAmount amount={stock.rare} /></b>
        </span>
      </div>

      <div className="g-hud-actions">
        {props.fpsRef && (
          <span title="最近约四分之一秒内绘制的帧数，折算为每秒" style={{ minWidth: '7ch', whiteSpace: 'nowrap', textAlign: 'right', fontSize: 11 }}>
            <span className="g-num" data-game-fps ref={props.fpsRef}>—</span> FPS
          </span>
        )}
        <button
          type="button"
          className="g-hud-btn g-hud-speed"
          data-sfx-skip
          onClick={props.onCycleSpeed}
          title="切换速度（空格）"
          aria-label={`当前速度 ${speed} 倍，点击切换`}
        >
          <span className="g-num">{speed}</span>×
        </button>
      </div>
    </header>
  )
}
