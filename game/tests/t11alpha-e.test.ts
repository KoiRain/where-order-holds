import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { makeConfig } from '../src/data'
import { createGame } from '../src/core/sim'
import { TILE_LABELS, TILE_NORMAL, TILE_ORE, TILE_VEIN } from '../src/core/types'
import {
  BRUSHES,
  ORE_ART_CELL_PX,
  ORE_ART_CELLS,
  ORE_ART_GRID,
  ORE_ART_REF,
  applyBrush,
  clearOreArtCell,
  cloneOreArt,
  copyOreArtToKind,
  draftFromRegion,
  draftFromState,
  draftToMap,
  eraseOreArtBlocks,
  exportDraft,
  migrateOreArtSegment,
  migrateOreArtSegments,
  oreArtCellAt,
  oreArtOf,
  paintOreArtBlocks,
  parseDraft,
  parseOreArt,
  randomOreArtBlocks,
  restoreDraft,
  setOreArtBlocks,
  snapshotDraft,
  type BrushId,
  type MapDraft,
} from '../src/game/editor'
import {
  ORE_ART_ALPHA,
  VEIN_REF_CELL,
  oreArtMapOf,
  oreBlocksOf,
  orePatternOf,
  orePatternOfTile,
  oreProgramBlocksOf,
  type EditorView,
} from '../src/render/renderer'
import { OreArtPanel } from '../src/ui/game/OreArtPanel'

const brushId = (name: string): BrushId => {
  const b = BRUSHES.find((x) => x.name === name)
  if (!b) throw new Error(`找不到笔刷：${name}`)
  return b.id
}

const newDraft = (): MapDraft => draftFromRegion(makeConfig('0-1', 'balanced').region)

/** 找 n 格普通地块（避开路面 / 锚 / 刷怪点），返回格子下标 */
const normalCells = (draft: MapDraft, n: number): number[] => {
  const out: number[] = []
  for (let i = 0; i < draft.tiles.length && out.length < n; i++) {
    if (draft.tiles[i] === TILE_NORMAL) out.push(i)
  }
  return out
}

const paintOre = (draft: MapDraft, cell: number, name: '矿产' | '矿脉' = '矿产'): void => {
  applyBrush(draft, cell % draft.cols, Math.floor(cell / draft.cols), brushId(name))
}

/** 某条主横线的实际宽度（小格） */
const lineWidth = (line: { segments: { x0: number; x1: number }[] }): number => {
  const min = Math.min(...line.segments.map((s) => s.x0))
  const max = Math.max(...line.segments.map((s) => s.x1))
  return max - min
}

