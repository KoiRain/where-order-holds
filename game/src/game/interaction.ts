// 对局交互的状态机（纯逻辑，不碰 React / DOM）。
//
// T5 A2 的 ESC 优先级写在这里，界面只负责照着执行；
// 测试直接对着这个函数断言，不靠模拟键盘事件。

export type EscAction = 'closeCommand' | 'resume' | 'cancelPlacing' | 'openPause'

export interface EscState {
  /** 命令条开着 */
  commandOpen: boolean
  /** 暂停弹窗开着 */
  pauseModal: boolean
  /** 正在放置的塔 id（null = 没在放置态） */
  placing: string | null
}

/**
 * ESC 的优先级（T5 A2）：
 *
 * ```
 * 命令条 → 只关命令条
 * 暂停弹窗 → 关弹窗并继续
 * 放置态 → 只取消放置
 * 其它 → 打开暂停弹窗
 * ```
 */
export function escAction(s: EscState): EscAction {
  if (s.commandOpen) return 'closeCommand'
  if (s.pauseModal) return 'resume'
  if (s.placing !== null) return 'cancelPlacing'
  return 'openPause'
}

/** 暂停弹窗第三个按钮的文案：调试模式里回对局，平时回选关 */
export function pauseExitLabel(editing: boolean): string {
  return editing ? '退出调试模式' : '退出游戏'
}
