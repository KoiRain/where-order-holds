import './tool-optics.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { play } from '../../audio/sfx'
import { suggestCommands, type Suggest } from './commands'

export interface CommandResult {
  text: string
  error?: boolean
  clearLog?: boolean
}

interface Props {
  open: boolean
  mouseCell?: { x: number; y: number } | null
  getMouseCell?: () => { x: number; y: number } | null
  enemyIds?: readonly string[]
  intro?: string
  suggestions?: (input: string) => Suggest[]
  onClose(): void
  onCommand(command: string): CommandResult
}

interface Entry {
  kind: 'cmd' | 'out' | 'err'
  text: string
}

// Some IMEs report Process instead of a printable key even on a non-editable field.
const commandSymbols: { [code: string]: string | undefined } = {
  Space: '  ', Minus: '-_', Equal: '=+', Period: '.>', Comma: ',<', Slash: '/?',
  Semicolon: ';:', Quote: "'\"", BracketLeft: '[{', BracketRight: ']}', Backslash: '\\|', Backquote: '\u0060~',
  NumpadSubtract: '--', NumpadAdd: '++', NumpadDecimal: '..', NumpadDivide: '//', NumpadMultiply: '**',
}

function imeKey(key: string) {
  return key === 'Process' || key === 'Unidentified'
}

function commandCharacter(e: KeyboardEvent<HTMLInputElement>): string | undefined {
  if (/^[ -~]$/.test(e.key)) return e.key
  if (!imeKey(e.key) && e.key !== 'Dead' && [...e.key].length !== 1) return
  if (/^Key[A-Z]$/.test(e.code)) {
    const letter = e.code.slice(3)
    return e.shiftKey !== e.getModifierState('CapsLock') ? letter : letter.toLowerCase()
  }
  if (/^Digit[0-9]$/.test(e.code)) {
    const digit = e.code.slice(-1)
    return e.shiftKey ? ')!@#$%^&*('[Number(digit)] : digit
  }
  if (/^Numpad[0-9]$/.test(e.code)) return e.code.slice(-1)
  return commandSymbols[e.code]?.[e.shiftKey ? 1 : 0]
}

type CommandEdit = { text: string; start: number; end: number }

function commandEdit(input: HTMLInputElement): CommandEdit {
  const start = input.selectionStart ?? 0
  return { text: input.value, start, end: input.selectionEnd ?? start }
}

