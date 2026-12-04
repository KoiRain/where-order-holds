import { useEffect, useRef, useState } from 'react'

/**
 * 就地改名输入框（选关卡片 / 扇区标题 / 关卡详情共用）。
 * 回车确认、Esc 取消；空名等同取消，原名保留。
 * 不用 blur 自动提交/取消：焦点意外丢失时不该悄悄吞掉用户刚敲的字。
 */
export function RenameInput({
  value,
  label,
  onCommit,
  onCancel,
}: {
  value: string
  label: string
  onCommit(name: string): void
  onCancel(): void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef(false)
  const [text, setText] = useState(value)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const finish = (): void => {
    if (doneRef.current) return
    const name = text.trim()
    if (!name) {
      doneRef.current = true
      onCancel()
      return
    }
    doneRef.current = true
    onCommit(name)
  }

  const cancel = (): void => {
    if (doneRef.current) return
    doneRef.current = true
    onCancel()
  }

  return (
    <input
      ref={inputRef}
      className="sh-dev-input"
      type="text"
      value={text}
      aria-label={label}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          finish()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      }}
    />
  )
}
