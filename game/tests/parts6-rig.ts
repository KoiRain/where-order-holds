import { expect } from 'vitest'
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type Assemble, type PartTable } from '../src/core/part6'
import { syncAssemble6 } from '../src/core/sim'
import type { GameState, Tower } from '../src/core/types'
import { PARTS6 } from '../src/data/parts6'

type PartStep = readonly [path: string, name: string | null]

export function partId(name: string, table = PARTS6): string {
  const part = table.parts.find(p => p.name === name)
  if (!part) throw new Error(`配件表缺少「${name}」`)
  return part.id
}

export function mountPart(asm: Assemble, path: string, name: string | null, table = PARTS6): Assemble {
  const result = placePart(asm, table, path, name === null ? null : partId(name, table), undefined, 'bolt')
  expect(result.errors, `${path} 装 ${name ?? '空槽'}`).toEqual([])
  return result.asm
}

export function loadout(power: string, carrier: string, steps: readonly PartStep[] = [], table = PARTS6): Assemble {
  const asm = defaultAssemble()
  // 跨通道时先让出旧载体，再装新动力和载体，走正常换件入口。
  const empty = mountPart(asm, 'c', null, table)
  const powered = mountPart(empty, 'w', power, table)
  const armed = mountPart(powered, 'c', carrier, table)
  return steps.reduce((curr, [path, name]) => mountPart(curr, path, name, table), armed)
}

export function installLoadout(state: GameState, tower: Tower, asm: Assemble, table: PartTable = PARTS6): void {
  const result = syncAssemble6(state, tower, asm, table)
  expect(result.ok, result.reason).toBe(true)
}