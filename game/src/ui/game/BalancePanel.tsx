import { useRef, useState } from 'react'
import { TOWERS } from '../../data'
import { PARTS6 } from '../../data/parts6'
import { CLEAR_REWARDS_KEY, clearRewardsFor } from '../../game/clearRewards'
import { getRuntimeTunables, setLevelOverride } from '../../core/tunables'
import { persistTunables } from './tunablesStore'
import { NumField } from './NumField'
import { BALANCE_RANGES } from '../../core/balance'
import { maxLevelOf } from '../../core/upgrades'
import { UPGRADES } from '../../data'
import type { BalanceConfig, BalanceGlobals } from '../../core/types'
import { useTunables } from './TunablesContext'
import './spawnPanel.css'

export interface BalanceGlobalDefaults {
  enemyHpMul: number
}

export interface BalancePanelProps {
  /** 当前覆盖层（`cunxu.balance.v1`） */
  config: BalanceConfig
  globalDefaults: BalanceGlobalDefaults
  onPatchGlobals(patch: Partial<BalanceGlobals>): void

  onExport(): void
  onImport(file: File): void
}

/**
 * T5 G：调试中心 → 属性。
 *
 * 保留本关等级、全局敌血倍率和旧属性文件的导入导出。
 */
export function BalancePanel(props: BalancePanelProps) {
  const { config, globalDefaults } = props
  const [sub, setSub] = useState<'level' | 'globals' | 'rewards'>('level')
  const fileRef = useRef<HTMLInputElement>(null)
  const g = config.globals ?? {}
  const tune = useTunables()
  const [rewardError, setRewardError] = useState(false)
  const rewards = clearRewardsFor(tune.data, tune.levelId)
  const toggleReward = (kind: 'towers' | 'parts', id: string) => {
    const latest = getRuntimeTunables()
    const current = clearRewardsFor(latest, tune.levelId)
    const selected = current[kind]
    const next = { ...current, [kind]: selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id] }
    const value = next.towers.length || next.parts.length ? JSON.stringify(next) : null
    const updated = setLevelOverride(latest, tune.levelId, CLEAR_REWARDS_KEY, value)
    setRewardError(!persistTunables(updated))
  }
  // T11β-c：本关最高等级存在 `cunxu.tunables.v1` 的关卡行（和时长 / 初始序流同级）。
  // 空 = 继承全局（upgrades.json 的 maxLevel，当前 4）。
  const inheritedMax = maxLevelOf(UPGRADES)
  const rawLevelMax = tune.data.levels[tune.levelId]?.maxLevel
  const levelMax =
    typeof rawLevelMax === 'number' && Number.isFinite(rawLevelMax) && rawLevelMax >= 1
      ? Math.floor(rawLevelMax)
      : undefined
  const setLevelMax = (v: number): void => {
    const next = Math.max(1, Math.round(v))
    tune.setLevel('maxLevel', next)
  }

  return (
    <section className="spawn-sec">
      <p className="spawn-hint" data-role="attribute-location">敌种、塔和序锚请在「游戏属性控制器 → 属性」里改。</p>
      <div className="spawn-tabs spawn-tabs-sub">
        <button
          type="button"
          className={sub === 'level' ? 'is-on' : ''}
          onClick={() => setSub('level')}
          title="只对这一关生效的覆盖：最高等级"
        >
          本关
        </button>
        <button
          type="button"
          className={sub === 'globals' ? 'is-on' : ''}
          onClick={() => setSub('globals')}
          title="敌血倍率"
        >
          全局
        </button>
        <button type="button" data-role="clear-rewards-tab" className={sub === 'rewards' ? 'is-on' : ''} onClick={() => setSub('rewards')}>通关解锁</button>
      </div>

      {sub === 'rewards' ? (
        <section className="spawn-sec" data-role="clear-rewards">
          <p className="spawn-hint">勾选本关胜利后解锁的内容，可多选。不勾选则本关不额外解锁。弹射塔和已拥有塔的默认配件始终可用。</p>
          {rewardError && <p role="alert">解锁配置未能写入或回读，请导出属性备份后重试。</p>}
          <fieldset><legend>塔</legend>
            {TOWERS.map(t => <label className="spawn-row" key={t.id}>
              <input type="checkbox" data-reward-tower={t.id} checked={t.id === 'bolt' || rewards.towers.includes(t.id)} disabled={t.id === 'bolt'} onChange={() => toggleReward('towers', t.id)} />
              {t.name}{t.id === 'bolt' ? '（默认拥有）' : ''}
            </label>)}
          </fieldset>
          <fieldset><legend>配件</legend>
            {PARTS6.parts.map(p => <label className="spawn-row" key={p.id}>
              <input type="checkbox" data-reward-part={p.id} checked={rewards.parts.includes(p.id)} onChange={() => toggleReward('parts', p.id)} />{p.name}
            </label>)}
          </fieldset>
        </section>
      ) : sub === 'level' ? (
        <>
          <p className="spawn-hint">
            本关的塔与序锚最高等级，下一局开局生效。超出已配置的档位时沿用最后一档。
          </p>
          <div className="bal-globals">
            <label>
              <span className="spawn-lbl">本关最高等级</span>
              <NumField
                integer
                min={1}
                step={1}
                value={levelMax ?? inheritedMax}
                title="本关覆盖：塔与序锚的最高等级"
                onChange={setLevelMax}
              />
            </label>
          </div>
        </>
      ) : (
        <>
          <p className="spawn-hint">
            敌血倍率只影响之后出生的熵体。
          </p>
          <div className="bal-globals">
            <label title="全局再乘一次敌血">
              <span className="spawn-lbl">敌血倍率</span>
              <NumField
                step={0.05}
                min={BALANCE_RANGES.enemyHpMul[0]}
                value={g.enemyHpMul ?? globalDefaults.enemyHpMul}
                onChange={(v) => props.onPatchGlobals({ enemyHpMul: v })}
              />
            </label>
          </div>
        </>
      )}

      <div className="spawn-row bal-foot">

        <button type="button" className="spawn-btn" onClick={props.onExport} title="把当前覆盖层导出成 JSON">
          导出 JSON
        </button>
        <button type="button" className="spawn-btn" onClick={() => fileRef.current?.click()} title="导入之前导出的属性 JSON">
          导入 JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) props.onImport(f)
            e.target.value = ''
          }}
        />
      </div>
    </section>
  )
}
