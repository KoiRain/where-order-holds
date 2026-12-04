import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import { createGame, mapValidation, spawnEnemiesAt } from '../src/core/sim'
import { junctionBranches, junctionPath, validJunctions } from '../src/core/junctions'
import { buildFlowField } from '../src/core/pathing'
import {
  addJunctionGroup,
  draftFromState,
  exportDraft,
  parseDraft,
  removeJunctionGroup,
  restoreDraft,
  snapshotDraft,
} from '../src/game/editor'
import { TILE_ANCHOR, TILE_EMPTY, TILE_PATH, TILE_SPAWN } from '../src/core/types'
import type { Junction, MapData } from '../src/core/types'
import type { MapDraft } from '../src/game/editor'

/**
 *   y=0:  ....#########.....   上路
 *   y=1:  ....#.......#.....
 *   y=2:  S...#########....A   主路（(4,2) 是门口）
 */
const COLS = 16
const ROWS = 5
const at = (x: number, y: number) => y * COLS + x
const UP = at(4, 1)
const RIGHT = at(5, 2)

/** T5：路径终点是「锚相邻格」（序锚本身不可通行） */
const endsNextToAnchor = (s: { cols: number; anchorCell: number }, cell: number): boolean => {
  const ax = s.anchorCell % s.cols
  const ay = Math.floor(s.anchorCell / s.cols)
  return Math.abs((cell % s.cols) - ax) + Math.abs(Math.floor(cell / s.cols) - ay) === 1
}

function forkMap(junctions?: Junction[]): MapData {
  const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
  for (let x = 0; x < COLS; x++) tiles[at(x, 2)] = TILE_PATH
  for (let x = 4; x <= 12; x++) tiles[at(x, 0)] = TILE_PATH
  tiles[at(4, 1)] = TILE_PATH
  tiles[at(12, 1)] = TILE_PATH
  tiles[at(0, 2)] = TILE_SPAWN
  tiles[at(COLS - 1, 2)] = TILE_ANCHOR
  return {
    cols: COLS,
    rows: ROWS,
    tiles,
    dirt: new Float64Array(COLS * ROWS),
    spawns: [at(0, 2)],
    anchorCell: at(COLS - 1, 2),
    junctions,
  }
}

function make(map: MapData): ReturnType<typeof createGame> {
  const s = createGame(makeConfig('0-1', 'balanced'), { ...map, noInitialTower: true })
  s.towers.length = 0
  s.enemies = []
  return s
}

/** 岔口分界：两组，各一格，权重可调 */
const fork = (a: number, b: number): Junction[] => [
  {
    id: 1,
    groups: [
      { cells: [UP], weight: a },
      { cells: [RIGHT], weight: b },
    ],
  },
]

const wentUp = (path: number[]): boolean => path.some((c) => Math.floor(c / COLS) <= 1)

