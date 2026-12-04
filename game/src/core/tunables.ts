// T10.1：游戏属性层（纯函数，不碰 localStorage / DOM）。
//
// 目标：把「敌人 / 配件 / 机制 / 升级梯度 / 经济 / 关卡」这些会被逻辑读到的数值
// 收进**一份可覆盖、可序列化**的表里。运行时查询一律走这里，不再往各模块散常量。
//
// 结构刻意做成「平铺的数字」：
//   enemies[敌种 id][字段]            = 数值
//   parts[配件 id]['ports.base']      = 数值
//   mech[件名]['pierce.count']        = 数值
//   upgrades['levelCost.1']           = 数值
//   economy['bountyMul']              = 数值
//   levels[关卡 code]['tide.total']   = 数值 / 字符串 / 布尔
//
// 关卡覆盖按 `LevelDef.code` 隔离：A 关的改动不会影响 B 关。
// 存盘在 UI 层（`ui/game/tunablesStore.ts`），这里只持有**运行时内存值**。

import type { EnemyDef, LevelDef, Mechanics, UpgradesData, WaveDef } from './types'
import type { Part6, PartTable } from './part6'
import { isDamageKind, type DamageKind } from './damageFeedback'
import { fillDayTables, parseDayPhases, tideDefFromPhases } from './tide'

export const TUNABLES_VERSION = 1

export type TunableValue = number | string | boolean

export interface TunablesData {
  version: number
  /** 敌种 id → 字段 → 数值 */
  enemies: Record<string, Record<string, number>>
  /** 配件 id → 字段（ports.base / ports.body / attach.base / attach.body / star）→ 数值 */
  parts: Record<string, Record<string, number>>
  /** 件名（机制表键）→ 机制路径（pierce.count / splash.targets …）→ 数值 */
  mech: Record<string, Record<string, number>>
  mechKinds: Record<string, DamageKind>
  /** 升级梯度：maxLevel / levelCost.N / anchorCost.N / step.N.damage … */
  upgrades: Record<string, number>
  /** 经济：startEnergy / bountyMul / waveReward */
  economy: Record<string, number>
  /** 关卡 code → 键 → 值 */
  levels: Record<string, Record<string, TunableValue>>
}

export function emptyTunables(): TunablesData {
  return { version: TUNABLES_VERSION, enemies: {}, parts: {}, mech: {}, mechKinds: {}, upgrades: {}, economy: {}, levels: {} }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

function numberMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isObj(raw)) return out
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
  }
  return out
}

function rowMap(raw: unknown): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  if (!isObj(raw)) return out
  for (const [id, row] of Object.entries(raw)) {
    if (!id) continue
    const nums = numberMap(row)
    if (Object.keys(nums).length > 0) out[id] = nums
  }
  return out
}

function damageKindMap(raw: unknown): Record<string, DamageKind> {
  const entries: [string, DamageKind][] = []
  if (isObj(raw)) for (const [name, value] of Object.entries(raw)) {
    if (name && isDamageKind(value)) entries.push([name, value])
  }
  return Object.fromEntries(entries)
}

function levelMap(raw: unknown): Record<string, Record<string, TunableValue>> {
  const out: Record<string, Record<string, TunableValue>> = {}
  if (!isObj(raw)) return out
  for (const [code, row] of Object.entries(raw)) {
    if (!code || !isObj(row)) continue
    const values: Record<string, TunableValue> = {}
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === 'number' && Number.isFinite(v)) values[k] = v
      else if (typeof v === 'string') values[k] = v
      else if (typeof v === 'boolean') values[k] = v
    }
    if (Object.keys(values).length > 0) out[code] = values
  }
  return out
}

/**
 * 容错归一化：任何损坏 / 非法字段都退回默认（绝不白屏）。
 * 导入 JSON 与读盘共用。
 */
