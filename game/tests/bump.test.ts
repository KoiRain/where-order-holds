import { describe, expect, it } from 'vitest'
import { navFixture } from './nav-fixtures'
import { makeConfig } from '../src/data'
import { cellCenter } from '../src/core/map'
import { bodyRadius, TICK, createGame, placeTower, spawnEnemiesAt, stepGame } from '../src/core/sim'

/** 在刷怪点之后的路面上立一座塔，让熵体必须撞它 */
function setup(): ReturnType<typeof createGame> {
  const s = createGame(makeConfig('0-1', 'balanced'), navFixture(['############', '#S........A#', '############']))
  expect(placeTower(s, 4, 1)).toBe(true)
  const spawn = s.spawns[0]
  spawnEnemiesAt(s, 'clot', 1, spawn)
  s.enemies.forEach((e) => {
    e.maxHp = 99999
    e.hp = 99999
  })
  return s
}

describe('撞塔节奏：不允许"粘"在塔上不动', () => {
  it('第一口有伤害和撞击反馈，接触时保留原路线进度', () => {
    const s = setup()
    const e = s.enemies[0]
    const tower = s.towers[0]
    const path = e.path
    const before = tower.structure
    let contactIndex = e.pathIndex
    for (let i = 0; i < Math.round(5 / TICK) && tower.structure === before; i++) {
      contactIndex = e.pathIndex
      stepGame(s, TICK)
    }
    expect(tower.structure).toBeCloseTo(before - e.dps * e.attackInterval)
    expect(e.attacking).toBe(tower.id)
    expect(e.attackFlash).toBeGreaterThan(0)
    expect(e.bumpK).toBeGreaterThan(0)
    expect(Number.isFinite(e.bumpAng)).toBe(true)
    expect(e.path).toBe(path)
    expect(e.pathIndex).toBe(contactIndex)
  })

  it('撞击全程没有停顿：任何一帧都在动（用户报告"高倍速下一卡一顿"）', () => {
    const s = setup()
    const e = s.enemies[0]
    let guard = 0
    while (!e.attacking && guard++ < 60 * 30) stepGame(s, TICK)

    // 「在动」的判据 = 位置有位移 **或** 形状在形变（渲染层的啃咬脉动）。
    // 光看位置会误判：熵体贴着塔等冷却时位置必须不动（动了就破坏判定、
    // 还会推挤邻居），但它的轮廓一直在挤压抖动 —— 眼睛看到的就是"在动"。
    const moved: number[] = []
    const deformed: number[] = []
    for (let i = 0; i < Math.round(3 / TICK); i++) {
      const px = e.x
      const py = e.y
      stepGame(s, TICK)
      moved.push(Math.hypot(e.x - px, e.y - py))
      // bumpK > 0 = 正在啃 → 渲染层会做啃咬形变
      deformed.push(e.bumpK > 0 ? 1 : 0)
    }
    const stillFrames = moved.filter((d, i) => d < 0.05 && deformed[i] === 0).length
    let cur = 0
    let worst = 0
    for (let i = 0; i < moved.length; i++) {
      if (moved[i] < 0.05 && deformed[i] === 0) {
        cur++
        worst = Math.max(worst, cur)
      } else cur = 0
    }
    console.log(
      `撞击 3s：完全静止帧 ${stillFrames}/${moved.length} = ${((stillFrames / moved.length) * 100).toFixed(0)}% · 最长连续 ${worst} 帧`,
    )
    // T5.3.0 基线是 13% 静止帧、最长连续 6 帧；现在必须几乎为零
    expect(stillFrames / moved.length).toBeLessThan(0.03)
    expect(worst).toBeLessThanOrEqual(1)
  })

  it('塔被拆掉之后，熵体会离开（不会永远吸在那儿）', () => {
    const s = setup()
    const e = s.enemies[0]
    const tower = s.towers[0]
    let guard = 0
    while (!e.attacking && guard++ < 60 * 30) stepGame(s, TICK)
    expect(e.attacking).not.toBeNull()

    // 直接把塔血打空
    tower.structure = 0.01
    for (let i = 0; i < Math.round(3 / TICK); i++) stepGame(s, TICK)
    expect(s.towers.length).toBe(0)
    // 塔没了就该继续走向序锚
    expect(e.attacking).toBeNull()
  })
})

