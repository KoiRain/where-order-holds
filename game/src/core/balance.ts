// T5 G：调试属性覆盖层（纯函数，不碰 localStorage / DOM）。
//
// 结构：`{ enemies: [...], globals?: {...} }`，与 enemies.json 同形的**覆盖层**。
// 加载顺序：enemies.json → 叠加本覆盖层 → 叠加关卡/难度倍率。

import type {
  BalanceConfig,
  BalanceGlobals,
  EnemyBalancePatch,
  EnemyDef,
} from './types'

export const EMPTY_BALANCE: BalanceConfig = { enemies: [] }

/** G2 的范围表（UI 与导入校验共用） */
export const BALANCE_RANGES = {
  hp: [1, Infinity],
  speed: [0, Infinity],
  attackInterval: [0.1, Infinity],
  defense: [0, Infinity],
  entropy: [0, Infinity],
  anchorMax: [-1, Infinity],
  enemyHpMul: [0.1, Infinity],
} as const

function clampNum(v: unknown, range: readonly [number, number]): number | undefined {
  const n = Number(v)
  if (!Number.isFinite(n)) return undefined
  return Math.min(range[1], Math.max(range[0], n))
}

/**
 * T5 G3：防御公式（写死，别让下一个人猜）
 * 实际伤害 = max(1, 塔单次伤害 - 防御) —— 最低 1 点，避免完全免疫。
 */
export function defenseDamage(damage: number, defense: number): number {
  return Math.max(1, damage - Math.max(0, defense))
}

/** 把覆盖层叠到一个敌种上；没有覆盖就原样返回 */
export function applyEnemyBalance(def: EnemyDef, cfg: BalanceConfig | undefined): EnemyDef {
  if (!cfg || cfg.enemies.length === 0) return def
  const row = cfg.enemies.find((e) => e.id === def.id)
  if (!row) return def
  return {
    ...def,
    hp: row.hp ?? def.hp,
    speed: row.speed ?? def.speed,
    attackInterval: row.attackInterval ?? def.attackInterval,
    defense: row.defense ?? def.defense,
    entropy: row.entropy ?? def.entropy,
  }
}

/** 一行覆盖是否真的改了东西（用来判断「已改」标记） */
export function rowHasOverride(row: EnemyBalancePatch | undefined): boolean {
  if (!row) return false
  return (
    row.hp !== undefined ||
    row.speed !== undefined ||
    row.attackInterval !== undefined ||
    row.defense !== undefined ||
    row.entropy !== undefined
  )
}

function globalsHaveOverride(g: BalanceGlobals | undefined): boolean {
  if (!g) return false
  return g.anchorMax !== undefined || g.startEnergy !== undefined || g.enemyHpMul !== undefined
}

/** 有没有任何覆盖值（调试中心标题旁的「已改」） */
export function balanceHasOverrides(cfg: BalanceConfig | undefined): boolean {
  if (!cfg) return false
  return cfg.enemies.some(rowHasOverride) || globalsHaveOverride(cfg.globals)
}

/** 清掉一行的覆盖（行级恢复默认） */
export function withoutEnemyRow(cfg: BalanceConfig, id: string): BalanceConfig {
  return { ...cfg, enemies: cfg.enemies.filter((e) => e.id !== id) }
}

const FIELD_KEYS = ['hp', 'speed', 'attackInterval', 'defense', 'entropy'] as const

/**
 * 改一行的某个字段。等于原值就不记覆盖（这样「已改」标记不会骗人），
 * 一行全空就从覆盖层里删掉。
 */
export function patchEnemyBalance(
  cfg: BalanceConfig,
  def: EnemyDef,
  patch: Partial<EnemyBalancePatch>,
): BalanceConfig {
  const cur = cfg.enemies.find((e) => e.id === def.id) ?? { id: def.id }
  const merged = { ...cur, ...patch, id: def.id }
  const next: EnemyBalancePatch = { id: def.id }
  for (const key of FIELD_KEYS) {
    const v = merged[key]
    if (v !== undefined && v !== def[key]) next[key] = v
  }
  const rest = cfg.enemies.filter((e) => e.id !== def.id)
  return { ...cfg, enemies: rowHasOverride(next) ? [...rest, next] : rest }
}