describe('T11α-f · 纹样笔：12×12 格块，粗横线为主', () => {
  it('一格 = 16×16 像素格，每格 2.25 参考像素（36 / 16）', () => {
    expect(ORE_ART_GRID).toBe(16)
    expect(ORE_ART_CELLS).toBe(256)
    expect(ORE_ART_CELL_PX).toBe(2.25)
    expect(ORE_ART_REF).toBe(VEIN_REF_CELL)
    expect(oreArtCellAt(0, 0)).toBe(0)
    expect(oreArtCellAt(3, 0)).toBe(1)
    expect(oreArtCellAt(35.9, 35.9)).toBe(255)
    expect(oreArtCellAt(-5, -5)).toBe(0)
    expect(oreArtCellAt(100, 100)).toBe(255)
    expect(ORE_ART_ALPHA).toBeCloseTo(0.75, 5)
  })

  it('程序生成：5~8 条短线（2~3 格长、1 格厚），四周一格内不挨别的线', () => {
    const pattern = orePatternOfTile(3, 4)
    expect(orePatternOfTile(3, 4)).toEqual(pattern)
    expect(oreBlocksOf(3, 4)).toEqual(pattern.blocks)
    expect(oreBlocksOf(3, 4)).not.toEqual(oreBlocksOf(4, 4))

    expect(pattern.lines.length).toBeGreaterThanOrEqual(5)
    expect(pattern.lines.length).toBeLessThanOrEqual(8)
    for (const line of pattern.lines) {
      expect(line.thickness).toBe(1)
      // 短线 2~3 格
      expect(lineWidth(line)).toBeGreaterThanOrEqual(2)
      expect(lineWidth(line)).toBeLessThanOrEqual(3)
      for (const seg of line.segments) {
        expect(seg.x0).toBeGreaterThanOrEqual(0)
        expect(seg.x1).toBeLessThanOrEqual(ORE_ART_GRID)
        expect(seg.y).toBeGreaterThanOrEqual(0)
        expect(seg.y + line.thickness - 1).toBeLessThan(ORE_ART_GRID)
      }
    }
    // 四周一格内不许有别的线
    const owner = new Map<number, number>()
    pattern.lines.forEach((l, i) => {
      for (const seg of l.segments) for (let x = seg.x0; x < seg.x1; x++) owner.set(seg.y * ORE_ART_GRID + x, i)
    })
    for (const [idx, me] of owner) {
      const x = idx % ORE_ART_GRID
      const y = Math.floor(idx / ORE_ART_GRID)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= ORE_ART_GRID || ny >= ORE_ART_GRID) continue
          const other = owner.get(ny * ORE_ART_GRID + nx)
          if (other !== undefined) expect(other).toBe(me)
        }
      }
    }
  })

  it('16×16 全格扫描：不出格、不铺满、块不重复', () => {
    for (let cy = 0; cy < 12; cy++) {
      for (let cx = 0; cx < 12; cx++) {
        const pattern = orePatternOfTile(cx, cy)
        for (const idx of pattern.blocks) {
          expect(Number.isInteger(idx)).toBe(true)
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(idx).toBeLessThan(ORE_ART_CELLS)
        }
        expect(new Set(pattern.blocks).size).toBe(pattern.blocks.length)
        expect(pattern.blocks.length).toBeLessThan(ORE_ART_CELLS)
      }
    }
  })

  it('点一格 = 1 个下标；拖过 4 格 = 4 个下标；粗细 2 = 上下相邻两格', () => {
    expect(paintOreArtBlocks([], [38], 1)).toEqual([38])
    expect(paintOreArtBlocks([], [38, 39, 40, 41], 1)).toEqual([38, 39, 40, 41])
    // 同一格重复画不重复记
    expect(paintOreArtBlocks([38, 39], [38, 39, 40], 1)).toEqual([38, 39, 40])

    // 粗细 2：一格 → 当前格 + 下一行（16 格一行，合计 2 格高）
    expect(paintOreArtBlocks([], [38], 2)).toEqual([38, 54])
    // 最底一行没有下一行 → 改填上一行
    expect(paintOreArtBlocks([], [254], 2)).toEqual([238, 254])
    expect(paintOreArtBlocks([], [254], 2)).toHaveLength(2)

    // 右键擦：只去掉经过的格子
    expect(eraseOreArtBlocks([38, 39, 40], [39])).toEqual([38, 40])
    expect(eraseOreArtBlocks([38, 39, 40], [39, 40])).toEqual([38])
  })

  it('一条笔迹落进 MapData.oreArt[格下标]；清空后键消失、回到程序生成', () => {
    const draft = newDraft()
    const cell = normalCells(draft, 1)[0]!
    paintOre(draft, cell)
    expect(draft.tiles[cell]).toBe(TILE_ORE)
    expect(oreArtOf(draft, cell)).toEqual([])

    setOreArtBlocks(draft, cell, paintOreArtBlocks([], [38, 39], 1))
    expect(draft.oreArt?.[String(cell)]).toEqual([38, 39])
    expect(oreArtOf(draft, cell)).toHaveLength(2)

    clearOreArtCell(draft, cell)
    expect(draft.oreArt?.[String(cell)]).toBeUndefined()
    expect(draft.oreArt).toBeUndefined()
  })

  it('复制到同类格：只复制同种矿，且是深拷贝（预填块也能直接复制）', () => {
    const draft = newDraft()
    const [a, b, c] = normalCells(draft, 3)
    paintOre(draft, a!, '矿产')
    paintOre(draft, b!, '矿产')
    paintOre(draft, c!, '矿脉')
    setOreArtBlocks(draft, a!, [38, 39])

    expect(copyOreArtToKind(draft, a!, TILE_ORE)).toBe(1)
    expect(oreArtOf(draft, b!)).toEqual([38, 39])
    expect(oreArtOf(draft, c!)).toEqual([])
    // 深拷贝：改 B 不能把 A 改了
    draft.oreArt![String(b!)]![0] = 99
    expect(oreArtOf(draft, a!)[0]).toBe(38)

    // 传了 blocks 就按传入的复制（面板预填的程序生成结果）
    expect(copyOreArtToKind(draft, a!, TILE_ORE, [5, 6])).toBe(1)
    expect(oreArtOf(draft, b!)).toEqual([5, 6])
  })

  it('换掉矿格（矿产 → 普通 / 矿脉）时纹样一起清掉；同种矿重刷则保留', () => {
    const draft = newDraft()
    const cell = normalCells(draft, 1)[0]!
    paintOre(draft, cell)
    setOreArtBlocks(draft, cell, [38, 39])

    paintOre(draft, cell, '矿脉')
    expect(oreArtOf(draft, cell)).toEqual([])
    expect(draft.oreArt).toBeUndefined()

    paintOre(draft, cell, '矿脉')
    setOreArtBlocks(draft, cell, [4, 5])
    paintOre(draft, cell, '矿脉')
    expect(oreArtOf(draft, cell)).toEqual([4, 5])

    applyBrush(draft, cell % draft.cols, Math.floor(cell / draft.cols), brushId('普通'))
    expect(draft.tiles[cell]).toBe(TILE_NORMAL)
    expect(oreArtOf(draft, cell)).toEqual([])
  })

  it('旧格式 {x0,y0,len} 迁成格块：覆盖的格子一个不少、重复自动去掉', () => {
    // x 6..13 → 第 2~5 列，y 10..11 → 第 4 行（16 格一行）
    expect(migrateOreArtSegment({ x0: 6, y0: 10, len: 8 })).toEqual([66, 67, 68, 69])
    // 贴右下角：夹进最后一格
    expect(migrateOreArtSegment({ x0: 34, y0: 35, len: 6 })).toEqual([255])
    expect(migrateOreArtSegments([
      { x0: 6, y0: 10, len: 8 },
      { x0: 6, y0: 10, len: 8 },
    ])).toEqual([66, 67, 68, 69])
    // 越界值不崩
    const nasty = migrateOreArtSegments([{ x0: -99, y0: -99, len: 999 }])
    expect(nasty.length).toBeGreaterThan(0)
    for (const b of nasty) {
      expect(b).toBeGreaterThanOrEqual(0)
      expect(b).toBeLessThan(ORE_ART_CELLS)
    }
  })

  it('存档往返：新格式原样写读；旧档在数据入口自动迁移；坏数据不崩', () => {
    const draft = newDraft()
    const [a, b] = normalCells(draft, 2)
    paintOre(draft, a!, '矿产')
    paintOre(draft, b!, '矿脉')
    setOreArtBlocks(draft, a!, [1, 2, 3])
    setOreArtBlocks(draft, b!, [255])

    const text = exportDraft(draft)
    expect(JSON.parse(text).oreArt[String(a!)]).toEqual([1, 2, 3])
    const back = parseDraft(text)!
    expect(back.oreArt).toEqual(draft.oreArt)
    expect(oreArtOf(back, a!)).toEqual([1, 2, 3])
    expect(oreArtOf(back, b!)).toEqual([255])

    // 老地图没有 oreArt → 按空处理
    const raw = JSON.parse(text) as Record<string, unknown>
    delete raw.oreArt
    expect(parseDraft(JSON.stringify(raw))!.oreArt).toBeUndefined()

    // T11α-e 旧档：值是线段对象 → 数据入口迁成数字下标
    const legacyRaw = JSON.parse(text) as Record<string, unknown>
    ;(legacyRaw.oreArt as Record<string, unknown>)[String(a!)] = [{ x0: 6, y0: 10, len: 8 }]
    const legacy = parseDraft(JSON.stringify(legacyRaw))!
    expect(oreArtOf(legacy, a!)).toEqual([66, 67, 68, 69])

    // 坏数据：越界键 / 非矿格 / 非整数 / 越界下标 → 丢掉或过滤，不抛
    const notOre = draft.tiles.findIndex((t) => t !== TILE_ORE && t !== TILE_VEIN)
    expect(notOre).toBeGreaterThanOrEqual(0)
    const nasty = parseOreArt(
      {
        '-1': [1],
        '999999': [1],
        wat: 'nope',
        [String(notOre)]: [1, 2],
      },
      draft.cols,
      draft.rows,
      draft.tiles,
    )
    expect(nasty).toBeUndefined()
    const kept = parseOreArt(
      {
        [String(a!)]: [-1, 999, 1.5, 'x', 5, 5, null, 42],
        [String(b!)]: 'nope',
      },
      draft.cols,
      draft.rows,
      draft.tiles,
    )!
    expect(kept[String(a!)]).toEqual([5, 42])
    expect(kept[String(b!)]).toBeUndefined()
  })

  it('地图长网格时纹样键跟着格子一起搬（往左 / 往右都不错位）', () => {
    const draft = newDraft()
    const cell = normalCells(draft, 1)[0]!
    paintOre(draft, cell)
    setOreArtBlocks(draft, cell, [38, 39])
    const cx = cell % draft.cols
    const cy = Math.floor(cell / draft.cols)

    // 往右长一格
    const oldCols = draft.cols
    applyBrush(draft, oldCols, cy, brushId('普通'))
    expect(draft.cols).toBe(oldCols + 1)
    const moved = cy * draft.cols + cx
    expect(oreArtOf(draft, moved)).toEqual([38, 39])

    // 往左长一格：数组原点挪一格，绝对坐标不变
    const beforeCols = draft.cols
    applyBrush(draft, -1, cy, brushId('普通'))
    expect(draft.cols).toBe(beforeCols + 1)
    const moved2 = cy * draft.cols + (cx + 1)
    expect(oreArtOf(draft, moved2)).toEqual([38, 39])
  })

  it('撤销快照带纹样：画一笔 → 撤销后回到画之前', () => {
    const draft = newDraft()
    const cell = normalCells(draft, 1)[0]!
    paintOre(draft, cell)
    const snap = snapshotDraft(draft)
    setOreArtBlocks(draft, cell, [38, 39])
    expect(oreArtOf(draft, cell)).toHaveLength(2)
    restoreDraft(draft, snap)
    expect(oreArtOf(draft, cell)).toEqual([])
    expect(draft.oreArt).toBeUndefined()
  })

  it('草稿 / MapData / GameState 三处都带得动 oreArt', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const draft = newDraft()
    const cell = normalCells(draft, 1)[0]!
    paintOre(draft, cell)
    setOreArtBlocks(draft, cell, [38, 39])

    const map = draftToMap(draft)
    expect(map.oreArt?.[String(cell)]).toEqual([38, 39])

    const state = createGame(cfg, map)
    state.oreArt = cloneOreArt(map.oreArt)
    const fromState = draftFromState(state)
    expect(oreArtOf(fromState, cell)).toEqual([38, 39])
    // 深拷贝：改草稿不影响 state
    fromState.oreArt![String(cell)]![0] = 99
    expect(state.oreArt?.[String(cell)]?.[0]).toBe(38)
    expect(orePatternOf(TILE_NORMAL)).toBeNull()
    expect(orePatternOf(TILE_ORE)).toBe('dots')
    expect(orePatternOf(TILE_VEIN)).toBe('blocks')
  })

  it('渲染取数：图编只看草稿（清空后不回落旧 state.oreArt），对局才读地图带来的那份', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const state = createGame(cfg)
    state.oreArt = { 12: [1, 2] }
    const editor: EditorView = {
      active: true,
      ghost: null,
      valid: true,
      surface: new Uint8Array(),
      junctions: [],
      selJunction: -1,
      selGroup: -1,
      errorSpawns: [],
      anchor: null,
      blocks: false,
      ox: 0,
      oy: 0,
      oreArt: undefined,
    }
    // 草稿已经清空 → 不能拿 state 里的旧图继续画
    expect(oreArtMapOf(editor, state)).toBeUndefined()
    // 草稿有图 → 用草稿
    editor.oreArt = { 12: [38, 39] }
    expect(oreArtMapOf(editor, state)).toBe(editor.oreArt)
    // 对局 → 用 state
    expect(oreArtMapOf(null, state)).toBe(state.oreArt)
  })

  it('面板预填：未手绘的格子，面板里的块数量 = 画布程序生成的数量', () => {
    const cx = 3
    const cy = 4
    const veinBlocks = oreProgramBlocksOf(TILE_VEIN, cx, cy)
    expect(veinBlocks).toEqual(oreBlocksOf(cx, cy))
    // 矿产的散点预填成 5 个格块
    expect(oreProgramBlocksOf(TILE_ORE, cx, cy)).toHaveLength(5)

    const html = renderToStaticMarkup(
      createElement(OreArtPanel, {
        cell: 25,
        col: 7,
        row: 3,
        tileName: TILE_LABELS[TILE_VEIN]!,
        blocks: veinBlocks,
        pos: { x: 40, y: 50 },
        onCommit: () => {},
        onClear: () => {},
        onRandom: () => {},
        onCopy: () => {},
        onClose: () => {},
      }),
    )
    expect(html).toContain('data-role="ore-art-panel"')
    expect(html).toContain('data-cell="25"')
    expect(html).toContain('(7, 3) · 矿脉')
    for (const label of ['清空', '随机一段', '复制到同类格', '关闭']) expect(html).toContain(label)
    for (const label of ['粗细 1', '粗细 2']) expect(html).toContain(label)
    // 12×12 格 → 11 条横线 + 11 条竖线
    expect([...html.matchAll(/<line /g)]).toHaveLength(2 * (ORE_ART_GRID - 1))
    // 预填多少块，面板里就画多少块
    expect([...html.matchAll(/class="ore-art-block"/g)]).toHaveLength(veinBlocks.length)
    expect(veinBlocks.length).toBeGreaterThan(0)
  })

  it('「随机一段」生成 1~2 条 2~4 格长、1 格厚的碎条，全部在格内', () => {
    let calls = 0
    const rnd = (): number => {
      calls++
      return calls % 3 === 0 ? 0.999 : calls % 3 === 1 ? 0 : 0.5
    }
    for (let i = 0; i < 30; i++) {
      const blocks = randomOreArtBlocks(rnd)
      expect(blocks.length).toBeGreaterThanOrEqual(2)
      expect(blocks.length).toBeLessThanOrEqual(8)
      for (const b of blocks) {
        expect(b).toBeGreaterThanOrEqual(0)
        expect(b).toBeLessThan(ORE_ART_CELLS)
      }
    }
  })
})
