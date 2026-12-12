import { asDeveloper } from './developer-fixture'
asDeveloper()
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { draftFromRegion } from '../src/game/editor'
import {
  defaultPlan,
  loadPanelPos,
  loadPanelPrefs,
  loadSpawnPlan,
  PANEL_MIN_H,
  PANEL_MIN_W,
  savePanelPos,
  savePanelPrefs,
  saveSpawnPlan,
} from '../src/game/spawnPlan'
import { loadSavedDraft, saveDraft } from '../src/game/editor'

/** 内存版 localStorage：node 环境没有真的 Storage，行为对齐就行 */
function memStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => {
      m.delete(k)
    },
    setItem: (k: string, v: string) => {
      m.set(k, String(v))
    },
  } as Storage
}

beforeEach(() => {
  const ls = memStorage()
  ;(globalThis as unknown as { window: unknown }).window = { localStorage: ls }
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = ls
})

afterEach(() => {
  delete (globalThis as unknown as Record<string, unknown>).window
  delete (globalThis as unknown as Record<string, unknown>).localStorage
})

/**
 * 调试内容必须"退出就存、下次自动读回"（用户要求）。
 * 这里守的是三条底层链路：面板位置+尺寸、刷怪方案、地图草稿。
 */
describe('调试内容的存档与读回', () => {
  it('调试窗口的位置与尺寸能存下来再读回（缩放过的窗口下次还是那么大）', () => {
    savePanelPos({ x: 120, y: 88, collapsed: true, w: 520, h: 610 })
    expect(loadPanelPos()).toEqual({ x: 120, y: 88, collapsed: true, w: 520, h: 610 })
  })

  it('老存档只有 x/y 也能读（不会因为缺 w/h 炸掉）', () => {
    ;(globalThis as unknown as { localStorage: Storage }).localStorage.setItem(
      'cunxu.spawn.panel',
      JSON.stringify({ x: 40, y: 60, collapsed: false }),
    )
    const p = loadPanelPos()
    expect(p).not.toBeNull()
    expect(p!.x).toBe(40)
    expect(p!.y).toBe(60)
    // 没缩过 → 让 CSS 用默认宽度、高度自适应
    expect(p!.w).toBeUndefined()
    expect(p!.h).toBeUndefined()
  })

  it('比最小尺寸还小的宽高不认（回退默认），避免缩成一条缝打不开', () => {
    savePanelPos({ x: 0, y: 0, collapsed: false, w: PANEL_MIN_W - 10, h: PANEL_MIN_H - 10 })
    const p = loadPanelPos()!
    expect(p.w).toBeUndefined()
    expect(p.h).toBeUndefined()
  })

  it('调试中心的外观设置（透明度/缩放/记住位置）能存下来读回', () => {
    savePanelPrefs({ alpha: 0.6, zoom: 1.2, remember: false })
    expect(loadPanelPrefs()).toEqual({ alpha: 0.6, zoom: 1.2, remember: false })
  })

  it('外观设置的越界值会被夹回合理范围（老存档/手改文件也不至于坏掉）', () => {
    savePanelPrefs({ alpha: 9, zoom: 0.1, remember: true })
    const p = loadPanelPrefs()
    expect(p.alpha).toBe(1)
    expect(p.zoom).toBe(0.85)
    expect(p.remember).toBe(true)
  })

  it('刷怪方案存下来能读回（改到一半退出也不丢）', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const plan = defaultPlan('0-1', [5, 9], 20, 12)
    plan.groups[0].name = '改过的组'
    plan.groups[0].waves[0].label = '第一波-自定义'
    saveSpawnPlan('0-1', plan)
    const back = loadSpawnPlan('0-1')
    expect(back).not.toBeNull()
    expect(back!.groups[0].name).toBe('改过的组')
    expect(back!.groups[0].waves[0].label).toBe('第一波-自定义')
    expect(back!.cols).toBe(plan.cols)
    expect(back!.rows).toBe(plan.rows)
    expect(cfg.level.id).toBe('0-1')
  })

  it('地图草稿（地块 / 刷怪格 / 岔口）存下来能读回', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const draft = draftFromRegion(cfg.region)
    const spawnCell = draft.spawns[0]
    draft.tiles[spawnCell] = 5
    saveDraft('0-1', draft)
    const back = loadSavedDraft('0-1')
    expect(back).not.toBeNull()
    expect(back!.cols).toBe(draft.cols)
    expect(back!.rows).toBe(draft.rows)
    expect(back!.tiles[spawnCell]).toBe(5)
    expect(back!.spawns).toEqual(draft.spawns)
    expect(back!.anchorCell).toBe(draft.anchorCell)
  })
})
