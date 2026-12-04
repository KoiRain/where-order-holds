import { describe, expect, it } from 'vitest'
import { TILE_COLORS, PROJECTILE_STYLES, projectileStyle } from '../src/render/renderer'
import { makeConfig } from '../src/data'
import { createGame, equipTower, placeTower } from '../src/core/sim'
import { partById } from '../src/core/upgrades'

const lum = (hex: string): number => {
  const n = parseInt(hex.replace('#', ''), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('地块可读性（T5.1）', () => {
  it('路面必须明显比普通地块亮，否则一眼找不到路', () => {
    const d = lum(TILE_COLORS.path) - lum(TILE_COLORS.normal)
    console.log(`路面 ${TILE_COLORS.path} 亮 ${lum(TILE_COLORS.path).toFixed(1)} · 普通 ${TILE_COLORS.normal} 亮 ${lum(TILE_COLORS.normal).toFixed(1)} · 差 ${d.toFixed(1)}`)
    expect(d).toBeGreaterThanOrEqual(14)
  })

  it('路面上的点又要比路面更亮（不然等于没画）', () => {
    expect(lum(TILE_COLORS.pathDot)).toBeGreaterThan(lum(TILE_COLORS.path))
  })
})

describe('T8.1 弹丸三态（重 / 裂 / 追）', () => {
  it('三态 + 普通都在表里，且外观真的不同（不是换个名字）', () => {
    const arrow = projectileStyle('arrow')
    const heavy = projectileStyle('heavy')
    const crack = projectileStyle('crack')
    const echo = projectileStyle('echo')
    expect(Object.keys(PROJECTILE_STYLES).sort()).toEqual(['arrow', 'crack', 'echo', 'heavy'])
    expect(heavy.width).toBeGreaterThan(arrow.width)
    expect(heavy.trail).toBeGreaterThan(arrow.trail)
    expect(crack.fork).toBe(true)
    expect(echo.ghost).toBe(true)
    expect(crack.ghost).toBe(false)
    expect(echo.fork).toBe(false)
    expect(projectileStyle('nope')).toEqual(arrow)
  })

  it('弹丸外观由弹射物起点件决定：重箭 / 裂箭 / 万能箭 / 普通箭', () => {
    const cfg = makeConfig('0-1', 'balanced')
    const data = cfg.upgrades
    const s = createGame(cfg)
    s.towers.length = 0
    s.energy = 100000
    expect(placeTower(s, 5, 2)).toBe(true)
    const t = s.towers[s.towers.length - 1]
    t.level = 4

    const cases: [string | null, string][] = [
      ['proj-heavy', 'heavy'],
      ['proj-crack', 'crack'],
      ['proj-universal', 'echo'],
      [null, 'arrow'],
    ]
    for (const [rootId, visual] of cases) {
      if (rootId) {
        // 起点件数据里的 visual 与弹丸一致
        expect(partById(data, rootId)?.visual?.projectile).toBe(visual)
        s.upgrades.stock[rootId] = 1
      }
      s.projectiles.length = 0
      expect(equipTower(s, t.id, 'sl-proj', rootId).ok).toBe(true)
      const shot = s.projectiles.find((p) => p.trial)
      expect(shot?.visual, `${rootId} → ${visual}`).toBe(visual)
    }
  })
})
