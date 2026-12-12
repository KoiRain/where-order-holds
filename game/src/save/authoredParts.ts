import { PARTS6 } from '../data/parts6'
import type { Part6 } from '../core/part6'
import { effectiveMechanisms, mechanismError } from '../core/partEffects6.mjs'
import { partProfile, profileError, techRoleError } from '../core/partRules6.mjs'
import { getRole, projectStorage, readTesterEntry } from './fileStorage'
import { partsKey } from './file-rules.mjs'

const builtIn = [...PARTS6.parts]
const listFields = ['axes', 'pos', 'slotParts', 'stars', 'self', 'need', 'tags', 'slotTags', 'attachClasses'] as const
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function validateAuthoredParts(input: unknown, tester: boolean): Part6[] {
  if (!Array.isArray(input)) throw new Error('配件文件需要是 JSON 数组')
  const ids = new Set<string>()
  for (const part of input) {
    if (!record(part) || typeof part.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(part.id) ||
      (tester && (!part.id.startsWith('test-') || builtIn.some(item => item.id === part.id))) ||
      ids.has(part.id) || typeof part.name !== 'string' || !part.name.trim() || !Number.isFinite(part.v) ||
      !listFields.every(key => Array.isArray(part[key]) && part[key].every((v: unknown) => typeof v === (key === 'stars' ? 'number' : 'string'))) ||
      !record(part.portsBy) || !record(part.attachBy) || !record(part.effects) ||
      (part.tower !== undefined && part.tower !== 'bolt' && part.tower !== 'ore')) {
      throw new Error('配件字段缺失、ID 重复或不属于当前身份')
    }
    for (const slots of [part.portsBy, part.attachBy]) {
      if (Object.values(slots).some(v => typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 64)) throw new Error(`配件 ${part.id} 的槽位数无效`)
    }
    for (const effect of Object.values(part.effects)) {
      if (!record(effect) || ['t', 'n', 'u'].some(key => typeof effect[key] !== 'string')) throw new Error(`配件 ${part.id} 的效果字段无效`)
    }
    const error = (part.fit6 === undefined ? '' : profileError(part.fit6 as Part6['fit6'])) ||
      techRoleError(part as unknown as Part6, false) ||
      (part.mech6 === undefined ? '' : mechanismError(part.mech6))
    if (error) throw new Error(`${part.id} · ${error}`)
    ids.add(part.id)
  }
  return input as Part6[]
}

function readParts(): Part6[] {
  const text = projectStorage()?.getItem(partsKey)
  return text ? validateAuthoredParts(JSON.parse(text), false) : []
}

export function loadAuthoredParts() {
  const parts = new Map(builtIn.map(part => [part.id, part]))
  for (const part of readParts()) parts.set(part.id, part)
  PARTS6.parts.splice(0, PARTS6.parts.length, ...parts.values())
}

export function authoredPartsText(): string {
  const parts = getRole() === 'tester' ? readTesterEntry(partsKey) ?? [] : readParts()
  return JSON.stringify(parts, null, 2)
}

export function partExampleText(): string {
  const reference = builtIn.find(part => part.id === 'pmw7jyup2oap') ?? builtIn[0]
  return JSON.stringify([{
    ...reference,
    id: getRole() === 'tester' ? 'test-my-part' : 'my-part',
    name: '我的抑制器',
    fit6: partProfile(reference),
    mech6: effectiveMechanisms(reference),
  }], null, 2)
}

export function saveAuthoredParts(text: string) {
  const role = getRole()
  if (role !== 'developer' && role !== 'tester') throw new Error('当前身份无权写入配件')
  const parts = validateAuthoredParts(JSON.parse(text), role === 'tester')
  const store = projectStorage()
  if (!store) throw new Error('数据存储不可用')
  store.setItem(partsKey, JSON.stringify(parts))
}
