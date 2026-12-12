// T9.1 验收测试共用的只读工具（不是测试文件本身）。
// Vitest 跑在 Node 里；项目没有装 @types/node（不新增依赖），这里只借运行时。
// @ts-expect-error node:fs 由 vitest 运行时提供
import { readFileSync } from 'node:fs'
import { makeConfig } from '../src/data'
import { composeTower } from '../src/core/parts'
import { checkPart, defaultLoadout, dpsProfile, partById, setSlot } from '../src/core/upgrades'
import { expect } from 'vitest'

export const cfg = makeConfig('0-1', 'balanced')
export const data = cfg.upgrades
export const base = composeTower(cfg.parts).stats

export const read = (p: string): string => readFileSync(p, 'utf8') as string

export const CSS_FILES: [string, string][] = [
  'src/ui/optics/layout/wiring.css',
  'src/ui/optics/layout/battle.css',
  'src/ui/shell/shell.css',
  'src/ui/optics/layout/schedule.css',
  'src/ui/optics/layout/tower-rack.css',
  'src/ui/optics/layout/terrain-rack.css',
  'src/ui/optics/layout/command.css',
  'src/ui/optics/palette.css',
].map((p) => [p, read(p)])

export const ALL_STOCK = Object.fromEntries(data.parts.map((p) => [p.id, 9999]))

/** 装一套（只受等级/库存约束；任何组合都装得上） */
export function build(roots: Record<string, string>, axes: [string, string][]): Record<string, string> {
  let lo = defaultLoadout(data)
  for (const [key, id] of Object.entries(roots)) {
    const part = partById(data, id)!
    const chk = checkPart(part.id, key, {
      data,
      level: 4,
      loadout: lo,
      stock: ALL_STOCK,
      used: {},
    })
    expect(chk.ok, `${key} ← ${id}: ${chk.reason}`).toBe(true)
    lo = setSlot(lo, key, id, 4, data)
  }
  for (const [axis, id] of axes) {
    const chk = checkPart(id, axis, {
      data,
      level: 4,
      loadout: lo,
      stock: ALL_STOCK,
      used: {},
    })
    expect(chk.ok, `${axis} ← ${id}: ${chk.reason}`).toBe(true)
    lo = setSlot(lo, axis, id, 4, data)
    expect(lo[axis]).toBe(id)
  }
  return lo
}

export function applyProfile(lo: Record<string, string>): ReturnType<typeof dpsProfile> {
  return dpsProfile(base, 4, lo, data)
}

export const THREE_BUILDS = {
  A: () =>
    build(
      { 'sl-proj': 'proj-crack' },
      [
        ['split-count', 'part-split-count-2'],
        ['split-power', 'part-split-power-2'],
        ['burst-count', 'part-burst-count-2'],
        ['burst-gap', 'part-burst-gap-2'],
      ],
    ),
  B: () =>
    build(
      { 'sl-proj': 'proj-universal', 'sl-base': 'base-crystal' },
      [
        ['pierce-count', 'part-pierce-count-3'],
        ['pierce-decay', 'part-pierce-decay-3'],
        ['charge-range', 'part-charge-range-3'],
      ],
    ),
  C: () =>
    build(
      { 'sl-proj': 'proj-crack', 'sl-base': 'base-heavy' },
      [
        ['chain-jumps', 'part-chain-jumps-3'],
        ['slow-strength', 'part-slow-strength-3'],
        ['slow-range', 'part-slow-range-3'],
        ['reflect-ratio', 'part-reflect-ratio-2'],
      ],
    ),
}
