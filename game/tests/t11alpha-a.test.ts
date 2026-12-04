import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createGame, makeSnapshot, placeTower } from '../src/core/sim'
import { buildDefaultMap } from '../src/core/map'
import { isOreTile, oreYieldOf } from '../src/core/tiles'
import {
  TILE_LABELS,
  TILE_NORMAL,
  TILE_ORE,
  TILE_PATH,
  TILE_VEIN,
  isBuildableTile,
  isWalkableTile,
} from '../src/core/types'
import { TOWERS, makeConfig } from '../src/data'
import { BRUSHES, ORE_ART_GRID, applyBrush, draftFromRegion, type BrushId } from '../src/game/editor'
import { ORE_PATTERN, TILE_COLORS, oreBlocksOf, orePatternOf, orePatternOfTile } from '../src/render/renderer'
import { exportText, loadSave, parseText, persistSave, setStock } from '../src/save/save'
import { emptySave } from '../src/save/types'
import { TopHud } from '../src/ui/game/TopHud'
import type { TopHudProps } from '../src/ui/contracts'

const brushId = (name: string): BrushId => {
  const b = BRUSHES.find((x) => x.name === name)
  if (!b) throw new Error(`找不到笔刷：${name}`)
  return b.id
}

describe('T11α-a · 矿产 / 矿脉地块与资源底座', () => {
  it('图编地块条有「矿产」「矿脉」两把刷子，刷完 state.tiles 出现 7 / 8', () => {
    expect(brushId('矿产')).toBeDefined()
    expect(brushId('矿脉')).toBeDefined()

    const cfg = makeConfig('0-1', 'balanced')
    const draft = draftFromRegion(cfg.region)
    // 找一格普通地块（避开路面 / 序锚 / 刷怪点）
    let cell = -1
    for (let i = 0; i < draft.tiles.length; i++) {
      if (draft.tiles[i] === TILE_NORMAL) {
        cell = i
        break
      }
    }
    expect(cell).toBeGreaterThanOrEqual(0)
    const x = cell % draft.cols
    const y = Math.floor(cell / draft.cols)

    applyBrush(draft, x, y, brushId('矿产'))
    expect(draft.tiles[cell]).toBe(TILE_ORE)
    applyBrush(draft, x, y, brushId('矿脉'))
    expect(draft.tiles[cell]).toBe(TILE_VEIN)
  })

  it('纹样色是主题序青 #7fe6ff；矿产画点、矿脉画格块', () => {
    expect(ORE_PATTERN.common.color.toLowerCase()).toBe('#7fe6ff')
    expect(ORE_PATTERN.vein.color.toLowerCase()).toBe('#7fe6ff')
    expect(ORE_PATTERN.vein.axis).toBe('horizontal')
    expect(ORE_PATTERN.vein.alpha).toBeCloseTo(0.75, 5)
    expect(TILE_COLORS.ore.toLowerCase()).toBe('#7fe6ff')
    expect(orePatternOf(TILE_ORE)).toBe('dots')
    expect(orePatternOf(TILE_VEIN)).toBe('blocks')
    expect(orePatternOf(TILE_NORMAL)).toBeNull()
    expect(TILE_LABELS[TILE_ORE]).toBe('矿产')
    expect(TILE_LABELS[TILE_VEIN]).toBe('矿脉')
  })

  it('矿脉格块：同格两次一致、邻格不同；5~8 条短线，2~3 格长', () => {
    const pattern = orePatternOfTile(3, 4)
    expect(orePatternOfTile(3, 4)).toEqual(pattern)
    expect(oreBlocksOf(3, 4)).toEqual(pattern.blocks)
    expect(oreBlocksOf(3, 4)).not.toEqual(oreBlocksOf(4, 4))

    expect(pattern.lines.length).toBeGreaterThanOrEqual(5)
    expect(pattern.lines.length).toBeLessThanOrEqual(8)
    for (const line of pattern.lines) {
      expect(line.thickness).toBeGreaterThanOrEqual(1)
      expect(line.thickness).toBeLessThanOrEqual(2)
      const minX = Math.min(...line.segments.map((s) => s.x0))
      const maxX = Math.max(...line.segments.map((s) => s.x1))
      expect(maxX - minX).toBeGreaterThanOrEqual(2)
      expect(maxX - minX).toBeLessThanOrEqual(3)
      for (const seg of line.segments) {
        expect(seg.x0).toBeGreaterThanOrEqual(0)
        expect(seg.x1).toBeLessThanOrEqual(ORE_ART_GRID)
        expect(seg.y).toBeGreaterThanOrEqual(0)
        expect(seg.y + line.thickness - 1).toBeLessThan(ORE_ART_GRID)
      }
    }
    // 每条线的四周（切比雪夫距离 1）不许有别的线：这就是"不许挨着"的硬约束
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

  it('格块不像模板：不铺满整格，不同格纹理不同', () => {
    const a = orePatternOfTile(3, 4)
    const b = orePatternOfTile(4, 4)
    expect(a.blocks.length).toBeLessThan(ORE_ART_GRID * ORE_ART_GRID)
    expect(a.blocks).not.toEqual(b.blocks)
    expect(new Set(a.blocks).size).toBe(a.blocks.length)
  })

  it('整张地图的格子都守约束：块不重复、不出格', () => {
    for (let cy = 0; cy < 10; cy++) {
      for (let cx = 0; cx < 10; cx++) {
        const pattern = orePatternOfTile(cx, cy)
        expect(pattern.lines.length).toBeGreaterThanOrEqual(5)
        expect(pattern.lines.length).toBeLessThanOrEqual(8)
        for (const idx of pattern.blocks) {
          expect(Number.isInteger(idx)).toBe(true)
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(idx).toBeLessThan(ORE_ART_GRID * ORE_ART_GRID)
        }
        expect(new Set(pattern.blocks).size).toBe(pattern.blocks.length)
      }
    }
  })

  it('0-1 关卡至少 4 格矿产、2 格矿脉，且不是从路面改出来的', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const state = createGame(cfg)
    const counts = { ore: 0, vein: 0 }
    for (const t of state.tiles) {
      if (t === TILE_ORE) counts.ore++
      if (t === TILE_VEIN) counts.vein++
    }
    expect(counts.ore).toBeGreaterThanOrEqual(4)
    expect(counts.vein).toBeGreaterThanOrEqual(2)

    // 逐格对照默认地图：样板矿格铺之前必须是普通地块（不在路径上）
    const base = buildDefaultMap(cfg.region)
    for (const t of cfg.level.extraTiles ?? []) {
      const i = t.y * state.cols + t.x
      expect(base.tiles[i]).toBe(TILE_NORMAL)
      expect(state.tiles[i]).toBe(t.tile)
    }
    // 路径本身一根都没少：刷怪点仍然能走到序锚
    expect(state.field.dist[state.spawns[0]!]).toBeGreaterThanOrEqual(0)
  })

  it('矿产 / 矿脉不可走、可放塔；资源塔的判断接口已就位', () => {
    for (const tile of [TILE_ORE, TILE_VEIN]) {
      expect(isWalkableTile(tile)).toBe(false)
      expect(isBuildableTile(tile)).toBe(true)
      expect(isOreTile(tile)).toBe(true)
    }
    expect(isOreTile(TILE_NORMAL)).toBe(false)

    const ore = oreYieldOf(TILE_ORE)
    const vein = oreYieldOf(TILE_VEIN)
    expect(ore.ore).toBeGreaterThan(0)
    expect(ore.rareChance).toBe(0)
    expect(vein.ore).toBeGreaterThan(ore.ore)
    expect(vein.rareChance).toBeGreaterThan(0)
    expect(vein.rare).toBeGreaterThan(0)
    expect(oreYieldOf(TILE_PATH)).toEqual({ ore: 0, rare: 0, rareChance: 0 })

    const cfg = makeConfig('0-1', 'balanced')
    const state = createGame(cfg)
    state.energy = 9999
    const sample = cfg.level.extraTiles?.find((t) => t.tile === TILE_ORE)
    expect(sample).toBeDefined()
    expect(state.field.dist[sample!.y * state.cols + sample!.x]).toBeLessThan(0)
    // T11alpha-b：矿地块能立资源塔（弹射塔不受限，矿地块本来就可放塔）
    const oreDef = TOWERS.find((t) => t.id === 'ore')!
    expect(placeTower(state, sample!.x, sample!.y, oreDef)).toBe(true)
    expect(state.towers.some((t) => t.cx === sample!.x && t.cy === sample!.y)).toBe(true)
  })

  it('顶栏一开始就显示「基础矿物 0」「高阶矿产 0」', () => {
    const state = createGame(makeConfig('0-1', 'balanced'))
    const snap = makeSnapshot(state)
    expect(snap.stock).toEqual({ ore: 0, rare: 0 })

    const props: TopHudProps = {
      levelIdentity: '0-1 · 训练场 · 守序',
      remaining: snap.remaining,
      energy: snap.energy,
      stock: snap.stock,
      paused: false,
      speed: 1,
      tide: null,
      day: snap.day,
      days: snap.days,
      anchorLevel: snap.anchorLevel,
      anchorMaxLevel: snap.anchorMaxLevel,
      anchorCost: 150,
      canAffordAnchor: true,
      onUpgradeAnchor: () => {},
      onTogglePause: () => {},
      onCycleSpeed: () => {},
      onOpenSettings: () => {},
    }
    const html = renderToStaticMarkup(createElement(TopHud, props))
    expect(html).toContain('基础矿物')
    expect(html).toContain('高阶矿产')
    // 两个读数都是 0，且真的渲染出来（不是隐藏）
    expect((html.match(/g-hud-stock-value/g) ?? []).length).toBe(2)
    expect((html.match(/>0<\/b>/g) ?? []).length).toBeGreaterThanOrEqual(2)

    state.stock = { ore: 12, rare: 3 }
    expect(makeSnapshot(state).stock).toEqual({ ore: 12, rare: 3 })
  })

  it('存档写入后重读两个数还在；旧存档没有字段按 0，不报错', () => {
    const save = { ...emptySave('T11'), stock: { ore: 7, rare: 3 } }
    const back = parseText(exportText(save))
    expect(back).not.toBeNull()
    expect(back!.stock).toEqual({ ore: 7, rare: 3 })

    // 旧档：完全没有 stock 字段
    const old = parseText(JSON.stringify({ version: 'T10.1.02', codex: [], records: {} }))
    expect(old).not.toBeNull()
    expect(old!.stock).toEqual({ ore: 0, rare: 0 })

    // 手改坏档：负数 / 非数字都夹回 0
    const junk = parseText(JSON.stringify({ stock: { ore: -5, rare: '很多' } }))
    expect(junk).not.toBeNull()
    expect(junk!.stock).toEqual({ ore: 0, rare: 0 })

    // 写回入口：小数向下取整，同样不允许负数
    expect(setStock(save, { ore: 2.9, rare: -1 }).stock).toEqual({ ore: 2, rare: 0 })
  })

  it('真正写进本地存档再读回：两个数还在；旧档无字段按 0', () => {
    const mem = new Map<string, string>()
    const ls = {
      get length() {
        return mem.size
      },
      clear: () => mem.clear(),
      getItem: (k: string) => mem.get(k) ?? null,
      key: (i: number) => [...mem.keys()][i] ?? null,
      removeItem: (k: string) => {
        mem.delete(k)
      },
      setItem: (k: string, v: string) => {
        mem.set(k, String(v))
      },
    } as Storage
    const g = globalThis as unknown as { localStorage?: Storage }
    g.localStorage = ls
    try {
      persistSave({ ...emptySave('T11'), stock: { ore: 9, rare: 4 } })
      expect(loadSave().stock).toEqual({ ore: 9, rare: 4 })

      // 旧档：键里完全没有 stock 字段，读进来是 0，不崩
      mem.set('cunxu.save', JSON.stringify({ version: 'T10.1.02', codex: [], records: {} }))
      expect(loadSave().stock).toEqual({ ore: 0, rare: 0 })
    } finally {
      delete g.localStorage
    }
  })
})
