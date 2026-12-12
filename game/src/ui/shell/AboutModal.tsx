import { FilterMark } from './OpticalFigures'
import { useEffect, useRef } from 'react'
import type { MouseEvent } from 'react'
import type { AboutProps } from '../contracts'

export function About(props: AboutProps) {
  const { version, onClose } = props
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [])

  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose()
  }

  return (
    <div className="sh-modal-layer oc-layer" onClick={handleBackdrop}>
      <div
        className="sh-modal sh-about oc-about oc-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sh-about-title"
        tabIndex={-1}
        ref={cardRef}
      >
        <header className="sh-modal-head sh-about-head">
          <FilterMark channel={4}/>
          <p className="sh-kicker">COLOPHON　/　关于</p>
          <h2 id="sh-about-title">存序无终</h2>
          <p className="sh-about-version">
            <span>版本</span>
            <b>{version}</b>
            <span className="sh-about-tag">未公开测试版</span>
          </p>
        </header>

        <div className="sh-modal-body">
          <blockquote className="sh-thesis sh-about-thesis">
            <span>秩序，不是把混沌关在门外。</span>
            <span className="sh-thesis-em">秩序，是给混沌一个位置。</span>
          </blockquote>

          <section className="sh-section">
            <h3 className="sh-section-label">T3 新增</h3>
            <ul className="sh-keys">
              <li>波次 burst：熵体成批涌出（开局第一波就能看到）</li>
              <li>序锚吐息：守潮潮汐结束（110 秒）冲刷全场，熵进熵井；测试命令 `/breath` 可立刻触发</li>
              <li>拟人寻路：熵体只朝序锚走，岔口分流、路线是习惯；测试命令 `/path` 画出剩余路径</li>
              <li>
                资源统一叫「序流」：开局写多少就是多少，难度只改血量 / 掉落，不再乘起始资源。
              </li>
            </ul>
          </section>

          <section className="sh-section">
            <h3 className="sh-section-label">操作</h3>
            <ul className="sh-keys">
              <li>数字键 1–9 选塔 · 左键直接放置（可连放；右键 / ESC 取消）</li>
              <li>
                <kbd className="sh-kbd">Shift</kbd> + <kbd className="sh-kbd">1 / 2 / 3</kbd>
                倍速
              </li>
              <li>
                <kbd className="sh-kbd">↑ / ↓</kbd>
                倍速 ±1（调试模式 1–10，对局 1–3）
              </li>
              <li>
                <kbd className="sh-kbd">ESC</kbd>
                暂停 / 继续
              </li>
              <li>
                <kbd className="sh-kbd">E</kbd>
                打开升级树〈未开放〉
              </li>
            </ul>
          </section>
        </div>

        <footer className="sh-modal-foot">
          <span className="sh-foot-quiet">点击遮罩亦可关闭</span>
          <button type="button" className="sh-btn sh-btn-primary sh-push" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