export function normalizeTunables(raw: unknown): TunablesData {
  try {
    if (!isObj(raw)) return emptyTunables()
    const upgrades = numberMap(raw.upgrades)
    // T11β-c：全局「等级上限」撤掉。老存档里残留的 `upgrades.maxLevel`
    // 读出来就丢掉（不报错、不再生效、导出时也不会原地复活）。
    delete upgrades.maxLevel
    return {
      version: TUNABLES_VERSION,
      enemies: rowMap(raw.enemies),
      parts: rowMap(raw.parts),
      mech: rowMap(raw.mech),
      mechKinds: damageKindMap(raw.mechKinds),
      upgrades,
      economy: numberMap(raw.economy),
      levels: levelMap(raw.levels),
    }
  } catch {
    return emptyTunables()
  }
}

/** 深拷贝（结构很浅，手写比 JSON 往返稳） */
export function cloneTunables(data: TunablesData): TunablesData {
  const copyRows = (rows: Record<string, Record<string, number>>): Record<string, Record<string, number>> => {
    const out: Record<string, Record<string, number>> = {}
    for (const [id, row] of Object.entries(rows)) out[id] = { ...row }
    return out
  }
  const levels: Record<string, Record<string, TunableValue>> = {}
  for (const [code, row] of Object.entries(data.levels)) levels[code] = { ...row }
  return {
    version: TUNABLES_VERSION,
    enemies: copyRows(data.enemies),
    parts: copyRows(data.parts),
    mech: copyRows(data.mech),
    mechKinds: { ...data.mechKinds },
    upgrades: { ...data.upgrades },
    economy: { ...data.economy },
    levels,
  }
}

export function serializeTunables(data: TunablesData): string {
  return JSON.stringify(normalizeTunables(data), null, 2)
}

export function parseTunables(text: string): TunablesData | null {
  try {
    return normalizeTunables(JSON.parse(text))
  } catch {
    return null
  }
}

export function hasAnyTunables(data: TunablesData): boolean {
  return (
    Object.keys(data.enemies).length > 0 ||
    Object.keys(data.parts).length > 0 ||
    Object.keys(data.mech).length > 0 ||
    Object.keys(data.mechKinds).length > 0 ||
    Object.keys(data.upgrades).length > 0 ||
    Object.keys(data.economy).length > 0 ||
    Object.keys(data.levels).length > 0
  )
}

export function countTunables(data: TunablesData): number {
  let n = 0
  for (const rows of [data.enemies, data.parts, data.mech]) {
    for (const row of Object.values(rows)) n += Object.keys(row).length
  }
  n += Object.keys(data.upgrades).length + Object.keys(data.economy).length + Object.keys(data.mechKinds).length
  for (const row of Object.values(data.levels)) n += Object.keys(row).length
  return n
}

// ---------------------------------------------------------------- 运行时内存值

let runtime: TunablesData = emptyTunables()

/** 当前生效的覆盖值（core 只读内存，不读 localStorage） */
/** T11β：覆盖层版本号与订阅 —— 任何界面改完属性，读它的地方都能立刻重算 */
let tunablesRev = 0
const tunablesSubs = new Set<() => void>()

export function getTunablesRev(): number {
  return tunablesRev
}

export function subscribeTunables(fn: () => void): () => void {
  tunablesSubs.add(fn)
  return () => {
    tunablesSubs.delete(fn)
  }
}

function bumpTunables(): void {
  tunablesRev += 1
  for (const fn of tunablesSubs) fn()
}

export function getRuntimeTunables(): TunablesData {
  return runtime
}

export function setRuntimeTunables(data: TunablesData): void {
  runtime = normalizeTunables(data)
  bumpTunables()
}

export function resetRuntimeTunables(): TunablesData {
  runtime = emptyTunables()
  bumpTunables()
  return runtime
}

// ---------------------------------------------------------------- 通用写入口

function dropEmptyRow<T>(rows: Record<string, T>, id: string, row: T): void {
  if (Object.keys(row as unknown as Record<string, unknown>).length === 0) delete rows[id]
  else rows[id] = row
}

