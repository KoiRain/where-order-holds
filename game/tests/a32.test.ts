import { describe, expect, it } from 'vitest'
import { MECH6_BY_NAME } from '../src/core/sim'
import { FORM_BY_NAME } from '../src/core/vfx6'
import { PARTS6 } from '../src/data/parts6'

// 51 号 A32：六段全空、tags 全空的件也要有保底效果。
// 那 5 件已按 55 号 §七 的提案补了“这一发怎么飞”的保底（见 fallback6.test.ts），
// 所以名单现在必须为空：任何新增件都得有机制/形态/载荷/主干/保底之一。
const FALLBACK = new Set(['抑制器', '反曲', '弹道追踪-持续', '弹道追踪-单次', '蕴能晶体'])
const PAYLOAD = new Set(['装药弹头', '火药', '钢珠'])

describe('51 A32 效果取不到也不许静默归零', () => {
  it('无效果件清单必须为空：新增件不能静默掉进来', () => {
    const pending = PARTS6.parts
      .filter((p) => {
        if (MECH6_BY_NAME[p.name]) return false
        if (FORM_BY_NAME[p.name]) return false
        if (PAYLOAD.has(p.name)) return false
        if (FALLBACK.has(p.name)) return false
        // 能当根/主干：至少还决定“塔成不成立”
        if (p.pos.includes('base')) return false
        return true
      })
      .map((p) => p.name)
      .sort()
    expect(pending).toEqual([])
  })

  it('每件至少有一条可查的形态/机制/载荷/主干/保底', () => {
    for (const p of PARTS6.parts) {
      const has =
        !!MECH6_BY_NAME[p.name] ||
        !!FORM_BY_NAME[p.name] ||
        PAYLOAD.has(p.name) ||
        FALLBACK.has(p.name) ||
        p.pos.includes('base')
      expect(has, p.name).toBe(true)
    }
  })
})
