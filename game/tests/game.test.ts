import { describe, expect, it } from 'vitest'
import { navFixture } from './nav-fixtures'
import { makeConfig } from '../src/data'
import {
  TICK,
  buildCheck,
  createGame,
  dirtCells,
  makeSnapshot,
  mapValidation,
  placeTower,
  sellTower,
  spawnEnemiesAt,
  stepGame,
  towerAtCell,
} from '../src/core/sim'
import { pathFrom } from '../src/core/pathing'
import { cellCenterOf, mapBounds } from '../src/core/map'
import { applyBrush, draftFromRegion, exportDraft, parseDraft } from '../src/game/editor'
import { TILE_ANCHOR, TILE_EMPTY, TILE_NORMAL, TILE_PATH, TILE_SPAWN } from '../src/core/types'
import type { DifficultyId, Enemy, GameState } from '../src/core/types'

const make = (difficulty: DifficultyId = 'balanced') => createGame(makeConfig('0-1', difficulty))

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK)
  for (let i = 0; i < steps; i++) stepGame(state, TICK)
}

const idx = (s: GameState, x: number, y: number) => y * s.cols + x

describe('tiles 地图与建造', () => {
  it('默认地图：路面 / 刷怪点 / 序锚 各就各位', () => {
    const s = make()
    expect(s.tiles[idx(s, 10, 3)]).toBe(TILE_PATH)
    expect(s.tiles[s.spawns[0]]).toBe(TILE_SPAWN)
    expect(s.spawns[0]).toBe(idx(s, 1, 2))
    expect(s.tiles[s.anchorCell]).toBe(TILE_ANCHOR)
    expect(s.anchorCell).toBe(idx(s, 22, 7))
    expect(s.towers).toHaveLength(1)
    expect(towerAtCell(s, 5, 2)).not.toBeNull()
    expect(s.sinkInitial).toBe(10)
  })

  it('路面格可建；刷怪点 / 序锚 / 污浊 不可建', () => {
    const s = make()
    expect(s.tiles[idx(s, 10, 3)]).toBe(TILE_PATH)
    const check = buildCheck(s, 10, 3)
    expect(check.ok).toBe(true)
    expect(placeTower(s, 10, 3)).toBe(true)

    const spawnX = s.spawns[0] % s.cols
    const spawnY = Math.floor(s.spawns[0] / s.cols)
    expect(buildCheck(s, spawnX, spawnY).reason).toContain('刷怪点')
    expect(buildCheck(s, 22, 7).reason).toContain('序锚')

    let dirty: { x: number; y: number } | null = null
    for (let y = 0; y < s.rows && !dirty; y++) {
      for (let x = 0; x < s.cols && !dirty; x++) {
        if (s.dirt[idx(s, x, y)] > 0.05 && s.tiles[idx(s, x, y)] !== TILE_SPAWN) dirty = { x, y }
      }
    }
    expect(dirty).not.toBeNull()
    expect(buildCheck(s, dirty!.x, dirty!.y).reason).toContain('污浊')
  })

  it('序流不足时不能建', () => {
    const s = make()
    s.energy = 0
    expect(buildCheck(s, 10, 3).reason).toContain('序流')
  })
})

describe('流场寻路', () => {
  it('刷怪点到序锚有路，路是连续的八向格，终点落在锚相邻格', () => {
    const s = make()
    const path = pathFrom(s.baseField, s.spawns[0])
    expect(path.length).toBeGreaterThan(10)
    expect(path[0]).toBe(s.spawns[0])
    const ax = s.anchorCell % s.cols
    const ay = Math.floor(s.anchorCell / s.cols)
    const last = path[path.length - 1]
    const d = Math.abs((last % s.cols) - ax) + Math.abs(Math.floor(last / s.cols) - ay)
    expect(d).toBe(1)
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]
      const b = path[i]
      const d = Math.max(Math.abs((a % s.cols) - (b % s.cols)), Math.abs(Math.floor(a / s.cols) - Math.floor(b / s.cols)))
      expect(d).toBe(1)
    }
  })

  it('唯一通道放塔后仍可通行，流场和代价场保持原引用', () => {
    const s = createGame(makeConfig('0-1', 'balanced'), navFixture(['###########', '#S.......A#', '###########']))
    const fields = { field: s.field, baseField: s.baseField, cost: s.cost, baseCost: s.baseCost }
    const path = pathFrom(s.field, s.spawns[0])
    expect(path).toContain(idx(s, 4, 1))

    expect(placeTower(s, 4, 1)).toBe(true)
    for (const key of ['field', 'baseField', 'cost', 'baseCost'] as const) expect(s[key]).toBe(fields[key])
    expect(pathFrom(s.field, s.spawns[0])).toEqual(path)
  })
})