function setNumIn(
  data: TunablesData,
  section: 'enemies' | 'parts' | 'mech',
  id: string,
  key: string,
  value: number | null | undefined,
): TunablesData {
  const next = cloneTunables(data)
  const row = { ...(next[section][id] ?? {}) }
  if (value === null || value === undefined || !Number.isFinite(value)) delete row[key]
  else row[key] = value
  dropEmptyRow(next[section], id, row)
  return next
}

export function setEnemyOverride(
  data: TunablesData,
  id: string,
  field: string,
  value: number | null | undefined,
): TunablesData {
  return setNumIn(data, 'enemies', id, field, value)
}

export function clearEnemyOverrides(data: TunablesData, id: string): TunablesData {
  const next = cloneTunables(data)
  delete next.enemies[id]
  return next
}

export function setPartOverride(
  data: TunablesData,
  id: string,
  field: string,
  value: number | null | undefined,
): TunablesData {
  return setNumIn(data, 'parts', id, field, value)
}

export function clearPartOverrides(data: TunablesData, id: string): TunablesData {
  const next = cloneTunables(data)
  delete next.parts[id]
  return next
}

export function setMechOverride(
  data: TunablesData,
  name: string,
  path: string,
  value: number | null | undefined,
): TunablesData {
  return setNumIn(data, 'mech', name, path, value)
}

export function clearMechOverrides(data: TunablesData, name: string): TunablesData {
  const next = cloneTunables(data)
  delete next.mech[name]
  delete next.mechKinds[name]
  return next
}

export function setMechDamageKind(data: TunablesData, name: string, kind: DamageKind | null): TunablesData {
  const next = cloneTunables(data)
  if (kind === null) delete next.mechKinds[name]
  else next.mechKinds = { ...next.mechKinds, [name]: kind }
  return next
}

function setFlat(
  data: TunablesData,
  section: 'upgrades' | 'economy',
  key: string,
  value: number | null | undefined,
): TunablesData {
  const next = cloneTunables(data)
  if (value === null || value === undefined || !Number.isFinite(value)) delete next[section][key]
  else next[section][key] = value
  return next
}

export function setUpgradeOverride(
  data: TunablesData,
  key: string,
  value: number | null | undefined,
): TunablesData {
  return setFlat(data, 'upgrades', key, value)
}

export function setEconomyOverride(
  data: TunablesData,
  key: string,
  value: number | null | undefined,
): TunablesData {
  return setFlat(data, 'economy', key, value)
}

export function setLevelOverride(
  data: TunablesData,
  code: string,
  key: string,
  value: TunableValue | null | undefined,
): TunablesData {
  const next = cloneTunables(data)
  const row = { ...(next.levels[code] ?? {}) }
  if (value === null || value === undefined) delete row[key]
  else row[key] = value
  if (Object.keys(row).length === 0) delete next.levels[code]
  else next.levels[code] = row
  return next
}

export function clearLevelOverrides(data: TunablesData, code: string): TunablesData {
  const next = cloneTunables(data)
  delete next.levels[code]
  return next
}

// ---------------------------------------------------------------- 读取 / 应用

/** 某条覆盖是否生效（UI 高亮用） */
export function hasEnemyOverride(data: TunablesData, id: string, field?: string): boolean {
  const row = data.enemies[id]
  if (!row) return false
  return field === undefined ? Object.keys(row).length > 0 : typeof row[field] === 'number'
}

export function hasPartOverride(data: TunablesData, id: string, field?: string): boolean {
  const row = data.parts[id]
  if (!row) return false
  return field === undefined ? Object.keys(row).length > 0 : typeof row[field] === 'number'
}

export function hasMechOverride(data: TunablesData, name: string, path?: string): boolean {
  const row = data.mech[name]
  if (path === undefined) return Object.keys(row ?? {}).length > 0 || isDamageKind(data.mechKinds[name])
  return typeof row?.[path] === 'number'
}