export function CommandBar({
  open,
  mouseCell,
  getMouseCell,
  enemyIds = [],
  intro = '输入 /help 看命令，Enter 执行，Tab 补全，Esc 关闭。',
  suggestions,
  onClose,
  onCommand,
}: Props) {
  const [text, setText] = useState('')
  const [entries, setEntries] = useState<Entry[]>([{ kind: 'out', text: intro }])
  const [history, setHistory] = useState<string[]>([])
  const [histIndex, setHistIndex] = useState(-1)
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const nextSelection = useRef<Pick<CommandEdit, 'start' | 'end'> | null>(null)
  const undoEdits = useRef<CommandEdit[]>([])
  const redoEdits = useRef<CommandEdit[]>([])
  // On a desktop, keep the field outside the IME and read command keystrokes locally.
  // Touch devices still need a native editable field to open their on-screen keyboard.
  const [directKeys] = useState(() => !window.matchMedia('(pointer: coarse)').matches)

  useLayoutEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true })
  }, [open])

  useLayoutEffect(() => {
    const selection = nextSelection.current
    if (!selection) return
    inputRef.current?.setSelectionRange(selection.start, selection.end)
    nextSelection.current = null
  }, [text])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [entries, open])

  const sugs = useMemo(
    () => (open ? (suggestions ? suggestions(text) : suggestCommands(text, enemyIds)).slice(0, 20) : []),
    [open, text, suggestions, enemyIds],
  )
  useEffect(() => {
    setSel(0)
  }, [text, open])

  if (!open) return null

  const closeManually = () => {
    play('back')
    onClose()
  }

  const submit = () => {
    const cmd = text.trim()
    if (!cmd) return
    undoEdits.current = []
    redoEdits.current = []
    const result = onCommand(cmd)
    if (result.error) play('reject')
    if (result.clearLog) {
      if (entries.length) play('confirm')
      setHistIndex(-1)
      setEntries([])
      setText('')
      return
    }
    setEntries((prev) =>
      [
        ...prev,
        { kind: 'cmd' as const, text: `> /${cmd.replace(/^\/+/, '')}` },
        { kind: (result.error ? 'err' : 'out') as 'err' | 'out', text: result.text },
      ].slice(-40),
    )
    setHistory((h) => [cmd, ...h].slice(0, 20))
    setHistIndex(-1)
    setText('')
  }

  const replaceRange = (input: HTMLInputElement, from: number, to: number, insertion: string) => {
    const updated = input.value.slice(0, from) + insertion + input.value.slice(to)
    const caret = from + insertion.length
    if (updated === text) input.setSelectionRange(caret, caret)
    else {
      undoEdits.current = [...undoEdits.current.slice(-39), commandEdit(input)]
      redoEdits.current = []
      nextSelection.current = { start: caret, end: caret }
      setText(updated)
    }
  }

  const editCommand = (e: KeyboardEvent<HTMLInputElement>, key: string) => {
    const input = e.currentTarget
    const { start, end } = commandEdit(input)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault()
      const redo = e.shiftKey || e.code === 'KeyY'
      const source = redo ? redoEdits.current : undoEdits.current
      const target = redo ? undoEdits.current : redoEdits.current
      const edit = source.pop()
      if (!edit) return
      target.push(commandEdit(input))
      if (edit.text === input.value) input.setSelectionRange(edit.start, edit.end)
      else {
        nextSelection.current = edit
        setText(edit.text)
      }
      return
    }
    let from = start
    let to = end
    if (!e.altKey && !e.metaKey && (key === 'Backspace' || key === 'Delete')) {
      e.preventDefault()
      if (from === to && key === 'Backspace') {
        const before = input.value.slice(0, from)
        from -= (e.ctrlKey ? before.match(/(?:\S+\s*|\s+)$/)?.[0] : [...before].at(-1))?.length ?? 0
      }
      if (from === to && key === 'Delete') {
        const after = input.value.slice(to)
        to += (e.ctrlKey ? after.match(/^(?:\s*\S+|\s+)/)?.[0] : [...after][0])?.length ?? 0
      }
      replaceRange(input, from, to, '')
    } else if (!e.ctrlKey && !e.altKey && !e.metaKey) {
      const char = commandCharacter(e)
      if (char === undefined) return
      e.preventDefault()
      replaceRange(input, from, to, char)
    }
  }

  const fillMouse = () => {
    const c = getMouseCell?.()
    if (!c) return
    play('select')
    setText((t) => `${t.replace(/\s+$/, '')} ${c.x} ${c.y}`)
  }

  /** Tab / 点击候选：填入 */
  const applySug = (i: number) => {
    const s = sugs[i]
    if (!s) return
    if (s.fill !== text) play('select')
    setText(s.fill)
    setSel(i)
  }

  return (
    <div data-tool="console" className="g-cmd" role="dialog" aria-label="命令">
      <div className="g-cmd-head">
        <span className="g-cmd-title">命令</span>
        <span className="g-cmd-mouse">
          {getMouseCell ? (mouseCell ? `鼠标格 (${mouseCell.x}, ${mouseCell.y})` : '鼠标不在图上') : null}
        </span>
        <button type="button" className="g-cmd-close" data-sfx-skip onClick={closeManually}>
          关闭 ESC
        </button>
      </div>

      <div className="g-cmd-section">历史记录 <small>{entries.length}</small></div>
      <div className="g-cmd-log" role="log" aria-label="命令输出" ref={logRef}>
        {entries.map((e, i) => (
          <div key={i} className={`g-cmd-line is-${e.kind}`}>
            {e.text}
          </div>
        ))}
      </div>

      {/* 自动补全候选（仿 MC：↑↓ 选、Tab 填） */}
      <div className="g-cmd-section is-suggestions">命令候选 <small>{sugs.length} · Tab 补全</small></div>
      <div className="g-cmd-sug" aria-label="命令候选">
        {!sugs.length && <div className="g-cmd-empty">无匹配候选</div>}
          {sugs.map((s, i) => (
            <div
              key={s.cmd + i}
              className={`g-cmd-sug-item${i === sel ? ' is-on' : ''}`}
              onMouseDown={(ev) => {
                ev.preventDefault()
                applySug(i)
              }}
            >
              <span className="g-cmd-sug-cmd">{s.cmd}</span>
              {s.hint ? <span className="g-cmd-sug-hint">{s.hint}</span> : null}
            </div>
          ))}
      </div>

      <div className="g-cmd-box">
        <span className="g-cmd-slash">/</span>
        <input
          ref={inputRef}
          className="g-cmd-input"
          value={text}
          readOnly={directKeys}
          lang="en"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="命令输入"
          placeholder={getMouseCell ? "输命令 · Tab 补全 / 无候选时填鼠标格 · ↑↓ 选" : "输命令 · Tab 补全 · ↑↓ 选"}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (!directKeys) return
            e.preventDefault()
            const input = e.currentTarget
            const pasted = e.clipboardData.getData('text/plain').replace(/[\r\n]+/g, ' ')
            if (pasted) replaceRange(input, input.selectionStart ?? 0, input.selectionEnd ?? 0, pasted)
          }}
          onCut={(e) => {
            if (!directKeys) return
            const input = e.currentTarget
            const from = input.selectionStart ?? 0
            const to = input.selectionEnd ?? from
            if (from === to) return
            e.preventDefault()
            e.clipboardData.setData('text/plain', input.value.slice(from, to))
            replaceRange(input, from, to, '')
          }}
          onKeyDown={(e) => {
            if (!directKeys && e.nativeEvent.isComposing) return
            const key = directKeys && imeKey(e.key) ? (e.code === 'NumpadEnter' ? 'Enter' : e.code) : e.key
            if (key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              submit()
            } else if (key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              closeManually()
            } else if (key === 'Tab' && !e.shiftKey && (sugs.length > 0 || (getMouseCell && mouseCell))) {
              e.preventDefault()
              if (sugs.length > 0) applySug(sel)
              else fillMouse()
            } else if (key === 'ArrowRight' && (e.ctrlKey || e.altKey)) {
              e.preventDefault()
              if (sugs.length > 0) applySug(sel)
            } else if (key === 'ArrowUp') {
              e.preventDefault()
              if (sugs.length > 0) {
                setSel((i) => (i <= 0 ? sugs.length - 1 : i - 1))
                return
              }
              if (history.length === 0) return
              const next = Math.min(history.length - 1, histIndex + 1)
              setHistIndex(next)
              setText(history[next])
            } else if (key === 'ArrowDown') {
              e.preventDefault()
              if (sugs.length > 0) {
                setSel((i) => (i >= sugs.length - 1 ? 0 : i + 1))
                return
              }
              const next = histIndex - 1
              setHistIndex(next)
              setText(next >= 0 ? history[next] : '')
            } else if (directKeys) {
              editCommand(e, key)
            }
          }}
        />
      </div>
    </div>
  )
}
