import { DEFAULT_TOWER_LEVEL } from './partRules6.mjs'
// T9.1 成长树：根 → 机制 → 维度 → 配件。
//
// 口径（38 号 v3）：
//   · `nodes[]` 只描述"能长出什么"：root / mech / axis / part，parent 是可达关系。
//   · `loadout` 是自由组合：L1 起点件用 `root:<tree>`，L4 配件用 `axisId → partId`。
//   · 等级只管**深度**（Lv2 到 L2、Lv4 到 L4）。能装几件完全不限，
//     代码里没有任何维度配额常量。
//   · 不做组合合法性校验：只要等级、库存、序流够，任何可达组合都装得上并生效。
//   · 星级 = 内容厚度（P/D/B），与层解耦；`star` 不参与任何数值结算。
//
// 纯函数，不碰 DOM、不读 localStorage、不 import 任何浏览器 API。
import { BASE_SLOTS, defaultLoadout94, partsForSlotDef, setSlot94, slotDefById, visibleNodes as visibleNodes94 } from './tree94'
import { upgradeStepOverride } from './tunables'
import type {
  LoadoutTemplate,
  MechanicEntry,
  MechanicKey,
  Mechanics,
  PartDef,
  PartPenalty,
  TowerStats,
  TreeNode,
  UpgradesData,
} from './types'

// ---------------------------------------------------------------- 等级

/** 缺省最高等级。T9.9.0 起实际取值走 `UpgradesData.maxLevel`，这里只做兜底。 */
export const MAX_LEVEL = DEFAULT_TOWER_LEVEL

/** 缺省等级配色（与 upgrades.json 一致；JSON 缺档时兜底） */
export const DEFAULT_LEVEL_COLORS: Readonly<Record<string, string>> = {
  '1': '#e8f4ff',
  '2': '#8ee6b0',
  '3': '#7fb8ff',
  '4': '#b48cf0',
  '5': '#e6c98a',
  '6': '#ff9ecb',
}

/**
 * 这一局真正的最高等级：读 `upgrades.maxLevel`，缺省 4。
 * 以后开 5/6 级只改 JSON，别在代码里写 4。
 */
export function maxLevelOf(data: UpgradesData | null | undefined): number {
  const n = data?.maxLevel
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : MAX_LEVEL
}

/**
 * 取等级表里的一档：索引 = 当前等级。越界时取最后一档（不许崩），
 * 表为空时返回 0。
 */
export function costAt(costs: readonly number[] | undefined, index: number): number {
  if (!costs || costs.length === 0) return 0
  const i = Math.floor(index)
  if (Number.isFinite(i) && i >= 0 && i < costs.length) return costs[i] ?? 0
  return costs[costs.length - 1] ?? 0
}

/** 等级配色：缺档 / 越界时取最后一档，再不行取缺省白 */
export function levelColor(data: UpgradesData | null | undefined, level: number): string {
  const colors = data?.levelColors
  if (!colors || Object.keys(colors).length === 0) {
    return DEFAULT_LEVEL_COLORS[String(clampLevel(level, maxLevelOf(data)))] ?? DEFAULT_LEVEL_COLORS['1']
  }
  const key = String(clampLevel(level, maxLevelOf(data)))
  const direct = colors[key]
  if (typeof direct === 'string' && direct.length > 0) return direct
  const keys = Object.keys(colors)
    .map((k) => Number(k))
    .filter((k) => Number.isFinite(k))
    .sort((a, b) => a - b)
  if (keys.length === 0) return DEFAULT_LEVEL_COLORS['1']
  return colors[String(keys[keys.length - 1])] ?? DEFAULT_LEVEL_COLORS['1']
}

export interface LevelStep {
  level: number
  damage: number
  rate: number
  rangeMul: number
  structure: number
}

export const LEVEL_STEPS: readonly LevelStep[] = [
  { level: 1, damage: 0.72, rate: 0.72, rangeMul: 0.72, structure: 0.72 },
  { level: 2, damage: 0.86, rate: 0.86, rangeMul: 0.86, structure: 0.86 },
  { level: 3, damage: 1.0, rate: 1.0, rangeMul: 1.0, structure: 1.0 },
  { level: 4, damage: 1.2, rate: 1.2, rangeMul: 1.2, structure: 1.2 },
] as const

