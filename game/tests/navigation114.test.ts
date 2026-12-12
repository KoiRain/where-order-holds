import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { addDiscoveredJunctions, draftFromState, validateDraft } from '../src/game/editor'
import { openTerrain } from '../src/core/navigation'
import { TICK, bodyRadius, cellAtPos, createGame, mapValidation, placeTower, rebuildField, spawnEnemiesAt, stepGame } from '../src/core/sim'
import { navFixture } from './nav-fixtures'

const game = (lines: string[]) => createGame(makeConfig('0-1', 'balanced'), navFixture(lines))

describe('T11.4.0 通行与自然路线', () => {
  it('路面、矿产、矿脉和污蚀可以连成一条通路', () => {
    const s = game(['########', '#S.ov~A#', '########'])
    expect(mapValidation(s).ok).toBe(true)
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    expect(s.enemies[0].path).toEqual([9, 10, 11, 12, 13])
  })

  it('干净普通地块、地图外和带污蚀的墙都不会变成通路', () => {
    for (const tile of ['_', '#', ' ']) {
      const map = navFixture([`S${tile}A`])
      if (tile !== '_') map.dirt[1] = 1
      expect(mapValidation(createGame(makeConfig('0-1', 'balanced'), map)).ok).toBe(false)
    }
  })

  it('开阔路面可以斜行，不强制走四向格心', () => {
    const s = game(['S.....', '......', '......', '.....A'])
    spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
    const path = s.enemies[0].path
    expect(path).toHaveLength(5)
    expect(path.some((to, i) => i > 0 && to - path[i - 1] === s.cols + 1)).toBe(true)
  })

  it('两个墙角对碰处不能斜穿', () => {
    const s = game(['S##', '#.A', '###'])
    expect(mapValidation(s).ok).toBe(false)
  })
})

const step = (s: ReturnType<typeof game>, seconds: number) => {
  for (let i = 0; i < seconds / TICK; i++) stepGame(s, TICK)
}
const fork = ['###############', '#####........##', '#####.######.##', '#S...........A#', '###############']
const flock = (s: ReturnType<typeof game>, id: string) => {
  for (let i = 0; i < 10; i++) spawnEnemiesAt(s, id, 40, s.spawns[0])
  return s.enemies.filter(e => e.path.includes(s.cols * 2 + 5)).length
}

