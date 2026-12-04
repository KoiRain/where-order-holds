// T11β-c：选关命令条 / 删副标题 / 本关最高等级。
//
// 这一单的三条都属于"入口与配置"层面的改动，纯函数 + 静态断言兜住：
//   1. 命令条只认 `1`，未知输入只回一句话；
//   2. 副标题从详情视图与关卡数据里消失；
//   3. 最高等级按本关覆盖，老存档里的全局 maxLevel 读出来即忽略。

import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readFileSync } from 'node:fs'
import { UPGRADES, makeConfig } from '../src/data'
import { createGame, forceMaxLevels, upgradeAnchorLevel, upgradeTowerLevel } from '../src/core/sim'
import { maxLevelOf } from '../src/core/upgrades'
import {
  emptyTunables,
  getRuntimeTunables,
  levelMaxLevel,
  normalizeTunables,
  resetRuntimeTunables,
  setLevelOverride,
  setRuntimeTunables,
  setUpgradeOverride,
} from '../src/core/tunables'

const read = (p: string): string => readFileSync(p, 'utf8') as string

afterEach(() => resetRuntimeTunables())

describe('T11β-c · 本关最高等级', () => {
  it('levelMaxLevel 只读本关行；缺失 / 非法值 → undefined（继承）', () => {
    let data = emptyTunables()
    expect(levelMaxLevel(data, '0-1')).toBeUndefined()

    data = setLevelOverride(data, '0-1', 'maxLevel', 2)
    expect(levelMaxLevel(data, '0-1')).toBe(2)
    expect(levelMaxLevel(data, '9-9')).toBeUndefined()

    data = setLevelOverride(data, '0-1', 'maxLevel', 0)
    expect(levelMaxLevel(data, '0-1')).toBeUndefined()
  })

  it('makeConfig 把本关覆盖盖到 upgrades.maxLevel；没覆盖的关继承全局', () => {
    // 别的关（不存在的 code）有覆盖，不能污染 0-1
    setRuntimeTunables(setLevelOverride(emptyTunables(), '9-9', 'maxLevel', 2))
    expect(maxLevelOf(makeConfig('0-1', 'balanced').upgrades)).toBe(maxLevelOf(UPGRADES))

    setRuntimeTunables(setLevelOverride(emptyTunables(), '0-1', 'maxLevel', 2))
    expect(maxLevelOf(makeConfig('0-1', 'balanced').upgrades)).toBe(2)
  })

  it('本关 2 级：序锚与塔都卡在 Lv2，/god 也只顶到 2', () => {
    setRuntimeTunables(setLevelOverride(emptyTunables(), '0-1', 'maxLevel', 2))
    const s = createGame(makeConfig('0-1', 'balanced'))
    s.energy = 1_000_000

    expect(upgradeAnchorLevel(s).ok).toBe(true)
    expect(s.anchorLevel).toBe(2)
    const cappedAnchor = upgradeAnchorLevel(s)
    expect(cappedAnchor.ok).toBe(false)
    expect(cappedAnchor.reason).toContain('已满级')

    const tower = s.towers[0]!
    expect(upgradeTowerLevel(s, tower.id).ok).toBe(true)
    expect(tower.level).toBe(2)
    const cappedTower = upgradeTowerLevel(s, tower.id)
    expect(cappedTower.ok).toBe(false)
    expect(cappedTower.reason).toContain('已满级')

    forceMaxLevels(s)
    expect(s.anchorLevel).toBe(2)
    expect(tower.level).toBe(2)
  })

  it('本关 6 级：能升到 6；等级数值表只有 4 档也不崩', () => {
    setRuntimeTunables(setLevelOverride(emptyTunables(), '0-1', 'maxLevel', 6))
    const cfg = makeConfig('0-1', 'balanced')
    expect(maxLevelOf(cfg.upgrades)).toBe(6)

    const s = createGame(cfg)
    s.energy = 1_000_000
    for (let lv = 1; lv < 6; lv++) {
      const r = upgradeAnchorLevel(s)
      expect(r.ok, `锚 Lv${lv}→${lv + 1}: ${r.reason}`).toBe(true)
    }
    expect(s.anchorLevel).toBe(6)

    const tower = s.towers[0]!
    for (let lv = 1; lv < 6; lv++) {
      const r = upgradeTowerLevel(s, tower.id)
      expect(r.ok, `塔 Lv${lv}→${lv + 1}: ${r.reason}`).toBe(true)
    }
    expect(tower.level).toBe(6)

    const capped = upgradeTowerLevel(s, tower.id)
    expect(capped.ok).toBe(false)
    expect(capped.reason).toContain('已满级')
  })

  it('老存档里的全局 upgrades.maxLevel 读出即丢，不再生效也不报错', () => {
    const old = setUpgradeOverride(emptyTunables(), 'maxLevel', 6)
    expect(normalizeTunables(old).upgrades.maxLevel).toBeUndefined()

    setRuntimeTunables(old)
    expect(getRuntimeTunables().upgrades.maxLevel).toBeUndefined()
    expect(maxLevelOf(makeConfig('0-1', 'balanced').upgrades)).toBe(maxLevelOf(UPGRADES))
  })
})

describe('T11β-c · 选关命令条与副标题', () => {
  it('App 用可见命令条；「需先进入关卡」已删', () => {
    const app = read('src/App.tsx')
    expect(app).toContain('ShellCommandBar')
    expect(app).not.toContain('需先进入关卡')
    expect(app).not.toContain('setSoloToast')
  })

  it('选关页共享命令栏并识别编辑指令', () => {
    const bar = read('src/ui/shell/ShellCommandBar.tsx')
    expect(bar).toContain("command.replace(/^\\/+/, '') !== '1'")
    expect(bar).toContain('未知命令')
    expect(bar).toContain('onToggleDev()')
    expect(bar).toContain('<CommandBar')
    // Esc 的窗口行为由浏览器回归脚本验证。
  })

  it('详情不再渲染 subtitle，关卡数据里也没有模板副标题', () => {
    expect(read('src/ui/shell/LevelDetail.tsx')).not.toContain('view.subtitle')
    expect(read('src/ui/contracts.ts')).not.toMatch(/subtitle:\s*string/)
    const levels = read('src/data/levels.ts')
    expect(levels).not.toContain('湿地边缘')
    expect(levels).not.toContain('第一章')
  })

  it('游戏属性控制器里搜不到「等级上限 / maxLevel」那一项', () => {
    const panel = read('src/ui/game/TunablesPanel.tsx')
    expect(panel).not.toContain('等级上限')
    expect(panel).not.toContain(`key="maxLevel"`)
    expect(panel).not.toContain(`label="最高等级"`)
  })
})
