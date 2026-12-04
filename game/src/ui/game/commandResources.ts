import { PART_RESOURCES, RESOURCE_LABELS, type PartCost, type PartResource, zeroPartCost } from '../../core/partStock6'
import { PARTS6 } from '../../data/parts6'
import type { GameState } from '../../core/types'

export const RESOURCE_TARGETS = [...PART_RESOURCES, 'all'] as const
export type ResourceOperation = 'get' | 'set' | 'add' | 'sub' | 'mul'

export function commandNumber(text: string, units = false): number {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([kmbtq]?)$/i.exec(text)
  if (!match || (!units && match[2])) return NaN
  const suffix = match[2].toLowerCase()
  const multiplier = suffix ? 1000 ** ('kmbtq'.indexOf(suffix) + 1) : 1
  const value = Number(match[1]) * multiplier
  return Number.isFinite(value) ? value : NaN
}

const known = (name: string): name is PartResource => PART_RESOURCES.some(key => key === name)
const invalid = (text: string) => ({ text, error: true as const })

export function editResources(state: GameState, op: ResourceOperation, args: readonly string[]): { text: string; error?: boolean } {
  const current: PartCost = { energy: state.energy, ...state.stock }
  const report = (keys: readonly PartResource[], values: PartCost) => ({
    text: keys.map(key => `${RESOURCE_LABELS[key]} = ${values[key]}`).join(' · '),
  })
  if (op === 'get') {
    const target = args[0]?.toLowerCase() ?? 'all'
    if (args.length > 1 || (!known(target) && target !== 'all')) return invalid('用法：/resource get [energy|ore|rare|all]')
    return report(target === 'all' ? PART_RESOURCES : [target], current)
  }
  if (state.godLevelIgnore) return invalid('神模式下资源锁定 · 用 /game mode god off 解除')

  const pair = args.length === 2 && !args.some(arg => arg.includes('='))
  const changes = new Map<PartResource, number>()
  for (const arg of pair ? [`${args[0]}=${args[1]}`] : args) {
    const [rawTarget, rawValue, extra] = arg.split('=')
    const target = rawTarget.toLowerCase()
    if (rawValue === undefined || extra !== undefined || (!known(target) && target !== 'all')) {
      return invalid(`用法：/resource ${op} <资源|all> <数值>，也可用 energy=数值 ore=数值 rare=数值`)
    }
    const value = commandNumber(rawValue, op !== 'mul')
    if (!Number.isFinite(value) || value < 0) return invalid(`数值必须有限且非负：${rawValue}`)
    for (const key of target === 'all' ? PART_RESOURCES : [target]) {
      if (changes.has(key)) return invalid(`资源重复：${key}`)
      changes.set(key, value)
    }
  }
  if (!changes.size) return invalid('请指定资源和数值')

  const next = { ...current }
  for (const [key, value] of changes) {
    const result = op === 'set' ? value : op === 'add' ? current[key] + value : op === 'sub' ? current[key] - value : current[key] * value
    if (!Number.isFinite(result)) return invalid(`运算结果超出数值范围：${key}`)
    next[key] = Math.max(0, Math.floor(result))
  }
  state.energy = next.energy
  state.stock.ore = next.ore
  state.stock.rare = next.rare
  return report([...changes.keys()], next)
}

export function editStock(state: GameState, write: boolean, args: readonly string[]) {
  const target = args[0]?.toLowerCase() ?? 'all'
  const parts = target === 'all' ? PARTS6.parts : PARTS6.parts.filter(p => p.id === target)
  if (!parts.length) return invalid(`未知配件 ${target} · 用 Tab 查看配件 ID`)
  const stock = state.upgrades.stock6
  if (!write) {
    if (target !== 'all') return { text: `${parts[0].name} ×${stock[target]?.length ?? 0}` }
    const rows = parts.flatMap(p => stock[p.id]?.length ? [`${p.name} ×${stock[p.id].length}`] : [])
    return { text: rows.length ? rows.join(' · ') : '配件库存为空' }
  }
  if (state.godLevelIgnore) return invalid('神模式下不能改库存 · 用 /game mode god off 解除')
  const count = commandNumber(args[1] ?? '')
  if (!Number.isSafeInteger(count) || count < 0) return invalid('库存数量须为可精确表示的非负整数')
  try {
    const rows = parts.map(({ id }) => {
      const kept = stock[id]?.slice(0, count) ?? []
      return { id, paid: kept.concat(Array.from({ length: count - kept.length }, zeroPartCost)) }
    })
    for (const { id, paid } of rows) {
      if (paid.length) stock[id] = paid
      else delete stock[id]
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return invalid('库存数量超过当前环境可处理的范围，原库存未改动')
  }
  return { text: `${target === 'all' ? '全部配件' : parts[0].name}库存 ×${count}` }
}
