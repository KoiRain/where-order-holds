import type { ReactNode } from 'react'
import type {
  AnchorInfoView,
  EnemyInfoView,
  InfoPopupProps,
  TowerInfoView,
} from '../contracts'

const num = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '0.0')
const two = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '0.00')
const whole = (v: number): string => String(Math.round(Number.isFinite(v) ? v : 0))
const fractionPercent = (v: number): string =>
  `${Math.round((Number.isFinite(v) ? v : 0) * 100)}%`
const signedFractionPercent = (v: number): string => {
  const n = Math.round((Number.isFinite(v) ? v : 0) * 100)
  return `${n >= 0 ? '+' : '−'}${Math.abs(n)}%`
}
const clamp = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0

function Stat({
  label,
  children,
  wide = false,
}: {
  label: string
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div className={`g-stat${wide ? ' g-stat-wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function TowerBody({ view }: { view: TowerInfoView }) {
  const ratio =
    view.maxStructure > 0 ? clamp((view.structure / view.maxStructure) * 100) : 0
  const hurt = ratio <= 35

  return (
    <section className="g-popup-section" aria-label="属性">
      <h3 className="g-popup-label">属性</h3>
      <dl className="g-stats">
        <Stat label="等级">
          <span className="g-num">Lv{view.level}</span>
          <span className="g-unit">
            {view.level >= (view.maxLevel ?? 4)
              ? `Lv${view.maxLevel ?? 4} 已满`
              : `Lv${view.level} → Lv${view.level + 1} · Q 升级`}
          </span>
        </Stat>
        <Stat label="攻击">
          <span className="g-num">{num(view.attack)}</span>
        </Stat>
        <Stat label="攻速">
          <span className="g-num">{two(view.interval)}</span>
          <span className="g-unit">秒/发</span>
        </Stat>
        <Stat label="射程">
          <span className="g-num">{num(view.range)}</span>
          <span className="g-unit">格</span>
        </Stat>
        <Stat label="结构完整度" wide>
          <span className="g-stat-main">
            <span className={`g-num${hurt ? ' g-is-danger' : ''}`}>{Math.round(ratio)}%</span>
          </span>
          <span className={`g-minibar${hurt ? ' g-is-danger' : ''}`} aria-hidden>
            <i style={{ width: `${ratio}%` }} />
          </span>
        </Stat>
      </dl>
    </section>
  )
}

function AnchorBody({ view }: { view: AnchorInfoView }) {
  const infinite = view.maxIntegrity < 0
  // T5：上限不再固定 100，濒危按比例算
  const hpRatio = infinite ? 1 : view.maxIntegrity > 0 ? view.integrity / view.maxIntegrity : 0
  const critical = !infinite && hpRatio <= 0.3
  const hpLine = infinite ? '∞' : `${Math.round(view.integrity)} / ${Math.round(view.maxIntegrity)}`
  const wellHot = view.concentration > 1.35
  const hpHot = view.hpBonus > 0.06

  return (
    <section className="g-popup-section" aria-label="序锚读数">
      <h3 className="g-popup-label">本局读数</h3>
      <dl className="g-rows">
        <div className="g-row">
          <dt>棱晶完整度</dt>
          <dd className={`g-num${critical ? ' g-is-danger' : ''}`} title={infinite ? '调试命令把上限设成了无限' : '当前 / 上限'}>
            {hpLine}
          </dd>
        </div>
        <div className="g-row">
          <dt>序锚受击</dt>
          <dd className="g-num">{whole(view.anchorHits)}</dd>
        </div>
        <div className="g-row">
          <dt>井浓度</dt>
          <dd className={`g-num${wellHot ? ' g-is-warn' : ''}`}>
            {fractionPercent(view.concentration)}
          </dd>
        </div>
        <div className="g-row">
          <dt>敌血加成</dt>
          <dd className={`g-num${hpHot ? ' g-is-warn' : ''}`}>
            {signedFractionPercent(view.hpBonus)}
          </dd>
        </div>
        <div className="g-row">
          <dt>场上熵体</dt>
          <dd className="g-num">{whole(view.remaining)}</dd>
        </div>
      </dl>
    </section>
  )
}

function EnemyBody({ view }: { view: EnemyInfoView }) {
  const hpMax = Math.max(1, view.maxHp)
  const hpNow = Math.min(hpMax, Math.max(0, view.hp))
  const ratio = clamp((hpNow / hpMax) * 100)

  return (
    <section className="g-popup-section" aria-label="熵体读数">
      <div className="g-enemy-head">
        <span
          className="g-enemy-swatch"
          style={{ background: view.color || 'var(--danger)' }}
          aria-hidden
        />
        <span className="g-enemy-type">高熵体</span>
      </div>

      <dl className="g-stats">
        <Stat label="血量" wide>
          <span className="g-stat-main">
            <span className="g-num">{num(view.hp)}</span>
            <span className="g-unit">
              / <span className="g-num">{num(view.maxHp)}</span>
            </span>
          </span>
          <span
            className="g-hpbar"
            role="progressbar"
            aria-label="血量"
            aria-valuemin={0}
            aria-valuemax={hpMax}
            aria-valuenow={hpNow}
          >
            <i style={{ width: `${ratio}%` }} />
          </span>
        </Stat>
        <Stat label="速度">
          <span className="g-num">{num(view.speed)}</span>
        </Stat>
        <Stat label="攻击力">
          <span className="g-num">{num(view.dps)}</span>
        </Stat>
        <Stat label="特性" wide>
          <span className="g-traits">{view.traits.trim() || '无显著特性'}</span>
        </Stat>
      </dl>
    </section>
  )
}

export function InfoPopup(props: InfoPopupProps & { towerName?: string }) {
  const { view, onClose, onUpgrade } = props
  if (!view) return null

  const title =
    view.kind === 'tower'
      ? (props.towerName ?? '弹射塔')
      : view.kind === 'anchor'
        ? '序锚'
        : view.name

  return (
    <aside className="g-popup" data-kind={view.kind} aria-label={`${title}详情`}>
      <div className="bo-popup-band"><span className="bo-code">OBJECT / {view.kind.toUpperCase()}</span><i /></div>
      <header className="g-popup-head">
        <h2 className="g-popup-title">{title}</h2>
        <div className="g-popup-actions">
          {view.kind === 'tower' && props.onTemplates && <button className="g-popup-template" onClick={props.onTemplates}>模板 · T</button>}
          {view.kind === 'tower' ? (
            <button
              type="button"
              className="g-popup-grow"
              onClick={onUpgrade}
              title="E 生长 · T 套用模板"
              aria-label="生长"
            >
              装配
            </button>
          ) : null}
          <button type="button" className="g-popup-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
      </header>

      <div className="g-popup-body">
        {view.kind === 'tower' ? <TowerBody view={view} /> : null}
        {view.kind === 'anchor' ? <AnchorBody view={view} /> : null}
        {view.kind === 'enemy' ? <EnemyBody view={view} /> : null}
      </div>
    </aside>
  )
}
