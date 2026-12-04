// Terry 2026-11-13：「不要整一些一点花活都没有、没有特殊效果的配件」
//
// 三条底线（严格版等他把手上新件的效果定完再收紧）：
//   1. 基准六件的说明里必须写明自己是基线；
//   2. 六段里不许出现"键在、字是空"的段落；
//   3. 每件至少写清一段，否则工作台里这件是空白。

import { describe, it, expect } from 'vitest'
import table from '../src/data/parts6.json'

const BASELINE = ['训练基座', '训练皮筋', '训练箭矢', '制式基座', '制式长弦', '制式箭矢']
const SECTIONS = ['装填', '发射', '飞行', '命中', '生效', '残留']

describe('配件特性：可读性底线', () => {
  const parts = (table as any).parts as any[]

  it('基准六件的说明里写明自己是基线', () => {
    for (const name of BASELINE) {
      const p = parts.find((x) => x.name === name)
      if (!p) continue
      expect(p.effects?.生效?.t ?? '').toMatch(/教学件|基准/)
    }
  })

  it('六段里不许留空字符串（"不涉及"就别写这个键）', () => {
    const blank: string[] = []
    for (const p of parts) {
      for (const k of SECTIONS) {
        if (k in (p.effects ?? {}) && !(p.effects[k]?.t ?? '')) blank.push(`${p.name}.${k}`)
      }
    }
    expect(blank).toEqual([])
  })

  it('每件至少写清一段，否则工作台里是空白', () => {
    const thin: string[] = []
    for (const p of parts) {
      const n = SECTIONS.filter((k) => (p.effects?.[k]?.t ?? '')).length
        + ['目标', '开火'].filter((k) => (p.effects2?.[k]?.t ?? '')).length
      if (n < 1) thin.push(p.name)
    }
    expect(thin, '这些件一个字都没写').toEqual([])
  })
})