export function clampLevel(level: number, maxLevel: number = MAX_LEVEL): number {
  if (!Number.isFinite(level)) return 1
  const cap = Number.isFinite(maxLevel) && maxLevel >= 1 ? Math.floor(maxLevel) : MAX_LEVEL
  return Math.max(1, Math.min(cap, Math.floor(level)))
}

/**
 * 等级数值档：表只有 4 档时，5/6 级沿用最后一档（通道留好，内容以后再补）。
 */
export function levelStep(level: number, maxLevel: number = MAX_LEVEL): LevelStep {
  const lv = clampLevel(level, maxLevel)
  const i = lv - 1
  const base = LEVEL_STEPS[Math.min(i, LEVEL_STEPS.length - 1)] ?? LEVEL_STEPS[LEVEL_STEPS.length - 1]
  // T10.1：升级梯度可被游戏属性控制器覆盖（step.N.damage / rate / rangeMul / structure）
  return {
    ...base,
    damage: upgradeStepOverride(lv, 'damage', base.damage),
    rate: upgradeStepOverride(lv, 'rate', base.rate),
    rangeMul: upgradeStepOverride(lv, 'rangeMul', base.rangeMul),
    structure: upgradeStepOverride(lv, 'structure', base.structure),
  }
}

/**
 * 等级能长到第几层：Lv1 = 只有根，Lv2 = 机制，Lv3 = 维度，Lv4 = 全部配件（长满）。
 * **只管深度，不管宽度。**
 */
export function maxDepthForLevel(level: number, maxLevel: number = MAX_LEVEL): number {
  return clampLevel(level, maxLevel)
}

/** 某一层最早几级能到（L1 永远能） */
export function levelForDepth(depth: number): number {
  return clampLevel(Math.floor(depth))
}

/** 升级经验（不花序流）。锚点见 T8.1；T9.1 数值线没动。 */
export const XP_PER_KILL = 1
export const XP_PER_WAVE = 2
export const XP_STEPS: readonly number[] = [3, 5, 9, 14] as const

export function levelFromXp(xp: number): number {
  let lv = 1
  for (const need of XP_STEPS) if (xp >= need) lv++
  return lv
}

export function xpToNext(level: number, xp: number, maxLevel: number = MAX_LEVEL): number {
  const lv = clampLevel(level, maxLevel)
  if (lv >= (Number.isFinite(maxLevel) && maxLevel >= 1 ? Math.floor(maxLevel) : MAX_LEVEL)) return 0
  return Math.max(0, (XP_STEPS[lv - 1] ?? 0) - xp)
}

/** 机制键的封闭清单（校验与测试逐键覆盖用） */
export const MECHANIC_KEYS: readonly MechanicKey[] = [
  'pierce',
  'splash',
  'chain',
  'slow',
  'multishot',
  'burst',
  'reflect',
  'charge',
  'mark',
  'knock',
  // 58 号（散热片）：装填倍率
  'haste',
  // 58 号 M-77（分裂）：命中后裂出实体子弹
  'split',
  // T11α-b（资源塔）：采集间隔 / 产量 / 高阶概率
  'mine',
]

/** T9.1 已经没有待接线的键；保留这个空清单是为了逐键验收有明确的"零"。 */
export const MECHANIC_PENDING: readonly MechanicKey[] = []

/** 机制接线登记点（**编译期穷尽**）。 */
export function applyMechanic(entry: MechanicEntry): void {
  switch (entry.key) {
    case 'pierce':
    case 'splash':
    case 'chain':
    case 'slow':
    case 'multishot':
    case 'burst':
    case 'reflect':
    case 'charge':
    case 'mark':
    case 'knock':
    case 'haste':
    case 'split':
    case 'mine':
      return
    default: {
      const exhausted: never = entry
      void exhausted
    }
  }
}

// ---------------------------------------------------------------- 节点与装配键

/** 三棵树的根节点 id；顺序 = 面板上一个固定的阅读顺序（不是推荐顺序） */
export const ROOT_TREES = ['tree-projectile', 'tree-launcher', 'tree-base'] as const
export type RootTreeId = (typeof ROOT_TREES)[number]

export function rootKey(treeId: string): string {
  return `root:${treeId}`
}

export function isRootKey(key: string): boolean {
  return key.startsWith('root:')
}

export function treeOfRootKey(key: string): string {
  return key.slice('root:'.length)
}

export function nodeById(data: UpgradesData, id: string | null | undefined): TreeNode | null {
  if (!id) return null
  return (data.nodes ?? []).find((n) => n.id === id) ?? null
}

