// T10.1.02：升级 / 造价分家、改名、两扇窗统一 -/×、屏蔽浏览器手势。
//
// 这一轮改的是「入口和窗口」，不是数值本身：
//   · 建造造价走 upgrades['towerCost.<id>']，和升级覆盖共用一份存盘；
//   · 面板拆成「升级」「造价」两页；
//   · 名字统一成「游戏属性控制器」；
//   · 手势拦截写在 GameScreen 根节点上，输入框放行。
//
// 浏览器行为没法在 node 环境真跑，静态断言 + 纯函数单测兜住可兜的部分；
// 真交互由 scripts/check-standalone.mjs 的 11 条新检查负责。

import { describe, expect, it } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readdirSync, readFileSync, statSync } from 'node:fs'
// @ts-expect-error node:path 由 vitest 运行时提供
import { join } from 'node:path'
import { TOWERS } from '../src/data'
import { towerBuildCost, towerCostKey, towersWithBuildCost } from '../src/data/towers'
import {
  emptyTunables,
  parseTunables,
  serializeTunables,
  setUpgradeOverride,
} from '../src/core/tunables'

const read = (p: string): string => readFileSync(p, 'utf8') as string

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir) as string[]) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p.replace(/\\/g, '/'))
  }
  return out
}

const OLD_NAME = '全局' + '属性控制器'
const NEW_NAME = '游戏属性控制器'

describe('T10.1.02 建造造价覆盖', () => {
  it('没有覆盖时读 towers.json；有覆盖时读全局覆盖', () => {
    const def = TOWERS[0]!
    expect(towerBuildCost(def, emptyTunables())).toBe(def.cost)

    const data = setUpgradeOverride(emptyTunables(), towerCostKey(def.id), 77)
    expect(towerBuildCost(def, data)).toBe(77)
    expect(towersWithBuildCost(data).find((t) => t.id === def.id)?.cost).toBe(77)
    // 其它塔原样返回，不改 towers.json
    expect(TOWERS[0]!.cost).toBe(def.cost)
  })

  it('建造造价能序列化 / 解析回同一份（落盘回读的基础）', () => {
    const def = TOWERS[0]!
    const data = setUpgradeOverride(emptyTunables(), towerCostKey(def.id), 77)
    const back = parseTunables(serializeTunables(data))
    expect(back?.upgrades[towerCostKey(def.id)]).toBe(77)
  })

  it('恢复默认 = 删掉覆盖键，回到 towers.json', () => {
    const def = TOWERS[0]!
    let data = setUpgradeOverride(emptyTunables(), towerCostKey(def.id), 77)
    data = setUpgradeOverride(data, towerCostKey(def.id), null)
    expect(towerBuildCost(def, data)).toBe(def.cost)
  })
})

describe('T10.1.02 面板分页与入口', () => {
  const panel = read('src/ui/game/TunablesPanel.tsx')

  it('「升级」「造价」是两个独立页签（两个不同 PageId）', () => {
    expect(panel).toMatch(/id:\s*'upgrades',\s*label:\s*'升级'/)
    expect(panel).toMatch(/id:\s*'build',\s*label:\s*'造价'/)
    expect(panel).toContain("pid === 'build'")
  })

  it('造价页按 towers.json 列塔，写全局覆盖并回读', () => {
    expect(panel).toContain('data-role="build-cost-row"')
    expect(panel).toContain('data-tower-id={t.id}')
    expect(panel).toContain('建造造价 = 从手里放下这座塔花多少序流')
    expect(panel).toContain('towerCostKey')
    expect(panel).toContain('parseTunables')
    expect(panel).toContain('setBuildSaveState')
  })

  it('升级页不再混建造造价，保留升级倍率 / 序锚梯度', () => {
    const upgradesStart = panel.indexOf('const upgradesPage')
    const buildStart = panel.indexOf('const buildPage')
    expect(upgradesStart).toBeGreaterThan(-1)
    expect(buildStart).toBeGreaterThan(upgradesStart)
    const upgradeBody = panel.slice(upgradesStart, buildStart)
    expect(upgradeBody).not.toContain('build-cost-row')
    expect(upgradeBody).toContain('LEVEL_STEPS')
    expect(upgradeBody).toContain("costRow('anchorCost'")
  })

  it('两页都有悬停说明', () => {
    expect(panel).toContain('<Tip')
    // 造价每行都有说明；升级的造价行通过 NumField title 提供说明
    expect(panel).toContain('从手里放下这座塔时扣多少序流')
    expect(panel).toContain('每次升级更贵')
  })
})