describe('售塔与遗忘', () => {
  it.each(['出售', '拆除'])('%s恋战中的塔后，熵体沿原路前进且流场保持原引用', (removal) => {
    const s = createGame(makeConfig('0-1', 'balanced'), navFixture(['#############', '#S.........A#', '#############']))
    expect(placeTower(s, 4, 1)).toBe(true)
    const tower = towerAtCell(s, 4, 1)!
    tower.cooldown = 1e9
    expect(spawnEnemiesAt(s, 'raider', 1, s.spawns[0])).toBe(1)
    const enemy = s.enemies[0]
    const path = enemy.path
    run(s, 3)
    expect(enemy.attacking).toBe(tower.id)
    expect(tower.structure).toBeLessThan(tower.maxStructure)
    const fields = { field: s.field, baseField: s.baseField, cost: s.cost, baseCost: s.baseCost }

    if (removal === '出售') {
      expect(sellTower(s, tower.id, false).ok).toBe(true)
    } else {
      tower.structure = 0.01
      run(s, enemy.attackInterval + TICK)
      expect(s.stats.towersLost).toBe(1)
    }
    expect(towerAtCell(s, 4, 1)).toBeNull()
    for (const key of ['field', 'baseField', 'cost', 'baseCost'] as const) expect(s[key]).toBe(fields[key])
    expect(enemy.path).toBe(path)

    run(s, 2)
    expect(enemy.x).toBeGreaterThan(5 * s.cell)
    expect(enemy.attacking).not.toBe(tower.id)
    expect(enemy.path).toBe(path)
  })
})

describe('序锚：只挨啃，绝不随时间流失', () => {
  it('没有熵体靠过来，20 秒后仍是满棱晶', () => {
    const s = make('balanced')
    s.towers.length = 0
    run(s, 20)
    expect(s.integrity).toBe(s.maxIntegrity)
    expect(s.maxIntegrity).toBe(s.cfg.region.integrity)
    expect(s.stats.anchorHits).toBe(0)
  })

  it('被啃才扣，扣光即败', () => {
    const s = make('balanced')
    // 路径终点 = 锚相邻格（T5）
    const adjacent = pathFrom(s.baseField, s.spawns[0]).pop()!
    const c = cellCenterOf(adjacent, s.cols, s.cell)
    const e: Enemy = {
      id: 9999,
      typeId: 'mote',
      name: '测试熵体',
      hp: 10,
      maxHp: 10,
      speed: 1.55,
      radius: 10,
      bounty: 0,
      dps: 6,
      attackInterval: 1,
      defense: 0,
      traits: '',
      color: '#c2415e',
      core: '#33091a',
      cell: adjacent,
      path: [adjacent],
      pathIndex: 0,
      vx: 0,
      vy: 0,
      lane: 0,
      entropy: 0.35,
      memory: new Map(),
      recent: [adjacent],
      lockUntil: 0,
      fails: 0,
      x: c.x,
      y: c.y,
      wobble: 0,
      hitFlash: 0,
      age: 0,
      attacking: null,
      attackFlash: 0,
      bumpPhase: 0,
      bumpT: 0,
      bumpAng: Number.NaN,
      bumpK: 0,
      hitAt: 0,
      stuckT: 0,
      // T8：拖拽与击杀记账的默认值（不是塔打的 = -1）
      slowT: 0,
      slowPct: 0,
      markT: 0,
      markBonus: 0,
      hitBy: -1,
      squashT: 0,
      squashAng: 0,
      netT: 0,
      netMax: 0,
    }
    s.integrity = 3
    s.enemies.push(e)
    run(s, 2)
    expect(s.phase).toBe('lost')
    expect(s.integrity).toBe(0)
    expect(s.stats.anchorHits).toBeGreaterThan(0)
  })
})

