import { describe, it, expect } from 'vitest'
import { passageFrame } from '../src/ui/shell/orderPassage'

describe('主菜单到波面沿同一片伪图运镜', () => {
  it('由首页的原位走到画面中心，途中推进，落定后把波面完整交还给玩家', () => {
    const focus = { x: 830, y: 320 }, view = { width: 1200, height: 800 }
    const a = passageFrame(0, focus, view), b = passageFrame(.56, focus, view), c = passageFrame(1, focus, view)
    expect([a.dx,a.dy,a.scale,a.roll,a.ink]).toEqual([0,0,1,0,1])
    expect(b.scale).toBeGreaterThan(2); expect(b.dx).toBeLessThan(0); expect(b.dy).toBeGreaterThan(0)
    expect(c.dx + focus.x).toBeCloseTo(view.width/2); expect(c.dy + focus.y).toBeCloseTo(view.height/2)
    expect([c.ink,c.surveyScale,c.surveyY,c.surveyRoll]).toEqual([0,1,0,0])
  })
})
