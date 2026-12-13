import { useEffect, useRef } from 'react'

/**
 * 最顶层窗口自己接 ESC 关闭。
 * 捕获阶段拦下并阻止冒泡，免得同一下 ESC 又触发局内的「暂停」逻辑；
 * 焦点在输入框里时让位——那种情况 ESC 只退出输入。
 */
export function useEscapeClose(active: boolean, onClose: () => void) {
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      latest.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active])
}
