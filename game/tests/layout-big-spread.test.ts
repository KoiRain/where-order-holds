// T11.11.0 第 6 条：同级节点多起来之后，必须还看得清。
// 这条测试只看一件事：同一圈上任意两格的中心距 ≥ 卡片宽（60 / 84）——也就是「不重叠」。
import { describe, expect, it } from 'vitest'
import type { TreeNode94 } from '../src/core/tree94'
import { layoutBig } from '../src/ui/game/layoutBig'

const ROOTS = ['sl-proj', 'sl-base', 'sl-launch'] as const

function tree(perBranch: number[]): TreeNode94[] {
  const nodes: TreeNode94[] = []
  ROOTS.forEach((id, i) => {
    nodes.push({ id, kind: 'slot', parent: 'tower', depth: 1, slotDef: id })
    for (let k = 0; k < (perBranch[i] ?? 0); k++) {
      const id2 = `${id}-${k}`
      nodes.push({ id: id2, kind: 'slot', parent: id, depth: 2, slotDef: null })
    }
  })
  return nodes
}

const cardWidth = (depth: number): number => (depth <= 1 ? 84 : 60)

function closestPair(nodes: { depth: number; x: number; y: number }[]): { depth: number; gap: number } {
  let worst = { depth: 0, gap: Infinity }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!
      const b = nodes[j]!
      if (a.depth !== b.depth) continue
      const gap = Math.hypot(a.x - b.x, a.y - b.y)
      if (gap < worst.gap) worst = { depth: a.depth, gap }
    }
  }
  return worst
}

describe('layoutBig 同级不重叠', () => {
  it('三根均衡时仍旧落在 -90 / 30 / 150', () => {
    const { nodes } = layoutBig(tree([2, 2, 2]))
    const deg = (id: string): number => nodes.find((n) => n.id === id)!.deg
    expect(Math.round(deg('sl-proj'))).toBe(-90)
    expect(Math.round(deg('sl-base'))).toBe(30)
    expect(Math.round(deg('sl-launch'))).toBe(150)
  })

  it('单根 18 个兄弟也不互相压住', () => {
    const { nodes } = layoutBig(tree([18, 1, 1]))
    const worst = closestPair(nodes.filter((n) => n.depth === 2))
    expect(worst.gap).toBeGreaterThanOrEqual(cardWidth(worst.depth) - 0.5)
  })

  it('三根各 12 个兄弟仍然不重叠（超出一圈就撑半径）', () => {
    const { nodes } = layoutBig(tree([12, 12, 12]))
    for (const depth of [1, 2]) {
      const ring = nodes.filter((n) => n.depth === depth)
      const worst = closestPair(ring)
      expect(worst.gap, `depth ${depth}`).toBeGreaterThanOrEqual(cardWidth(depth) - 0.5)
    }
  })
})
