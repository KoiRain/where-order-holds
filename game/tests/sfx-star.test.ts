import { describe, expect, it } from 'vitest'
import { equipVoice, playEquip } from '../src/audio/sfx'

// N16：安装音随星级变重。
// Node 环境没有 WebAudio，playEquip 必须安静地什么都不做（不能抛）。
describe('N16 安装音随星级', () => {
  it('1..5 星都调得动，音频上下文不可用时不抛异常', () => {
    for (let star = 1; star <= 5; star++) {
      expect(() => playEquip(star)).not.toThrow()
    }
  })

  it('越界星级夹紧到 1 / 5，不报错', () => {
    expect(() => playEquip(0)).not.toThrow()
    expect(() => playEquip(9)).not.toThrow()
    expect(equipVoice(0)).toEqual(equipVoice(1))
    expect(equipVoice(9)).toEqual(equipVoice(5))
    expect(equipVoice(-3)).toEqual(equipVoice(1))
  })

  it('参数表是纯函数：同输入同输出，不依赖音频状态', () => {
    const a = equipVoice(3)
    const b = equipVoice(3)
    expect(a).toEqual(b)
    expect(a).not.toBe(b)
  })

  it('5 项参数随星级单调：音量/时长升，音高降，层次/低频尾不减', () => {
    const rows = [1, 2, 3, 4, 5].map((s) => equipVoice(s))

    // 音量：1★ 0.55 → 5★ 1.0，线性递增
    expect(rows[0].volume).toBeCloseTo(0.55, 6)
    expect(rows[4].volume).toBeCloseTo(1.0, 6)
    for (let i = 1; i < rows.length; i++) expect(rows[i].volume).toBeGreaterThan(rows[i - 1].volume)

    // 音高：1★ ×1.00 → 5★ ×0.82，越高的星越沉
    expect(rows[0].pitch).toBeCloseTo(1.0, 6)
    expect(rows[4].pitch).toBeCloseTo(0.82, 6)
    for (let i = 1; i < rows.length; i++) expect(rows[i].pitch).toBeLessThan(rows[i - 1].pitch)

    // 层次：1~2★ 单层，3★ +五度，4★ 起 +八度（5★ 保持 3 层，另加低频尾）
    expect(rows.map((r) => r.layers)).toEqual([1, 1, 2, 3, 3])
    for (let i = 1; i < rows.length; i++) expect(rows[i].layers).toBeGreaterThanOrEqual(rows[i - 1].layers)

    // 时长：1★ 90ms → 5★ 200ms
    expect(rows[0].dur).toBeCloseTo(0.09, 6)
    expect(rows[4].dur).toBeCloseTo(0.2, 6)
    for (let i = 1; i < rows.length; i++) expect(rows[i].dur).toBeGreaterThan(rows[i - 1].dur)

    // 低频尾：只有 5★ 有，120ms
    expect(rows.map((r) => r.tail)).toEqual([0, 0, 0, 0, 0.12])
    for (let i = 1; i < rows.length; i++) expect(rows[i].tail).toBeGreaterThanOrEqual(rows[i - 1].tail)
  })
})
