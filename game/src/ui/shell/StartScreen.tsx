import type { StartScreenProps } from '../contracts'
import './shell.css'

export function StartScreen(props: StartScreenProps) {
  const { version, canContinue, onContinue, onLevelSelect, onSettings, onAbout } = props

  return (
    <div className="sh-start">
      <main className="sh-start-main">
        <section className="sh-lead" aria-labelledby="sh-start-title">
          <p className="sh-kicker">{props.version} · 训练场</p>

          <h1 className="sh-title" id="sh-start-title">
            存序无终
          </h1>

          <div className="sh-title-rule" aria-hidden="true">
            <i className="sh-rule-line" />
            <i className="sh-rule-diamond" />
            <i className="sh-rule-ticks" />
          </div>

          <blockquote className="sh-thesis">
            <span>秩序，不是把混沌关在门外。</span>
            <span className="sh-thesis-em">秩序，是给混沌一个位置。</span>
          </blockquote>
        </section>

        <nav className="sh-menu" aria-label="主菜单">
          <div className="sh-menu-head">
            <span>入口</span>
            <i aria-hidden="true" />
          </div>

          <button
            type="button"
            className="sh-menu-btn"
            onClick={onContinue}
            disabled={!canContinue}
            aria-describedby={canContinue ? undefined : 'sh-continue-hint'}
          >
            <span className="sh-menu-idx" aria-hidden="true">
              01
            </span>
            <span className="sh-menu-label">继续游戏</span>
            <span className="sh-menu-arrow" aria-hidden="true">
              →
            </span>
          </button>

          {canContinue ? null : (
            <p className="sh-menu-hint" id="sh-continue-hint">
              暂无进度
            </p>
          )}

          <button type="button" className="sh-menu-btn" onClick={onLevelSelect}>
            <span className="sh-menu-idx" aria-hidden="true">
              02
            </span>
            <span className="sh-menu-label">关卡选择</span>
            <span className="sh-menu-arrow" aria-hidden="true">
              →
            </span>
          </button>

          <button type="button" className="sh-menu-btn" onClick={onSettings}>
            <span className="sh-menu-idx" aria-hidden="true">
              03
            </span>
            <span className="sh-menu-label">设置</span>
            <span className="sh-menu-arrow" aria-hidden="true">
              →
            </span>
          </button>

          <button type="button" className="sh-menu-btn" onClick={onAbout}>
            <span className="sh-menu-idx" aria-hidden="true">
              04
            </span>
            <span className="sh-menu-label">关于</span>
            <span className="sh-menu-arrow" aria-hidden="true">
              →
            </span>
          </button>
        </nav>
      </main>

      <footer className="sh-start-foot">
        <span className="sh-version">{version} · 未公开测试版</span>
        <span className="sh-scale" aria-hidden="true">
          <span>序</span>
          <i className="sh-scale-line" />
          <span className="sh-scale-ent">熵</span>
        </span>
      </footer>
    </div>
  )
}
