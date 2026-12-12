import { FilterMark } from './OpticalFigures'
import { getRole } from '../../save/fileStorage'
import { canEditLevel } from '../../save/permissions'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { LevelEntryView, LevelSelectProps, SectorView } from '../contracts'
import type { LevelDevActions, LevelsSaveStatus } from '../../save/levels'
import { RenameInput } from './RenameInput'
import { play } from '../../audio/sfx'

/**
 * T11β-b：选关页在通用 props 之外多出的开发者模式三项。
 * 类型跟着覆盖层走（`save/levels.ts`），不往通用契约里塞选关页专用的东西。
 */
export interface LevelSelectDevProps extends LevelSelectProps {
  devMode?: boolean
  devStatus?: LevelsSaveStatus
  devActions?: LevelDevActions
  selectedLevel: string | null
  onSelectLevel(levelId: string): void
}

interface LevelDrag {
  id: string
  target?: { id: string; after: boolean }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function LockIcon() {
  return (
    <svg className="sh-lock" viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      <rect x="3.5" y="7" width="9" height="6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

function PhiMark({ lit }: { lit: boolean }) {
  return (
    <span
      className={`sh-phi${lit ? ' is-lit' : ''}`}
      role="img"
      aria-label={lit ? '棱镜徽记已点亮' : '棱镜徽记未点亮'}
    >
      <i aria-hidden="true">φ</i>
    </span>
  )
}

function LevelRow({
  entry,
  onOpenLevel,
  dev,
  actions,
  canUp,
  canDown,
  selected,
  onSelect,
  drag,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  entry: LevelEntryView
  onOpenLevel(levelId: string): void
  dev: boolean
  actions?: LevelDevActions
  canUp: boolean
  canDown: boolean
  selected: boolean
  onSelect(): void
  drag: LevelDrag | null
  onDragStart(e: DragEvent<HTMLButtonElement>): void
  onDragOver(e: DragEvent<HTMLDivElement>): void
  onDrop(e: DragEvent<HTMLDivElement>): void
  onDragEnd(): void
}) {
  const [editing, setEditing] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const locked = !entry.unlocked
  const integrity = entry.bestIntegrity === null ? '—' : `${Math.round(entry.bestIntegrity)}%`

  useEffect(() => {
    // 每次列表重排（上移 / 下移 / 删除）后，别把确认态带到别的卡片上
    setConfirmingDelete(false)
  }, [entry.id])

  const controls = dev && actions ? (
    <div className="sh-level-dev">
      <button
        type="button"
        className="sh-dev-btn sh-level-grip"
        aria-label={`选择或拖动关卡 ${entry.code} ${entry.name}`}
        title="点击选中 · 拖动排序"
        aria-pressed={selected}
        draggable={!editing}
        onClick={() => {
          if (!selected) play('select')
          onSelect()
        }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      >
        ⠿
      </button>
      <button
        type="button"
        className="sh-dev-btn"
        onClick={() => {
          play('uiOpen')
          onSelect()
          setConfirmingDelete(false)
          setEditing(true)
        }}
      >
        改名
      </button>
      <button
        type="button"
        className="sh-dev-btn"
        disabled={!canUp}
        onClick={() => {
          setConfirmingDelete(false)
          actions.moveLevel(entry.id, -1)
        }}
      >
        上移
      </button>
      <button
        type="button"
        className="sh-dev-btn"
        disabled={!canDown}
        onClick={() => {
          setConfirmingDelete(false)
          actions.moveLevel(entry.id, 1)
        }}
      >
        下移
      </button>
      <button
        type="button"
        className={`sh-dev-btn sh-dev-danger${confirmingDelete ? ' is-confirming' : ''}`}
        onClick={() => {
          if (!confirmingDelete) {
            play('uiOpen')
            setConfirmingDelete(true)
            return
          }
          actions.deleteLevel(entry.id)
        }}
      >
        {confirmingDelete ? '确认删除' : '删除'}
      </button>
    </div>
  ) : null

  return (
    <div
      className={`sh-level-card${dev ? ' is-dev' : ''}${selected ? ' is-selected' : ''}`}
      data-level-id={entry.id}
      data-dragging={drag?.id === entry.id || undefined}
      data-drop={drag?.target?.id === entry.id ? (drag.target.after ? 'after' : 'before') : undefined}
      onDragOver={dev ? onDragOver : undefined}
      onDrop={dev ? onDrop : undefined}
    >
      {editing && actions ? (
        <div className="sh-level sh-level-edit">
          <span className="sh-level-code">{entry.code}</span>
          <span className="sh-level-body">
            <RenameInput
              value={entry.name}
              label={`重命名关卡 ${entry.name}`}
              onCommit={(name) => {
                setEditing(false)
                actions.renameLevel(entry.id, name)
              }}
              onCancel={() => {
                play('back')
                setEditing(false)
              }}
            />
            <span className="sh-level-meta">回车确认 · Esc 取消 · 空名回填原名</span>
          </span>
        </div>
      ) : (
        <button
          type="button"
          className={`sh-level${locked ? ' is-locked' : ''}`}
          onClick={() => onOpenLevel(entry.id)}
          disabled={locked}
        >
          <span className="sh-level-code">{entry.code}</span>

          <span className="sh-level-body">
            <span className="sh-level-name">{entry.name}</span>
            <span className="sh-level-meta">
              {locked ? (
                <span className="sh-tag sh-tag-locked">尚未解锁</span>
              ) : (
                <>
                  <span className={`sh-tag${entry.cleared ? ' sh-tag-clear' : ''}`}>
                    {entry.cleared ? '已净' : '未净'}
                  </span>
                  <span className="sh-level-stat">
                    最高剩余棱晶 <b>{integrity}</b>
                  </span>
                </>
              )}
            </span>
          </span>

          <span className="sh-level-side">
            <PhiMark lit={entry.phi} />
            <span className="sh-level-go" aria-hidden="true">
              →
            </span>
          </span>
        </button>
      )}
      {controls}
    </div>
  )
}

function Sector({
  sector,
  index,
  sectorCount,
  onOpenLevel,
  dev,
  actions,
  selectedLevel,
  onSelectLevel,
}: {
  sector: SectorView
  index: number
  sectorCount: number
  onOpenLevel(levelId: string): void
  dev: boolean
  actions?: LevelDevActions
  selectedLevel: string | null
  onSelectLevel(levelId: string): void
}) {
  const [editingName, setEditingName] = useState(false)
  const dragId = useRef<string | null>(null)
  const [drag, setDrag] = useState<LevelDrag | null>(null)
  const clearDrag = () => {
    dragId.current = null
    setDrag(null)
  }
  const isAfter = (e: DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientY >= rect.top + rect.height / 2
  }
  const headId = `sh-sector-${index}`
  const cleared = sector.levels.filter((level) => level.cleared).length

  return (
    <section className={`sh-sector${sector.locked ? ' is-locked' : ''}`} aria-labelledby={headId}>
      <header className="sh-sector-head">
        <span className="sh-sector-idx" aria-hidden="true">
          {pad2(index + 1)}
        </span>
        {editingName && actions ? (
          <RenameInput
            value={sector.name}
            label={`重命名扇区 ${sector.name}`}
            onCommit={(name) => {
              setEditingName(false)
              actions.renameSector(sector.id, name)
            }}
            onCancel={() => {
              play('back')
              setEditingName(false)
            }}
          />
        ) : (
          <h2 id={headId}>{sector.name}</h2>
        )}
        <span className="sh-sector-title">{sector.title}</span>
        <i className="sh-sector-line" aria-hidden="true" />
        {dev && actions && getRole() === 'developer' ? (
          <span className="sh-sector-dev">
            <button
              type="button"
              className="sh-dev-btn"
              onClick={() => {
            play('uiOpen')
            setEditingName(true)
          }}
            >
              改名
            </button>
            <button
              type="button"
              className="sh-dev-btn"
              disabled={index === 0}
              onClick={() => actions.moveSector(sector.id, -1)}
            >
              上移
            </button>
            <button
              type="button"
              className="sh-dev-btn"
              disabled={index === sectorCount - 1}
              onClick={() => actions.moveSector(sector.id, 1)}
            >
              下移
            </button>
          </span>
        ) : null}
        {sector.locked ? (
          <span className="sh-sector-lock">
            <LockIcon />
            尚未开放
          </span>
        ) : (
          <span className="sh-sector-meta">
            {sector.levels.length} 关 · 已净 {cleared}
          </span>
        )}
      </header>

      {sector.locked && !dev ? (
        <p className="sh-sector-note">该扇区的序尚未建立，入口保持封闭。</p>
      ) : sector.levels.length === 0 && !dev ? (
        <p className="sh-sector-note">本扇区暂无可用关卡。</p>
      ) : (
        <>
          {sector.locked ? (
            <p className="sh-sector-note">该扇区的序尚未建立；开发者模式下仍可在此编辑关卡。</p>
          ) : null}
          <div className="sh-levels" onDragLeave={(e) => {
            if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
            setDrag((prev) => prev?.target ? { id: prev.id } : prev)
          }}>
            {sector.levels.map((entry, levelIndex) => (
              <LevelRow
                key={entry.id}
                entry={entry}
                onOpenLevel={onOpenLevel}
                dev={dev && canEditLevel(getRole(), entry.id)}
                actions={actions}
                canUp={getRole() === 'developer' && levelIndex > 0}
                canDown={getRole() === 'developer' && levelIndex < sector.levels.length - 1}
                selected={dev && selectedLevel === entry.id}
                onSelect={() => {
                  if (selectedLevel !== entry.id) play('select')
                  onSelectLevel(entry.id)
                }}
                drag={drag}
                onDragStart={(e) => {
                  if (getRole() !== 'developer') { e.preventDefault(); return }
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('application/x-cunxu-level', entry.id)
                  dragId.current = entry.id
                  setDrag({ id: entry.id })
                  onSelectLevel(entry.id)
                }}
                onDragOver={(e) => {
                  const id = dragId.current
                  if (!id) return
                  if (id === entry.id) {
                    setDrag((prev) => prev?.target ? { id } : prev)
                    return
                  }
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const after = isAfter(e)
                  setDrag((prev) => prev?.target?.id === entry.id && prev.target.after === after
                    ? prev : { id, target: { id: entry.id, after } })
                }}
                onDrop={(e) => {
                  const id = dragId.current
                  if (!id) return
                  e.preventDefault()
                  actions?.reorderLevel(id, entry.id, isAfter(e))
                  clearDrag()
                }}
                onDragEnd={clearDrag}
              />
            ))}
            {dev && actions ? (
              <button
                type="button"
                className="sh-level sh-level-add"
                onClick={() => actions.addLevel(sector.id)}
              >
                <span className="sh-level-add-plus" aria-hidden="true">
                  ＋
                </span>
                新关卡
              </button>
            ) : null}
          </div>
        </>
      )}
    </section>
  )
}

function DevBar({ status }: { status?: LevelsSaveStatus }) {
  const failed = status?.ok === false
  return (
    <div className="sh-dev-bar" role="status" aria-live="polite" data-ok={failed ? '0' : '1'}>
      <span className="sh-dev-dot" aria-hidden="true" />
      <span className="sh-dev-label">开发者模式</span>
      <span className="sh-dev-sep" aria-hidden="true">
        ·
      </span>
      <span>改动存于此浏览器</span>
      <span className="sh-dev-sep" aria-hidden="true">·</span>
      <span>选中关卡后 Ctrl+C / Ctrl+V</span>
      <span className="sh-dev-sep" aria-hidden="true">
        ·
      </span>
      <span>退出按 /1</span>
      {failed ? <b className="sh-dev-warn">{status?.error ?? '未保存'}</b> : null}
    </div>
  )
}

export function LevelSelect(props: LevelSelectDevProps) {
  const { version, sectors, onBack, onOpenLevel, onSettings, devMode, devStatus, devActions, selectedLevel, onSelectLevel } = props
  const dev = Boolean(devMode && devActions)
  const levelCount = sectors.reduce((sum, sector) => sum + sector.levels.length, 0)
  const clearedCount = sectors.reduce(
    (sum, sector) => sum + sector.levels.filter((level) => level.cleared).length,
    0,
  )

  return (
    <div className="sh-select oc-shell oc-list">
      <div className="sh-select-inner">
        {dev ? <DevBar status={devStatus} /> : null}

        <header className="sh-select-head">
          <button type="button" className="sh-btn sh-btn-ghost" onClick={onBack}>
            <span className="sh-btn-glyph" aria-hidden="true">
              ←
            </span>
            返回
          </button>

          <div className="sh-select-title">
            <p className="sh-kicker">CATALOG　/　关卡总览</p>
            <h1>关卡选择</h1>
          </div>

          <button type="button" className="sh-btn sh-btn-ghost" onClick={onSettings}>
            设置
          </button>
        </header>

        <div className="sh-select-meta"><FilterMark channel={2}/>
          <span>扇区 {sectors.length}</span>
          <i aria-hidden="true" />
          <span>关卡 {levelCount}</span>
          <i aria-hidden="true" />
          <span>已净 {clearedCount}</span>
        </div>

        <main className="sh-sectors">
          {sectors.length === 0 ? (
            <p className="sh-empty">尚无可用扇区。</p>
          ) : (
            sectors.map((sector, index) => (
              <Sector
                key={sector.id}
                sector={sector}
                index={index}
                sectorCount={sectors.length}
                onOpenLevel={onOpenLevel}
                dev={dev}
                actions={devActions}
                selectedLevel={selectedLevel}
                onSelectLevel={onSelectLevel}
              />
            ))
          )}
        </main>

        <footer className="sh-select-foot">
          <span className="sh-version">{version} · 未公开测试版</span>
          <span className="sh-select-hint">
            {dev ? '关卡编辑工具 · /1 收起' : '选择关卡查看详情'}
          </span>
        </footer>
      </div>
    </div>
  )
}