describe('分流与动态地形', () => {
  it('不等长的环路：杂兵近似均分，疾行偏向接近序锚的出口但也会走其他路', () => {
    const ordinary = game(fork)
    const upper = flock(ordinary, 'mote')
    expect(upper).toBeGreaterThan(190)
    expect(upper).toBeLessThan(210)
    for (const e of ordinary.enemies) expect(new Set(e.path).size).toBe(e.path.length)
    const dartUpper = flock(game(fork), 'darter')
    expect(dartUpper).toBeGreaterThan(0)
    expect(dartUpper).toBeLessThan(upper)
  })

  it('图编一键列出岔口，可调整比例并反复识别而不覆盖权重', () => {
    const draft = draftFromState(game(fork))
    expect(validateDraft(draft).paths).toHaveLength(2)
    expect(addDiscoveredJunctions(draft)).toBe(1)
    const group = draft.junctions![0].groups.find(g => g.cells.includes(2 * draft.cols + 5))!
    group.weight = 3
    expect(addDiscoveredJunctions(draft)).toBe(0)
    const map = navFixture(fork)
    map.junctions = draft.junctions
    const upper = flock(createGame(makeConfig('0-1', 'balanced'), map), 'mote')
    expect(upper).toBeGreaterThan(285)
    expect(upper).toBeLessThan(315)
  })

  it('污蚀通路移除后切换路线，恢复后可重新走通', () => {
    const s = game(['########', '#S.~..A#', '#......#', '########'])
    spawnEnemiesAt(s, 'darter', 1, s.spawns[0])
    expect(s.enemies[0].path).toContain(s.cols + 3)
    s.dirt[s.cols + 3] = 0
    rebuildField(s)
    expect(s.enemies[0].path).not.toContain(s.cols + 3)
    for (let i = 0; i < 180; i++) {
      stepGame(s, TICK)
      const e = s.enemies[0]
      const at = cellAtPos(s, e.x, e.y)
      expect(openTerrain(s.tiles[at], s.dirt[at])).toBe(true)
    }
    expect(s.stats.anchorHits).toBeGreaterThan(0)
    s.dirt[s.cols + 3] = 0.6
    rebuildField(s)
    spawnEnemiesAt(s, 'darter', 1, s.spawns[0])
    expect(s.enemies.at(-1)?.path).toContain(s.cols + 3)
  })

  it('两个连续岔口各自分流，改一张卡不改变另一张卡的比例', () => {
    const road = Array.from({ length: 5 }, () => Array<string>(30).fill('#'))
    for (let x = 1; x < 29; x++) road[3][x] = '.'
    road[3][1] = 'S'; road[3][28] = 'A'
    for (const [a, b] of [[5, 12], [17, 24]]) {
      for (let x = a; x <= b; x++) road[1][x] = '.'
      road[2][a] = road[2][b] = '.'
    }
    const map = navFixture(road.map(r => r.join('')))
    const draft = draftFromState(createGame(makeConfig('0-1', 'balanced'), map))
    expect(addDiscoveredJunctions(draft)).toBe(2)
    const groups = draft.junctions!.flatMap(j => j.groups)
    groups.find(g => g.cells.includes(2 * 30 + 5))!.weight = 3
    groups.find(g => g.cells.includes(2 * 30 + 17))!.weight = 0
    map.junctions = draft.junctions
    const s = createGame(makeConfig('0-1', 'balanced'), map)
    for (let i = 0; i < 10; i++) spawnEnemiesAt(s, 'mote', 40, s.spawns[0])
    const first = s.enemies.filter(e => e.path.includes(2 * 30 + 5)).length
    expect(first).toBeGreaterThan(285)
    expect(first).toBeLessThan(315)
    expect(s.enemies.some(e => e.path.includes(2 * 30 + 17))).toBe(false)
    expect(s.enemies.every(e => e.path.at(-1) === 3 * 30 + 27 && new Set(e.path).size === e.path.length)).toBe(true)
  })
})