export function partById(data: UpgradesData, id: string | null | undefined): PartDef | null {
  if (!id) return null
  return data.parts.find((p) => p.id === id) ?? null
}

export function axisName(data: UpgradesData, axisId: string): string {
  return nodeById(data, axisId)?.name ?? axisId
}

export function rootName(data: UpgradesData, treeId: string): string {
  return nodeById(data, treeId)?.name ?? treeId
}

/** 装配键：L1 起点件 → `root:<tree>`；L4 配件 → 它所属的槽 id */
export function installKeyOf(part: PartDef): string {
  if (part.depth === 1) return rootKey(part.slotId ?? part.tree ?? '')
  return part.slotId ?? part.axis ?? ''
}

export function partsForAxis(data: UpgradesData, axisId: string): PartDef[] {
  return data.parts.filter(
    (p) => p.depth === 4 && (p.slotId ?? p.axis) === axisId,
  )
}

export function partsForSlot(data: UpgradesData, slotId: string): PartDef[] {
  return data.parts.filter(
    (p) => (p.slotId ?? (p.depth === 1 ? p.tree : p.axis)) === slotId,
  )
}

export function rootPartsForTree(data: UpgradesData, treeId: string): PartDef[] {
  return data.parts.filter(
    (p) => p.depth === 1 && (p.slotId ?? p.tree) === treeId,
  )
}

export function nodeForPart(_data: UpgradesData, _partId: string): TreeNode | null {
  return null
}

export function childrenOf(data: UpgradesData, id: string): TreeNode[] {
  return data.nodes.filter((n) => n.parent === id)
}

export function situationalLabel(data: UpgradesData, id: string): string {
  return data.situations.find((s) => s.id === id)?.label ?? id
}

export function situationalLabels(data: UpgradesData, part: PartDef | null): string[] {
  if (!part) return []
  return (part.situational ?? []).map((id) => situationalLabel(data, id))
}

/** L1 起点件装在哪棵树下 */
export function treeOfPart(part: PartDef): string | null {
  return part.depth === 1 ? part.slotId ?? part.tree ?? null : null
}

/** 当前根件打开了哪些槽（40 号 v2：效果由零件声明，仍对全树生效） */
export function openedSlots(loadout: Record<string, string>, data: UpgradesData): Set<string> {
  const out = new Set<string>()
  for (const baseSlot of BASE_SLOTS) {
    const part = partById(data, loadout[baseSlot])
    if (!part || part.depth !== 1) continue
    for (const slotId of part.openSlots ?? []) out.add(slotId)
  }
  return out
}

/** 兼容旧调用：返回已打开的槽 id */
export function openedMechanics(loadout: Record<string, string>, data: UpgradesData): Set<string> {
  return openedSlots(loadout, data)
}

/** 当前等级 + 根件下能装 L4 的槽；等级只管深度（Lv4） */
export function reachableAxes(
  loadout: Record<string, string>,
  level: number,
  data: UpgradesData,
): string[] {
  if (maxDepthForLevel(level) < 4) return []
  return [...openedSlots(loadout, data)]
}

/**
 * 树形面板可见的节点（40 号 v2）：
 *   塔永远在；三棵树的根槽永远在；装了 L1 起点件 → 它 openSlots 的槽长出来。
 *   节点只有 tower / slot；零件不是节点，装在槽里。
 */
export function visibleNodeIds(
  loadout: Record<string, string>,
  _level: number,
  data: UpgradesData,
): string[] {
  return visibleNodes94(loadout, data as never).map((n) => n.id)
}

/** 已装件数（L1 三个起点件也算） */
export function equippedCount(loadout: Record<string, string>): number {
  return Object.keys(loadout).length
}

// ---------------------------------------------------------------- 装载

/** 默认装载：三棵树各装自己的默认起点件 */
export function defaultLoadout(data: UpgradesData): Record<string, string> {
  return defaultLoadout94(data as never)
}

export interface EquipCtx {
  data: UpgradesData
  level: number
  loadout: Record<string, string>
  /** 库存：零件 id → 拥有数量 */
  stock: Record<string, number>
  /** 已经装在别的塔上的数量：零件 id → 件数 */
  used: Record<string, number>
  /** /god：跳过等级门槛（库存/造价/槽类型仍校验） */
  god?: boolean
}

export interface EquipCheck {
  ok: boolean
  reason: string
  /** true = 还没造（可以花序流造出来再装） */
  needCraft: boolean
}

