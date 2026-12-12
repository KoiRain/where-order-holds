/**
 * T10.5 · 场景过场：黑屏加载 + 淡入淡出。
 *
 * 用法：把 <FadeProvider> 套在 App 外面，场景切换处调
 *   const fade = useFade()
 *   fade.run('编织中…', () => setScreen('game'))
 * 动作会在屏幕全黑时执行，所以新场景再重也不会被看见半张。
 *
 * 时长口径（与需求一致）：
 *   · 淡入到黑 220ms；最短黑屏 300ms；淡出 260ms；总上限 1.8s。
 *   · prefers-reduced-motion：不画过场层，直接切。
 *   · 过场层 pointer-events: none —— 永远不吞输入，也不挡调试命令。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/** 淡入到全黑 */
export const FADE_IN_MS = 220
/** 全黑最短停留（避免快机器上一闪） */
export const FADE_MIN_MS = 300
/** 淡出新场景 */
export const FADE_OUT_MS = 260
/** 兜底：超过这个时间一定先显示，不许把人卡在黑屏里 */
export const FADE_MAX_MS = 1800

/** 三种场景的文案；只有一个出处，别在界面里散写 */
export const FADE_LABELS = {
  /** 进入对局 */
  enter: '编织中…',
  /** 进调试模式（图编） */
  editor: '展开棱境…',
  /** 回主菜单 / 退出对局 / 退出图编 */
  back: '收束…',
} as const

interface FadeState {
  phase: 'in' | 'out'
  label: string
  /** 每次过场一个号，防止旧计时器把新过场关掉 */
  id: number
}

export interface FadeApi {
  run(label: string, action: () => void): void
}

const FadeContext = createContext<FadeApi>({ run: (_label, action) => action() })

export function useFade(): FadeApi {
  return useContext(FadeContext)
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** 过场结束把焦点交回画布；没有画布（外壳屏）就交回 body，别留在旧按钮上 */
function restoreFocus(): void {
  if (document.activeElement?.matches('.g-cmd-input, .sh-dev-input')) return
  const canvas = document.querySelector<HTMLElement>('.game-canvas')
  if (canvas) {
    canvas.focus({ preventScroll: true })
    return
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

export function FadeProvider({ children }: { children: ReactNode }) {
  const [fade, setFade] = useState<FadeState | null>(null)
  const timers = useRef<number[]>([])
  const running = useRef(false)
  const seq = useRef(0)

  const clearTimers = useCallback(() => {
    for (const t of timers.current) window.clearTimeout(t)
    timers.current = []
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const run = useCallback((label: string, action: () => void) => {
    if (running.current) {
      action()
      return
    }
    if (prefersReducedMotion()) {
      action()
      window.setTimeout(restoreFocus, 0)
      return
    }

    running.current = true
    const id = ++seq.current
    setFade({ phase: 'in', label, id })

    const finish = (): void => {
      if (seq.current !== id) return
      clearTimers()
      setFade(null)
      running.current = false
      restoreFocus()
    }

    // 1) 全黑后换场景 + 转淡出
    timers.current.push(
      window.setTimeout(() => {
        action()
        setFade((f) => (f && f.id === id ? { ...f, phase: 'out' } : f))
      }, FADE_MIN_MS),
    )
    // 2) 正常收尾
    timers.current.push(window.setTimeout(finish, FADE_MIN_MS + FADE_OUT_MS))
    // 3) 兜底：1.8s 还没走完就强行显示
    timers.current.push(window.setTimeout(finish, FADE_MAX_MS))
  }, [clearTimers])

  const api = useMemo<FadeApi>(() => ({ run }), [run])

  return (
    <FadeContext.Provider value={api}>
      {children}
      {fade ? (
        <div
          className={`fade-layer is-${fade.phase}`}
          data-transition
          data-phase={fade.phase}
          role="status"
          aria-live="polite"
          aria-label={fade.label}
        >
          <div className="aperture-shutters" aria-hidden="true"><i/><i/><i/><i/></div>
          <div className="fade-center">
            <svg className="transfer-prism" viewBox="0 0 128 34" fill="none" aria-hidden="true">
              <path d="M0 17h30l20-7h27l21 7h30M30 17l20 7h27l21-7" stroke="currentColor"/>
              <path d="M42 25l7-21 7 4-7 21zM57 25l7-21 7 4-7 21zM72 25l7-21 7 4-7 21z" fill="currentColor" fillOpacity=".23" stroke="currentColor"/>
            </svg>
            <span className="fade-label">{fade.label}</span>
            <span className="fade-track" aria-hidden="true">
              <i />
            </span>
          </div>
        </div>
      ) : null}
    </FadeContext.Provider>
  )
}
