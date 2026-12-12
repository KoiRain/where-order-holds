import './live-run.css'

/**
 * 图编演算时的唯一界面：图编与刷怪窗口都收进这条上侧栏，
 * 只留倍率和两个键，让画面本身占满视野。
 */
export function LiveRunBar({ paused, speed, vanished, alive, onSpeed, onTogglePause, onEnd }: {
  paused: boolean
  speed: number
  vanished: number
  alive: number
  onSpeed(v: number): void
  onTogglePause(): void
  onEnd(): void
}) {
  return <aside className="live-run" data-role="live-run-bar" data-paused={paused || undefined} aria-label="实时演算控制">
    <span className="live-run-state"><i aria-hidden="true"/>{paused ? '演算已暂停' : '实时演算'}</span>
    <label className="live-run-speed">
      <span>倍率</span>
      <input type="range" min={1} max={10} step={1} value={speed} data-role="live-speed"
        onChange={(e) => onSpeed(Number(e.target.value))}/>
      <em>{speed}×</em>
    </label>
    <span className="live-run-count">已消失 <b>{vanished}</b> · 场上 <b>{alive}</b></span>
    <span className="live-run-keys"><kbd>空格</kbd>{paused ? '继续' : '暂停'}<kbd>Enter</kbd>结束</span>
    <button type="button" className="live-run-toggle" onClick={onTogglePause}>{paused ? '继续' : '暂停'}</button>
    <button type="button" className="live-run-end" onClick={onEnd}>结束演算</button>
    <span className="live-run-fold" aria-hidden="true">图编 · 刷怪窗口已收起</span>
  </aside>
}