/**
 * 能不能把这件配件装到这个键上。**只做判断，不改任何状态。**
 *
 * 四条边界（38 号 §3.1）：件存在 → 键对得上 → 等级够深/机制可达 → 库存够。
 * 没有第五条，没有星级门槛，没有组合合法性校验。
 */
export function checkPart(partId: string, key: string, ctx: EquipCtx): EquipCheck {
  const part = partById(ctx.data, partId)
  if (!part) return { ok: false, reason: '没有这件配件', needCraft: false }
  const slot = visibleNodes94(ctx.loadout, ctx.data as never).find((n) => n.id === key)
  if (!slot || slot.kind !== 'slot') return { ok: false, reason: '这个槽还不存在', needCraft: false }
  const def = slotDefById(ctx.data as never, slot.slotDef ?? '')
  if (!def || !def.accept.includes(part.cls)) return { ok: false, reason: '这件配件装不进这个槽', needCraft: false }
  if (part.depth !== slot.depth) return { ok: false, reason: '这件配件装不进这个槽', needCraft: false }
  if (!ctx.god && maxDepthForLevel(ctx.level) < part.depth) {
    return { ok: false, reason: '等级不够', needCraft: false }
  }
  if (!part.isDefault) {
    const avail = (ctx.stock[part.id] ?? 0) - (ctx.used[part.id] ?? 0)
    if (avail <= 0) return { ok: false, reason: `库存没有 · 造价 ${part.craft.cost}`, needCraft: true }
  }
  return { ok: true, reason: '', needCraft: false }
}

/**
 * 装 / 换 / 拆（partId 传 null = 拆下来放回库存），返回**新的** loadout。
 *
 * 换根（L1 起点件）会清掉新根打不开的机制下的全部配件；件回库存，不退款。
 */
export function setSlot(
  loadout: Record<string, string>,
  key: string,
  partId: string | null,
  level: number,
  data: UpgradesData,
): Record<string, string> {
  if (partId === null) return setSlot94(loadout, key, null, data as never)
  const part = partById(data, partId)
  if (!part) return loadout
  const slot = visibleNodes94(loadout, data as never).find((n) => n.id === key)
  if (!slot || slot.kind !== 'slot') return loadout
  const def = slotDefById(data as never, slot.slotDef ?? '')
  if (!def || !def.accept.includes(part.cls) || part.depth !== slot.depth) return loadout
  if (maxDepthForLevel(level) + 1 < part.depth) return loadout
  return setSlot94(loadout, key, partId, data as never)
}

/**
 * 把不可达的键摘掉，直到稳定（最多 4 轮，树只有四层）。
 *
 * 同时按等级裁深度：Lv1 只留根件、Lv2 留到第 2 层……（面板也是这么过滤的，
 * 迁移进来的旧档不该在 Lv1 上挂着第 3 层的件）。
 */
export function pruneLoadout(
  loadout: Record<string, string>,
  level: number,
  data: UpgradesData,
): Record<string, string> {
  const maxDepth = maxDepthForLevel(level)
  let cur: Record<string, string> = { ...loadout }
  for (let round = 0; round < 4; round++) {
    const visible = new Set(visibleNodes94(cur, data as never).map((n) => n.id))
    const next: Record<string, string> = {}
    for (const [key, id] of Object.entries(cur)) {
      const part = partById(data, id)
      if (!part || !visible.has(key)) continue
      if (part.depth > maxDepth) continue
      next[key] = id
    }
    const same =
      Object.keys(next).length === Object.keys(cur).length &&
      Object.keys(next).every((k) => cur[k] === next[k])
    cur = next
    if (same) break
  }
  return cur
}

// ---------------------------------------------------------------- 结算

/** 按固定顺序枚举已装件：先把三棵树根件装上，再按槽顺序装 L4 */
function equippedParts(loadout: Record<string, string>, data: UpgradesData): PartDef[] {
  const out: PartDef[] = []
  for (const n of visibleNodes94(loadout, data as never)) {
    if (n.kind !== 'slot') continue
    const part = partById(data, loadout[n.id])
    if (part) out.push(part)
  }
  return out
}

/**
 * 同机制不同维度合在一起时，取"更强"的那一档，避免后装的配件把前面的降级：
 *   · 个数 / 半径 / 比例 / 时长 / 持有 → 取大
 *   · 衰减 / 装填 / 蓄力延迟 → 取小
 *   · 扇面 / 错位 → 后装覆盖（只有一件会写）
 */
