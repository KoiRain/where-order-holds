import { FilterMark } from './OpticalFigures'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'
import type { SettingsProps } from '../contracts'
import { LocalFilesSettings } from './LocalFilesSettings'
import { getRole } from '../../save/fileStorage'
import { canEditSave } from '../../save/permissions'
import { BGM_FILES } from '../../audio/audio-files'
import { play } from '../../audio/sfx'
// N11：设置与暂停/结算共用 .g-dialog-* 骨架（game.css 里定义）

const channels = [ ['显示辅助','FIELD'], ['声音','AUDIO'], ['节奏','CLOCK'], ['本地文件','LOCAL I/O'], ['存档','ARCHIVE'] ] as const

const SPEEDS = [1, 2, 3] as const
const FPS_LIMITS = [30, 60, 90, 120, 144, 0] as const

function SwitchRow({
  name,
  desc,
  checked,
  onToggle,
}: {
  name: string
  desc: string
  checked: boolean
  onToggle(): void
}) {
  return (
    <div className="sh-row">
      <div className="sh-row-text">
        <p className="sh-row-name">{name}</p>
        <p className="sh-row-desc">{desc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={name}
        className="sh-switch"
        onClick={onToggle}
      >
        <span className="sh-switch-track" aria-hidden="true">
          <span className="sh-switch-knob" />
        </span>
      </button>
    </div>
  )
}

export function SettingsModal(props: SettingsProps) {
  const {
    settings,
    version,
    inGame,
    onChange,
    onResetSave,
    onExport,
    onImport,
    onClose,
    onMainMenu,
  } = props

  const [section, setSection] = useState('显示辅助')
  const [confirmingReset, setConfirmingReset] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [])

  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) onClose()
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file) onImport(file)
    event.target.value = ''
  }

  function confirmReset() {
    setConfirmingReset(false)
    onResetSave()
  }

  return (
    <div className="sh-modal-layer oc-layer" onClick={handleBackdrop}>
      <div
        className="sh-modal sh-settings g-dialog-panel oc-shell oc-settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sh-settings-title"
        tabIndex={-1}
        ref={cardRef}
      >
        <header className="sh-modal-head">
          <div><p className="sh-kicker">FILTER BANK　/　系统校准</p><h2 id="sh-settings-title">设置</h2></div>
          <FilterMark channel={channels.findIndex(([name]) => name === section)}/>
        </header>
        <nav className="register-index" aria-label="设置分类">
          {channels.map(([name,code],i) => <button type="button" key={name} aria-current={section===name?'page':undefined} onClick={() => {setSection(name);setConfirmingReset(false)}}><small aria-hidden="true">{String(i+1).padStart(2,'0')} / {code}</small>{name}</button>)}
        </nav>
        <div className="sh-modal-body g-dialog-body">
          <section className="sh-section" hidden={section!=='显示辅助'}>
            <h3 className="sh-section-label">显示辅助</h3>
            <div className="sh-rows">
              <SwitchRow
                name="格线"
                desc="在地面上显示地格与可建位。"
                checked={settings.grid}
                onToggle={() => onChange({ grid: !settings.grid })}
              />
              <SwitchRow
                name="塔射程圈"
                desc="选中塔时显示其攻击覆盖范围。"
                checked={settings.ranges}
                onToggle={() => onChange({ ranges: !settings.ranges })}
              />
            </div>
          </section>

          <section className="sh-section" hidden={section!=='声音'}>
            <h3 className="sh-section-label">声音</h3>
            <div className="sh-rows">
              <SwitchRow
                name="音效"
                desc="界面点击、命中与击杀、熵体啃塔、序锚吐息与碎裂。"
                checked={settings.sfx}
                onToggle={() => onChange({ sfx: !settings.sfx })}
              />
              <div className="sh-row" style={{ flexWrap: 'wrap' }}>
                <label className="sh-row-text" htmlFor="sh-sfx-volume">
                  <span className="sh-row-name">音效音量</span>
                </label>
                <div
                  className="sh-row-action"
                  style={{ flex: '1 1 12rem', minWidth: 0, maxWidth: '100%' }}
                >
                  <input
                    id="sh-sfx-volume"
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={settings.sfxVolume}
                    aria-label="音效音量"
                    style={{ flex: '1 1 auto', minWidth: 0, width: 'min(12rem, 100%)' }}
                    onChange={(event) => onChange({ sfxVolume: event.currentTarget.valueAsNumber })}
                  />
                  <span style={{ flex: '0 0 3.5rem', textAlign: 'right' }}>{settings.sfxVolume}%</span>
                </div>
              </div>
              <SwitchRow
                name="背景音乐"
                desc={Object.keys(BGM_FILES).length === 0 ? '暂无曲目' : '从 audio/ 目录读取曲目。文件不在时静默，不影响游戏。'}
                checked={settings.music}
                onToggle={() => onChange({ music: !settings.music })}
              />
              <div className="sh-row" style={{ flexWrap: 'wrap' }}>
                <label className="sh-row-text" htmlFor="sh-music-volume">
                  <span className="sh-row-name">背景音乐音量</span>
                </label>
                <div
                  className="sh-row-action"
                  style={{ flex: '1 1 12rem', minWidth: 0, maxWidth: '100%' }}
                >
                  <input
                    id="sh-music-volume"
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={settings.musicVolume}
                    aria-label="背景音乐音量"
                    style={{ flex: '1 1 auto', minWidth: 0, width: 'min(12rem, 100%)' }}
                    onChange={(event) => onChange({ musicVolume: event.currentTarget.valueAsNumber })}
                  />
                  <span style={{ flex: '0 0 3.5rem', textAlign: 'right' }}>{settings.musicVolume}%</span>
                </div>
              </div>
            </div>
          </section>

          <section className="sh-section" hidden={section!=='节奏'}>
            <h3 className="sh-section-label">节奏</h3>
            <div className="sh-rows">
              <div className="sh-row">
                <div className="sh-row-text">
                  <p className="sh-row-name">默认倍速</p>
                  <p className="sh-row-desc">新对局开始时采用的节奏。</p>
                </div>
                <div className="sh-seg" role="radiogroup" aria-label="默认倍速">
                  {SPEEDS.map((speed) => (
                    <button
                      key={speed}
                      type="button"
                      role="radio"
                      aria-checked={settings.speed === speed}
                      className="sh-seg-btn"
                      onClick={() => onChange({ speed })}
                    >
                      {speed}×
                    </button>
                  ))}
                </div>
              </div>
              <div className="sh-row">
                <div className="sh-row-text">
                  <p className="sh-row-name">性能限制</p>
                  <p className="sh-row-desc">限制游戏更新与绘制帧率；较低上限可减少设备负载。</p>
                </div>
                <div className="sh-seg sh-fps-seg" role="radiogroup" aria-label="性能限制">
                  {FPS_LIMITS.map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      role="radio"
                      aria-checked={settings.fpsLimit === fps}
                      className="sh-seg-btn"
                      onClick={() => onChange({ fpsLimit: fps })}
                    >
                      {fps === 0 ? '无限制' : `${fps} FPS`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <div hidden={section!=='本地文件'}><LocalFilesSettings inGame={inGame} /></div>
          <section className="sh-section" hidden={section!=='存档'}>
            <h3 className="sh-section-label">存档</h3>
            <div className="sh-rows">
              <div className="sh-row">
                <div className="sh-row-text">
                  <p className="sh-row-name">导出存档</p>
                  <p className="sh-row-desc">把当前进度写成一个 JSON 文件。</p>
                </div>
                <div className="sh-row-action">
                  <button type="button" className="sh-btn sh-btn-ghost g-dialog-btn" onClick={onExport}>
                    导出
                  </button>
                </div>
              </div>

              {canEditSave(getRole()) && <>
              <div className="sh-row">
                <div className="sh-row-text">
                  <p className="sh-row-name">导入存档</p>
                  <p className="sh-row-desc">从 JSON 文件恢复进度，会覆盖当前的记录。</p>
                </div>
                <div className="sh-row-action">
                  <button
                    type="button"
                    className="sh-btn sh-btn-ghost g-dialog-btn"
                    onClick={() => {
                      play('uiOpen')
                      fileRef.current?.click()
                    }}
                  >
                    导入
                  </button>
                  <input
                    ref={fileRef}
                    className="sh-file-input"
                    type="file"
                    accept="application/json"
                    aria-hidden="true"
                    tabIndex={-1}
                    onChange={handleFile}
                  />
                </div>
              </div>

              <div className="sh-row sh-row-danger">
                <div className="sh-row-text">
                  <p className="sh-row-name">重置存档</p>
                  <p className="sh-row-desc" aria-live="polite">
                    {confirmingReset
                      ? '确认后会清空全部关卡记录与熵体图鉴，无法撤回。'
                      : '清空全部进度，回到第一次进入的状态。'}
                  </p>
                </div>
                {confirmingReset ? (
                  <div className="sh-row-action">
                    <button
                      type="button"
                      className="sh-btn sh-btn-ghost g-dialog-btn"
                      onClick={() => {
                        play('back')
                        setConfirmingReset(false)
                      }}
                    >
                      取消
                    </button>
                    <button type="button" className="sh-btn sh-btn-danger g-dialog-btn g-dialog-btn-danger" onClick={confirmReset}>
                      确认重置
                    </button>
                  </div>
                ) : (
                  <div className="sh-row-action">
                    <button
                      type="button"
                      className="sh-btn sh-btn-danger-ghost g-dialog-btn g-dialog-btn-danger"
                      onClick={() => {
                        play('uiOpen')
                        setConfirmingReset(true)
                      }}
                    >
                      重置
                    </button>
                  </div>
                )}
              </div>
              </>}
            </div>
          </section>

          {inGame && onMainMenu ? (
            <button type="button" className="sh-btn sh-btn-line g-dialog-btn" onClick={onMainMenu}>
              <span className="sh-btn-glyph" aria-hidden="true">
                ←
              </span>
              返回主菜单
            </button>
          ) : null}
        </div>

        <footer className="sh-modal-foot">
          <span className="sh-modal-version">{version}</span>
          <button type="button" className="sh-btn sh-btn-primary sh-push g-dialog-btn g-dialog-btn-primary" onClick={onClose}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  )
}
