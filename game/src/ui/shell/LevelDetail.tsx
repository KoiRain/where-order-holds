import { FilterMark } from './OpticalFigures'
import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { play } from '../../audio/sfx'
import type { CodexEntryView, DifficultyDef, LevelDetailProps } from '../contracts'
import { RenameInput } from './RenameInput'

/** T11β-b：开发者模式下，详情页也能给刚新建的关卡改名 */
export interface LevelDetailDevProps extends LevelDetailProps {
  renameOnOpen?: boolean
  onRename?(name: string): void
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

function formatMultiplier(value: number): string {
  return `×${formatNumber(value)}`
}

function formatDelta(value: number): string {
  const percent = Math.round(value * 100)
  if (percent === 0) return '±0%'
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—'
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function formatIntegrity(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}%`
}

function blobPoints(seed: string, base: number, count: number, wobble: number): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 997
  }

  const points: string[] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2
    const offset =
      1 + wobble * Math.sin(i * 2.399 + hash) + 0.05 * Math.cos(i * 1.71 + hash * 0.5)
    const radius = base * offset
    const x = 24 + Math.cos(angle) * radius
    const y = 24 + Math.sin(angle) * radius
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return points.join(' ')
}

function EntropyGlyph({ entry }: { entry: CodexEntryView }) {
  const base = 13 + (entry.radius % 5)

  return (
    <svg
      className="sh-codex-glyph"
      viewBox="0 0 48 48"
      role="img"
      aria-label={`${entry.name}的形态示意`}
    >
      <polygon
        points={blobPoints(entry.id, base, 13, 0.17)}
        fill={entry.color}
        fillOpacity="0.13"
        stroke={entry.color}
        strokeOpacity="0.9"
        strokeWidth="1"
        strokeLinejoin="miter"
      />
      <polygon
        points={blobPoints(`${entry.id}-inner`, base * 0.55, 9, 0.24)}
        fill="none"
        stroke={entry.color}
        strokeOpacity="0.38"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <rect
        x="21.5"
        y="21.5"
        width="5"
        height="5"
        transform="rotate(45 24 24)"
        fill={entry.core}
        stroke={entry.color}
        strokeOpacity="0.8"
        strokeWidth="1"
      />
    </svg>
  )
}

function PhiMark({ lit }: { lit: boolean }) {
  return (
    <span
      className={`sh-phi sh-phi-lg${lit ? ' is-lit' : ''}`}
      role="img"
      aria-label={lit ? '棱镜徽记已点亮' : '棱镜徽记未点亮'}
    >
      <i aria-hidden="true">φ</i>
    </span>
  )
}

function CodexCard({ entry }: { entry: CodexEntryView }) {
  if (!entry.known) {
    return (
      <article className="sh-codex is-unknown">
        <span className="sh-codex-q" aria-hidden="true">
          ？
        </span>
        <span className="sh-codex-name">未遭遇</span>
      </article>
    )
  }

  return (
    <article className="sh-codex">
      <EntropyGlyph entry={entry} />
      <div className="sh-codex-body">
        <p className="sh-codex-name">{entry.name}</p>
        <dl className="sh-codex-stats">
          <div>
            <dt>血量</dt>
            <dd>{formatNumber(entry.hp)}</dd>
          </div>
          <div>
            <dt>速度</dt>
            <dd>{formatNumber(entry.speed)}</dd>
          </div>
        </dl>
        <p className="sh-codex-traits">{entry.traits}</p>
      </div>
    </article>
  )
}

function DifficultyCard({
  difficulty,
  selected,
  onSelect,
}: {
  difficulty: DifficultyDef
  selected: boolean
  onSelect(): void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className="sh-diff"
      onClick={onSelect}
    >
      <span className="sh-diff-name">{difficulty.name}</span>
      <span className="sh-diff-desc">{difficulty.desc}</span>
      <span className="sh-diff-meta">
        <span>敌血 {formatMultiplier(difficulty.enemyHp)}</span>
        <span>数量 {formatMultiplier(difficulty.enemyCount)}</span>
        <span>赏金 {formatDelta(difficulty.bountyPct)}</span>
      </span>
    </button>
  )
}

export function LevelDetail(props: LevelDetailDevProps) {
  const { view, onDifficulty, onStart, onStartEdit, onClose, onRename, renameOnOpen } = props
  const cardRef = useRef<HTMLDivElement>(null)
  const [editingName, setEditingName] = useState(Boolean(renameOnOpen && onRename))
  const knownCount = view.codex.filter((entry) => entry.known).length
  const unknownCount = view.codex.length - knownCount
  // 需求：未遭遇的熵体"连数量都不给" —— 有未知时只留一张通用「？」，也不报总数
  const shownCodex = view.codex.filter((entry) => entry.known)
  const codexTotal = view.codex.length

  useEffect(() => {
    if (!editingName) cardRef.current?.focus({ preventScroll: true })
  }, [editingName])

  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose()
  }

  return (
    <div className="sh-modal-layer dispatch-layer oc-layer" onClick={handleBackdrop}>
      <div
        className="sh-modal sh-detail oc-shell oc-detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sh-detail-title"
        tabIndex={-1}
        ref={cardRef}
      >
        <header className="sh-detail-head"><div className="oc-brief-band"><p className="sh-kicker">FIELD PLATE　/　关卡简报</p><FilterMark channel={1}/></div>
          <div className="sh-detail-title-row">
            <h2 className="sh-detail-title" id="sh-detail-title">
              {editingName && onRename ? (
                <RenameInput
                  value={view.name}
                  label={`重命名关卡 ${view.name}`}
                  onCommit={(name) => {
                    setEditingName(false)
                    onRename(name)
                  }}
                  onCancel={() => {
                    play('back')
                    setEditingName(false)
                  }}
                />
              ) : (
                <>
                  {view.code} · {view.sectorTitle} · {view.name}
                </>
              )}
            </h2>
            {onRename && !editingName ? (
              <button
                type="button"
                className="sh-dev-btn sh-detail-rename"
                onClick={() => {
                  play('uiOpen')
                  setEditingName(true)
                }}
              >
                改名
              </button>
            ) : null}
          </div>
          {editingName ? (
            <p className="sh-detail-sub">回车确认 · Esc 取消 · 空名回填原名</p>
          ) : null}
        </header>

        <div className="sh-modal-body">
          <div className="oc-brief-index">
          <section className="sh-section">
            <h3 className="sh-section-label">
              熵体图鉴
              <span>{unknownCount > 0 ? `已遭遇 ${knownCount}` : `已遭遇 ${knownCount} / ${codexTotal}`}</span>
            </h3>
            <div className="sh-codex-list">
              {shownCodex.map((entry) => (
                <CodexCard key={entry.id} entry={entry} />
              ))}
              {unknownCount > 0 ? (
                <article className="sh-codex is-unknown" key="unknown">
                  <span className="sh-codex-q" aria-hidden="true">
                    ？
                  </span>
                  <span className="sh-codex-name">未遭遇</span>
                </article>
              ) : null}
            </div>
          </section>

          <section className="sh-section">
            <h3 className="sh-section-label">难度</h3>
            <div className="sh-diff-grid" role="radiogroup" aria-label="难度">
              {view.difficulties.map((difficulty) => (
                <DifficultyCard
                  key={difficulty.id}
                  difficulty={difficulty}
                  selected={view.difficulty === difficulty.id}
                  onSelect={() => onDifficulty(difficulty.id)}
                />
              ))}
            </div>
          </section>

          <section className="sh-section">
            <h3 className="sh-section-label">
              本关记录
              <span>
                {view.record.plays > 0
                  ? `出击 ${view.record.plays} · 守住 ${view.record.wins}`
                  : '尚无记录'}
              </span>
            </h3>
            <div className="sh-record">
              <div className="sh-record-item">
                <span className="sh-record-label">φ 徽记</span>
                <PhiMark lit={view.record.phi} />
              </div>
              <div className="sh-record-item">
                <span className="sh-record-label">最佳用时</span>
                <b>{formatDuration(view.record.bestTime)}</b>
              </div>
              <div className="sh-record-item">
                <span className="sh-record-label">最高剩余棱晶</span>
                <b>{formatIntegrity(view.record.bestIntegrity)}</b>
              </div>
            </div>
          </section>
          </div>
        </div>

        <footer className="sh-modal-foot">
          {view.setupHint ? (
            <>
              {onStartEdit && <button type="button" className="sh-btn sh-btn-primary" onClick={onStartEdit} data-role="start-edit">
                进去布置
              </button>}
              <button type="button" className="sh-btn sh-btn-ghost" disabled title={view.setupHint}>
                开始
              </button>
              <span className="sh-foot-hint" data-role="setup-hint">
                {view.setupHint}
              </span>
            </>
          ) : (
          <button type="button" className="sh-btn sh-btn-primary" onClick={onStart}>
            开始
          </button>
          )}
          <button type="button" className="sh-btn sh-btn-ghost" onClick={onClose}>
            关闭
          </button>
          <span className="sh-foot-hint">点击遮罩亦可关闭</span>
        </footer>
      </div>
    </div>
  )
}
