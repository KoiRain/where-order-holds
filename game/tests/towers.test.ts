import { describe, expect, it } from 'vitest'
import { TOWERS, makeConfig } from '../src/data'
import { TICK, createGame, placeTower, stepGame, towerAtCell } from '../src/core/sim'
import { pressTowerKey, shouldExitAfterPlace, towerForHotkey, towerRange, tryPlaceTower } from '../src/game/placement'
import { buildCheck } from '../src/core/sim'
import type { GameState } from '../src/core/types'

function fresh(): GameState {
  const s = createGame(makeConfig('0-1', 'balanced'))
  s.waves = []
  s.spawnQueue = []
  s.enemies = []
  return s
}

/** 找一个空地（不堵路的普通格） */
function buildableCell(s: GameState): { x: number; y: number } {
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      if (buildCheck(s, x, y, TOWERS[0].cost).ok) return { x, y }
    }
  }
  throw new Error('地图上没有可建格')
}

describe('T5 B1：towers.json', () => {
  it('两条：弹射塔与资源塔，字段齐全', () => {
    expect(TOWERS).toHaveLength(2)
    const t = TOWERS[0]
    expect(t.name).toBe('弹射塔')
    expect(t.id).toBe('bolt')
    expect(t.hotkey).toBe('1')
    expect(t.cost).toBeGreaterThan(0)
    expect(t.baseId).toBe('base-dawn')
    expect(t.launcherId).toBe('launcher-string')
    expect(t.projectileId).toBe('arrow-rough')
  })

  it('数字键按引导条顺序取塔（加塔自动往后退）', () => {
    expect(towerForHotkey(TOWERS, '1')?.id).toBe('bolt')
    expect(towerForHotkey(TOWERS, '2')?.id).toBe('ore')
    expect(towerForHotkey(TOWERS, '0')).toBeNull()
    expect(towerForHotkey(TOWERS, 'x')).toBeNull()
  })
})

describe('T5 B2：一键放置', () => {
  it('按 1 进入放置态，再按 1 取消', () => {
    const tower = towerForHotkey(TOWERS, '1')!
    let state = pressTowerKey({ towerId: null }, TOWERS, '1')
    expect(state.towerId).toBe(tower.id)
    state = pressTowerKey(state, TOWERS, '1')
    expect(state.towerId).toBeNull()
  })

  it('放置成功：塔 +1，序流 -cost，位置对', () => {
    const s = fresh()
    s.towers.length = 0
    const { x, y } = buildableCell(s)
    const before = s.energy
    const attempt = tryPlaceTower(s, TOWERS[0], x, y)
    expect(attempt.kind).toBe('placed')
    expect(s.towers).toHaveLength(1)
    expect(towerAtCell(s, x, y)).not.toBeNull()
    expect(s.energy).toBe(before - TOWERS[0].cost)
    expect(shouldExitAfterPlace(s, TOWERS[0])).toBe(false)
  })

  it('放置态可以连放两座', () => {
    const s = fresh()
    s.towers.length = 0
    s.energy = TOWERS[0].cost * 3
    const cells: { x: number; y: number }[] = []
    for (let y = 0; y < s.rows && cells.length < 2; y++) {
      for (let x = 0; x < s.cols && cells.length < 2; x++) {
        if (buildCheck(s, x, y, TOWERS[0].cost).ok) cells.push({ x, y })
      }
    }
    expect(cells).toHaveLength(2)
    expect(tryPlaceTower(s, TOWERS[0], cells[0].x, cells[0].y).kind).toBe('placed')
    expect(tryPlaceTower(s, TOWERS[0], cells[1].x, cells[1].y).kind).toBe('placed')
    expect(s.towers).toHaveLength(2)
  })

  it('序流不足：不放置，但**保持放置态**（钱不够不是"选错了塔"）', () => {
    const s = fresh()
    s.towers.length = 0
    const { x, y } = buildableCell(s)
    s.energy = TOWERS[0].cost - 1
    const before = s.towers.length
    const attempt = tryPlaceTower(s, TOWERS[0], x, y)
    expect(attempt.kind).toBe('blocked')
    if (attempt.kind === 'blocked') {
      expect(attempt.reason).toBe('序流不足')
      // 用户要求：序流不足不退出放置态，改用红色提示
      expect(attempt.exitPlacing).toBe(false)
    }
    expect(s.towers).toHaveLength(before)
  })

  it('放下之后序流不够也不退出放置态', () => {
    const s = fresh()
    s.towers.length = 0
    const { x, y } = buildableCell(s)
    s.energy = TOWERS[0].cost
    expect(tryPlaceTower(s, TOWERS[0], x, y).kind).toBe('placed')
    // 放下后序流归零：仍然留在放置态里
    expect(shouldExitAfterPlace(s, TOWERS[0])).toBe(false)
  })

  it('点到已有塔：不叠加不拆除，交给信息窗', () => {
    const s = fresh()
    s.towers.length = 0
    const { x, y } = buildableCell(s)
    expect(tryPlaceTower(s, TOWERS[0], x, y).kind).toBe('placed')
    const n = s.towers.length
    const energy = s.energy
    const attempt = tryPlaceTower(s, TOWERS[0], x, y)
    expect(attempt.kind).toBe('tower')
    expect(s.towers).toHaveLength(n)
    expect(s.energy).toBe(energy)
  })

  it('不可建格：给原因，不扣钱', () => {
    const s = fresh()
    s.towers.length = 0
    const before = s.energy
    // 序锚格
    const ax = s.anchorCell % s.cols
    const ay = Math.floor(s.anchorCell / s.cols)
    const attempt = tryPlaceTower(s, TOWERS[0], ax, ay)
    expect(attempt.kind).toBe('blocked')
    if (attempt.kind === 'blocked') expect(attempt.reason.length).toBeGreaterThan(0)
    expect(s.energy).toBe(before)
  })

  it('放下的塔用 towers.json 的三段零件（射程可查）', () => {
    const s = fresh()
    s.towers.length = 0
    const { x, y } = buildableCell(s)
    placeTower(s, x, y, TOWERS[0])
    const t = towerAtCell(s, x, y)!
    expect(t.parts.baseId).toBe(TOWERS[0].baseId)
    expect(t.stats.range).toBe(towerRange(s, TOWERS[0]))
    expect(t.stats.range).toBeGreaterThan(0)
  })
})

describe('T5 B3：快捷键重排', () => {
  it('数字键不再切倍速（倍速只归 Shift+1/2/3）', () => {
    // 这条约束由 GameScreen 的键盘分支保证；这里守住"选塔映射"不被倍速复用
    expect(towerForHotkey(TOWERS, '1')?.name).toBe('弹射塔')
    expect(towerForHotkey(TOWERS, '2')?.name).toBe('资源塔')
    expect(towerForHotkey(TOWERS, '3')).toBeNull()
  })

  it('放置不推进模拟：连放两座之间时间不走', () => {
    const s = fresh()
    s.towers.length = 0
    const t0 = s.time
    const { x, y } = buildableCell(s)
    tryPlaceTower(s, TOWERS[0], x, y)
    expect(s.time).toBe(t0)
    stepGame(s, TICK)
    expect(s.time).toBeGreaterThan(t0)
  })
})