describe('自动识别岔口', () => {
  it('不画权重卡也能分到两条路', () => {
    const s = make(forkMap())
    for (let i = 0; i < 5; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const uniq = new Set(s.enemies.map((e) => e.path.join(',')))
    expect(uniq.size).toBe(2)
    const count = s.enemies.filter(e => wentUp(e.path)).length
    expect(count).toBeGreaterThan(22)
    expect(count).toBeLessThan(28)
  })
})

describe('岔口组权重决定分流', () => {
  const share = (a: number, b: number): number => {
    const s = make(forkMap(fork(a, b)))
    for (let i = 0; i < 10; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    return s.enemies.filter((e) => wentUp(e.path)).length / s.enemies.length
  }

  it('1 : 1 → 大致对半', () => {
    const r = share(1, 1)
    console.log('组权重 1:1 → 上路占比', (r * 100).toFixed(0) + '%')
    expect(r).toBeGreaterThan(0.3)
    expect(r).toBeLessThan(0.7)
  })

  it('3 : 1 → 明显偏向大的一组', () => {
    const r = share(3, 1)
    console.log('组权重 3:1 → 上路占比', (r * 100).toFixed(0) + '%')
    expect(r).toBeGreaterThan(0.6)
    expect(r).toBeLessThan(0.95)
  })

  it('1 : 3 → 反过来', () => {
    const r = share(1, 3)
    console.log('组权重 1:3 → 上路占比', (r * 100).toFixed(0) + '%')
    expect(r).toBeLessThan(0.4)
    expect(r).toBeGreaterThan(0.05)
  })
})

describe('岔口组：一格或几格都行', () => {
  it('组里有多格时，取该组里离锚最近的一格', () => {
    const s = make(
      forkMap([
        {
          id: 7,
          groups: [
            { cells: [at(4, 0), UP], weight: 1 },
            { cells: [at(5, 1), RIGHT], weight: 1 },
          ],
        },
      ]),
    )
    for (let i = 0; i < 3; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    for (const e of s.enemies) {
      expect(endsNextToAnchor(s, e.path[e.path.length - 1])).toBe(true)
      expect(new Set(e.path).size).toBe(e.path.length)
    }
  })

  it('只有一组 / 组里没格子 → 不算岔口，退回最短路', () => {
    expect(validJunctions([{ id: 1, groups: [{ cells: [UP], weight: 1 }] }])).toHaveLength(0)
    expect(validJunctions([{ id: 1, groups: [{ cells: [], weight: 1 }, { cells: [UP], weight: 1 }] }])).toHaveLength(0)
    expect(validJunctions(fork(1, 1))).toHaveLength(1)
  })
})

describe('岔口：绿线与可行性', () => {
  it('标记只改权重，预览始终有两条线', () => {
    expect(mapValidation(make(forkMap())).paths.length).toBe(2)
    const v = mapValidation(make(forkMap(fork(1, 1))))
    console.log('有岔口 → 绿线', v.paths.length, '条')
    expect(v.paths.length).toBe(2)
    expect(v.paths.some((p) => p.includes(UP))).toBe(true)
  })

  it('岔口指向的格子不可达时被忽略，路线仍到锚', () => {
    const s = make(forkMap([{ id: 1, groups: [{ cells: [at(3, 1)], weight: 1 }, { cells: [RIGHT], weight: 1 }] }]))
    const field = buildFlowField(s.tiles, s.cols, s.rows, null, s.anchorCell)
    const p = junctionPath(field, validJunctions(s.junctions), s.spawns[0], s.anchorCell, s.cols, s.rows, 0)
    expect(endsNextToAnchor(s, p[p.length - 1])).toBe(true)
    const br = junctionBranches(field, validJunctions(s.junctions), s.spawns[0], s.anchorCell, s.cols, s.rows)
    expect(br.length).toBe(1)
  })
})

/**
 * 回归：Terry 实际是把岔口组画在**分叉之后一格**（不是紧贴分叉点）。
 * 旧逻辑用"上下左右是否贴着两组"判断，往里画一格就永远触发不了 —— 80 只全走一边。
 */
describe('岔口组画在分叉之后（不贴着分叉点）也必须生效', () => {
  const INNER_UP = at(6, 1)
  const INNER_DOWN = at(6, 3)

  function innerMap(a: number, b: number): MapData {
    const tiles = new Uint8Array(COLS * ROWS).fill(TILE_EMPTY)
    for (let x = 0; x <= 5; x++) tiles[at(x, 2)] = TILE_PATH
    for (let x = 5; x < COLS; x++) {
      tiles[at(x, 1)] = TILE_PATH
      tiles[at(x, 3)] = TILE_PATH
    }
    tiles[at(0, 2)] = TILE_SPAWN
    tiles[at(COLS - 1, 2)] = TILE_ANCHOR
    return {
      cols: COLS,
      rows: ROWS,
      tiles,
      dirt: new Float64Array(COLS * ROWS),
      spawns: [at(0, 2)],
      anchorCell: at(COLS - 1, 2),
      junctions: [
        {
          id: 1,
          groups: [
            { cells: [INNER_UP], weight: a },
            { cells: [INNER_DOWN], weight: b },
          ],
        },
      ],
    }
  }

  it('1:1 → 两边都有人（不再是一边倒 80:0）', () => {
    const s = make(innerMap(1, 1))
    for (let i = 0; i < 8; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const upper = s.enemies.filter((e) => e.path.includes(INNER_UP)).length
    const lower = s.enemies.filter((e) => e.path.includes(INNER_DOWN)).length
    console.log(`组画在内侧 → 上路 ${upper} · 下路 ${lower}`)
    expect(upper).toBeGreaterThan(10)
    expect(lower).toBeGreaterThan(10)
  })

  it('3:1 → 权重确实影响实际走法', () => {
    const s = make(innerMap(3, 1))
    for (let i = 0; i < 8; i++) spawnEnemiesAt(s, 'mote', 10, s.spawns[0])
    const upper = s.enemies.filter((e) => e.path.includes(INNER_UP)).length / s.enemies.length
    console.log(`组画在内侧 3:1 → 上路占比 ${(upper * 100).toFixed(0)}%`)
    expect(upper).toBeGreaterThan(0.6)
    expect(upper).toBeLessThan(0.95)
  })

  it('绿线在这个几何下也是 2 条', () => {
    const v = mapValidation(make(innerMap(1, 1)))
    console.log('组画在内侧 → 绿线', v.paths.length, '条')
    expect(v.paths.length).toBe(2)
  })
})


/**
 * 回归：岔口必须能存能读。
 *
 * 之前 exportDraft / parseDraft / 撤销快照三处都没带 junctions ——
 * 在编辑器里画好的岔口，一按「完成」就没了，重启更是全丢。
 */
describe('岔口的持久化', () => {
  it('导出 → 导入，岔口与权重都还在', () => {
    const draft = draftFromState(make(forkMap(fork(3, 1))))
    const text = exportDraft(draft)
    const back = parseDraft(text)
    expect(back).not.toBeNull()
    expect(back!.junctions).toHaveLength(1)
    expect(back!.junctions![0].groups).toHaveLength(2)
    expect(back!.junctions![0].groups[0].cells).toEqual([UP])
    expect(back!.junctions![0].groups[0].weight).toBe(3)
    expect(back!.junctions![0].groups[1].weight).toBe(1)
  })

  it('撤销快照里也带岔口（撤掉一笔不该把岔口一起吃掉）', () => {
    const draft = draftFromState(make(forkMap(fork(1, 1))))
    const snap = snapshotDraft(draft)
    draft.junctions = undefined
    expect(draft.junctions).toBeUndefined()
    restoreDraft(draft, snap)
    expect(draft.junctions).toHaveLength(1)
    expect(draft.junctions![0].groups[0].cells).toEqual([UP])
  })

  it('存档里越界 / 组数不足的岔口会被丢掉，不会崩', () => {
    const base = JSON.parse(exportDraft(draftFromState(make(forkMap())))) as Record<string, unknown>
    base.junctions = [
      { id: 1, groups: [{ cells: [999999], weight: 1 }, { cells: [UP], weight: 1 }] },
      { id: 2, groups: [{ cells: [UP], weight: 1 }] },
    ]
    const back = parseDraft(JSON.stringify(base))
    expect(back).not.toBeNull()
    // 第一个：越界格被清掉，但另一组还有格子 → 保留（单组会被 validJunctions 忽略）
    expect(back!.junctions).toHaveLength(1)
    expect(back!.junctions![0].groups[0].cells).toEqual([])
    // 第二个：只有一组 → 丢掉
    expect(back!.junctions!.some((j) => j.id === 2)).toBe(false)
  })
})

/**
 * 「加一组 / 删这组」按钮画在每一张岔口卡片里，必须认得自己属于哪个岔口。
 * 用户报过：点「岔口 1」卡片上的加一组，结果加到了「岔口 2」上——
 * 因为旧实现只看全局选中的 `selJunction`。
 */
describe('岔口卡片的按钮归属', () => {
  const makeDraft = (): MapDraft => ({
    cols: 4,
    rows: 1,
    tiles: Uint8Array.from([TILE_PATH, TILE_PATH, TILE_PATH, TILE_PATH]),
    dirt: new Float64Array(4),
    spawns: [0],
    anchorCell: 3,
    junctions: [
      { id: 11, groups: [{ cells: [1], weight: 1 }, { cells: [2], weight: 1 }] },
      { id: 22, groups: [{ cells: [1], weight: 1 }, { cells: [2], weight: 1 }] },
    ],
    selJunction: 22,
    selGroup: 0,
  })

  it('加一组加在按钮所属的岔口上，不是当前选中的那个', () => {
    const d = makeDraft()
    addJunctionGroup(d, 11)
    expect(d.junctions![0].groups.length).toBe(3)
    expect(d.junctions![1].groups.length).toBe(2)
    // 加完顺手选中它，新组立刻高亮
    expect(d.selJunction).toBe(11)
    expect(d.selGroup).toBe(2)
  })

  it('删这组也只删按钮所属的岔口', () => {
    const d = makeDraft()
    d.junctions![0].groups.push({ cells: [], weight: 1 }) // 先凑够 3 组，删按钮才有效
    d.selJunction = 22
    d.selGroup = 1
    removeJunctionGroup(d, 11)
    expect(d.junctions![0].groups.length).toBe(2)
    expect(d.junctions![1].groups.length).toBe(2)
    expect(d.selJunction).toBe(11)
  })

  it('不传 id 时退回旧行为（按全局选中），保证老调用不会炸', () => {
    const d = makeDraft()
    addJunctionGroup(d)
    expect(d.junctions![1].groups.length).toBe(3)
    expect(d.junctions![0].groups.length).toBe(2)
  })
})
