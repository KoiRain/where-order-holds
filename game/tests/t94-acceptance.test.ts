import { describe, expect, it } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readFileSync } from 'node:fs'
import { makeConfig } from '../src/data'
import { BASE_SLOTS, defaultLoadout94, partsForSlotDef, setSlot94, visibleNodes, type Part94 } from '../src/core/tree94'
import { layout94 } from '../src/ui/game/layout94'
import type { UpgradesData } from '../src/core/types'

const cfg = makeConfig('0-1', 'balanced')
const data = cfg.upgrades as UpgradesData & { slots: { id: string; accept: string[] }[]; parts: Part94[] }
const read = (p: string): string => readFileSync(p, 'utf8') as string
const css = read('src/ui/optics/layout/wiring.css')
const panel = read('src/ui/game/LoadoutPanel.tsx')

function deep(): Record<string, string> {
  let lo = defaultLoadout94(data)
  const arrow = data.parts.find((p) => p.name === '训练箭')!
  lo = setSlot94(lo, BASE_SLOTS[0], arrow.id, data)
  const s2 = `${arrow.id}:sl-decay:${arrow.openSlots.indexOf('sl-decay')}`
  const dbl = data.parts.find((p) => p.name === '双穿')!
  lo = setSlot94(lo, s2, dbl.id, data)
  const s3 = `${dbl.id}:sl-through:0`
  const dull = data.parts.find((p) => p.name === '钝穿')!
  lo = setSlot94(lo, s3, dull.id, data)
  const s4 = `${dull.id}:sl-through:0`
  const through = data.parts.find((p) => p.name === '透体')!
  return setSlot94(lo, s4, through.id, data)
}

describe('T9.4 验收（A4–A11）', () => {
  it('A4 同层标签矩形不相交', () => {
    const lo = deep()
    const { nodes } = layout94(visibleNodes(lo, data))
    const labels = nodes
      .filter((n) => n.kind === 'slot' && lo[n.id])
      .map((n) => {
        const part = data.parts.find((p) => p.id === lo[n.id])!
        const w = Math.min(4, part.name.length) * 12 + 8
        const cx = n.x
        const cy = n.y + 14 + 6
        return { id: n.id, depth: n.depth, x0: cx - w / 2, x1: cx + w / 2, y0: cy - 6, y1: cy + 6 }
      })
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        if (labels[i].depth !== labels[j].depth) continue
        const a = labels[i]
        const b = labels[j]
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
        expect(overlap, `${a.id} / ${b.id}`).toBe(false)
      }
    }
  })

  it('A5 尺寸：根卡 80×80 / 子卡 56×56 / 全屏面板 / 字号自适应', () => {
    expect(css).toMatch(/\.lo4-slot\.lo4-d1\s*\{[^}]*width:\s*80px/s)
    expect(css).toMatch(/\.lo4-slot\.lo4-d2\s*\{[^}]*width:\s*56px/s)
    expect(css).toMatch(/\.lo4-panel\s*\{[^}]*inset:\s*0/s)
    expect(panel).toContain('fontSize')
  })

  it('A6 单手势单动作：无 detail 状态', () => {
    expect(panel).not.toContain('detail')
    expect(panel).toContain('onClick={() => install(part)}')
  })

  it('A7 pointermove 零 setState', () => {
    const block = panel.slice(panel.indexOf('onPointerMove'), panel.indexOf('onPointerUp'))
    expect(block).not.toContain('setState')
    expect(block).not.toContain('setTab')
    expect(block).not.toContain('setPan')
  })

  it('A8 禁字：面板源码不含分类/效果/占位词', () => {
    const banned = ['空槽', '待装', '可选', '请装入', '箭矢槽', '可装零件', '推荐', '最佳', '建议', '适合', '这里没有能装的零件']
    for (const w of banned) expect(panel, w).not.toContain(w)
  })

  it('A9 死代码：CSS 不含旧类，行数 ≤560', () => {
    for (const dead of ['.lo-node', '.lo-detail', 'is-mech', '.lo-slot', '.lo3-']) {
      expect(css).not.toContain(dead)
    }
    // T11alpha-b 资源塔的装配样式 +2x 行，属于新增功能不是死代码
    expect(css.split('\n').length).toBeLessThanOrEqual(560)
  })

  it('A10 节点只有 tower / slot；SlotDef 无 name', () => {
    for (const n of visibleNodes(deep(), data)) expect(['tower', 'slot']).toContain(n.kind)
    for (const s of data.slots) expect('name' in s).toBe(false)
  })

  it('A11 随机 200 套装配不抛错', () => {
    let seed = 20261107
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]
    for (let round = 0; round < 200; round++) {
      let lo = defaultLoadout94(data)
      for (let step = 0; step < 6; step++) {
        const slots = visibleNodes(lo, data).filter((n) => n.kind === 'slot' && !lo[n.id])
        const slot = pick(slots)
        if (!slot || !slot.slotDef) break
        const list = partsForSlotDef(data, slot.slotDef, slot.depth)
        if (list.length === 0) break
        const part = pick(list)
        lo = setSlot94(lo, slot.id, part.id, data)
      }
      expect(visibleNodes(lo, data).length).toBeGreaterThan(3)
    }
  })
})

