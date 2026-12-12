import './tool-optics.css'
import { useEffect, useRef, useState } from 'react'

interface Props {
  value: number | undefined
  onChange?(v: number): void
  /** 允许清空（可选字段）：清空时调用；不传 = 清空视为无效，失焦后恢复原值 */
  onClear?(): void
  step?: number
  min?: number
  max?: number
  /** 只允许整数（格数、数量这类） */
  integer?: boolean
  disabled?: boolean
  className?: string
  title?: string
  placeholder?: string
}

const fmt = (v: number | undefined): string =>
  v === undefined || v === null || !Number.isFinite(v) ? '' : String(v)

/**
 * 数字输入框。
 *
 * 设计原则（用户明确要求）：**输入过程中一个字都不许替用户改**，
 * 提交时也**不做"善意"的钳制**。
 *
 * 以前的问题：
 *   · 输入 "0" → 立刻被 min 钳成 0.1 → 屏幕上跳成 "0.1"，"0" 永远删不掉
 *   · 输入 "0." → 同样被钳，"0.5" 打不出来
 *   · 每敲一个键就提交一次 → 边打边存盘，还会被外部值回写覆盖
 *
 * 现在：
 *   · 按键只更新**本地文本**，不提交、不钳制 → 输入什么屏幕上就是什么
 *   · 失焦（或按 Enter）才提交一次；只做"整数位"取整，**不钳 min/max**
 *     （调试工具，要的就是能填 0、能填极端值）
 *   · 外部值变化只在**没在输入时**同步显示（不打断正在打字的人）
 *
 * min / max 只用于把范围写进悬停提示，不再强制。
 */
export function NumField({
  value,
  onChange,
  onClear,
  step,
  min,
  max,
  integer,
  disabled,
  className,
  title,
  placeholder,
}: Props) {
  const [text, setText] = useState(() => fmt(value))
  const focused = useRef(false)
  // min/max 只做提示用（写进 title），不再钳制输入
  const rangeHint =
    min !== undefined || max !== undefined
      ? `（范围 ${min ?? '-∞'} ~ ${max ?? '+∞'}）`
      : ''

  // 外部值变化（拖旗标 / 撤销 / 切到另一波 / 一键恢复默认）时同步显示。
  // 正在输入的人不打断 —— 那多半是他自己刚敲的。
  useEffect(() => {
    const want = fmt(value)
    setText((cur) => (focused.current ? cur : want))
  }, [value])

  /** 提交：只做整数位取整。失焦与 Enter 都走这里。 */
  const commit = (raw: string): void => {
    const t = raw.trim()
    if (t === '') {
      if (onClear && value !== undefined) onClear()
      else setText(fmt(value))
      return
    }
    const n = Number(t)
    if (!Number.isFinite(n)) {
      setText(fmt(value))
      return
    }
    // 故意**不钳 min/max**：调试工具要能填 0、能填极端值去试边界。
    const v = integer ? Math.round(n) : n
    // 显示成提交后的值（失焦时归一化，这是唯一的"自动修正"时机）
    setText(fmt(v))
    if (t !== fmt(value) && v !== value) onChange?.(v)
  }

  return (
    <input
      className={className ?? 'spawn-input'}
      data-tool-number
      type="text"
      inputMode="decimal"
      value={text}
      disabled={disabled}
      title={title ? `${title}${rangeHint}` : rangeHint || undefined}
      placeholder={placeholder}
      onFocus={(e) => {
        focused.current = true
        // 点进来就全选：直接打字，不用先删掉原来的
        e.currentTarget.select()
      }}
      onChange={(e) => {
        const raw = e.target.value
        // 只收数字、负号、小数点，挡掉字母（中文输入法也不会乱塞）
        if (!/^-?\d*\.?\d*$/.test(raw)) return
        // **只改本地文本**，不提交 —— 输入中途不钳制、不回写
        setText(raw)
      }}
      onBlur={() => {
        focused.current = false
        commit(text)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur()
          return
        }
        if (step !== undefined && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault()
          const cur = Number(text) || 0
          const next = cur + (e.key === 'ArrowUp' ? step : -step)
          const v = integer ? Math.round(next) : Number(next.toFixed(4))
          setText(String(v))
          onChange?.(v)
        }
      }}
    />
  )
}