const MIN_MECHANIC_FIELDS = new Set([
  'pierce.falloff',
  'pierce.lastFalloff',
  'splash.edgeFalloff',
  'chain.falloff',
  'burst.spacing',
  'burst.reload',
  'charge.delay',
  // 58 号：haste.mul 是"装填倍率"，0.85 比 0.9 快 —— 取小才是取强
  'haste.mul',
  // T11α-b：采集间隔倍率同理，0.8 比 1 快
  'mine.intervalMul',
])
const LAST_WINS_FIELDS = new Set(['multishot.spread', 'multishot.spacing'])

function mergeMechanicField(key: string, field: string, prev: number, next: number): number {
  if (LAST_WINS_FIELDS.has(`${key}.${field}`)) return next
  if (MIN_MECHANIC_FIELDS.has(`${key}.${field}`)) return Math.min(prev, next)
  return Math.max(prev, next)
}

/**
 * 两份机制载荷逐字段合并（同字段按上方口径取强）。
 * 单件之间、T9.5.5 的 loadout 与 T9.6 的装配树之间，都用这同一条口径。
 */
export function mergeMechObjects(a: Mechanics, b: Mechanics): Mechanics {
  const out: Record<string, Record<string, number>> = {}
  for (const key of MECHANIC_KEYS) {
    const sa = (a[key] ?? {}) as Record<string, unknown>
    const sb = (b[key] ?? {}) as Record<string, unknown>
    if (!a[key] && !b[key]) continue
    const bag: Record<string, number> = {}
    for (const [field, value] of Object.entries(sa)) {
      if (typeof value === 'number' && Number.isFinite(value)) bag[field] = value
    }
    for (const [field, value] of Object.entries(sb)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      bag[field] = field in bag ? mergeMechanicField(key, field, bag[field], value) : value
    }
    out[key] = bag
  }
  return out as Mechanics
}

/** 把整条装配的 mechanics 逐字段合并（同字段按上方口径取强） */
export function mergeMechanics(loadout: Record<string, string>, data: UpgradesData): Mechanics {
  let out: Mechanics = {}
  for (const part of equippedParts(loadout, data)) {
    out = mergeMechObjects(out, part.mechanics ?? {})
  }
  return out
}

/** 把整条装配的内部代价合并（乘性相乘、加性相加） */
export function mergePenalty(loadout: Record<string, string>, data: UpgradesData): PartPenalty {
  const out: PartPenalty = {}
  for (const part of equippedParts(loadout, data)) {
    const p = part.penalty
    if (p.damageMul !== undefined) out.damageMul = (out.damageMul ?? 1) * p.damageMul
    if (p.intervalMul !== undefined) out.intervalMul = (out.intervalMul ?? 1) * p.intervalMul
    if (p.speedMul !== undefined) out.speedMul = (out.speedMul ?? 1) * p.speedMul
    if (p.structureMul !== undefined) out.structureMul = (out.structureMul ?? 1) * p.structureMul
    if (p.rangeAdd !== undefined) out.rangeAdd = (out.rangeAdd ?? 0) + p.rangeAdd
  }
  return out
}

/** 等级 × 代价：数值来自等级，配件只乘/加自己的代价 */
export function applyParts(
  base: TowerStats,
  level: number,
  loadout: Record<string, string>,
  data: UpgradesData,
): TowerStats {
  const step = levelStep(level)
  const pen = mergePenalty(loadout, data)
  const mech = mergeMechanics(loadout, data)
  const chargeRange = mech.charge?.range ?? 0
  const range = base.range * step.rangeMul + (pen.rangeAdd ?? 0) + chargeRange
  const interval = (base.interval / step.rate) * (pen.intervalMul ?? 1)
  return {
    range: Math.max(0.5, range),
    turn: base.turn,
    interval: Math.max(0.05, interval),
    damage: base.damage * step.damage * (pen.damageMul ?? 1),
    armorPen: base.armorPen ?? 0,
    projectileSpeed: base.projectileSpeed * (pen.speedMul ?? 1),
    structure: base.structure * step.structure * (pen.structureMul ?? 1),
  }
}

/** 三条验收打法要比较的 DPS 形状（越具体越好，但不参与运行时结算） */
export interface DpsProfile {
  damage: number
  interval: number
  range: number
  speed: number
  structure: number
  shots: number
  pierce: number
  splashTargets: number
  chainJumps: number
  slowPct: number
  markBonus: number
  reflectRatio: number
}

