// T11.9.31：演算与图编的六条口径。
//
//   · 进图编不重置时间轴：先把世界停住，再走过场；
//   · 演算另起一局（从零开始计），并自动放开部署；
//   · 演算条贴屏幕下沿，不压顶部 HUD；
//   · 演算中不改地图（平移照旧，笔刷一律不落地）；
//   · 调试窗口高度固定，调波次不会撑大；
//   · 演算不弹结算，结束时自动暂停且不退出演算。
//
// 浏览器行为由 scripts 里的实跑核对，这里用静态断言把口径钉住。

import { describe, expect, it } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readFileSync } from 'node:fs'

const read = (p: string): string => readFileSync(p, 'utf8') as string
const screen = read('src/game/GameScreen.tsx')
const css = read('src/ui/game/live-run.css')

describe('T11.9.31 进图编保持现场', () => {
  it('进图编先停表，再走过场（时间轴 / 波次 / 场上敌人原样）', () => {
    const at = screen.indexOf('fade.run(FADE_LABELS.editor, enterEditorCore)')
    expect(at).toBeGreaterThan(-1)
    const before = screen.slice(Math.max(0, at - 400), at)
    expect(before).toContain('setPaused(true)')
  })

  it('reloadRun 带 keepEditor：演算重开一局不清图编状态', () => {
    expect(screen).toContain('reloadRun = useCallback((requireDraft = false, keepEditor = false)')
    expect(screen).toContain('if (!keepEditor) {')
  })
})

describe('T11.9.31 演算从零开始计', () => {
  it('开演算走重开：写盘草稿 → reloadRun(true, true) → 放开部署', () => {
    expect(screen).toContain('liveRestartRef')
    expect(screen).toContain('saveDraft(levelId, edit.draft)')
    expect(screen).toContain('return reloadRun(true, true)')
    expect(screen).toContain('if (fresh.deployPending) deploy(fresh)')
  })
})

describe('T11.9.31 演算条不压 HUD', () => {
  it('贴在屏幕下沿，不是顶部', () => {
    expect(css).toMatch(/\.live-run \{[^}]*bottom: 0;/s)
    expect(css).not.toMatch(/\.live-run \{[^}]*top: 0;/s)
  })

  it('演算时收起地块引导条（下面那条横栏让给演算条）', () => {
    expect(screen).toContain('{editorUI && !snap.realtime ? (')
  })
})

describe('T11.9.31 演算中不改地图', () => {
  it('笔刷入口在 realtime 时直接返回，只放行平移', () => {
    expect(screen).toContain('if (realtimeRef.current) {')
    expect(screen).toContain('演算中不改地图 · 先结束演算')
  })
})

describe('T11.9.31 演算不弹结算', () => {
  it('对局结束：图编里只暂停，不交给结算层', () => {
    expect(screen).toContain('if (editRef.current) {')
    expect(screen).toContain('演算结束 · 序锚守住了（已暂停）')
    expect(screen).toContain('演算结束 · 序锚碎了（已暂停）')
    const at = screen.indexOf('onRunEndRef.current(state)')
    const before = screen.slice(Math.max(0, at - 500), at)
    expect(before).toContain('} else {')
  })
})
