import { expect, test } from 'vitest'
import { decodeTemplate, encodeTemplate, snapshotTemplate } from '../src/core/portableTemplate'
import { PARTS6 } from '../src/data/parts6'
import { defaultAssemble } from '../src/core/part6'
import historical from './fixtures/portable-t11212.json'

test('旧成品原码不依赖现行配件目录，三档可逐槽读回', async () => {
  for (const [format, code] of Object.entries(historical.codes)) {
    expect(await decodeTemplate(code)).toEqual({format, snapshot:historical.snapshot, original:code})
  }
})

test('三档离线往返保留中文、空根、深层、附槽空位和未知扩展', async () => {
  const asm = defaultAssemble()
  asm.roots.power = null
  asm.tree['c/0/1/0'] = asm.roots.carrier!
  asm.slots['c/0/1/0'] = ['', asm.roots.platform!, '']
  const snapshot = snapshotTemplate('试做 · 弹射塔', 'bolt', 4, asm, PARTS6)
  snapshot.extensions.future = { affectsFit: true, data: ['旧树', null] }
  for (const format of ['CX1', 'CX2', 'CX3'] as const) {
    const code = await encodeTemplate(snapshot, format)
    expect(code.startsWith(format + ':')).toBe(true)
    expect(await decodeTemplate(code)).toEqual({ format, snapshot, original: code })
    await expect(decodeTemplate(code.replace(/.$/, code.endsWith('0') ? '1' : '0'))).rejects.toThrow()
  }
  expect((await encodeTemplate(snapshot, 'CX2')).length).toBeLessThanOrEqual((await encodeTemplate(snapshot, 'CX1')).length)
})


test('预览不改塔也不扣费，CX3 有资源后只补一次，手改不被覆盖', async () => {
  const { createGame } = await import('../src/core/sim')
  const { makeConfig } = await import('../src/data')
  const { createFillPlan, advanceFill, previewTemplate, commitTemplate, releaseManualSlots } = await import('../src/core/portableFit')
  const s = createGame(makeConfig('0-1', 'balanced'))
  const t = s.towers[0]!
  const initial = structuredClone(t.assemble!)
  const next = structuredClone(initial)
  next.roots.power = null
  const record = { format: 'CX2' as const, snapshot: snapshotTemplate('缺一根', 'bolt', 1, next, PARTS6) }
  const preview = previewTemplate(s, t, record, PARTS6)
  expect(preview.error).toBe('')
  expect(t.assemble).toEqual(initial)
  expect(commitTemplate(s, t, record, PARTS6, false, preview).ok).toBe(true)
  expect(t.assemble?.roots.power).toBeNull()
  s.upgrades.stock6 = {}
  s.energy = 0
  const fill = createFillPlan(s, t, {format:'CX3', snapshot:snapshotTemplate('补齐','bolt',1,initial,PARTS6)}, PARTS6)
  const waiting = previewTemplate(s, t, fill.template, PARTS6)
  expect(waiting.cost).toEqual({energy:0, ore:0, rare:0})
  expect(waiting.pendingParts).toEqual([{id: initial.roots.power, count: 1}])
  expect(waiting.pendingCost).toEqual({energy:6, ore:0, rare:0})
  expect(s.energy).toBe(0)
  advanceFill(s, fill, PARTS6)
  expect(t.assemble?.roots.power).toBeNull()
  s.energy = 100
  advanceFill(s, fill, PARTS6)
  expect(t.assemble?.roots.power).toBe(initial.roots.power)
  const paid = s.energy
  advanceFill(s, fill, PARTS6)
  expect(s.energy).toBe(paid)
  const second = createFillPlan(s, t, {format:'CX3',snapshot:snapshotTemplate('撤根','bolt',1,next,PARTS6)}, PARTS6)
  releaseManualSlots(second, ['w'])
  advanceFill(s, second, PARTS6)
  expect(t.assemble?.roots.power).toBe(initial.roots.power)
})