export function dpsProfile(
  base: TowerStats,
  level: number,
  loadout: Record<string, string>,
  data: UpgradesData,
): DpsProfile {
  const stats = applyParts(base, level, loadout, data)
  const mech = mergeMechanics(loadout, data)
  const volley = Math.max(1, Math.floor(mech.multishot?.n ?? 1))
  const burst = mech.burst ? Math.max(2, Math.floor(mech.burst.n ?? 2)) : 1
  return {
    damage: stats.damage,
    interval: stats.interval,
    range: stats.range,
    speed: stats.projectileSpeed,
    structure: stats.structure,
    shots: volley * burst,
    pierce: Math.max(1, Math.floor(mech.pierce?.count ?? 1)),
    splashTargets: Math.max(0, Math.floor(mech.splash?.targets ?? 0)),
    chainJumps: Math.max(1, Math.floor(mech.chain?.count ?? 1)),
    slowPct: mech.slow?.pct ?? 0,
    markBonus: mech.mark?.bonus ?? 0,
    reflectRatio: mech.reflect?.ratio ?? 0,
  }
}

// ---------------------------------------------------------------- 库存

/** 一批 loadout 上每件配件被装了几次 */
export function usedParts(loadouts: Record<string, string>[]): Record<string, number> {
  const used: Record<string, number> = {}
  for (const loadout of loadouts) {
    for (const partId of Object.values(loadout)) {
      used[partId] = (used[partId] ?? 0) + 1
    }
  }
  return used
}

export function availableCount(
  stock: Record<string, number>,
  used: Record<string, number>,
  partId: string,
): number {
  return Math.max(0, (stock[partId] ?? 0) - (used[partId] ?? 0))
}

export interface CraftCheck {
  ok: boolean
  reason: string
}

export function craftCheck(part: PartDef | null, energy: number): CraftCheck {
  if (!part) return { ok: false, reason: '没有这件配件' }
  if (part.isDefault) return { ok: false, reason: '默认件不用造' }
  if (energy < part.craft.cost) {
    return { ok: false, reason: `序流不足 · 需要 ${part.craft.cost}` }
  }
  return { ok: true, reason: '' }
}

// ---------------------------------------------------------------- 模板（T8.1 §9）

export const TEMPLATE_NAME_MAX = 12

export interface TemplateCheck {
  ok: boolean
  reason: string
}

export function checkTemplateSave(templates: LoadoutTemplate[], name: string): TemplateCheck {
  const n = name.trim()
  if (n.length === 0) return { ok: false, reason: '先给模板起个名字' }
  if (n.length > TEMPLATE_NAME_MAX) return { ok: false, reason: '名字太长' }
  if (templates.some((t) => t.name === n)) return { ok: false, reason: '已有同名模板' }
  return { ok: true, reason: '' }
}

export interface TemplateTarget {
  id: number
  level: number
  loadout: Record<string, string>
}

export interface TemplateMissing {
  partId: string
  name: string
  count: number
}

export interface TemplatePlan {
  ok: boolean
  reason: string
  missing: TemplateMissing[]
  loadouts: Record<number, Record<string, string>>
}

/**
 * 把一份模板套到一批同类塔上：**先验后改**，任何一座装不上/库存不够就整批失败。
 * 失败时 `loadouts` 为空。
 */
