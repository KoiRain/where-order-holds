import { useEffect, useRef, useState } from 'react'
import './test.css'

interface Props {
  energy: number
  onApply(value: number): void
  onClose(): void
}

export function EnergyEditor({ energy, onApply, onClose }: Props) {
  const [value, setValue] = useState(String(Math.floor(energy)))
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.select(), 10)
    return () => window.clearTimeout(t)
  }, [])

  const step = (n: number) => {
    const current = Number(value)
    if (Number.isFinite(current)) setValue(String(Math.max(0, current + n)))
  }

  const apply = () => {
    const v = Number(value)
    if (!Number.isFinite(v)) return
    onApply(Math.max(0, Math.floor(v)))
  }

  return (
    <div className="g-energy-pop" role="dialog" aria-label="修改序流">
      <div className="g-energy-row">
        <span className="g-energy-label">序流</span>
        <input
          ref={inputRef}
          className="g-energy-input"
          type="number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            }
          }}
        />
      </div>
      <div className="g-energy-row">
        <button type="button" onClick={() => step(-100)}>
          −100
        </button>
        <button type="button" onClick={() => step(-10)}>
          −10
        </button>
        <button type="button" onClick={() => step(10)}>
          +10
        </button>
        <button type="button" onClick={() => step(100)}>
          +100
        </button>
      </div>
      <div className="g-energy-row g-energy-actions">
        <button type="button" onClick={onClose}>
          取消
        </button>
        <button type="button" className="g-energy-ok" onClick={apply}>
          确认
        </button>
      </div>
    </div>
  )
}