export function hasUpgradeOverride(data: TunablesData, key: string): boolean {
  return typeof data.upgrades[key] === 'number'
}

export function hasEconomyOverride(data: TunablesData, key: string): boolean {
  return typeof data.economy[key] === 'number'
}

export function hasLevelOverride(data: TunablesData, code: string, key?: string): boolean {
  const row = data.levels[code]
  if (!row) return false
  return key === undefined ? Object.keys(row).length > 0 : row[key] !== undefined
}

/** 一条敌种的生效数值：覆盖层 → EnemyDef 的浅拷贝 */
export function applyEnemyTunables(def: EnemyDef, data: TunablesData = runtime): EnemyDef {
  const row = data.enemies[def.id]
  if (!row || Object.keys(row).length === 0) return def
  const out = { ...def } as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries(row)) {
    if (key === 'id' || !Number.isFinite(value)) continue
    out[key] = key === 'dps' ? Math.max(0, value) : value
  }
  return out as unknown as EnemyDef
}

const PART_FIELDS: Record<string, (part: Part6, value: number) => void> = {
  'ports.base': (p, v) => {
    p.portsBy = { ...p.portsBy, base: v }
  },
  'ports.body': (p, v) => {
    p.portsBy = { ...p.portsBy, body: v }
  },
  'attach.base': (p, v) => {
    p.attachBy = { ...p.attachBy, base: v }
  },
  'attach.body': (p, v) => {
    p.attachBy = { ...p.attachBy, body: v }
  },
  star: (p, v) => {
    p.stars = [v, ...p.stars.slice(1)]
  },
}

/** 配件的生效数值：口数 / 附槽数 / 星级 */
export function applyPartTunables(part: Part6, data: TunablesData = runtime): Part6 {
  const row = data.parts[part.id]
  if (!row || Object.keys(row).length === 0) return part
  const out: Part6 = { ...part, portsBy: { ...part.portsBy }, attachBy: { ...part.attachBy }, stars: [...part.stars] }
  for (const [key, value] of Object.entries(row)) {
    if (!Number.isFinite(value)) continue
    PART_FIELDS[key]?.(out, value)
  }
  return out
}

/** 整张配件表的生效副本 */
export function tunedPartTable(table: PartTable, data: TunablesData = runtime): PartTable {
  if (Object.keys(data.parts).length === 0) return table
  return { ...table, parts: table.parts.map((p) => applyPartTunables(p, data)) }
}

function safeNestedSet(target: Record<string, unknown>, path: string, value: number): void {
  const keys = path.split('.').filter(Boolean)
  if (keys.length === 0) return
  let node = target
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i]
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') return
    const cur = node[key]
    if (!isObj(cur)) node[key] = {}
    node = node[key] as Record<string, unknown>
  }
  const last = keys[keys.length - 1]
  if (last === '__proto__' || last === 'prototype' || last === 'constructor') return
  node[last] = value
}

/** 机制表的生效副本（深合并数字叶子） */
export function applyMechTunables(
  name: string,
  base: Mechanics,
  data: TunablesData = runtime,
): Mechanics {
  const row = data.mech[name]
  const kind = data.mechKinds[name]
  if (!row && !isDamageKind(kind)) return base
  const out = JSON.parse(JSON.stringify(base)) as Record<string, unknown>
  for (const [path, value] of Object.entries(row ?? {})) {
    if (Number.isFinite(value) && (path !== 'damageMul' || value >= 0)) safeNestedSet(out, path, value)
  }
  if (isDamageKind(kind)) out.damageKind = kind
  return out as Mechanics
}

/**
 * 升级梯度：levelCost / anchorCost。
 *
 * T11β-c：不再接受全局 `maxLevel` —— 最高等级改成**本关覆盖**
 * （`levels[code].maxLevel`，由 `makeConfig` 组装时盖到 upgrades 上）。
 * 老存档里的全局值在 `normalizeTunables` 阶段就已丢弃，这里也不会再复活它。
 */