describe('T9.4.2 A13 / A14', () => {
  it('A13 11 个 L1 的 openSlots 集合两两不同，长度 = min(star, 4)', () => {
    const l1 = data.parts.filter((p) => p.depth === 1)
    expect(l1).toHaveLength(11)
    const sets = l1.map((p) => [...p.openSlots].sort().join(','))
    expect(new Set(sets).size).toBe(11)
    for (const p of l1) expect(p.openSlots.length).toBe(Math.min(p.star, 4))
  })

  it('A14 可达槽的候选只由结构给：有该档的件就非空', () => {
    let lo = defaultLoadout94(data)
    lo = setSlot94(lo, BASE_SLOTS[0], data.parts.find((p) => p.name === '万能箭')!.id, data)
    lo = setSlot94(lo, BASE_SLOTS[1], data.parts.find((p) => p.name === '绞盘')!.id, data)
    lo = setSlot94(lo, BASE_SLOTS[2], data.parts.find((p) => p.name === '重座')!.id, data)
    const emptyClasses = new Set<string>()
    let slots = 0
    for (const n of visibleNodes(lo, data)) {
      if (n.kind !== 'slot' || !n.slotDef) continue
      slots++
      const def = data.slots.find((s) => s.id === n.slotDef)!
      const list = partsForSlotDef(data, n.slotDef, n.depth)
      // 候选 = 层数 + accept 都匹配的件，不多不少（不按星级/效果过滤）
      const expected = data.parts.filter((p) => p.depth === n.depth && def.accept.includes(p.cls))
      expect(list.map((p) => p.id).sort()).toEqual(expected.map((p) => p.id).sort())
      // 已装在这儿的件一定在候选里（装得上就选得到）
      if (n.partId) expect(list.map((p) => p.id)).toContain(n.partId)
      // 空槽只能是数据里没有"这一档 + 这一类"的件；不是候选算错
      if (list.length === 0) {
        expect(expected).toHaveLength(0)
        emptyClasses.add(def.accept.join('|'))
      }
    }
    expect(slots).toBeGreaterThanOrEqual(15)
    // 现盘数据事实：第 2 层还没有 through / reload / slowr 这三类的件，
    // 所以万能箭/绞盘/重座开出来的这三个槽暂时没东西可插（改数据时这条会跟着变）
    expect([...emptyClasses].sort()).toEqual(['reload', 'slowr', 'through'])
  })
})

describe('T9.5 A16 视觉不归零', () => {
  it('噪点 / 呼吸 / 星点 / 标签 / 4★ / 单次脉冲 / 材质 / 连线都在', () => {
    expect(read('src/ui/optics/workstations.css')).toMatch(/feTurbulence/)
    expect(css).toMatch(/@keyframes lo4-breathe/)
    expect(css).toMatch(/@keyframes lo4-twinkle/)
    expect(css).toMatch(/@keyframes lo4-label-twinkle/)
    expect(css).toMatch(/@keyframes lo4-star4/)
    expect(css).toMatch(/@keyframes lo4-pulse\s*\{/)
    expect(read('src/ui/optics/workstations.css')).toMatch(/repeating-linear-gradient/)
    expect(css).toMatch(/stroke-dashoffset|dasharray/)
  })
})