export function planTemplateApply(
  template: LoadoutTemplate,
  targets: TemplateTarget[],
  stock: Record<string, number>,
  used: Record<string, number>,
  data: UpgradesData,
): TemplatePlan {
  const fail = (reason: string, missing: TemplateMissing[] = []): TemplatePlan => ({
    ok: false,
    reason,
    missing,
    loadouts: {},
  })
  if (targets.length === 0) return fail('没有同类塔')

  const entries = Object.entries(template.loadout)
    .filter(([, id]) => typeof id === 'string' && id.length > 0)
    .sort((a, b) => (partById(data, a[1])?.depth ?? 0) - (partById(data, b[1])?.depth ?? 0))

  const loadouts: Record<number, Record<string, string>> = {}
  const demand: Record<string, number> = {}
  const freed: Record<string, number> = {}
  for (const target of targets) {
    // 先放三棵树的根，再套模板：这样"晶座打开蓄力"之类的跨树依赖能算对
    const candidate: Record<string, string> = { ...defaultLoadout(data) }
    for (const [key, partId] of entries) {
      const part = partById(data, partId)
      if (!part) return fail(`模板里的「${partId}」不见了`)
      const nodes = visibleNodes94(candidate, data as never)
      const slot = nodes.find((n) => n.id === key)
      if (!slot || slot.kind !== 'slot') return fail(`模板里的「${part.name}」装不进这个位置`)
      const def = slotDefById(data as never, slot.slotDef ?? '')
      if (!def || !def.accept.includes(part.cls) || part.depth !== slot.depth) {
        return fail(`模板里的「${part.name}」装不进这个位置`)
      }
      if (maxDepthForLevel(target.level) + 1 < part.depth) {
        return fail(`模板里的「${part.name}」在这个等级装不上`)
      }
      candidate[key] = partId
    }
    for (const [key, partId] of entries) {
      const part = partById(data, partId)!
      if (part.isDefault) continue
      demand[partId] = (demand[partId] ?? 0) + 1
      void key
    }
    for (const partId of Object.values(target.loadout)) {
      const part = partById(data, partId)
      if (part && !part.isDefault) freed[partId] = (freed[partId] ?? 0) + 1
    }
    loadouts[target.id] = candidate
  }

  const missing: TemplateMissing[] = []
  for (const [partId, need] of Object.entries(demand)) {
    const part = partById(data, partId)!
    const available = Math.max(0, (stock[partId] ?? 0) - ((used[partId] ?? 0) - (freed[partId] ?? 0)))
    if (need > available) {
      missing.push({ partId, name: part.name, count: need - available })
    }
  }
  if (missing.length > 0) {
    return fail(`库存不够 · 还需 ${missing.map((m) => `${m.count} 件${m.name}`).join('、')}`, missing)
  }
  return { ok: true, reason: '', missing: [], loadouts }
}

/**
 * 模板按等级裁一刀：只保留这座塔此刻够得到的件。
 * 返回 null = 一件都套不上。
 *
 * 判据和装树走同一处：键必须在这棵树里**真的存在**、槽定义收这件、层数对得上，
 * 不拿件自己的 `slotId` 去猜键（T9.4 的数据里没有那个字段，猜出来是空串，
 * 会让"新塔自动套模板"把根件也一起丢掉）。
 */
export function templateFitForLevel(
  template: LoadoutTemplate,
  level: number,
  data: UpgradesData,
): { loadout: Record<string, string>; dropped: string[] } | null {
  const out: Record<string, string> = { ...defaultLoadout(data) }
  const dropped: string[] = []
  const entries = Object.entries(template.loadout)
    .filter(([, id]) => typeof id === 'string' && id.length > 0)
    .sort((a, b) => (partById(data, a[1])?.depth ?? 0) - (partById(data, b[1])?.depth ?? 0))
  for (const [key, partId] of entries) {
    const part = partById(data, partId)
    if (!part) {
      dropped.push(partId)
      continue
    }
    const slot = visibleNodes94(out, data as never).find((n) => n.kind === 'slot' && n.id === key)
    const def = slot?.slotDef ? slotDefById(data as never, slot.slotDef) : null
    if (!slot || !def || !def.accept.includes(part.cls) || part.depth !== slot.depth) {
      dropped.push(partId)
      continue
    }
    if (maxDepthForLevel(level) < part.depth) {
      dropped.push(partId)
      continue
    }
    out[key] = partId
  }
  if (Object.keys(out).length === 0) return null
  return { loadout: pruneLoadout(out, level, data), dropped }
}

// ---------------------------------------------------------------- 旧档迁移

export interface MigrateResult {
  loadout: Record<string, string>
  /** T9.1 不再折算旧件；字段保留是为了调用方接口稳定，恒为 0 */
  refund: number
  refunded: string[]
}

/**
 * 把一份旧装配读进 T9.1。
 *
 * 旧 6 槽（projectile / tip / …）与 T9.1 的自由组合没有对应关系，
 * **不做兼容映射**：认不出的键直接丢弃，三个根补默认件。
 * 认得出的新键（`root:<tree>` / 维度 id）原样保留。
 */
