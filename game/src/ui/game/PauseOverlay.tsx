import { useEffect, useRef } from 'react'

import { OpticalBeam } from './OpticalBeam'

interface Props {
  /** 第三个按钮的文案：调试模式里是「退出调试模式」 */
  exitLabel: string
  onResume(): void
  onSettings(): void
  onExit(): void
}

/**
 * T5 A2 暂停弹窗。
 *
 * 全屏半透明黑 + 4px 模糊；直角、无渐变、无投影（视觉铁律）。
 * 淡入 120ms，不做弹跳。层级压过调试中心、命令条、信息弹窗。
 */
export function PauseOverlay({ exitLabel, onResume, onSettings, onExit }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="g-pause" role="dialog" aria-modal="true" aria-labelledby="g-pause-title">
      <div className="g-pause-panel g-dialog-panel" tabIndex={-1} ref={panelRef}>
        <header className="g-pause-head g-dialog-head">
          <small className="bo-code">SHUTTER / HOLD</small>
          <OpticalBeam mode="hold" />
          <h2 className="g-pause-title g-dialog-title" id="g-pause-title">
            暂停中
          </h2>
        </header>

        <div className="g-pause-body g-dialog-body">
          <div className="g-pause-actions g-dialog-actions">
            <button
              type="button"
              className="g-pause-btn g-dialog-btn"
              onClick={onResume}
              data-sfx-skip
            >
              继续游戏
            </button>
            <button type="button" className="g-pause-btn g-dialog-btn" onClick={onSettings} data-sfx-skip>
              设置
            </button>
            <button type="button" className="g-pause-btn g-dialog-btn" onClick={onExit} data-sfx-skip>
              {exitLabel}
            </button>
          </div>

          <p className="g-pause-hint">ESC 继续 · 暂停时模拟完全停止</p>
        </div>
      </div>
    </div>
  )
}