/** Controlled encounters in which a real tower can be cleared on either side. */
function reboundTrial(behavior: 'normal' | 'runner' | 'bloodthirsty', seed: number, offset: number, narrow = false) {
  const middle = '#S...........A#'
  const wall = '#'.repeat(middle.length)
  const road = '#' + '.'.repeat(middle.length - 2) + '#'
  const rows = narrow ? [wall, middle, wall] : [wall, road, road, middle, road, road, wall]
  const s = createGame(makeConfig('0-1', 'balanced'), navFixture(rows))
  const row = narrow ? 1 : 3
  expect(placeTower(s, 6, row)).toBe(true)
  const tower = s.towers[0]
  tower.cooldown = 1e9
  tower.structure = tower.maxStructure = 1e6
  s.nextId += seed
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  const e = s.enemies[0]
  // Same body, speed and attack interval for every personality.
  e.behavior = behavior
  e.x = 6 * s.cell - bodyRadius(e) + 3
  e.y = (row + 0.5) * s.cell + offset
  e.vx = 1; e.vy = 0
  e.cell = row * s.cols + Math.floor(e.x / s.cell)
  e.pathIndex = e.path.indexOf(row * s.cols + 6)
  expect(e.pathIndex).toBeGreaterThan(0)
  const path = e.path
  const center = cellCenter(6, row, s.cell)
  const half = s.cell * 0.34
  const radius = bodyRadius(e)
  let bites = 0, passed = false, returnedStraight = false
  let lateral = 0
  for (let i = 0; i < Math.round(20 / TICK); i++) {
    const before = tower.structure
    const x = e.x, y = e.y, recoiling = e.bumpT > 0
    stepGame(s, TICK)
    const dx = Math.max(0, Math.abs(e.x - center.x) - half)
    const dy = Math.max(0, Math.abs(e.y - center.y) - half)
    if (Math.hypot(dx, dy) < radius - 1e-4) throw Error('Enemy crossed the tower body')
    if (tower.structure < before) {
      if (Math.hypot(dx, dy) > radius + 1.05) throw Error('Bite landed without physical contact')
      bites++
    }
    if (recoiling) lateral += e.y - y
    if (!recoiling && !passed && bites > 0 && e.attacking === tower.id && e.x > x + 1e-4) {
      if (Math.abs(e.y - y) > 1e-6) throw Error('Attack steered away from the route heading')
      returnedStraight = true
    }
    if (e.x > center.x + half + radius + 1) {
      passed = true
    }
    if (e.x > center.x + 2 * s.cell) break
    if (e.path !== path) throw Error('Tower encounter replaced the current route')
  }
  return { bites, passed, returnedStraight, lateral }
}

describe('撞塔回弹偏角', () => {
  it('普通熵体的咬数集中在 7～15，回冲沿原路，左右均能擦过', () => {
    const results = Array.from({ length: 72 }, (_, i) => reboundTrial('normal', i + 1, ((i % 9) - 4) * 3))
    const counts = results.map(r => r.bites).sort((a, b) => a - b)
    const inRange = counts.filter(n => n >= 7 && n <= 15).length
    const distribution = new Map<number, number>()
    for (const n of counts) distribution.set(n, (distribution.get(n) ?? 0) + 1)
    console.log(`普通熵体 ${inRange}/${counts.length} 落在 7～15 口，分布 ${JSON.stringify(Object.fromEntries(distribution))}`)
    expect(results.every(r => r.passed && r.returnedStraight)).toBe(true)
    expect(results.some(r => r.lateral > 0)).toBe(true)
    expect(results.some(r => r.lateral < 0)).toBe(true)
    expect(inRange).toBeGreaterThanOrEqual(65)
  })

  it('疾行更易从两侧擦过，嗜血偏回塔身', () => {
    const normal = reboundTrial('normal', 6, 4)
    const left = reboundTrial('runner', 6, -4)
    const right = reboundTrial('runner', 6, 4)
    const hunter = reboundTrial('bloodthirsty', 6, 4)
    console.log('同体型对照', { normal, left, right, hunter })
    expect(left.passed && right.passed).toBe(true)
    expect(left.lateral).toBeLessThan(0)
    expect(right.lateral).toBeGreaterThan(0)
    expect(Math.max(left.bites, right.bites)).toBeLessThan(normal.bites)
    expect(hunter.bites).toBeGreaterThan(normal.bites)
  })

  it('斜向路线的回冲也沿既定斜线，擦过塔后继续走原路线', () => {
    const width = 15
    const lines = Array.from({ length: width }, (_, row) => {
      if (row === 0 || row === width - 1) return '#'.repeat(width)
      if (row === 1) return '#S' + '.'.repeat(width - 3) + '#'
      if (row === width - 2) return '#' + '.'.repeat(width - 3) + 'A#'
      return '#' + '.'.repeat(width - 2) + '#'
    })
    const s = createGame(makeConfig('0-1', 'balanced'), navFixture(lines))
    expect(placeTower(s, 6, 6)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    tower.structure = tower.maxStructure = 1e6
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const e = s.enemies[0]
    const center = cellCenter(6, 6, s.cell)
    e.x = center.x - 0.6 * s.cell
    e.y = center.y - 0.6 * s.cell
    e.vx = e.vy = Math.SQRT1_2
    e.cell = 5 * width + 5
    e.pathIndex = e.path.indexOf(6 * width + 6)
    expect(e.path[e.pathIndex - 1]).toBe(e.cell)
    const path = e.path
    const rejoin = cellCenter(7, 7, s.cell)
    let returned = false, rejoined = false
    const start = tower.structure
    for (let i = 0; i < Math.ceil(20 / TICK); i++) {
      const x = e.x, y = e.y, recoiling = e.bumpT > 0
      stepGame(s, TICK)
      if (!recoiling && e.attacking === tower.id && tower.structure < start && e.x > x + 1e-4) {
        if (Math.abs((e.x - x) - (e.y - y)) > 1e-6) throw Error('Diagonal attack steered off its leg')
        returned = true
      }
      expect(e.path).toBe(path)
      if (tower.structure < start && e.attacking === null && Math.hypot(e.x - rejoin.x, e.y - rejoin.y) < 1e-4) {
        rejoined = true
        break
      }
    }
    expect(returned).toBe(true)
    expect(rejoined).toBe(true)
  })

  it('窄路没侧身空间时，疾行仍须连续实体撞击', () => {
    const run = reboundTrial('runner', 6, 0, true)
    expect(run.passed).toBe(false)
    expect(run.returnedStraight).toBe(true)
    expect(run.bites).toBeGreaterThan(15)
  })
})
