import { expect, it } from 'vitest'
import { placePart, previewPlacement } from '../src/core/assemble6'
import { defaultAssemble } from '../src/core/part6'
import { PARTS6 } from '../src/data/parts6'

it('动力与载体分别使用激光，不拆动力根的下游', () => {
  const laser = 'pmw7l65tfk5l', rail = 'pv2-03'
  const a = placePart(defaultAssemble(), PARTS6, 'c', null).asm
  const b = placePart(a, PARTS6, 'w', laser).asm
  const c = placePart(b, PARTS6, 'w/0', rail).asm
  expect(c.tree['w/0']).toBe(rail)
  const d = previewPlacement(c, PARTS6, 'c', laser, 5, 'bolt')
  expect(d.errors).toEqual([])
  expect(d.removed).toEqual([])
  expect(d.asm.tree['w/0']).toBe(rail)
  expect(d.asm.roots).toEqual({ ...c.roots, power:laser, carrier:laser })
})
