// T11.10：属性覆盖层不能被「读成空」再删掉。
//
// 老存档里 cunxu.tunables.v1 的值是 JSON 文本；fileStorage 又把它 stringify 一次，
// 读出来 JSON.parse 得到的是字符串 → normalizeTunables 判定为空 → persistTunables
// 把整条属性写成 null（文件里就没了）。T11.9.26 的属性覆盖就是这样丢的。
import { describe, expect, it } from 'vitest'
import { normalizeTunables, hasAnyTunables } from '../src/core/tunables'
import { parseTunablesText } from '../src/ui/game/tunablesStore'

const DATA = { upgrades: { anchorMax: 42 }, economy: { bountyMul: 1.5 } }

describe('T11.10 属性覆盖读盘', () => {
  it('正常一层 JSON 文本读得出', () => {
    expect(hasAnyTunables(normalizeTunables(parseTunablesText(JSON.stringify(DATA))))).toBe(true)
  })

  it('被再编码一次的 JSON 文本（"{...}"）也读得出', () => {
    const double = JSON.stringify(JSON.stringify(DATA))
    const parsed = parseTunablesText(double)
    expect(hasAnyTunables(normalizeTunables(parsed))).toBe(true)
    expect(normalizeTunables(parsed).upgrades.anchorMax).toBe(42)
  })

  it('空值 / 坏文本不炸，当没有', () => {
    expect(parseTunablesText(null)).toBeNull()
    expect(hasAnyTunables(normalizeTunables(parseTunablesText('{}')))).toBe(false)
    expect(() => parseTunablesText('这不是 json')).toThrow()
  })
})
