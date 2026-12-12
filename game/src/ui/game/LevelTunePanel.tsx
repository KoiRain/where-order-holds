// T10.1：调试中心 → 本关。
//
// 只放「这一关独有」的调参：潮汐时长 / 各相位终点 / 初始资源 / 可用敌种 / boss。
// 按 `level.code` 存，A 关的改动不会影响 B 关。
// 波次的开始时间与每批数量/间隔/延迟/散布仍在「刷怪控制 → 波次」里改（同一套持久化）。

import './tool-optics.css'
import { confirmOptical } from '../optics/opticalNotice'
import { useRef, useState } from 'react'
import { ENEMIES, REGION, findLevel } from '../../data'
import { applyLevelTunables, countTunables, economyStartEnergy } from '../../core/tunables'
import { NumField } from './NumField'
import { useTunables } from './TunablesContext'

type Section = 'tide' | 'start' | 'enemies'

const SECTION_LABEL: Record<Section, string> = {
  tide: '潮汐',
  start: '初始',
  enemies: '敌种',
}

function downloadJson(text: string, name: string): void {
  try {
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  } catch {
    /* ignore */
  }
}

const nearly = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9

export function LevelTunePanel() {
  const tune = useTunables()
  const [section, setSection] = useState<Section>('tide')
  const [field, setField] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const raw = findLevel(tune.levelId)
  if (!raw) {
    return (
      <section className="spawn-sec" data-tool="level">
        <p className="spawn-warn">找不到关卡 {tune.levelId || '（未进入对局）'}，无法调参。</p>
      </section>
    )
  }

  const level = applyLevelTunables(raw, tune.data)
  const row = tune.data.levels[raw.code] ?? {}
  /** T10.0.10b：本关空值时继承到的全局开局序流 */
  const globalStartEnergy = economyStartEnergy(tune.data) ?? REGION.startEnergy
  const changedHere = Object.keys(row).length
  const changedTotal = countTunables(tune.data)

  const setKey = (key: string, value: number | string | boolean | null): void => {
    tune.setLevel(key, value)
  }

  /**
   * T10.0.10b：本关数值默认空 = 继承。
   *
   * 输入框不预先塞值：空着，灰色 placeholder 写继承来的值（`170（继承）`）；
   * 只有用户真的输入数字才生成本关覆盖；清空 = 退回继承。
   * 优先级写死：本关覆盖 > 全局 > 关卡默认。
   */
  const num = (
    key: string,
    label: string,
    value: number,
    original: number,
    opts: {
      step?: number
      integer?: boolean
      title?: string
      /** 空值时继承到的值（缺省 = 关卡默认） */
      inherit?: number
      /** 继承来源名：全局 / 关卡默认 */
      inheritLabel?: string
    } = {},
  ) => {
    const isChanged = typeof row[key] === 'number'
    const inherit = opts.inherit ?? original
    const inheritLabel = opts.inheritLabel ?? '关卡默认'
    void value
    return (
      <label
        key={key}
        className={`tune-field${isChanged ? ' is-changed' : ''}${field === key ? ' is-sel' : ''}`}
        onPointerDown={() => setField(key)}
        title={opts.title}
      >
        <span className="tune-lbl">{label}</span>
        <NumField
          value={isChanged ? (row[key] as number) : undefined}
          step={opts.step ?? 0.1}
          integer={opts.integer}
          placeholder={`${inherit}（继承）`}
          title={isChanged ? undefined : `当前继承${inheritLabel}：${inherit}`}
          onChange={(v) => setKey(key, nearly(v, inherit) ? null : v)}
          onClear={() => setKey(key, null)}
        />
        <span
          className="tune-default"
          title={isChanged ? `本关覆盖；默认 ${original}` : `当前继承${inheritLabel}：${inherit}`}
        >
          {isChanged ? `原 ${original}` : '继承'}
        </span>
        <button
          type="button"
          className="spawn-icon tune-reset"
          disabled={!isChanged}
          onClick={(e) => {
            e.preventDefault()
            setKey(key, null)
          }}
          title="清空本关覆盖，退回继承"
        >
          默认
        </button>
      </label>
    )
  }

  const tideSection = (
    <section className="spawn-sec">
      <p className="spawn-hint">潮汐时长改完下一局生效；相位终点必须递增，系统不放水。</p>
      <div className="tune-fields">
        {num('tide.total', '潮汐总时长（秒）', level.tide.total, raw.tide.total, {
          step: 1,
          integer: true,
          title: '走完这一段就吐息并结算胜负',
        })}
        {level.tide.phases.map((phase, i) => (
          <div key={i} className="tune-fields">
            {num(`tide.phase.${i}.to`, `${phase.name} · 结束于（秒）`, phase.to, raw.tide.phases[i]?.to ?? phase.to, {
              step: 1,
              integer: true,
              title: `第 ${i + 1} 段的终点时刻；满潮走完就是结算点`,
            })}
            <label className={`tune-field${typeof row[`tide.phase.${i}.name`] === 'string' ? ' is-changed' : ''}`}>
              <span className="tune-lbl">{`第 ${i + 1} 段名称`}</span>
              <input
                className="spawn-input"
                value={phase.name}
                onChange={(e) => {
                  const v = e.target.value
                  setKey(`tide.phase.${i}.name`, v === (raw.tide.phases[i]?.name ?? '') ? null : v)
                }}
              />
              <span className="tune-default">原 {raw.tide.phases[i]?.name ?? '—'}</span>
              <button
                type="button"
                className="spawn-icon tune-reset"
                disabled={typeof row[`tide.phase.${i}.name`] !== 'string'}
                onClick={(e) => {
                  e.preventDefault()
                  setKey(`tide.phase.${i}.name`, null)
                }}
                title="恢复默认"
              >
                默认
              </button>
            </label>
          </div>
        ))}
      </div>
    </section>
  )

  const startSection = (
    <section className="spawn-sec">
      <p className="spawn-hint">
        本关开局的序流。<b>空 = 继承全局</b>：游戏属性控制器里的「初始序流」是全局值；
        真的输入数字才会生成这一关的覆盖，清空就退回继承。
      </p>
      <div className="tune-fields">
        {num(
          'startEnergy',
          '初始序流',
          levelStartFor(raw.code, row.startEnergy),
          REGION.startEnergy,
          {
            step: 10,
            integer: true,
            title: '下一局开局生效',
            inherit: globalStartEnergy,
            inheritLabel: '全局',
          },
        )}
      </div>
      <p className="spawn-hint">生效优先级：本关覆盖 &gt; 全局 &gt; 关卡默认。</p>
    </section>
  )

  const enemiesSection = (
    <section className="spawn-sec">
      <p className="spawn-hint">本关可出现的敌种；boss 标记只影响图鉴/结算文案。</p>
      <div className="spawn-chips">
        {ENEMIES.map((def) => {
          const on = level.enemies.includes(def.id)
          return (
            <button
              key={def.id}
              type="button"
              className={on ? 'spawn-chip is-on' : 'spawn-chip'}
              onClick={() => {
                const next = on ? level.enemies.filter((id) => id !== def.id) : [...level.enemies, def.id]
                const same =
                  next.length === raw.enemies.length && next.every((id, i) => id === raw.enemies[i])
                setKey('enemies', same ? null : next.join(','))
              }}
              title={`${def.name}（${def.id}）`}
            >
              {def.name}
            </button>
          )
        })}
      </div>
      <label className="spawn-set spawn-set-check">
        <input
          type="checkbox"
          checked={level.boss}
          onChange={(e) => setKey('boss', e.target.checked === raw.boss ? null : e.target.checked)}
        />
        <span>本关有 boss</span>
      </label>
      <p className="spawn-hint">
        波次的开始时间 / 每批数量 / 间隔 / 延迟 / 散布：在「刷怪控制 → 波次」里改，同样是按关持久化。
      </p>
    </section>
  )

  return (
    <section className="spawn-sec" data-tool="level">
      <header className="tool-caption">关卡校准 <small>{raw.code} · {raw.name}</small></header>
      <div className="tune-crumbs" aria-label="面包屑">
        <span className="tune-crumb-wrap">
          <button type="button" className="tune-crumb" onClick={() => { setSection('tide'); setField(null) }}>
            本关
          </button>
        </span>
        <span className="tune-crumb-wrap">
          <span className="tune-crumb-sep">/</span>
          <button
            type="button"
            className={`tune-crumb${field === null ? ' is-on' : ''}`}
            onClick={() => setField(null)}
          >
            {SECTION_LABEL[section]}
          </button>
        </span>
        {field ? (
          <span className="tune-crumb-wrap">
            <span className="tune-crumb-sep">/</span>
            <button type="button" className="tune-crumb is-on">{field}</button>
          </span>
        ) : null}
        <span className="spawn-hint" style={{ marginLeft: 'auto' }}>
          {raw.code} · 本关已改 {changedHere} 项
        </span>
      </div>

      <div className="tune-subtabs">
        <button type="button" className={section === 'tide' ? 'is-on' : ''} onClick={() => { setSection('tide'); setField(null) }}>
          潮汐
        </button>
        <button type="button" className={section === 'start' ? 'is-on' : ''} onClick={() => { setSection('start'); setField(null) }}>
          初始资源
        </button>
        <button type="button" className={section === 'enemies' ? 'is-on' : ''} onClick={() => { setSection('enemies'); setField(null) }}>
          敌种 / boss
        </button>
      </div>

      {section === 'tide' ? tideSection : null}
      {section === 'start' ? startSection : null}
      {section === 'enemies' ? enemiesSection : null}

      <div className="spawn-row">
        <button
          type="button"
          className="spawn-btn"
          data-destructive
          disabled={changedHere === 0}
          onClick={async () => {
            if (!(await confirmOptical(`把 ${raw.code} 的本关改动恢复默认？`))) return
            tune.clearLevel()
            setField(null)
            setMsg('本关已恢复默认')
          }}
          title="只清这一关的覆盖，不动游戏属性控制器"
        >
          本关恢复默认
        </button>
        <button
          type="button"
          className="spawn-btn"
          onClick={() => downloadJson(tune.exportJson(), '存序无终-本关调参.json')}
          title="导出全部调参（含全局）"
        >
          导出 JSON
        </button>
        <button type="button" className="spawn-btn" onClick={() => fileRef.current?.click()} title="导入之前导出的调参 JSON">
          导入 JSON
        </button>
        <span className="spawn-hint">全局共 {changedTotal} 项覆盖</span>
      </div>
      {msg ? <p className="spawn-hint">{msg}</p> : null}

      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (!f) return
          f.text()
            .then((text) => setMsg(tune.importJson(text) ? '调参已导入' : '调参 JSON 解析失败'))
            .catch(() => setMsg('读取文件失败'))
          e.target.value = ''
        }}
      />
    </section>
  )
}

function levelStartFor(code: string, override: unknown): number {
  void code
  return typeof override === 'number' && Number.isFinite(override) ? override : REGION.startEnergy
}
