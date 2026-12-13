// T11.10.3：工坊投稿的自动校验（Worker 与本地自测共用 workshop/validate.mjs）。
// 只测结构/上限；语义（连通、刷怪合法）由游戏导入时的 validateDraft/validatePlan 兜着。
import { describe, expect, it } from 'vitest'
// @ts-expect-error 工坊脚本是纯 JS
import { validateSubmission, LIMITS } from '../../workshop/validate.mjs'

const draft = { cols: 4, rows: 4, tiles: Array(16).fill(1) }
const bundle = { format: 'cunxu-map-bundle', version: 1, level: { id: '0-1', code: '0-1', name: '存序' }, draft, plan: null, schedule: null }
const meta = { name: '训练场·改', author: 'Terry', license: 'cc-by' }

describe('T11.10.3 工坊投稿校验', () => {
  it('正常包通过', () => {
    const r = validateSubmission({ bundle, meta })
    expect(r.ok).toBe(true)
    expect(r.meta.name).toBe('训练场·改')
  })

  it('地块数量必须等于 宽×高', () => {
    const bad = { ...bundle, draft: { ...draft, tiles: [1, 2] } }
    expect(validateSubmission({ bundle: bad, meta }).error).toContain('地块数量')
  })

  it('尺寸与地块数上限', () => {
    const huge = { ...bundle, draft: { cols: LIMITS.cols + 1, rows: 4, tiles: [] } }
    expect(validateSubmission({ bundle: huge, meta }).error).toContain('尺寸')
  })

  it('包格式与版本', () => {
    expect(validateSubmission({ bundle: { ...bundle, format: 'x' }, meta }).error).toContain('整图包')
    expect(validateSubmission({ bundle: { ...bundle, version: 2 }, meta }).error).toContain('版本')
  })

  it('署名与地图名不能为空；控制字符被清掉', () => {
    expect(validateSubmission({ bundle, meta: { ...meta, name: '  ' } }).error).toContain('地图名')
    expect(validateSubmission({ bundle, meta: { ...meta, author: '' } }).error).toContain('署名')
    const r = validateSubmission({ bundle, meta: { ...meta, name: '<b>夜潮</b>\u0007' } })
    expect(r.meta.name).toBe('b夜潮/b')
  })

  it('许可不在白名单就按 CC-BY', () => {
    const r = validateSubmission({ bundle, meta: { ...meta, license: 'weird' } })
    expect(r.meta.license).toBe('cc-by')
  })

  it('刷怪方案过大会被拒', () => {
    const plan = { blob: 'x'.repeat(LIMITS.sideBytes + 10) }
    expect(validateSubmission({ bundle: { ...bundle, plan }, meta }).error).toContain('刷怪方案')
  })
})