describe('实体撞塔与原路线', () => {
  it.each(['darter', 'mote', 'raider'])('%s 碰撞会扣结构并真实回弹，窄道没有空隙时留战', (typeId) => {
    const s = game(['#'.repeat(24), '#S' + '.'.repeat(20) + 'A#', '#'.repeat(24)])
    expect(placeTower(s, 4, 1)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    expect(spawnEnemiesAt(s, typeId, 1, s.spawns[0])).toBe(1)
    const enemy = s.enemies[0]
    const path = enemy.path
    const structure = tower.structure
    const biteDamage = enemy.dps * enemy.attackInterval
    const towerX = 4.5 * s.cell
    expect(path).toContain(s.cols + 4)
    step(s, 0.25)
    expect(tower.structure).toBe(structure)

    for (let i = 0; i < Math.ceil(4 / TICK) && tower.structure === structure; i++) stepGame(s, TICK)
    expect(enemy.attacking).toBe(tower.id)
    expect(tower.structure).toBeCloseTo(structure - biteDamage)
    expect(enemy.attackFlash).toBeGreaterThan(0)
    expect(enemy.bumpT).toBeGreaterThan(0)
    const impactX = enemy.x
    step(s, enemy.attackInterval * 0.35)
    expect(enemy.x).toBeLessThan(impactX - 0.08 * s.cell)
    expect(enemy.bumpPhase).toBe(1)

    for (let i = 0; i < Math.ceil(4 / TICK); i++) {
      stepGame(s, TICK)
      expect(enemy.x + bodyRadius(enemy)).toBeLessThanOrEqual(towerX - 0.34 * s.cell + 1e-6)
    }
    expect(tower.structure).toBeLessThan(structure - 2 * biteDamage)
    expect(enemy.attacking).toBe(tower.id)
    expect(enemy.path).toBe(path)
  })

  it('刚咬过其他目标时，撞上新塔仍遵守原攻击间隔', () => {
    const s = game(['###########', '####_######', '#S.......A#', '###########'])
    expect(placeTower(s, 4, 1)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    const structure = tower.structure
    expect(spawnEnemiesAt(s, 'darter', 1, 2 * s.cols + 4)).toBe(1)
    const enemy = s.enemies[0]
    enemy.y = 2 * s.cell + bodyRadius(enemy) + 0.25
    enemy.hitAt = s.time
    const readyAt = enemy.hitAt + enemy.attackInterval

    step(s, 2 * TICK)
    expect(enemy.attacking).toBe(tower.id)
    expect(tower.structure).toBe(structure)
    while (s.time + TICK < readyAt - 1e-6) {
      stepGame(s, TICK)
      expect(tower.structure).toBe(structure)
    }
    step(s, 3 * TICK)
    expect(enemy.hitAt).toBeGreaterThanOrEqual(readyAt - 1e-6)
    expect(tower.structure).toBeCloseTo(structure - enemy.dps * enemy.attackInterval)
  })

  it('宽路有空隙时疾行会从实体塔身旁绕过，随后接回原路线', () => {
    const s = game(['#############', '#...........#', '#S.........A#', '#...........#', '#############'])
    expect(placeTower(s, 4, 2)).toBe(true)
    const tower = s.towers[0]
    const structure = tower.structure
    tower.cooldown = 1e9
    expect(spawnEnemiesAt(s, 'darter', 1, 2 * s.cols + 3)).toBe(1)
    const enemy = s.enemies[0]
    const path = enemy.path
    enemy.x = 3.5 * s.cell
    enemy.y = 2.5 * s.cell
    enemy.vx = 1
    enemy.vy = 0
    enemy.lane = 0
    enemy.pathIndex = 1
    const r = bodyRadius(enemy)
    // Repeated shallow rebounds take time to produce enough physical clearance.
    const biteDamage = enemy.dps * enemy.attackInterval
    for (let i = 0; i < Math.ceil(8 / TICK) && enemy.x < 6 * s.cell; i++) {
      stepGame(s, TICK)
      const dx = Math.max(0, Math.abs(enemy.x - 4.5 * s.cell) - s.cell * 0.34)
      const dy = Math.max(0, Math.abs(enemy.y - 2.5 * s.cell) - s.cell * 0.34)
      expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(r * r - 1e-6)
      expect(enemy.path).toBe(path)
    }
    expect(tower.structure).toBeLessThan(structure)
    expect((structure - tower.structure) / biteDamage).toBeLessThan(7)
    expect(enemy.x).toBeGreaterThanOrEqual(6 * s.cell)
    expect(enemy.attacking).toBeNull()
  })

  it.each([true, false])('路旁塔仅在身体接触时受击（接触=%s）', (touches) => {
    const s = game(['###########', '####_######', '#S.......A#', '###########'])
    expect(placeTower(s, 4, 1)).toBe(true)
    const tower = s.towers[0]
    tower.cooldown = 1e9
    const structure = tower.structure
    expect(spawnEnemiesAt(s, 'darter', 1, 2 * s.cols + 4)).toBe(1)
    const enemy = s.enemies[0]
    const path = enemy.path
    if (touches) enemy.y = 2 * s.cell + bodyRadius(enemy) + 0.25
    expect(path).not.toContain(s.cols + 4)

    step(s, 2 * TICK)
    const damage = touches ? enemy.dps * enemy.attackInterval : 0
    expect(tower.structure).toBeCloseTo(structure - damage)
    expect(cellAtPos(s, enemy.x, enemy.y)).toBe(2 * s.cols + 4)
    step(s, 1.5)
    expect(enemy.x).toBeGreaterThan(6 * s.cell)
    expect(enemy.path).toBe(path)
    expect(tower.structure).toBeCloseTo(structure - damage)
  })
})