export function migrateLoadout(raw: unknown, data: UpgradesData): MigrateResult {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const d = data as never
  let out: Record<string, string> = {}
  const keys = Object.keys(rec).sort((a, b) => a.split(':').length - b.split(':').length)
  for (const key of keys) {
    const value = rec[key]
    if (typeof value !== 'string' || out[key]) continue
    if (!partById(data, value)) continue
    const slot = visibleNodes94(out, d).find((n) => n.kind === 'slot' && n.id === key)
    if (!slot || !slot.slotDef) continue
    if (!partsForSlotDef(d, slot.slotDef, slot.depth).some((p) => p.id === value)) continue
    out = setSlot94(out, key, value, d)
  }
  for (const baseSlot of BASE_SLOTS) {
    if (out[baseSlot]) continue
    const def = slotDefById(d, baseSlot)
    const fallback = data.parts.find((p) => p.depth === 1 && p.cls === def?.accept[0] && p.isDefault)
    if (fallback) out[baseSlot] = fallback.id
  }
  return { loadout: pruneLoadout(out, maxLevelOf(data), data), refund: 0, refunded: [] }
}

// ---------------------------------------------------------------- 数据校验（38 号 §8）

/** 代价有多重（只看惩罚，不看造价） */
export function penaltyWeight(penalty: PartPenalty): number {
  return (
    Math.max(0, 1 - (penalty.damageMul ?? 1)) +
    Math.max(0, (penalty.intervalMul ?? 1) - 1) +
    Math.max(0, 1 - (penalty.speedMul ?? 1)) +
    Math.max(0, -(penalty.rangeAdd ?? 0)) +
    Math.max(0, 1 - (penalty.structureMul ?? 1))
  )
}

export function mechanicKeysOf(part: PartDef): MechanicKey[] {
  return (Object.keys((part.mechanics ?? {})) as MechanicKey[]).filter(
    (k) => (part.mechanics ?? {})[k] !== undefined,
  )
}

/** T9.1 最高星级（5★/6★ 是下一版刻度） */
export const MAX_STAR = 4

/**
 * 数据校验（38 号 §8 第 1–6 条 + 结构完整性）。
 * 返回错误文案数组，空数组 = 通过。
 */
export function validateUpgrades(data: UpgradesData): string[] {
  const errors: string[] = []
  if (!data.nodes.some((n) => n.kind === 'tower')) errors.push('缺少塔节点')
  const slots = data.nodes.filter((n) => n.kind === 'slot')
  if (slots.length !== 30) errors.push(`槽必须是 30 个（3 根 + 27 轴），现在 ${slots.length}`)
  if (slots.filter((n) => n.depth === 1).length !== 3) errors.push('根槽必须是 3 个')
  const axes = slots.filter((n) => n.depth === 2)
  if (axes.length !== 27) errors.push(`轴槽必须是 27 个，现在 ${axes.length}`)
  for (const axis of axes) {
    if (partsForAxis(data, axis.id).length === 0) errors.push(`槽 ${axis.id} 一件配件都没有`)
    if (!axis.openers || axis.openers.length === 0) errors.push(`槽 ${axis.id} 没有起点件能打开`)
  }
  const l1 = data.parts.filter((p) => p.depth === 1)
  const l4 = data.parts.filter((p) => p.depth === 4)
  if (l1.length < 9) errors.push(`L1 起点件只有 ${l1.length} 件，至少 9 件`)
  if (l4.length !== 41) errors.push(`L4 配件必须是 41 件，现在 ${l4.length}`)
  if (data.parts.length !== 52) errors.push(`件数必须是 52，现在 ${data.parts.length}`)
  if (data.parts.filter((p) => p.isDefault).length !== 3) errors.push('默认件必须 3 件')
  const craftable = data.parts.filter((p) => !p.isDefault && p.craft.cost > 0)
  if (craftable.length < 30) errors.push(`可造件只有 ${craftable.length} 件，至少 30 件`)
  if (!data.parts.some((p) => p.depth === 1 && p.star >= 4)) errors.push('缺少 L1 4★（星级与层解耦）')
  if (!data.parts.some((p) => p.depth === 4 && p.star <= 2)) errors.push('缺少 L4 2★（星级与层解耦）')
  for (const axis of axes) {
    const list = partsForAxis(data, axis.id).slice().sort((a, b) => a.star - b.star)
    for (let i = 1; i < list.length; i++) {
      if (!(penaltyWeight(list[i].penalty) > penaltyWeight(list[i - 1].penalty))) {
        errors.push(`槽 ${axis.id} 的代价没有随星级严格上升`)
      }
    }
  }
  return errors
}

/** 当前局的塔装配是否满足所有约束（供调试/测试用；不做组合校验） */
export function loadoutIsReachable(
  loadout: Record<string, string>,
  level: number,
  data: UpgradesData,
): boolean {
  const pruned = pruneLoadout(loadout, level, data)
  return Object.keys(pruned).length === Object.keys(loadout).length
}
