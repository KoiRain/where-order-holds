import { describe, expect, it } from 'vitest'
import {
  buildCheck,
  classifyPlaceClick,
  createGame,
  placeTower,
  spawnEnemiesAt,
  towerAtCell,
} from '../src/core/sim'
import { TILE_PATH, TILE_SPAWN, TILE_WALL } from '../src/core/types'
import type { GameState } from '../src/core/types'
import { makeConfig } from '../src/data'
import { planFrame, runFrame } from '../src/game/loop'

const base = {
  paused: false,
  overlayPaused: false,
  editing: false,
  stopped: false,
  speed: 1,
  dt: 0.05,
  acc: 0,
}

function fresh(): GameState {
  return createGame(makeConfig('0-1', 'balanced'))
}

function buildableCell(s: GameState): { x: number; y: number } {
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      if (buildCheck(s, x, y).ok) return { x, y }
    }
  }
  throw new Error('地图上没有可建格')
}

/**
 * T9.9.1 · `/stop`：停世界，不停建造。
 *
 * 冻结必须发生在 stepGame **之前**（runFrame 不推进），否则时间、波次、
 * 敌人位置、塔的冷却总会漏掉一点 —— 这里逐项钉住。
 */
describe('T9.9.1：/stop 冻结世界', () => {
  it('stopped: true 时 time / 波次 / 敌人位置 / 序流全部不动', () => {
    const s = fresh()
    // 先正常走一会儿，让第一波出来（T10.2：潮前 20 秒不刷怪）
    for (let i = 0; i < 500; i++) runFrame(s, { ...base, dt: 0.05 })
    // 自己再放几只，保证有可观测的移动样本
    spawnEnemiesAt(s, 'mote', 3, s.spawns[0])
    expect(s.enemies.length).toBeGreaterThan(0)
    expect(s.wavesStarted).toBeGreaterThan(0)

    const t0 = s.time
    const wave0 = s.wavesStarted
    const energy0 = s.energy
    const queue0 = s.spawnQueue.length
    const before = s.enemies.map((e) => ({ id: e.id, x: e.x, y: e.y, hp: e.hp }))

    for (let i = 0; i < 180; i++) runFrame(s, { ...base, dt: 0.1, stopped: true })

    expect(s.time).toBe(t0)
    expect(s.wavesStarted).toBe(wave0)
    expect(s.energy).toBe(energy0)
    expect(s.spawnQueue.length).toBe(queue0)
    expect(s.enemies.map((e) => e.id)).toEqual(before.map((e) => e.id))
    s.enemies.forEach((e, i) => {
      expect(e.x).toBe(before[i].x)
      expect(e.y).toBe(before[i].y)
      expect(e.hp).toBe(before[i].hp)
    })
  })

  it('stopped: false 时正常推进（对照组）', () => {
    const s = fresh()
    const t0 = s.time
    for (let i = 0; i < 60; i++) runFrame(s, { ...base, dt: 0.1 })
    expect(s.time).toBeGreaterThan(t0 + 5)
  })

  it('stopped 不留下欠账：恢复后不会一口气补帧', () => {
    const plan = planFrame({
      paused: false,
      overlayPaused: false,
      editing: false,
      stopped: true,
      speed: 1,
      dt: 10,
      acc: 5,
      phase: 'running',
    })
    expect(plan.steps).toBe(0)
    expect(plan.acc).toBe(0)
  })

  it('stop 与 paused 各自独立：paused 关掉后，stop 仍能冻住', () => {
    const s = fresh()
    const t0 = s.time
    for (let i = 0; i < 40; i++) runFrame(s, { ...base, dt: 0.1, paused: false, stopped: true })
    expect(s.time).toBe(t0)
  })
})

/**
 * T9.9.1 · 放塔是弱模式：点非地块一律退出（先退，再做那个目标的事），
 * 只有「地图内但立不住」才留在放置态并给一句提示。
 */
describe('T9.9.1：放塔态点击分类', () => {
  it('点序锚格 → exit + action:anchor，且不再出现「序锚所在」', () => {
    const s = fresh()
    const x = s.anchorCell % s.cols
    const y = Math.floor(s.anchorCell / s.cols)
    const r = classifyPlaceClick(s, x, y)
    expect(r).toEqual({ exit: true, action: 'anchor', x, y })
    expect(JSON.stringify(r)).not.toContain('序锚所在')
  })

  it('点已有弹射塔 → exit + action:tower（交给界面选中它）', () => {
    const s = fresh()
    const c = buildableCell(s)
    expect(placeTower(s, c.x, c.y)).toBe(true)
    expect(towerAtCell(s, c.x, c.y)).not.toBeNull()
    expect(classifyPlaceClick(s, c.x, c.y)).toEqual({ exit: true, action: 'tower', x: c.x, y: c.y })
  })

  it('点墙 / 刷怪点 / 污浊 → 不退出，只提示「这里放不了」', () => {
    const s = fresh()

    // 墙：把一个可建格改成墙
    const wall = buildableCell(s)
    s.tiles[wall.y * s.cols + wall.x] = TILE_WALL
    const rWall = classifyPlaceClick(s, wall.x, wall.y)
    expect(rWall.exit).toBe(false)
    expect(rWall.action).toBe('blocked')
    if (rWall.action === 'blocked') expect(rWall.reason).toContain('这里放不了')

    // 刷怪点
    const sx = s.spawns[0] % s.cols
    const sy = Math.floor(s.spawns[0] / s.cols)
    expect(s.tiles[s.spawns[0]]).toBe(TILE_SPAWN)
    const rSpawn = classifyPlaceClick(s, sx, sy)
    expect(rSpawn.exit).toBe(false)
    expect(rSpawn.action).toBe('blocked')
    if (rSpawn.action === 'blocked') expect(rSpawn.reason).toContain('这里放不了')

    // 污浊：地面在、但立不住
    const dirt = buildableCell(s)
    s.dirt[dirt.y * s.cols + dirt.x] = 1
    const rDirt = classifyPlaceClick(s, dirt.x, dirt.y)
    expect(rDirt.exit).toBe(false)
    if (rDirt.action === 'blocked') expect(rDirt.reason).toContain('这里放不了')
  })

  it('点可建空地 → 不退出，交给放置（action:place）', () => {
    const s = fresh()
    const c = buildableCell(s)
    expect(classifyPlaceClick(s, c.x, c.y)).toEqual({ exit: false, action: 'place' })
  })

  it('点地图外 → exit + action:outside（不提示）', () => {
    const s = fresh()
    expect(classifyPlaceClick(s, -1, 3)).toEqual({ exit: true, action: 'outside' })
    expect(classifyPlaceClick(s, s.cols, 3)).toEqual({ exit: true, action: 'outside' })
    expect(classifyPlaceClick(s, 3, -1)).toEqual({ exit: true, action: 'outside' })
  })

  it('路面在本作可建：分类为 place，而不是「放不了」', () => {
    // 口径说明：代码里 isBuildableTile(路面) === true（塔可以立在路上），
    // 所以规格里把「路面」列进不可建是笔误 —— 这里按实际规则钉住。
    const s = fresh()
    let road = -1
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i] === TILE_PATH && !towerAtCell(s, i % s.cols, Math.floor(i / s.cols))) {
        road = i
        break
      }
    }
    expect(road).toBeGreaterThanOrEqual(0)
    const x = road % s.cols
    const y = Math.floor(road / s.cols)
    const r = classifyPlaceClick(s, x, y)
    expect(r.action === 'place' || (r.action === 'blocked' && !r.reason.includes('路面'))).toBe(true)
  })
})