export function applyUpgradesTunables(
  data: UpgradesData,
  tune: TunablesData = runtime,
): UpgradesData {
  const keys = Object.keys(tune.upgrades)
  if (keys.length === 0) return data
  const out: UpgradesData = {
    ...data,
    levelCost: [...(data.levelCost ?? [])],
    anchorCost: [...(data.anchorCost ?? [])],
  }
  for (const [key, value] of Object.entries(tune.upgrades)) {
    if (!Number.isFinite(value)) continue
    const lv = /^levelCost\.(\d+)$/.exec(key)
    if (lv) {
      out.levelCost![Number(lv[1])] = value
      continue
    }
    const av = /^anchorCost\.(\d+)$/.exec(key)
    if (av) {
      out.anchorCost![Number(av[1])] = value
    }
  }
  return out
}

/** 等级倍率覆盖（`step.N.damage|rate|rangeMul|structure`） */
export function upgradeStepOverride(
  level: number,
  key: 'damage' | 'rate' | 'rangeMul' | 'structure',
  fallback: number,
  data: TunablesData = runtime,
): number {
  const v = data.upgrades[`step.${level}.${key}`]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function parseEnemyList(value: TunableValue | undefined): string[] | null {
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  if (typeof value !== 'string') return null
  const list = value
    .split(/[,，、/\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  return list.length > 0 ? list : null
}

/**
 * 关卡生效副本：潮汐总时长 / 各相位终点 / 可用敌种 / boss / 默认波次。
 * 按 `code` 隔离。没有覆盖时原样返回（不 clone）。
 */
export function applyLevelTunables(level: LevelDef, data: TunablesData = runtime): LevelDef {
  const row = data.levels[level.code]
  if (!row || Object.keys(row).length === 0) return level
  const out: LevelDef = {
    ...level,
    tide: { ...level.tide, phases: level.tide.phases.map((p) => ({ ...p })) },
    spawn: level.spawn.map((w) => ({
      ...w,
      groups: w.groups.map((g) => ({ ...g })),
    })),
    ...(level.dayPhases
      ? { dayPhases: level.dayPhases.map((t) => t.map((p) => ({ ...p }))) }
      : null),
  }

  // T10.0.04：调试中心按天存下来的潮表（JSON 字符串）。
  // 它是**整表覆盖**：名字 / 时长 / 颜色 / 顺序都以它为准；
  // 缺的天用最后一天补，天数和表数取较大值。
  const dayOverride = parseDayPhases(row['tide.dayPhases'])
  const daysRow = row['tide.days']
  if (dayOverride) {
    const wants = typeof daysRow === 'number' && Number.isFinite(daysRow) ? Math.floor(daysRow) : dayOverride.length
    const days = Math.max(1, wants, dayOverride.length)
    const base = level.dayPhases?.[0] ?? level.tide.phases
    const tables = fillDayTables(dayOverride, days, base)
    out.dayPhases = tables
    out.days = days
    out.tide = tideDefFromPhases(tables[0]!)
  } else if (typeof daysRow === 'number' && Number.isFinite(daysRow)) {
    out.days = Math.max(1, Math.floor(daysRow))
  }

  const total = row['tide.total']
  if (typeof total === 'number' && Number.isFinite(total)) out.tide.total = total
  /** 旧「本关 → 潮汐」里改过的段：同步到按天表时要丢掉 seconds，否则 to 不生效 */
  const phaseToTouched = new Set<number>()
  const phaseTouched = new Set<number>()
  for (const [key, value] of Object.entries(row)) {
    const phase = /^tide\.phase\.(\d+)\.(to|name)$/.exec(key)
    if (phase) {
      const i = Number(phase[1])
      const p = out.tide.phases[i]
      if (p) {
        phaseTouched.add(i)
        if (phase[2] === 'to' && typeof value === 'number') {
          p.to = value
          phaseToTouched.add(i)
        }
        if (phase[2] === 'name' && typeof value === 'string') p.name = value
      }
      continue
    }
    const wave = /^wave\.(\d+)\.(at|speedMul)$/.exec(key)
    if (wave) {
      const w: WaveDef | undefined = out.spawn[Number(wave[1])]
      if (w && typeof value === 'number') {
        if (wave[2] === 'at') w.at = value
        else w.speedMul = value
      }
      continue
    }
    const group = /^wave\.(\d+)\.group\.(\d+)\.(count|interval|delay|spread)$/.exec(key)
    if (group && typeof value === 'number') {
      const g = out.spawn[Number(group[1])]?.groups[Number(group[2])]
      if (g) g[group[3] as 'count' | 'interval' | 'delay' | 'spread'] = value
    }
  }
  // T10.0.04：如果本关有按天潮表，旧的「本关 → 潮汐」字段也要真的作用到第 1 天，
  // 否则老面板会「看起来改了、下一局没变」。只同步第 1 天；第 2 天起在新面板里改。
  const touchesTide =
    phaseTouched.size > 0 || (typeof total === 'number' && Number.isFinite(total))
  if (touchesTide && out.dayPhases && out.dayPhases.length > 0) {
    const first = out.dayPhases[0]!
    for (let i = 0; i < first.length; i++) {
      const p = out.tide.phases[i]
      if (!p) continue
      first[i] = { ...first[i]!, name: p.name, to: p.to }
      if (phaseToTouched.has(i)) delete first[i]!.seconds
    }
    if (typeof total === 'number' && Number.isFinite(total) && first.length > 0) {
      const last = first[first.length - 1]!
      last.to = total
      delete last.seconds
    }
    out.tide = tideDefFromPhases(first)
  }

  const enemies = parseEnemyList(row.enemies)
  if (enemies) out.enemies = enemies
  if (typeof row.boss === 'boolean') out.boss = row.boss
  return out
}

/** 本关起始序流覆盖（没有就 undefined） */
export function levelStartEnergy(data: TunablesData, code: string): number | undefined {
  const v = data.levels[code]?.startEnergy
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

/**
 * 本关最高等级覆盖（没有 / 非法就 undefined = 继承全局）。
 *
 * T11β-c：塔与序锚的上限从「全游戏一把锁」改成按 `level.code` 隔离。
 * `makeConfig` 在组装本局配置时把它盖到 `upgrades.maxLevel` 上，
 * 引擎其余地方只认 `maxLevelOf(cfg.upgrades)`，不要另开一个上限来源。
 */
export function levelMaxLevel(data: TunablesData, code: string): number | undefined {
  const v = data.levels[code]?.maxLevel
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : undefined
}

/** 全局经济覆盖 */
export function economyStartEnergy(data: TunablesData): number | undefined {
  const v = data.economy.startEnergy
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

export function bountyMultiplier(data: TunablesData = runtime): number {
  const v = data.economy.bountyMul
  return typeof v === 'number' && Number.isFinite(v) ? v : 1
}

export function waveReward(data: TunablesData = runtime): number {
  const v = data.economy.waveReward
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

// ---------------------------------------------------------------- UI 辅助

export interface FlatNumber {
  path: string
  value: number
}

/** 把机制对象摊成 `pierce.count → 2` 这样的路径，UI 直接列出来 */
export function flattenNumbers(obj: unknown, prefix = ''): FlatNumber[] {
  const out: FlatNumber[] = []
  const walk = (node: unknown, path: string): void => {
    if (!isObj(node)) {
      if (typeof node === 'number' && Number.isFinite(node) && path) out.push({ path, value: node })
      return
    }
    for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k)
  }
  walk(obj, prefix)
  out.sort((a, b) => a.path.localeCompare(b.path))
  return out
}
