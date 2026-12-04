import { defaultMap } from '../src/core/map'
import { TILE_ANCHOR, TILE_EMPTY, TILE_NORMAL, TILE_ORE, TILE_PATH, TILE_SPAWN, TILE_VEIN, TILE_WALL, type MapData, type RegionDef } from '../src/core/types'

export const navFixture = (lines: string[]): MapData => {
  const cols = lines[0].length, rows = lines.length
  const glyphs = { ' ': TILE_EMPTY, '.': TILE_PATH, '#': TILE_WALL, '_': TILE_NORMAL, '~': TILE_NORMAL, 'o': TILE_ORE, 'v': TILE_VEIN, S: TILE_SPAWN, A: TILE_ANCHOR }
  const text = lines.join('')
  return { cols, rows, tiles: Uint8Array.from(text, c => glyphs[c as keyof typeof glyphs]),
    dirt: Float64Array.from(text, c => c === '~' ? 0.6 : 0),
    spawns: [text.indexOf('S')], anchorCell: text.indexOf('A'), noInitialTower: true }
}
/** Legacy combat fixtures need a corridor without any alternate dirt route. */
export function dryMap(region: RegionDef): MapData {
  const map = defaultMap(region)
  map.dirt.fill(0)
  map.noInitialTower = true
  return map
}
