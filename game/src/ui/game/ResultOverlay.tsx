import type { ResultOverlayProps } from '../contracts'

import { OpticalBeam } from './OpticalBeam'

const pad2 = (v: number) => String(v).padStart(2, '0')

function clock(seconds: number): string {
  const v = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`
}

const integer = (v: number): string => String(Math.round(Number.isFinite(v) ? v : 0))
const percent = (v: number): string => `${Math.round(Number.isFinite(v) ? v : 0)}%`

export function ResultOverlay({ view, onRetry, onLevelSelect }: ResultOverlayProps) {
  const title = view.won ? '潮水已退' : '序锚碎裂'

  return (
    <div
      className="g-result"
      data-state={view.won ? 'win' : 'lose'}
      data-phi={view.phi ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="g-result-title"
    >
      <div className="g-result-panel g-dialog-panel">
        <div className="g-result-top g-dialog-head">
          <div className="g-result-kicker g-dialog-title">{view.difficultyName}</div>
          <div className="g-result-tags">
            {view.firstClear ? <span className="g-tag g-tag-first">首通</span> : null}
            {view.newRecord ? <span className="g-tag g-tag-record">新纪录</span> : null}
          </div>
        </div>

        <div className="g-result-body g-dialog-body">
          <div className="bo-record"><span className="bo-code">FIELD RECORD / {view.won ? 'CLOSED' : 'LOST'}</span><OpticalBeam mode={view.won ? 'through' : 'broken'} /></div>
          <div className="g-result-heading">
            <h2 id="g-result-title">{title}</h2>
            {view.phi ? (
              <div className="g-result-phi" aria-label="完美评价：序锚全程无损">
                <span className="g-phi" aria-hidden>
                  φ
                </span>
                <span className="g-phi-note">φ · 序锚无损</span>
              </div>
            ) : null}
          </div>

          {view.won ? null : <p className="g-result-sub">这片秩序被遗忘了</p>}

          <dl className="g-result-stats">
            <div className="g-result-stat">
              <dt>棱晶完整度</dt>
              <dd className={`g-num${view.integrity <= 30 ? ' g-is-danger' : ''}`}>
                {percent(view.integrity)}
              </dd>
            </div>
            <div className="g-result-stat">
              <dt>序锚受击</dt>
              <dd className="g-num">{integer(view.anchorHits)}</dd>
            </div>
            <div className="g-result-stat">
              <dt>击杀</dt>
              <dd className="g-num">{integer(view.kills)}</dd>
            </div>
            <div className="g-result-stat">
              <dt>拆塔</dt>
              <dd className="g-num">{integer(view.towersLost)}</dd>
            </div>
            <div className="g-result-stat">
              <dt>用时</dt>
              <dd className="g-num">{clock(view.time)}</dd>
            </div>
          </dl>

          {view.newlyDiscovered.length > 0 ? (
            <p className="g-result-codex">
              图鉴新增：<span>{view.newlyDiscovered.join('、')}</span>
            </p>
          ) : null}

          {view.newlyUnlocked?.length ? <p className="g-result-codex">通关解锁：<span>{view.newlyUnlocked.join('、')}</span></p> : null}

          <div className="g-result-actions g-dialog-actions">
            <button
              type="button"
              className="g-result-btn g-result-btn-primary g-dialog-btn g-dialog-btn-primary"
              onClick={onRetry}
              autoFocus
            >
              重试
            </button>
            <button
              type="button"
              className="g-result-btn g-dialog-btn"
              onClick={onLevelSelect}
            >
              返回选关
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
