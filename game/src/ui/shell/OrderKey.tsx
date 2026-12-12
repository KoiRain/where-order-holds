import { useEffect, useRef, type PointerEvent } from 'react'
import './order-key.css'

type Props = { label: string; shortcut: number; onClick: () => void; variant: 'atlas' | 'resume' | 'settings' | 'about' }

function aim(e: PointerEvent<HTMLButtonElement>) {
  if (!e.isPrimary) return
  const el = e.currentTarget, box = el.getBoundingClientRect()
  const axis = (v: number) => Math.max(-1, Math.min(1, 2 * v - 1)).toFixed(3)
  el.style.setProperty('--ox', axis((e.clientX - box.left) / box.width))
  el.style.setProperty('--oy', axis((e.clientY - box.top) / box.height))
}

export function OrderKey({ label, shortcut, onClick, variant }: Props) {
  const ref = useRef<HTMLButtonElement>(null)
  const timer = useRef(0)
  function phase(value: 'held' | 'release' | 'cancel') {
    const el = ref.current
    if (!el) return
    window.clearTimeout(timer.current)
    el.dataset.phase = value
    if (value !== 'held') timer.current = window.setTimeout(() => delete el.dataset.phase, 360)
  }
  function cancel() { if (ref.current?.dataset.phase === 'held') phase('cancel') }
  function center() { ref.current?.style.removeProperty('--ox'); ref.current?.style.removeProperty('--oy') }
  useEffect(() => {
    window.addEventListener('blur', cancel)
    return () => { window.removeEventListener('blur', cancel); window.clearTimeout(timer.current) }
  }, [])
  return <button ref={ref} type="button" data-key={shortcut} data-variant={variant} aria-keyshortcuts={String(shortcut)}
    className={`order-key ${variant === 'atlas' ? 'launch-key is-primary' : variant === 'resume' ? 'launch-key' : ''}`}
    onPointerMove={aim} onPointerEnter={aim} onPointerDown={e => { if (e.isPrimary && e.button === 0) { aim(e); phase('held') } }}
    onPointerUp={e => { if (e.isPrimary && ref.current?.dataset.phase === 'held') phase('release') }}
    onPointerCancel={cancel} onLostPointerCapture={cancel} onPointerLeave={() => { cancel(); center() }} onBlur={cancel}
    onKeyDown={e => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { center(); phase('held') } }}
    onKeyUp={e => { if (e.key === 'Enter' || e.key === ' ') phase('release') }}
    onClick={e => { if (e.detail === 0) center(); if (ref.current?.dataset.phase !== 'held') phase('release'); onClick() }}>
    <span className="order-key-face"><sup aria-hidden="true">{shortcut}</sup><span>{label}</span></span>
  </button>
}
