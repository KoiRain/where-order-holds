import { describe, expect, it } from 'vitest'
import { escAction, pauseExitLabel, type EscAction, type EscState } from '../src/game/interaction'

/** 把动作套回状态，模拟 GameScreen 的执行结果（测的是状态机，不是键盘事件） */
function apply(s: EscState, action: EscAction): EscState {
  switch (action) {
    case 'closeCommand':
      return { ...s, commandOpen: false }
    case 'resume':
      return { ...s, pauseModal: false }
    case 'cancelPlacing':
      return { ...s, placing: null }
    case 'openPause':
      return { ...s, pauseModal: true }
  }
}

const idle: EscState = { commandOpen: false, pauseModal: false, placing: null }

describe('T5 A2：ESC 优先级', () => {
  it('命令条开着 → 只关命令条（哪怕暂停弹窗/放置态也在）', () => {
    expect(escAction({ commandOpen: true, pauseModal: false, placing: null })).toBe('closeCommand')
    expect(escAction({ commandOpen: true, pauseModal: true, placing: 'bolt' })).toBe('closeCommand')
  })

  it('暂停弹窗开着 → 关闭弹窗并继续（第二次 ESC）', () => {
    expect(escAction({ commandOpen: false, pauseModal: true, placing: null })).toBe('resume')
    expect(escAction({ commandOpen: false, pauseModal: true, placing: 'bolt' })).toBe('resume')
  })

  it('放置态下 → 只取消放置，不弹暂停窗', () => {
    expect(escAction({ commandOpen: false, pauseModal: false, placing: 'bolt' })).toBe('cancelPlacing')
  })

  it('其它情况 → 打开暂停弹窗', () => {
    expect(escAction(idle)).toBe('openPause')
  })

  it('连续按 ESC：开 → 关 → 开', () => {
    let s = idle
    s = apply(s, escAction(s))
    expect(s.pauseModal).toBe(true)
    s = apply(s, escAction(s))
    expect(s.pauseModal).toBe(false)
    s = apply(s, escAction(s))
    expect(s.pauseModal).toBe(true)
  })

  it('命令条 + 暂停弹窗叠加时，第一下只关命令条，第二下才继续', () => {
    let s: EscState = { commandOpen: true, pauseModal: true, placing: null }
    s = apply(s, escAction(s))
    expect(s.commandOpen).toBe(false)
    expect(s.pauseModal).toBe(true)
    s = apply(s, escAction(s))
    expect(s.pauseModal).toBe(false)
  })

  it('放置态下按 ESC 一次只退出放置，第二次才弹窗', () => {
    let s: EscState = { commandOpen: false, pauseModal: false, placing: 'bolt' }
    s = apply(s, escAction(s))
    expect(s.placing).toBeNull()
    expect(s.pauseModal).toBe(false)
    s = apply(s, escAction(s))
    expect(s.pauseModal).toBe(true)
  })
})

describe('T5 A2：暂停弹窗第三个按钮', () => {
  it('平时是「退出游戏」', () => {
    expect(pauseExitLabel(false)).toBe('退出游戏')
  })

  it('调试模式里是「退出调试模式」', () => {
    expect(pauseExitLabel(true)).toBe('退出调试模式')
  })
})
