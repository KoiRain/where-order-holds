import { applyEnemyBalance, BALANCE_RANGES, patchBalanceGlobals } from '../../core/balance'
import { composeTower, TOWER_STAT_FIELDS, towerStatKey } from '../../core/parts'
import { PART_RESOURCES, partCost6, partPriceKey } from '../../core/partStock6'
import { ORE_MINE_INTERVAL } from '../../core/tiles'
import { setEconomyOverride, setEnemyOverride, setPartOverride, setUpgradeOverride, type TunablesData } from '../../core/tunables'
import type { BalanceConfig, GameState } from '../../core/types'
import { ENEMIES, PARTS, REGION, TOWERS, UPGRADES } from '../../data'
import { PARTS6 } from '../../data/parts6'
import { towerCostKey } from '../../data/towers'
import { commandNumber } from './commandResources'

export const BALANCE_GLOBAL_DEFAULTS = { anchorMax: REGION.integrity, startEnergy: REGION.startEnergy, enemyHpMul: 1 }

type Operation = 'get' | 'set' | 'reset'
type Data = { state: GameState; tune: TunablesData }
type Change = { tunables?: TunablesData; balance?: BalanceConfig }
type Field = {
  path: string
  when: string
  range: readonly [number, number]
  integer?: boolean
  read(data: Data): number
  write(data: Data, value: number | null): Change
}
const fields: Field[] = []
const nonnegative = [0, Infinity] as const
const economy = (key: string, base: number, when: string, integer = false) => fields.push({
  path: `global ${key}`, when, range: nonnegative, integer,
  read: ({ state, tune }) => tune.economy[key] ?? (key === 'startEnergy' ? state.balance.globals?.startEnergy : undefined) ?? base,
  write: ({ tune }, value) => ({ tunables: setEconomyOverride(tune, key, value) }),
})
economy('startEnergy', REGION.startEnergy, '开局时读取，本关覆盖优先', true)
economy('bountyMul', 1, '下次击杀结算生效')
economy('waveReward', 0, '下次波次奖励生效', true)
for (const key of ['anchorMax', 'enemyHpMul'] as const) fields.push({
  path: `global ${key}`, range: BALANCE_RANGES[key], integer: key === 'anchorMax',
  when: key === 'anchorMax' ? '立即调整序锚上限，神模式中锁定' : '新出生的熵体生效',
  read: ({ state }) => state.balance.globals?.[key] ?? BALANCE_GLOBAL_DEFAULTS[key],
  write: ({ state }, value) => ({ balance: patchBalanceGlobals(state.balance, { [key]: value ?? BALANCE_GLOBAL_DEFAULTS[key] }, BALANCE_GLOBAL_DEFAULTS) }),
})
for (const tower of TOWERS) {
  const base = composeTower(PARTS, tower).stats
  const stats = tower.type === 'ore' ? ['structure', 'mineInterval'] as const : TOWER_STAT_FIELDS
  for (const field of [...stats, 'cost'] as const) {
    const key = field === 'cost' ? towerCostKey(tower.id) : towerStatKey(tower.id, field)
    const initial = field === 'cost' ? tower.cost : field === 'mineInterval' ? ORE_MINE_INTERVAL : base[field] ?? 0
    const min = { interval: 0.05, mineInterval: 0.1, structure: 1 }[field as 'interval' | 'mineInterval' | 'structure'] ?? 0
    fields.push({ path: `tower ${tower.id} ${field}`, range: [min, Infinity], integer: field === 'cost',
      when: field === 'cost' ? '下次建造生效' : '已建塔立即更新，等级和配件照常叠加',
      read: ({ tune }) => Math.max(min, tune.upgrades[key] ?? initial),
      write: ({ tune }, value) => ({ tunables: setUpgradeOverride(tune, key, value) }),
    })
  }
}
for (const enemy of ENEMIES) for (const key of ['hp', 'speed', 'dps', 'attackInterval', 'defense', 'entropy'] as const) {
  fields.push({ path: `enemy ${enemy.id} ${key}`, range: key === 'dps' ? nonnegative : BALANCE_RANGES[key], integer: key === 'hp',
    when: '新出生的熵体生效',
    read: ({ state, tune }) => tune.enemies[enemy.id]?.[key] ?? applyEnemyBalance(enemy, state.balance)[key],
    write: ({ tune }, value) => ({ tunables: setEnemyOverride(tune, enemy.id, key, value) }),
  })
}
for (const [kind, table] of [['levelCost', UPGRADES.levelCost], ['anchorCost', UPGRADES.anchorCost]] as const) {
  for (let i = 1; i < (table?.length ?? 0); i++) {
    const key = `${kind}.${i}`
    fields.push({ path: `upgrade ${kind} ${i}`, range: nonnegative, integer: true, when: '重开后生效，本关覆盖优先',
      read: ({ tune }) => tune.upgrades[key] ?? table?.[i] ?? 0,
      write: ({ tune }, value) => ({ tunables: setUpgradeOverride(tune, key, value) }),
    })
  }
}
for (const part of PARTS6.parts) for (const resource of PART_RESOURCES) fields.push({
  path: `part ${part.id} ${resource}`, range: nonnegative, integer: true,
  when: '下次付费装配生效，已有实付记录照旧',
  read: ({ tune }) => partCost6(part, tune)[resource],
  write: ({ tune }, value) => ({ tunables: setPartOverride(tune, part.id, partPriceKey(resource), value) }),
})