describe('T10.1.02 改名', () => {
  it('src 里旧名 0 处，新名出现在窗口 / 芯片', () => {
    const files = walk('src').filter((f) => /\.(ts|tsx|css|json)$/.test(f))
    const hits = files.filter((f) => read(f).includes(OLD_NAME))
    expect(hits, hits.join(', ')).toEqual([])

    const panel = read('src/ui/game/TunablesPanel.tsx')
    const bar = read('src/ui/game/MapEditorBar.tsx')
    expect(panel).toContain(NEW_NAME)
    expect(bar).toContain(NEW_NAME)
    // 存储 key 不变（只改显示名）
    const store = read('src/ui/game/tunablesStore.ts')
    expect(store).toContain("'cunxu.tunables.v1'")
  })
})

describe('T10.1.02 两扇窗的 ×（T11.9.31 起不再有窄条）', () => {
  const spawn = read('src/ui/game/SpawnPanel.tsx')
  const tune = read('src/ui/game/TunablesPanel.tsx')
  const screen = read('src/game/GameScreen.tsx')
  const bar = read('src/ui/game/MapEditorBar.tsx')

  it('两扇窗只有 ×：关进顶部引导条', () => {
    expect(spawn).toContain('data-role="spawn-close"')
    expect(tune).toContain('data-role="tune-close"')
    // 「-」收成的窄条整套删掉了：不留按钮、不留状态、不留存盘键
    expect(spawn).not.toContain('data-role="spawn-min"')
    expect(tune).not.toContain('data-role="tune-min"')
    expect(spawn).not.toContain('toggleMinimized')
    expect(tune).not.toContain('toggleMinimized')
    expect(spawn).not.toContain('cunxu.spawn.min.v1')
    expect(tune).not.toContain('cunxu.tunables.min.v1')
  })

  it('引导条芯片点一下就把窗口要回来（拖不动也回得来）', () => {
    expect(bar).toContain('onExpand')
    expect(bar).toContain('panel.onExpand()')
    expect(bar).toContain('collapseTune(false)')
    expect(screen).toContain('onExpand: () => setPanelCollapsedAndSave(false)')
  })

  it('窗口高度固定，调波次 / 切页不会撑大或缩小', () => {
    expect(spawn).toContain("height: 'min(78vh, 560px)'")
  })
})

describe('T10.1.02 浏览器手势拦截', () => {
  const screen = read('src/game/GameScreen.tsx')

  it('右键 / 拖影 / 选字 / 缩放 / 捏合都在根节点上拦', () => {
    expect(screen).toContain("root.addEventListener('contextmenu'")
    expect(screen).toContain("root.addEventListener('dragstart'")
    expect(screen).toContain("root.addEventListener('selectstart'")
    expect(screen).toContain("root.addEventListener('wheel'")
    expect(screen).toContain("root.addEventListener('gesturestart'")
    expect(screen).toContain("root.addEventListener('gesturechange'")
    expect(screen).toContain("root.addEventListener('gestureend'")
    expect(screen).toContain('e.preventDefault()')
    expect(screen).toContain('passive: false')
  })

  it('Ctrl + 滚轮 / Ctrl + +−0 拦掉，横向双指滑动尽力拦', () => {
    expect(screen).toContain('e.ctrlKey || e.metaKey')
    expect(screen).toContain("e.key === '+'")
    expect(screen).toContain("e.key === '0'")
    expect(screen).toContain('Math.abs(e.deltaX) > Math.abs(e.deltaY)')
  })

  it('输入框 / 文本域 / contenteditable 放行，不一刀切', () => {
    expect(screen).toContain("target.closest('input, textarea, select')")
    expect(screen).toContain("target.closest('[contenteditable]')")
  })

  it('建造扣费与引导条读的是覆盖后的塔列表', () => {
    expect(screen).toContain('towersWithBuildCost(tune.data)')
    expect(screen).toContain('towersRef.current.find')
    expect(screen).toContain('towers={towers}')
  })
})
