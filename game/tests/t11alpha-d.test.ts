import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BRUSHES, type BrushId } from '../src/game/editor'
import {
  TILE_SECTIONS,
  TileStrip,
  brushForKey,
  brushIndexOf,
  sectionOfBrush,
  type TileSectionId,
} from '../src/ui/game/TileStrip'

const render = (brush: BrushId, section: TileSectionId, cursor: number): string =>
  renderToStaticMarkup(
    createElement(TileStrip, {
      brush,
      section,
      cursor,
      onPick: () => {},
      onSection: () => {},
    }),
  )

/** 把 SSR 出来的每个按钮拆成 { attrs, body } */
const buttonsOf = (html: string): { attrs: string; body: string }[] =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    attrs: m[1] ?? '',
    body: m[2] ?? '',
  }))

const nameOf = (body: string): string | undefined => /class="tile-name">([^<]+)</.exec(body)?.[1]

describe('T11α-d · 地块条分两段，段内各从 1 排号', () => {
  it('两段的笔刷清单：地图搭建 1/2/6/7/9/10，功能玩法 3/4/5/8；内部 id 一个没改', () => {
    expect(TILE_SECTIONS.map((s) => s.id)).toEqual(['map', 'play'])
    expect(TILE_SECTIONS[0]!.brushes).toEqual([1, 2, 6, 7, 9, 10])
    expect(TILE_SECTIONS[1]!.brushes).toEqual([3, 4, 5, 8])
    // 两段合起来刚好是全部 10 把刷子，内部编号仍是 1..10（存档兼容）
    expect([...TILE_SECTIONS.flatMap((s) => s.brushes)].sort((a, b) => a - b)).toEqual(
      BRUSHES.map((b) => b.id),
    )
    expect(BRUSHES.map((b) => b.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(BRUSHES.find((b) => b.id === 10)?.name).toBe('矿脉')
  })

  it('段内数字键映射：1~6 / 1~4；越界返回 null，不抛错', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => brushForKey('map', n))).toEqual([1, 2, 6, 7, 9, 10])
    expect([1, 2, 3, 4].map((n) => brushForKey('play', n))).toEqual([3, 4, 5, 8])
    expect(brushForKey('map', 7)).toBeNull()
    expect(brushForKey('play', 5)).toBeNull()
    expect(brushForKey('map', 0)).toBeNull()
    expect(brushForKey('map', -1)).toBeNull()
  })

  it('笔刷能反查段与段内位置（点格子 / 按数字键后同步当前段）', () => {
    expect(sectionOfBrush(1)).toBe('map')
    expect(sectionOfBrush(10)).toBe('map')
    expect(sectionOfBrush(3)).toBe('play')
    expect(sectionOfBrush(8)).toBe('play')
    expect(brushIndexOf('map', 10)).toBe(5)
    expect(brushIndexOf('play', 8)).toBe(3)
    expect(brushIndexOf('play', 2)).toBe(-1)
  })

  it('页签切换：地图搭建只渲染 6 格 1~6，功能玩法只渲染 4 格 1~4', () => {
    const mapHtml = render(2, 'map', 1)
    expect(mapHtml).toContain('data-section="map"')
    expect(mapHtml).not.toContain('data-section="play"')
    // 两个页签都在，选中的那个带 is-on
    expect(mapHtml).toContain('role="tab"')
    expect(mapHtml).toContain('地图搭建')
    expect(mapHtml).toContain('功能玩法')
    const mapKeys = [...mapHtml.matchAll(/class="tile-key[^"]*">(\d+)<\/span>/g)].map((m) => m[1])
    expect(mapKeys).toEqual(['1', '2', '3', '4', '5', '6'])
    const vein = buttonsOf(mapHtml).find((b) => b.body.includes('矿脉'))
    expect(vein?.body).toContain('>6</span>')
    expect(vein?.body).not.toContain('>10</span>')

    const playHtml = render(4, 'play', 0)
    expect(playHtml).toContain('data-section="play"')
    expect(playHtml).not.toContain('data-section="map"')
    const playKeys = [...playHtml.matchAll(/class="tile-key[^"]*">(\d+)<\/span>/g)].map((m) => m[1])
    expect(playKeys).toEqual(['1', '2', '3', '4'])
  })

  it('aria-checked 跟着选中的笔刷走：地图搭建按 3 落在「空置」', () => {
    const html = render(6, 'map', 2)
    const checked = buttonsOf(html)
      .filter((b) => b.attrs.includes('aria-checked="true"'))
      .map((b) => nameOf(b.body))
    expect(checked).toEqual(['空置'])
    // 段内第 3 颗的角标同时是键盘光标
    const lit = [...html.matchAll(/class="tile-key is-cursor">(\d+)</g)].map((m) => m[1])
    expect(lit).toEqual(['3'])
  })

  it('切到功能玩法页签：只渲染那 4 格，选中的「空置」不在这一页，也不抢高亮', () => {
    const html = render(6, 'play', 0)
    const lit = [...html.matchAll(/class="tile-key is-cursor">(\d+)</g)].map((m) => m[1])
    expect(lit).toEqual(['1'])
    const checkedAll = buttonsOf(html).filter((b) => b.attrs.includes('aria-checked="true"'))
    expect(checkedAll).toHaveLength(0)
    expect(html).toContain('aria-selected="true"')
  })
})