describe('时间驱动（不是打完一波才来下一波）', () => {
  it('45 秒一到满潮就来，不管上一波清没清完', () => {
    const s = make('balanced')
    s.towers.length = 0
    s.maxIntegrity = -1 // 只看波次表：别让序锚在 46 秒前被啃碎
    run(s, 46)
    expect(s.wavesStarted).toBe(2)
    const snap = makeSnapshot(s)
    expect(snap.waveLabel).toContain('满潮')
    expect(snap.tide?.phaseIndex).toBe(1)
  })

  it('第 2 波按潮汐表 45 秒到；不是等上一波清完才来', () => {
    const s = make('balanced')
    s.maxIntegrity = -1
    run(s, 44)
    expect(s.wavesStarted).toBe(1)
    run(s, 2)
    expect(s.wavesStarted).toBe(2)
  })
})

describe('难度四档', () => {
  it('四档难度开局序流完全相同，且等于设定值', () => {
    // T10.0.10b：面板写多少就是多少。难度只改血量 / 掉落，不许再乘起始资源。
    const all = ['steadfast', 'balanced', 'shifting', 'collapsing'] as const
    expect(all.map((d) => make(d).energy)).toEqual([170, 170, 170, 170])
  })

  it('敌数量不随难度缩放（面板写 6 就出 6）', () => {
    // T10.0.09：难度只改血量/资源/掉落，不再乘数量。
    // 否则波次面板显示 6 只、极难下场上刷 8 只，作者改不动自己的东西。
    const a = make('balanced')
    const b = make('collapsing')
    run(a, 20.2)
    run(b, 20.2)
    expect(a.spawnQueue.length).toBeGreaterThan(0)
    expect(b.spawnQueue.length).toBe(a.spawnQueue.length)
  })

  it('敌血按难度缩放', () => {
    const a = make('steadfast')
    run(a, 24.2)
    const hpSteady = a.enemies[0]?.maxHp ?? 0
    const b = make('collapsing')
    run(b, 24.2)
    const hpCollapse = b.enemies[0]?.maxHp ?? 0
    expect(hpSteady).toBeGreaterThan(0)
    expect(hpCollapse).toBeGreaterThan(hpSteady)
  })
})

describe('胜利条件与 φ', () => {
  it('撑到潮汐结束即胜；序锚没被啃过 → φ', () => {
    const s = make('balanced')
    s.enemies = []
    s.spawnQueue = []
    s.time = s.tide!.total - 0.2
    s.integrity = s.maxIntegrity
    // 吐息要先演完（1.6 秒冲刷）才结算，所以给足时间
    run(s, 2.5)
    expect(s.phase).toBe('won')
    expect(s.result?.phi).toBe(true)
  })

  it('被啃过就不是 φ', () => {
    const s = make('balanced')
    s.enemies = []
    s.spawnQueue = []
    s.stats.anchorHits = 2
    s.time = s.tide!.total - 0.2
    run(s, 2.5)
    expect(s.phase).toBe('won')
    expect(s.result?.phi).toBe(false)
  })

  it('只有「撑到潮汐结束」能赢：怪清空 + 污浊归零也不会提前结算', () => {
    const s = make('balanced')
    s.wavesStarted = s.waves.length
    s.spawnQueue = []
    s.enemies = []
    for (let i = 0; i < s.dirt.length; i++) s.dirt[i] = 0
    run(s, 0.3)
    expect(dirtCells(s)).toBe(0)
    expect(s.phase).toBe('running')
    expect(s.result).toBeNull()
  })
})

