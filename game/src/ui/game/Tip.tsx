// T10.0.04：共用的悬停详解气泡。
//
// 调试中心（波次面板）与游戏属性控制器**共用这一个组件**，
// 不许各写一套：样式只有 tip.css 一份，行为只有这里一份。
//
// 默认只渲染一个小问号；也可以把输入框包进来，问号贴在右侧。
// 气泡靠 CSS 的 :hover / :focus-within 显示，不需要 JS 状态。

import type { ReactNode } from 'react'
import './tip.css'

interface Props {
  /** 说明正文：这个值管什么 / 取值范围 / 改大了会怎样 */
  text: string
  /** 可选的被包裹内容（输入框、标签等） */
  children?: ReactNode
  /** 额外 class，交给使用方控制间距 */
  className?: string
  /** 气泡朝下（靠近面板顶部时用） */
  below?: boolean
}

export function Tip({ text, children, className, below = false }: Props) {
  return (
    <span className={`tip-wrap${below ? ' is-below' : ''}${className ? ` ${className}` : ''}`} data-tip={text}>
      {children}
      {children ? null : <span className="tip-anchor" aria-hidden />}
      <span className="tip-mark" tabIndex={0} role="note" aria-label={text}>
        ?
      </span>
      {/*
        气泡正文放属性，由 CSS `content: attr(data-bubble)` 渲染。
        这样 DOM 文本里不会混进说明文字 —— 表头、芯片的 textContent 保持干净，
        无障碍读屏走问号上的 aria-label。
      */}
      <span className="tip-bubble" role="tooltip" aria-hidden="true" data-bubble={text} />
    </span>
  )
}
