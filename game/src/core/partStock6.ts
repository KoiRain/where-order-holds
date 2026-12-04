// T11.0.1：只为未被装用的件记库存；每件保留实付价，方便随塔结算。
import type { Assemble, Part6, PartTable } from './part6'
import { getRuntimeTunables, type TunablesData } from './tunables'

export const PART_RESOURCES = ['energy', 'ore', 'rare'] as const
export type PartResource = typeof PART_RESOURCES[number]
export type PartCost = Record<PartResource, number>
export type PartStock = Record<string, PartCost[]>
export const RESOURCE_LABELS: Record<PartResource, string> = { energy: '序流', ore: '基础矿物', rare: '高阶矿产' }
export const zeroPartCost = (): PartCost => ({ energy: 0, ore: 0, rare: 0 })
// 星级 1–6：先序流，再基础矿物，高阶件最后加高阶矿产。
const prices: readonly (readonly [number, number, number])[] = [[6, 0, 0], [10, 0, 0], [14, 1, 0], [20, 2, 0], [28, 3, 1], [36, 4, 2]]
export const partPriceKey = (resource: PartResource): string => `price.${resource}`

export function defaultPartCost6(part: Part6): PartCost {
  const [energy, ore, rare] = prices[Math.min(6, Math.max(1, Math.round(part.stars[0] || 1))) - 1]
  // 资源塔自身的配件不依赖高阶矿产，避免采集链自锁。
  return { energy, ore, rare: part.tower === 'ore' ? 0 : rare }
}

export function partCost6(part: Part6, tune: TunablesData = getRuntimeTunables()): PartCost {
  const cost = defaultPartCost6(part)
  for (const key of PART_RESOURCES) {
    const n = tune.parts[part.id]?.[partPriceKey(key)]
    if (Number.isFinite(n)) cost[key] = Math.max(0, Math.round(n))
  }
  return cost
}

export function addCost6(to: PartCost, from: PartCost, scale = 1): void {
  for (const key of PART_RESOURCES) to[key] += from[key] * scale
}

export function showCost6(cost: PartCost): string {
  return PART_RESOURCES.filter(k => cost[k] > 0).map(k => `${cost[k]} ${RESOURCE_LABELS[k]}`).join(' / ') || '0 序流'
}

export function partCounts6(asm?: Assemble): Map<string, number> {
  const counts = new Map<string, number>()
  if (!asm) return counts
  for (const id of [...Object.values(asm.roots), ...Object.values(asm.tree), ...Object.values(asm.slots).flat()]) {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

export function copyPartStock6(stock: PartStock): PartStock {
  return Object.assign(Object.create(null) as PartStock, Object.fromEntries(Object.entries(stock).map(([id, paid]) => [id, paid.map(price => ({ ...price }))])))
}

export function planParts6(
  stock: PartStock, current: Assemble | undefined, ledger: PartStock | undefined, next: Assemble, table: PartTable,
): { stock: PartStock; paid: PartStock; cost: PartCost; purchased: boolean } {
  const remaining = partCounts6(current)
  const desired = partCounts6(next)
  const available = copyPartStock6(stock)
  const paid = Object.create(null) as PartStock
  const cost = zeroPartCost()
  let purchased = false
  for (const [id, count] of remaining) {
    const kept = Math.min(count, desired.get(id) ?? 0)
    const prices = Array.from({ length: count }, (_, i) => ledger?.[id]?.[i] ?? zeroPartCost())
    if (kept > 0) paid[id] = prices.slice(0, kept)
    if (kept < count) (available[id] ??= []).push(...prices.slice(kept))
  }
  for (const [id, count] of desired) {
    const list = (paid[id] ??= [])
    while (list.length < count) {
      const fromStock = available[id]?.shift()
      if (fromStock !== undefined) list.push(fromStock)
      else {
        const part = table.parts.find(p => p.id === id)
        const price = part ? partCost6(part) : zeroPartCost()
        purchased = true
        addCost6(cost, price)
        list.push(price)
      }
    }
    if (available[id]?.length === 0) delete available[id]
  }
  return { stock: available, paid, cost, purchased }
}
