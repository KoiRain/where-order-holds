// T10.0.06：波次系统的单行芯片。
//
// 天 / 潮 / 波 / 批 四行共用这一个组件：
//   · 行首一个很小的灰标签（天 / 潮 / 波 / 批）
//   · 每片是一个可选中的芯片，选中的那片才显示 ×
//   · 行尾一个 ＋
//   · 同一条行内可拖改顺序；拖动状态只存在本行，跨行松手不会 preventDefault，
//     浏览器会把它判为非法拖放自动弹回 —— 归属不会被拖乱。

import { useRef } from 'react'
import type { DragEvent as ReactDragEvent } from 'react'

export type ChipKind = 'day' | 'tide' | 'wave' | 'batch'

export interface WaveChipItem {
  id: string
  label: string
  /** 潮芯片的主题色 */
  color?: string
  /** 悬停提示 */
  title?: string
  /** 能不能删（天 / 潮至少留 1 个时传 false） */
  deletable?: boolean
}

interface Props {
  kind: ChipKind
  tag: string
  items: WaveChipItem[]
  selectedId: string | null
  addTitle: string
  emptyHint?: string
  onSelect(id: string, index: number): void
  onAdd(): void
  onDuplicate?(id: string, index: number): void
  onDelete(id: string, index: number): void
  onMove(from: number, to: number): void
}

export function WaveChipRow({
  kind,
  tag,
  items,
  selectedId,
  addTitle,
  emptyHint,
  onSelect,
  onAdd,
  onDuplicate,
  onDelete,
  onMove,
}: Props) {
  /** 只记「本行」正在拖第几片；跨行时 drop 会被浏览器拦掉 */
  const dragFrom = useRef<number | null>(null)

  const dragStart = (index: number) => (e: ReactDragEvent<HTMLElement>) => {
    dragFrom.current = index
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `${kind}:${index}`)
  }

  const dragOver = (e: ReactDragEvent<HTMLElement>) => {
    if (dragFrom.current === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  const dropOn = (index: number) => (e: ReactDragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const from = dragFrom.current
    dragFrom.current = null
    if (from === null || from === index) return
    onMove(from, index)
  }

  const dragEnd = () => {
    dragFrom.current = null
  }

  return (
    <div className="spawn-chip-row" data-chips={kind}>
      <span className="spawn-chip-tag">{tag}</span>
      <div className="spawn-chip-list">
        {items.map((item, index) => {
          const selected = item.id === selectedId
          return (
            <div
              key={item.id}
              className={`spawn-wchip${selected ? ' is-on' : ''}`}
              data-chip-id={item.id}
              data-chip-index={index}
              style={item.color ? { ['--chip-color' as string]: item.color } : undefined}
              title={item.title}
              draggable
              onDragStart={dragStart(index)}
              onDragOver={dragOver}
              onDrop={dropOn(index)}
              onDragEnd={dragEnd}
            >
              <button
                type="button"
                className="spawn-wchip-pick"
                aria-pressed={selected}
                onClick={() => onSelect(item.id, index)}
              >
                <span className="spawn-wchip-txt">{item.label || '未命名'}</span>
              </button>
              {selected && onDuplicate ? (
                <button
                  type="button"
                  className="spawn-wchip-copy"
                  data-action="duplicate-chip"
                  title="复制这一项及其设置"
                  aria-label={`复制${tag}${index + 1}`}
                  onClick={(e) => { e.stopPropagation(); onDuplicate(item.id, index) }}
                >
                  ⧉
                </button>
              ) : null}
              {selected && item.deletable ? (
                <button
                  type="button"
                  className="spawn-wchip-x"
                  title="删掉这一个"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(item.id, index)
                  }}
                >
                  ×
                </button>
              ) : null}
            </div>
          )
        })}
        <button type="button" className="spawn-wchip-add" title={addTitle} onClick={onAdd}>
          ＋
        </button>
        {items.length === 0 && emptyHint ? <span className="spawn-chip-empty">{emptyHint}</span> : null}
      </div>
    </div>
  )
}