describe('熵：塔不再净化区域（T6.1）', () => {
  it('塔旁污浊跑 5 秒完全不变', () => {
    const s = make('balanced')
    // 找一处建得起来、且近旁就有污浊的塔位
    let spot: { x: number; y: number } | null = null
    for (let y = 0; y < s.rows && !spot; y++) {
      for (let x = 0; x < s.cols && !spot; x++) {
        if (!buildCheck(s, x, y).ok) continue
        const c = cellCenterOf(idx(s, x, y), s.cols, s.cell)
        let near = 0
        for (let i = 0; i < s.dirt.length; i++) {
          if (s.dirt[i] <= 0.04) continue
          const p = cellCenterOf(i, s.cols, s.cell)
          if (Math.hypot(p.x - c.x, p.y - c.y) <= 2 * s.cell) near++
        }
        if (near >= 1) spot = { x, y }
      }
    }
    expect(spot).not.toBeNull()
    expect(placeTower(s, spot!.x, spot!.y)).toBe(true)

    const before = Array.from(s.dirt)
    run(s, 5)
    expect(Array.from(s.dirt)).toEqual(before)
  })
})

describe('编辑器地图与校验', () => {
  it('可以整张替换成自定义 tiles，敌人按新路走', () => {
    const cols = 24
    const rows = 16
    const tiles = new Uint8Array(cols * rows).fill(TILE_EMPTY)
    const spawn = 1 * cols + 1
    const anchor = 1 * cols + 6
    for (let x = 1; x <= 6; x++) tiles[1 * cols + x] = TILE_PATH
    tiles[spawn] = TILE_SPAWN
    tiles[anchor] = TILE_ANCHOR
    const dirt = new Float64Array(cols * rows)

    const s = createGame(makeConfig('0-1', 'balanced'), {
      cols,
      rows,
      tiles,
      dirt,
      spawns: [spawn],
      anchorCell: anchor,
    })
    expect(s.towers).toHaveLength(0)
    expect(s.baseField.dist[spawn]).toBe(5)
    // T5：路径终点在锚相邻格，不再包含锚格本身
    expect(pathFrom(s.baseField, spawn).length).toBe(5)

    // T10.2：潮前 20 秒不刷怪 + 第一波 3 秒延迟
    run(s, 25)
    expect(s.enemies.length).toBeGreaterThan(0)
    expect(s.enemies[0].x).toBeGreaterThan(cellCenterOf(spawn, s.cols, s.cell).x)
  })

  it('默认地图校验通过；删掉刷怪点 / 序锚 / 断路会报错', () => {
    const s = make()
    expect(mapValidation(s).ok).toBe(true)
    expect(mapValidation(s).paths).toHaveLength(1)

    const noSpawn = make()
    noSpawn.tiles[noSpawn.spawns[0]] = TILE_PATH
    noSpawn.spawns = []
    expect(mapValidation(noSpawn).errors.join()).toContain('刷怪点')

    const noAnchor = make()
    noAnchor.tiles[noAnchor.anchorCell] = TILE_PATH
    expect(mapValidation(noAnchor).errors.join()).toContain('序锚')

    const cut = make()
    cut.tiles[idx(cut, 4, 8)] = TILE_NORMAL
    const v = mapValidation(cut)
    expect(v.ok).toBe(false)
    expect(v.errors.join()).toContain('无法抵达')
  })
})

describe('岔路分流', () => {
  it('等长的岔口会分流，但绝不往更远处走', () => {
    const cols = 12
    const rows = 7
    const tiles = new Uint8Array(cols * rows).fill(TILE_EMPTY)
    // 上路：row 1 从 1 到 9；下路：row 3 从 1 到 9；两条竖边连起来
    for (let x = 1; x <= 9; x++) {
      tiles[1 * cols + x] = TILE_PATH
      tiles[3 * cols + x] = TILE_PATH
    }
    for (let y = 1; y <= 3; y++) {
      tiles[y * cols + 1] = TILE_PATH
      tiles[y * cols + 9] = TILE_PATH
    }
    const spawn = 2 * cols + 9
    const anchor = 2 * cols + 1
    tiles[spawn] = TILE_SPAWN
    tiles[anchor] = TILE_ANCHOR

    const s = createGame(makeConfig('0-1', 'balanced'), {
      cols,
      rows,
      tiles,
      dirt: new Float64Array(cols * rows),
      spawns: [spawn],
      anchorCell: anchor,
    })
    expect(s.towers).toHaveLength(0)
    expect(s.baseField.dist[spawn]).toBe(10)

    // T10.2：潮前 20 秒 + 第一波 3 秒延迟
    run(s, 26)
    // 上下两条等长路都应该有人
    const enemyRows = s.enemies.map((e) => Math.floor(e.cell / s.cols))
    expect(enemyRows.some((r) => r === 1)).toBe(true)
    expect(enemyRows.some((r) => r === 3)).toBe(true)

    run(s, 15)
    // 走到锚边就开始啃（不再"漏过去消失"）
    expect(s.stats.anchorHits).toBeGreaterThan(0)
  })
})

