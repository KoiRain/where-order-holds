import type { ToastProps } from '../contracts'

export function Toast({ message }: ToastProps) {
  if (message === null) return null

  const trimmed = message.trim()
  const chars = Array.from(trimmed)
  if (chars.length === 0) return null

  const text = chars.length > 24 ? `${chars.slice(0, 23).join('')}…` : trimmed

  return (
    <div className="g-toast" role="status" aria-live="polite" aria-atomic="true" title={trimmed}>
      <i className="bo-toast-mark" aria-hidden="true" />{text}
    </div>
  )
}