const lower = (s: string) => s.toLowerCase()
const matching = (prefix: string) => fields.filter(field => lower(field.path).startsWith(prefix + ' '))
export function attributeOptions(args: readonly string[]): string[] {
  const candidates = args.length ? matching(args.join(' ').toLowerCase()) : fields
  return [...new Set(candidates.map(field => field.path.split(' ')[args.length]))]
}

export function editAttribute(state: GameState, tune: TunablesData, op: Operation, args: readonly string[]): Change & { text: string; error?: boolean } {
  const fail = (text: string) => ({ text, error: true })
  const data = { state, tune }
  const path = (op === 'set' ? args.slice(0, -1) : args).join(' ').toLowerCase()
  const field = fields.find(field => lower(field.path) === path)
  const line = (field: Field, next = data) => `${field.path} = ${field.read(next)} · ${field.when}`
  if (!field) {
    const options = attributeOptions(path ? path.split(' ') : [])
    if (op === 'get' && options.length) {
      const next = matching(path)
      const depth = path.split(' ').length
      if (path && next.every(f => f.path.split(' ').length === depth + 1)) return { text: next.map(f => line(f)).join('\n') }
      return { text: `可用${path ? ` ${path}` : ''} · ${options.join(' / ')}` }
    }
    return fail(`请指定属性字段 · 输入 /help attr，或用 Tab 补全${options.length ? ` · ${options.join(' / ')}` : ''}`)
  }
  if (op === 'get') return { text: line(field) }
  if (path === 'global anchormax' && state.godLevelIgnore) return fail('神模式下序锚血量固定 · 用 /game mode god off 解除')
  let value: number | null = null
  if (op === 'set') {
    const input = args.at(-1) ?? ''
    value = commandNumber(input, !!field.integer)
    const [min, max] = field.range
    if (!Number.isFinite(value) || value < min || value > max || (field.integer && !Number.isInteger(value))) {
      return fail(`${field.path} 需要${field.integer ? '整数' : '有限数值'} · 至少 ${min}${Number.isFinite(max) ? `，最多 ${max}` : ''}`)
    }
  }
  const change = field.write(data, value)
  return { ...change, text: line(field, { state: change.balance ? { ...state, balance: change.balance } : state, tune: change.tunables ?? tune }) }
}