describe('空置 = 地图之外', () => {
  it('取景包围盒只算非空地块', () => {
    const tiles = new Uint8Array(10 * 10)
    tiles[2 * 10 + 3] = TILE_NORMAL
    expect(mapBounds(tiles, 10, 10)).toEqual({ x0: 3, y0: 2, x1: 3, y1: 2 })
  })

  it('画到地图外会扩网格，刷怪点/序锚的索引随行宽搬家', () => {
    const region = makeConfig('0-1', 'balanced').region
    const d = draftFromRegion(region)
    expect(d.cols).toBe(24)
    expect(d.rows).toBe(16)

    const grow = applyBrush(d, 24, 2, 1)
    expect(grow.right).toBe(1)
    expect(d.cols).toBe(25)
    expect(d.tiles[2 * 25 + 24]).toBe(TILE_NORMAL)
    expect(d.spawns[0]).toBe(2 * 25 + 1)
    expect(d.anchorCell).toBe(7 * 25 + 22)

    const grow2 = applyBrush(d, -1, 3, 2)
    expect(grow2.left).toBe(1)
    expect(d.cols).toBe(26)
    expect(d.spawns[0]).toBe(2 * 26 + 2)
    expect(d.anchorCell).toBe(7 * 26 + 23)
    expect(d.tiles[3 * 26 + 0]).toBe(TILE_PATH)
  })

  it('地图 JSON 存得下扩过的尺寸', () => {
    const region = makeConfig('0-1', 'balanced').region
    const d = draftFromRegion(region)
    applyBrush(d, 30, 20, 1)
    const back = parseDraft(exportDraft(d))
    expect(back?.cols).toBe(31)
    expect(back?.rows).toBe(21)
    expect(back?.tiles[20 * 31 + 30]).toBe(TILE_NORMAL)
  })

  it('扩出来的格子默认空置，擦掉后不参与取景', () => {
    const region = makeConfig('0-1', 'balanced').region
    const d = draftFromRegion(region)
    applyBrush(d, 30, 20, 1)
    expect(d.cols).toBe(31)
    expect(d.rows).toBe(21)
    expect(d.tiles[20 * 31 + 30]).toBe(TILE_NORMAL)

    // 再擦成空置：网格不缩，但取景按非空内容算
    applyBrush(d, 30, 20, 6)
    expect(d.tiles[20 * 31 + 30]).toBe(TILE_EMPTY)
    const b = mapBounds(d.tiles, d.cols, d.rows)
    expect(b.x1).toBeLessThan(30)
    expect(b.y1).toBeLessThan(20)
  })
})

describe('点选要用到的信息', () => {
  it('快照里有塔的三段零件、结构完整度与序锚格', () => {
    const s = make()
    const snap = makeSnapshot(s)
    const t = snap.towers[0]
    expect(t.baseName).toBe('初序基座')
    expect(t.launcherName).toBe('弦式发射器')
    expect(t.projectileName).toBe('粗制箭矢')
    // T8.1：Lv1 结构 = 旧 base × 0.72（等级锚点)
    expect(t.maxStructure).toBe(520 * 0.72)
    expect(snap.anchorCell).toEqual({ x: 22, y: 7 })
  })

  it('序锚读数：完整度 / 受击次数 / 井浓度', () => {
    const s = make()
    s.stats.anchorHits = 3
    s.integrity = 88
    const snap = makeSnapshot(s)
    expect(snap.integrity).toBe(88)
    expect(snap.anchorHits).toBe(3)
    expect(snap.concentration).toBeGreaterThan(0.99)
    expect(snap.dirtCells).toBeGreaterThan(0)
  })
})
