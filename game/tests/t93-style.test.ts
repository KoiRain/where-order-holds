import { describe, expect, it } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readFileSync } from 'node:fs'

const read = (p: string): string => readFileSync(p, 'utf8') as string
const css = read('src/ui/optics/layout/wiring.css')

describe('T9.5 面板视觉基线（全屏 / 星点 / 星级光环 / 脉冲 / 材质）', () => {
  it('全屏、星点、星级光环、连线脉冲、材质都在', () => {
    expect(css).toMatch(/\.lo4-layer\s*\{[^}]*inset:\s*0/s)
    expect(css).toMatch(/\.lo4-stars/)
    expect(css).toMatch(/\.lo4-slot\.is-filled/)
    expect(css).toMatch(/@keyframes lo4-aura/)
    expect(css).toMatch(/@keyframes lo4-pulse-run/)
    expect(css).toMatch(/stroke-dasharray|stroke-dashoffset/)
    expect(css).toMatch(/animation-delay/)
    expect(read('src/ui/optics/workstations.css')).toMatch(/repeating-linear-gradient/)
  })
})