/** 全局项的默认值（关卡配置） */
export interface BalanceGlobalDefaults {
  anchorMax: number
  startEnergy: number
  enemyHpMul: number
}

/** 改全局项；等于默认值就不记覆盖 */
export function patchBalanceGlobals(
  cfg: BalanceConfig,
  patch: BalanceGlobals,
  defaults: BalanceGlobalDefaults,
): BalanceConfig {
  const merged: BalanceGlobals = { ...cfg.globals, ...patch }
  const next: BalanceGlobals = {}
  if (merged.anchorMax !== undefined && merged.anchorMax !== defaults.anchorMax) {
    next.anchorMax = merged.anchorMax
  }
  if (merged.startEnergy !== undefined && merged.startEnergy !== defaults.startEnergy) {
    next.startEnergy = merged.startEnergy
  }
  if (merged.enemyHpMul !== undefined && merged.enemyHpMul !== defaults.enemyHpMul) {
    next.enemyHpMul = merged.enemyHpMul
  }
  return globalsHaveOverride(next) ? { ...cfg, globals: next } : { enemies: cfg.enemies }
}

/** 清空全部覆盖（标题旁「已改」点一下） */
export function clearBalanceOverrides(): BalanceConfig {
  return { enemies: [] }
}

/** 有没有任何覆盖值的空配置 */
export function emptyBalance(): BalanceConfig {
  return { enemies: [] }
}

/**
 * 容错归一化：任何解析失败/非法字段都退回默认（不许白屏）。
 * 导入 JSON 与读盘共用。
 */
export function normalizeBalance(raw: unknown): BalanceConfig {
  try {
    if (!raw || typeof raw !== 'object') return emptyBalance()
    const obj = raw as Record<string, unknown>
    const list = Array.isArray(obj.enemies) ? obj.enemies : []
    const enemies: EnemyBalancePatch[] = []
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const r = item as Record<string, unknown>
      if (typeof r.id !== 'string' || r.id.length === 0) continue
      const row: EnemyBalancePatch = { id: r.id }
      const hp = clampNum(r.hp, BALANCE_RANGES.hp)
      if (hp !== undefined) row.hp = Math.round(hp)
      const speed = clampNum(r.speed, BALANCE_RANGES.speed)
      if (speed !== undefined) row.speed = speed
      const interval = clampNum(r.attackInterval, BALANCE_RANGES.attackInterval)
      if (interval !== undefined) row.attackInterval = interval
      const defense = clampNum(r.defense, BALANCE_RANGES.defense)
      if (defense !== undefined) row.defense = Math.round(defense)
      const entropy = clampNum(r.entropy, BALANCE_RANGES.entropy)
      if (entropy !== undefined) row.entropy = entropy
      const existing = enemies.findIndex((e) => e.id === row.id)
      if (existing >= 0) enemies[existing] = row
      else if (rowHasOverride(row)) enemies.push(row)
    }

    const cfg: BalanceConfig = { enemies }
    if (obj.globals && typeof obj.globals === 'object') {
      const g = obj.globals as Record<string, unknown>
      const out: BalanceGlobals = {}
      const anchorMax = clampNum(g.anchorMax, BALANCE_RANGES.anchorMax)
      if (anchorMax !== undefined) out.anchorMax = Math.round(anchorMax)
      const startEnergy = Number(g.startEnergy)
      if (Number.isFinite(startEnergy)) out.startEnergy = Math.max(0, Math.round(startEnergy))
      const enemyHpMul = clampNum(g.enemyHpMul, BALANCE_RANGES.enemyHpMul)
      if (enemyHpMul !== undefined) out.enemyHpMul = enemyHpMul
      if (globalsHaveOverride(out)) cfg.globals = out
    }
    return cfg
  } catch {
    return emptyBalance()
  }
}
