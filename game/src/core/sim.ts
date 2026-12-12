import { trunkState } from './part6'
import { assemblyChangeIssue, assemblyMap } from './assemble6'
import { activeAssembly, parentOfPath, partBehaviorKey, starterRoots } from './partRules6.mjs'
import { effectiveMechanisms } from './partEffects6.mjs'
import { netHalfWidth, OIL } from './shotGeometry6'
export { MECH6_BY_NAME } from './partEffects6.mjs'
import type { Assemble, Part6, PartTable, TowerType } from './part6'
import { DEFAULT_FORM, composeForm } from './vfx6'
import { PARTS6 } from '../data/parts6'
import { checkAsm6, fitAsm6, saveTemplate6 } from './template6'
import { buildClearance, buildFlowField } from './pathing'
import { asFlowField, cardinal, createNavigation, navEdgeOpen, navigate, navigationPreview, openTerrain, ROAD_PLAZA, ROAD_WIDE, segmentHitsBox, type Nav } from './navigation'
import { getCostField, makeGrid, windStep } from './pathfinding'
import { validJunctions } from './junctions'
import { buildDefaultMap, buildEmptyMap, cellCenter, cellCenterOf, clamp, hashCell, mulberry32 } from './map'
import { harvestOf, mineIntervalOf } from './tiles'
import { composeTower, tuneMineInterval, tuneTowerStats } from './parts'
import { addCost6, copyPartStock6, partCounts6, planParts6, showCost6, zeroPartCost, type PartCost, type PartStock } from './partStock6'
import {
  applyParts,
  axisName,
  checkPart,
  checkTemplateSave,
  costAt,
  craftCheck,
  defaultLoadout,
  isRootKey,
  maxDepthForLevel,
  maxLevelOf,
  mergeMechanics,
  mergeMechObjects,
  migrateLoadout,
  partById,
  planTemplateApply,
  pruneLoadout,
  rootName,
  setSlot,
  templateFitForLevel,
  treeOfRootKey,
  usedParts,
  xpToNext,
} from './upgrades'
import { applyEnemyBalance, defenseDamage, emptyBalance } from './balance'
import {
  applyEnemyTunables,
  applyMechTunables,
  bountyMultiplier,
  economyStartEnergy,
  getRuntimeTunables,
  getTunablesRev,
  levelStartEnergy,
  waveReward,
} from './tunables'
import {
  TILE_ANCHOR,
  TILE_EMPTY,
  TILE_NORMAL,
  TILE_ORE,
  TILE_VEIN,
  TILE_WALL,
  TILE_SPAWN,
  isBuildableTile,
} from './types'
import {
  levelDayPhases,
  normalizeTide,
  tideDefFromPhases,
  TIDE_EBB,
  TIDE_PRE,
} from './tide'
import { flattenScheduleDay, tideDefFromDay } from './schedule'
export { normalizeTide, TIDE_EBB, TIDE_PRE } from './tide'
export { DEFAULT_EBB_TIDE, DEFAULT_PRE_TIDE } from './tide'
import type {
  BalanceConfig,
  BuildInfo,
  ChainSpec,
  Enemy,
  EnemyDef,
  FxEvent,
  GameConfig,
  GameState,
  LoadoutTemplate,
  KnockSpec,
  MarkSpec,
  MapData,
  MechanicKey,
  Mechanics,
  PlanBatchRuntime,
  PlanWaveRuntime,
  PendingBlast,
  OilPatch,
  SplitBranch,
  SplitStage,
  TargetingMode,
  Projectile,
  ScheduleDef,
  ScheduleGroupDef,
  SlowSpec,
  Snapshot,
  SplashSpec,
  TideDef,
  TideStatus,
  Tower,
  TowerDef,
  TowerSummary,
  UpgradesData,
  WaveDef,
  DamageNumberEvent,
} from './types'
import type { Form, FormHoming } from './vfx6'
import { DAMAGE_FEEDBACK, damageKindOf, type DamageKind } from './damageFeedback'

export const TICK = 1 / 60

/**
 * 每个 mechanics 键在 sim 里都有登记。
 *
 * `Record<MechanicKey, string>` 是**编译期清单**：往 `MechanicSpecs` 里加一个键，
 * 这里不登记就编译不过。运行时的实现位置写在值里（改实现别忘了同步这张表）。
 * T9.1 起十个键全部接线，`MECHANIC_PENDING` 为空。
 */
export const MECHANIC_IMPL: Record<MechanicKey, string> = {
  pierce: '命中不消失、沿直线继续飞（updateProjectiles / onProjectileHit）',
  splash: '命中点半径内按比例结算（applySplash）',
  chain: '命中后跳向最近目标并拉一道折线（applyChain）',
  slow: '命中后减速，熵体移动按 slowPct 打折（applySlow / enemyStep）',
  multishot: '一次齐射 n 枚、扇形张开（fireVolley）',
  burst: '一轮打 n 发、按 spacing 先后出去、装填变慢（updateTowers）',
  reflect: '塔被咬时按比例还给攻击者（damageTower）',
  charge: '射程 +x 格、开火前蓄力 delay 秒（applyParts / updateTowers）',
  mark: '命中后标记时间内受伤放大（applyMark / applyDamage）',
  knock: '命中后沿路径后退并夹住进度（applyKnock）',
  haste: '装填时间 ×mul，越快倍率越小（refitTower 的 stats.interval）',
  split: '命中伤害分给裂弹；每支只接实际下游分裂件（spawnSplit）',
  mine: '资源塔按间隔采集：间隔/产量/高阶概率（updateOreTower）',
}

export function mechanicImplemented(key: string): boolean {
  return key in MECHANIC_IMPL
}

// ---------------------------------------------------------------- T9.6 装配 → 战斗机制（A31）

/**
 * 开关型机制的合并：`targeting` / `fireWhen` 不是数值档，`mergeMechObjects`
 * 只搬 `MECHANIC_KEYS` 里的数值字段，所以这里单独收一次。
 * 口径：后读到的件覆盖先读到的件（根 → 口子树 → 附槽），同装配结果稳定。
 */
function carrySwitches(out: Mechanics, src: Mechanics): Mechanics {
  if (src.targeting) out.targeting = src.targeting
  if (src.fireWhen) out.fireWhen = src.fireWhen
  return out
}

export function partMech(part: Part6, data = getRuntimeTunables()): Mechanics {
  // 保留旧属性控制器的件名索引，同时改名后仍能找到内置机制。
  const base = applyMechTunables(partBehaviorKey(part), effectiveMechanisms(part), data)
  return part.name === partBehaviorKey(part) ? base : applyMechTunables(part.name, base, data)
}

/** 分裂的开口对应产出的裂束。只把实际流过当前分支的配件编译到这一段。 */
function compileAttackStage(asm: Assemble, table: PartTable, source?: string, outputPorts?: string[]): SplitStage {
  const map = assemblyMap(table)
  const local: Assemble = { ...asm, tree: {}, slots: {} }
  if (source) local.roots = { platform: null, power: null, carrier: null }
  const forks: SplitBranch[] = []
  const paths = Object.keys(asm.tree ?? {}).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const splitPaths: string[] = []
  const addNode = (path: string, localPath: string, id: string | null | undefined) => {
    const part = id ? map.get(id) : undefined
    const spec = part && path.startsWith('c') ? partMech(part).split : undefined
    if (!spec) {
      if (asm.slots?.[path]) local.slots[localPath] = asm.slots[path]!
      return
    }
    splitPaths.push(path)
    const n = Math.floor(spec.n ?? 2)
    const ports = new Map<number, string[]>()
    for (const child of paths) {
      if (n < 1 || parentOfPath(child) !== path) continue
      const index = Number(child.slice(path.length + 1)) % n
      const group = ports.get(index) ?? []
      group.push(child)
      ports.set(index, group)
    }
    const outputs: Record<number, SplitStage> = {}
    for (const [index, group] of ports) outputs[index] = compileAttackStage(asm, table, path, group)
    forks.push({ spec, outputs, defaultOutput: compileAttackStage(asm, table, path, []) })
  }
  if (source) {
    // 裂口宿主的附槽控制它新产生的攻击。父段的附槽不会被复制。
    if (asm.slots?.[source]) local.slots.c = asm.slots[source]!
  } else {
    addNode('p', 'p', asm.roots.platform)
    addNode('w', 'w', asm.roots.power)
    addNode('c', 'c', asm.roots.carrier)
  }
  for (const path of paths) {
    if (splitPaths.some(splitPath => path.startsWith(splitPath + '/'))) continue
    if (outputPorts && !outputPorts.some(port => path === port || path.startsWith(port + '/'))) continue
    const localPath = source ? 'c' + path.slice(source.length) : path
    local.tree[localPath] = asm.tree[path]!
    addNode(path, localPath, asm.tree[path])
  }
  const mech = assembleMech(local, table)
  // 裂束和裂弹保持载体类型，但性能和附槽取本段。
  const visual = source ? { ...local, roots: { ...local.roots, carrier: asm.roots.carrier } } : local
  const form = composeForm(visual, table)
  form.damageMul *= mech.damageMul ?? 1
  if (mech.damageKind) form.damageKind = mech.damageKind
  return { form, forks, mech }
}

const assemblyTable = new WeakMap<Tower, PartTable>()
const prepared = new WeakMap<Tower, ReturnType<typeof compileAssembly>>()
function compileAssembly(t: Tower) {
  const table = assemblyTable.get(t) ?? PARTS6
  const map = assemblyMap(table)
  const asm = activeAssembly(t.assemble ?? defaultAssembleFor(t.type), map, {tower:t.type, level:t.level})
  return {source:t.assemble, level:t.level, rev:getTunablesRev(), asm, table, ...compileAttackStage(asm, table)}
}
function combatAssembly(t: Tower) {
  const old = prepared.get(t)
  if (old && old.source === t.assemble && old.level === t.level && old.rev === getTunablesRev()) return old
  const next = compileAssembly(t)
  prepared.set(t,next)
  return next
}

/**
 * 把一棵 T9.6 装配（三根 + 口子树 + 附槽）里所有件的机制合出来。
 * 附槽件也参与——附槽只加效果、不改结构，效果正是"加"在这一层。
 */
export function assembleMech(asm: Assemble, table: PartTable): Mechanics {
  const byId = new Map(table.parts.map((p) => [p.id, p]))
  const seen = new Set<string>()
  const parts: Part6[] = []
  const take = (id: string | null | undefined): void => {
    if (!id || seen.has(id)) return
    seen.add(id)
    const part = byId.get(id)
    if (part) parts.push(part)
  }
  take(asm.roots.platform)
  take(asm.roots.power)
  take(asm.roots.carrier)
  for (const id of Object.values(asm.tree)) take(id)
  for (const list of Object.values(asm.slots)) for (const id of list) take(id)
  let out: Mechanics = {}
  let damageMul: number | undefined
  let damageKind: DamageKind | undefined
  const stats: NonNullable<Mechanics['stats']> = {}
  const statsMul: NonNullable<Mechanics['statsMul']> = {}
  for (const part of parts) {
    // T10.1：机制数值可被游戏属性控制器覆盖（穿透数 / 溅射目标 / 装填倍率 …）
    const m = partMech(part)
    out = carrySwitches(mergeMechObjects(out, m), m)
    if (m.damageMul !== undefined) damageMul = (damageMul ?? 1) * m.damageMul
    if (m.damageKind) damageKind = m.damageKind
    if (typeof m.stats?.damage === 'number' && Number.isFinite(m.stats.damage)) stats.damage = (stats.damage ?? 0) + m.stats.damage
    for (const key of ['range', 'interval', 'armorPen', 'projectileSpeed', 'structure'] as const) {
      const delta = m.stats?.[key]
      if (typeof delta === 'number' && Number.isFinite(delta)) stats[key] = (stats[key] ?? 0) + delta
      const multiplier = m.statsMul?.[key]
      if (typeof multiplier === 'number' && Number.isFinite(multiplier)) statsMul[key] = (statsMul[key] ?? 1) * multiplier
    }
  }
  if (damageMul !== undefined) out.damageMul = damageMul
  if (damageKind !== undefined) out.damageKind = damageKind
  if (Object.keys(stats).length) out.stats = stats
  if (Object.keys(statsMul).length) out.statsMul = statsMul
  return out
}

/**
 * 面板换件成功 → 立刻把这棵装配的机制装到塔上（A31：换完就能看出差别）。
 *
 * 重算走 `refitTower` 同一处：T9.5.5 的 loadout 机制与 T9.6 的装配机制合在一份 `mech` 里，
 * 换件 / 升级 / 换模板之后都不会把 T9.6 的机制甩掉。
 */
export function assemblyUnlockIssue(state: GameState, tower: Tower, next: Assemble): string | undefined {
  if (state.godLevelIgnore || !state.unlocks) return
  const before = partCounts6(tower.assemble)
  for (const [id, count] of partCounts6(next)) {
    if (!state.unlocks.parts.has(id) && count > (before.get(id) ?? 0)) {
      return `配件尚未解锁：${PARTS6.parts.find(part => part.id === id)?.name ?? id}`
    }
  }
}

export function syncAssemble6(
  state: GameState,
  tower: Tower,
  asm: Assemble,
  table: PartTable,
): EquipResult {
  if (state.phase !== 'running' || !state.towers.includes(tower) || tower.structure <= 0) {
    return { ok: false, reason: '塔已不在场上' }
  }
  const issue = assemblyChangeIssue(tower.assemble ?? defaultAssembleFor(tower.type), asm, assemblyMap(table), tower.type, tower.level)
  if (issue) return {ok:false, reason:`${issue.path}：${issue.reason}`}
  const locked = assemblyUnlockIssue(state, tower, asm)
  if (locked) return { ok: false, reason: locked }
  const plan = planParts6(state.upgrades.stock6, tower.assemble, tower.partsPaid6, asm, table)
  const shortfall = missingPartCost(state, plan.cost)
  if (shortfall) return { ok: false, reason: shortfall }
  spendPartCost(state, plan.cost)
  state.upgrades.stock6 = plan.stock
  installAssemble6(state, tower, asm, table, plan.paid)
  if (plan.purchased) state.sfx.push({ kind: 'purchase' })
  return { ok: true, reason: '' }
}

export function applyAssemblyBatch6(state: GameState, rows: { tower: Tower; asm: Assemble }[], table: PartTable): EquipResult {
  if (state.phase !== 'running' || rows.some(({tower}) => !state.towers.includes(tower) || tower.structure <= 0)) return {ok:false, reason:'塔已不在场上'}
  if (new Set(rows.map(r => r.tower)).size !== rows.length) return {ok:false, reason:'同一座塔不能在一笔交易里装两次'}
  const map = assemblyMap(table)
  for (const {tower,asm} of rows) {
    const locked = assemblyUnlockIssue(state, tower, asm)
    if (locked) return { ok: false, reason: locked }
    const issue = assemblyChangeIssue(tower.assemble ?? defaultAssembleFor(tower.type), asm, map, tower.type, tower.level)
    if (issue) return {ok:false, reason:`${issue.path}：${issue.reason}`}
  }
  let stock = state.upgrades.stock6
  const cost = zeroPartCost()
  const plans = rows.map(({tower,asm}) => {
    const next = planParts6(stock, tower.assemble, tower.partsPaid6, asm, table)
    stock = next.stock
    addCost6(cost,next.cost)
    return {tower,asm,paid:next.paid,purchased:next.purchased}
  })
  const shortfall = missingPartCost(state,cost)
  if (shortfall) return {ok:false, reason:shortfall}
  spendPartCost(state,cost)
  state.upgrades.stock6 = stock
  for (const {tower,asm,paid} of plans) installAssemble6(state,tower,asm,table,paid)
  if (plans.some(plan => plan.purchased)) state.sfx.push({ kind: 'purchase' })
  return {ok:true,reason:''}
}

function missingPartCost(state: GameState, cost: PartCost): string | null {
  const need = { energy: Math.max(0, cost.energy - state.energy), ore: Math.max(0, cost.ore - state.stock.ore), rare: Math.max(0, cost.rare - state.stock.rare) }
  return need.energy || need.ore || need.rare ? `资源不足 · 缺 ${showCost6(need)}` : null
}

function spendPartCost(state: GameState, cost: PartCost): void {
  if (!state.godLevelIgnore) state.energy -= cost.energy
  if (!state.godLevelIgnore) state.stock.ore -= cost.ore
  if (!state.godLevelIgnore) state.stock.rare -= cost.rare
  state.stats.spent += cost.energy
}

function installAssemble6(state: GameState, tower: Tower, asm: Assemble, table: PartTable, paid: PartStock): void {
  tower.partsPaid6 = paid
  if (tower.assemble !== asm) { tower.burstLeft = 0; tower.burstT = 0; tower.windup = 0 }
  tower.assemble = asm
  assemblyTable.set(tower, table)
  prepared.delete(tower)
  refitTower(state, tower, tower.loadout)
}

const MAX_EVENTS = 40
const MAX_FX = 90
/** 一帧最多攒多少条音效提示（10 倍速 + 二十座塔也不该溢出） */
const MAX_SFX = 64
/**
 * 58 号 M-74：追踪弹丢了目标之后的收尾时长（秒）。
 * 0.08 秒只够渲染层把白线淡出去 —— 再长就是 Terry 看到的「等离子体残留几秒」。
 */
const MISS_FADE = 0.08
/** 撞塔/啃锚：接触点比"实体半宽 + 碰撞半径"再多 1px，撞上去才看得出贴住 */
const CONTACT_PAD = 1
/** 塔的实体半宽（格）：与渲染的菱形一致，熵体不会压到塔身上 */
const TOWER_SOLID = 0.34
/** 序锚的实体半宽（格）：和塔同源，视觉上占一格；熵体停在锚边啃 */
export const ANCHOR_SOLID = 0.5
/** 回弹占一次攻击间隔的比例（E3：接触立刻攻击 → 回弹 35% → 冷却 65%） */
const RECOIL_RATIO = 0.7
/** 每次咬完退开多远（格）。与攻击间隔无关：间隔再长，退的距离一样，看得见 */
const RECOIL_PUSH = 0.26
/** 撞塔/啃锚：每次撞击前方位角的随机偏移（弧度） */
const BUMP_JITTER = 0.42
/** 转向上限（弧度/秒）：拐弯是弧线，但不是原地打转 */
const MAX_TURN_RATE = 7
/** 塔和序锚共用实体撞击状态机。 */
export type BumpTarget = TowerContact | { kind: 'anchor'; id: -1; x: number; y: number; halfSize: number }
/** 碰撞箱：视觉半径之外再留一点，保证实体不压出路面 */
const BODY_PAD_PX = 0.6
/** 熵井（全局浓度）的初始熵量 */
export const SINK_INITIAL = 10

/** 当前落在第几段相位（0 起）；没有潮汐返回 -1 */
export function tidePhaseIndexAt(tide: TideDef | null, t: number): number {
  if (!tide || tide.phases.length === 0) return -1
  const total = tide.total
  const time = Math.min(Math.max(0, t), total)
  let from = 0
  let lastNonZero = -1
  for (let i = 0; i < tide.phases.length; i++) {
    const to = tide.phases[i].to
    if (to > from) lastNonZero = i
    if (time >= from && time < to) return i
    from = to
  }
  // 0 秒的潮不占时间；全为 0 时返回 -1（当作没有潮汐）
  return lastNonZero
}

/** 当前相位名；没有潮汐返回 null */
export function tidePhaseNameAt(tide: TideDef | null, t: number): string | null {
  const idx = tidePhaseIndexAt(tide, t)
  return idx < 0 ? null : tide!.phases[idx]?.name ?? null
}

// ---------------------------------------------------------------- 建局

export interface CreateGameOptions {
  unlocks?: GameState['unlocks']
  /**
   * T10.2：进关即冻结，等玩家按「部署完毕」。
   * 真正从选关进游戏的界面传 true；无头测试 / 旧调用缺省 false，
   * 这样已有的模拟测试仍然从第 0 秒直接开跑。
   */
  deploy?: boolean
  /**
   * T10.0.06：新嵌套结构（天 → 潮 → 波 → 批）。
   * **只要它存在就优先于旧的 `planWaves`** —— 排程已经是唯一真源，
   * `SpawnPlan` 只负责「刷怪格在哪些组里」。
   */
  schedule?: ScheduleDef
  /** 与 schedule 配套的刷怪组（批次里的 `groups` 用它解析成格子） */
  groups?: ScheduleGroupDef[]
  /**
   * T11α-b：采集掷骰的种子。缺省固定值 → 同参数的两局完全可复现；
   * 想要不同采样，测试和工具显式传不同 seed。
   */
  seed?: number
}

/**
 * T10.0.10b：本关覆盖升级造价（空 = 继承全局）。
 *
 * 键名沿用调试中心 `levels[code]` 的自由键空间：
 *   `upgrade.levelCost.N` / `upgrade.anchorCost.N`（N = 当前等级）。
 * 全局值由 `applyUpgradesTunables` 套在 cfg.upgrades 上，这里只盖本关那一层。
 */
function applyLevelUpgradeOverrides(upgrades: UpgradesData, code: string): UpgradesData {
  const row = getRuntimeTunables().levels[code]
  if (!row) return upgrades
  let levelCost = upgrades.levelCost
  let anchorCost = upgrades.anchorCost
  let changed = false
  for (const [key, value] of Object.entries(row)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    const m = /^upgrade\.(levelCost|anchorCost)\.(\d+)$/.exec(key)
    if (!m) continue
    const i = Number(m[2])
    if (m[1] === 'levelCost') {
      if (!levelCost) levelCost = []
      else if (!changed || levelCost === upgrades.levelCost) levelCost = [...levelCost]
      levelCost[i] = value
    } else {
      if (!anchorCost) anchorCost = []
      else if (!changed || anchorCost === upgrades.anchorCost) anchorCost = [...anchorCost]
      anchorCost[i] = value
    }
    changed = true
  }
  return changed ? { ...upgrades, levelCost, anchorCost } : upgrades
}

export function createGame(
  cfg: GameConfig,
  customMap?: MapData,
  planWaves?: PlanWaveRuntime[],
  balance?: BalanceConfig,
  opts?: CreateGameOptions,
): GameState {
  // T10.0.10b：本关造价覆盖只作用于这一局，不改全局、不改关卡数据。
  cfg = { ...cfg, upgrades: applyLevelUpgradeOverrides(cfg.upgrades, cfg.level.code) }
  // T11β-d：全空关卡不套地区样板地图
  const base = cfg.level.emptyMap === true ? buildEmptyMap(cfg.region) : buildDefaultMap(cfg.region)
  const tiles = customMap ? Uint8Array.from(customMap.tiles) : base.tiles
  const dirt = customMap ? Float64Array.from(customMap.dirt) : base.dirt
  const spawns = customMap ? [...customMap.spawns] : [...base.spawns]
  const anchorCell = customMap ? customMap.anchorCell : base.anchorCell
  const balanceCfg = balance ?? emptyBalance()
  // T5 G4：全局项只在开局时生效（-1 = 无限；缺省 = 关卡默认）
  const globalMax = balanceCfg.globals?.anchorMax
  const maxIntegrity = typeof globalMax === 'number' ? Math.round(globalMax) : cfg.region.integrity
  // T10.1：起始序流三级覆盖 —— 本关（调试中心）> 全局经济 > 旧属性面板 > 关卡默认
  const tune = getRuntimeTunables()
  const tunedStart = levelStartEnergy(tune, cfg.level.code)
  const globalStart = economyStartEnergy(tune)
  const baseEnergy =
    typeof tunedStart === 'number'
      ? tunedStart
      : typeof globalStart === 'number'
        ? globalStart
        : typeof balanceCfg.globals?.startEnergy === 'number'
          ? balanceCfg.globals.startEnergy
          : cfg.region.startEnergy

  const waves = cfg.level.spawn
  // T10.0.06：ScheduleDef 是唯一真源；只有它不存在时才退回旧的 planWaves / level.spawn。
  const explicitSchedule = opts?.schedule ?? cfg.level.schedule ?? null
  const schedule = explicitSchedule && explicitSchedule.days.length > 0 ? explicitSchedule : null
  const scheduleGroups = schedule ? (opts?.groups ?? []) : []
  // T10.0.04：有按天潮表就先用第一天的；否则走旧口径。
  // 两者都经过 normalizeTide：旧两段表会补成 潮前 → 涨潮 → 满潮 → 退潮。
  const dayTables = levelDayPhases(cfg.level)
  const days = schedule
    ? Math.max(1, schedule.days.length)
    : Math.max(1, Math.floor(cfg.level.days ?? 1), dayTables?.length ?? 0)
  const tide = schedule
    ? normalizeTide(tideDefFromDay(schedule.days[0]!))
    : normalizeTide(
        dayTables && dayTables.length > 0
          ? tideDefFromPhases(dayTables[0]!)
          : cfg.level.tide,
      )
  const cols = customMap?.cols ?? cfg.region.cols
  const rows = customMap?.rows ?? cfg.region.rows
  // T11α：关卡自带的样板矿格。只在**没有自定义地图**时铺，
  // 且只许铺在普通地块上 —— 绝不覆盖路面 / 刷怪点 / 序锚。
  // 铺矿格顺手清掉污浊，否则「可建」会被 dirt > 0.001 拦掉。
  if (!customMap && cfg.level.extraTiles) {
    for (const t of cfg.level.extraTiles) {
      if (!Number.isInteger(t.x) || !Number.isInteger(t.y)) continue
      if (t.x < 0 || t.y < 0 || t.x >= cols || t.y >= rows) continue
      if (t.tile !== TILE_ORE && t.tile !== TILE_VEIN) continue
      const i = t.y * cols + t.x
      if (tiles[i] !== TILE_NORMAL) continue
      tiles[i] = t.tile
      dirt[i] = 0
    }
  }
  const anchor = cellCenterOf(anchorCell, cols, cfg.region.cell)
  // T4：图模型 + 代价场（本版单层，weights 全 0）
  const grid = makeGrid(tiles, cols, rows)
  const baseCost = getCostField(
    grid,
    anchorCell,
    null,
    { threat: 0, wind: 0 },
    null,
    `base|${cols}x${rows}|${anchorCell}`,
  )

  const state: GameState = {
    cfg,
    unlocks: opts?.unlocks,
    balance: balanceCfg,
    /** T11α：开局资源都是 0；T11α-b 起由资源塔按间隔采集 */
    stock: { ore: 0, rare: 0 },
    oreSeed: typeof opts?.seed === 'number' && Number.isFinite(opts.seed) ? opts.seed >>> 0 : 0x5eed1234,
    oreRolls: 0,
    /** T8：局内库存从空开始（默认件不占库存） */
    upgrades: { stock: {}, stock6: Object.create(null), templates: [], lastTemplateId: null, templates6: [], lastTemplate6: null },
    cols,
    rows,
    cell: cfg.region.cell,
    grid,
    baseCost,
    cost: baseCost,
    noInitialTower: customMap?.noInitialTower === true,
    ox: customMap?.ox ?? 0,
    oy: customMap?.oy ?? 0,
    clearance: buildClearance(tiles, cols, rows),
    breathT: -1,
    breathDone: false,
    breathSettle: false,
    routeSeq: 0,
    junctions: validJunctions(customMap?.junctions),
    tiles,
    dirt,
    dirtInitial: Float64Array.from(dirt),
    spawns,
    spawnCursor: 0,
    anchorCell,
    anchor,
    field: buildFlowField(tiles, cols, rows, null, anchorCell),
    baseField: buildFlowField(tiles, cols, rows, null, anchorCell),
    sinkInitial: SINK_INITIAL,
    sinkEntropy: SINK_INITIAL,
    waves: schedule ? [] : waves,
    planWaves: schedule ? flattenScheduleDay(schedule, 0, scheduleGroups) : (planWaves ?? []),
    schedule,
    scheduleGroups,
    tide,
    time: 0,
    day: 1,
    days,
    deployPending: opts?.deploy === true,
    retreating: false,
    retreatField: null,
    fallenTowers: [],
    visSpeed: 1,
    speedFactor: 1,
    realtime: false,
    phase: 'running',
    wavesStarted: 0,
    spawnQueue: [],
    integrity: maxIntegrity < 0 ? cfg.region.integrity : maxIntegrity,
    maxIntegrity,
    freezeT: 0,
    // T10.0.10b：起始序流写多少就是多少。难度只改血量 / 掉落，不再乘资源。
    energy: Math.round(baseEnergy),
    anchorLevel: 1,
    towers: [],
    enemies: [],
    projectiles: [],
    decals: [],
    blasts: [],
    oil: [],
    hitStopT: 0,
    hitStopCd: 0,
    stats: {
      kills: 0,
      anchorHits: 0,
      anchorDamage: 0,
      built: 0,
      fired: 0,
      earned: 0,
      spent: 0,
      towersLost: 0,
      pathLens: [],
      breathKills: 0,
      vanished: 0,
    },
    events: [],
    fx: [],
    sfx: [],
    nextId: 1,
    spawnedTypes: [],
    result: null,
  }

  const { stats, parts } = composeTower(cfg.parts)
  const [tx, ty] = cfg.region.initialTower
  if (!customMap?.noInitialTower && addTower(state, tx - state.ox, ty - state.oy, stats, parts)) {
    pushEvent(state, 'build', '你唤醒了一座沉睡的弹射塔')
  }
  rebuildField(state)
  pushEvent(state, 'start', '潮汐表已公开 · 撑到潮汐结束')

  return state
}

/**
 * T11α-b：资源塔的默认三根。
 *
 * 训练三根是 0 口 0 附槽，资源塔装上四件采集配件就没地方放；这里用制式三件
 * （各 2 口 + 1 附槽）当**通用结构件**，让资源塔一落地就有可装配的口。
 * 这三个 id 来自 `parts6.json`，改件名不改 id。
 */

/** 按塔型给默认装配：弹射塔仍是原来那三件训练件（数值/行为不动）。 */
export function defaultAssembleFor(type: TowerType): Assemble {
  return {roots:{...starterRoots(type)},tree:{},slots:{}}
}

function addTower(
  state: GameState,
  cx: number,
  cy: number,
  stats: Tower['stats'],
  parts: BuildInfo,
  type: TowerType = 'bolt',
  definitionId: string = type,
  buildPaid = 0,
): Tower | null {
  if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) return null
  const i = cy * state.cols + cx
  if (!isBuildableTile(state.tiles[i])) return null
  if (state.towers.some(t => t.cx === cx && t.cy === cy)) return null

  const data = state.cfg.upgrades
  const loadout = defaultLoadout(data)
  // T9.9.0：/god 下新建的塔直接顶满（已建塔由 forceMaxLevels 在开 god 时统一拉满）
  const level = state.godLevelIgnore ? maxLevelOf(data) : 1
  const eff = applyParts(tuneTowerStats(stats, definitionId), level, loadout, data)
  const tower: Tower = {
    id: state.nextId++,
    cx,
    cy,
    type,
    definitionId,
    buildPaid,
    aim: -Math.PI / 2,
    cooldown: 0,
    flash: 0,
    mineT: type === 'ore' ? tuneMineInterval(definitionId) : 0,
    minePulse: 0,
    minePulseRare: false,
    stats: eff,
    parts,
    loadout,
    level,
    xp: 0,
    mech: mergeMechanics(loadout, data),
    burstLeft: 0,
    burstT: 0,
    windup: 0,
    structure: state.godLevelIgnore ? GOD_MAX : eff.structure,
    maxStructure: state.godLevelIgnore ? GOD_MAX : eff.structure,
    kills: 0,
    hitFlash: 0,
    attackingCount: 0,
    assemble: defaultAssembleFor(type),
  }
  state.towers.push(tower)
  indexTower(state, tower)
  refitTower(state,tower,loadout)
  state.stats.built++
  // T8.1：新塔自动套用"最近使用的模板"（只套这座塔此刻装得上的槽；
  // 库存不够就整份不套，不留半套）
  autoApplyTemplate(state, tower)
  return tower
}

/** 地块数组的快速指纹：改一格就换值，代价场/路线缓存靠它失效 */
export function tilesHash(tiles: Uint8Array): number {
  let h = 2166136261
  for (let i = 0; i < tiles.length; i++) {
    h ^= tiles[i] + 1
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// ---------------------------------------------------------------- 流场

const navStates = new WeakMap<GameState, {
  ground: Nav
  solids: Uint8Array
  counters: Map<string, number>
}>()

interface TowerContact {
  kind: 'tower'
  id: number
  tower: Tower
  x: number
  y: number
  half: number
  halfSize: number
}

interface TowerEncounter {
  target: TowerContact
  forwardX: number
  forwardY: number
  touching: boolean
  extent: number
  side: number
  slip: number
  hits: number // Seed for individual angle variation.
}

interface TowerContactIndex {
  cells: Map<number, TowerContact>
  minX: number
  maxX: number
  minY: number
  maxY: number
}

const towerContacts = new WeakMap<GameState, TowerContactIndex>()
const towerEncounters = new WeakMap<Enemy, TowerEncounter>()
const clearedHunterTower = new WeakMap<Enemy, TowerContact>()
const towerRejoinLeg = new WeakMap<Enemy, number[]>()

function indexTower(state: GameState, tower: Tower): void {
  let index = towerContacts.get(state)
  if (!index) {
    index = { cells: new Map(), minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
    towerContacts.set(state, index)
  }
  const contacts = index.cells
  const cell = tower.cy * state.cols + tower.cx
  const { x, y } = cellCenter(tower.cx, tower.cy, state.cell)
  const halfSize = terrainOpen(state, cell) ? TOWER_SOLID : 0.5
  const half = state.cell * halfSize
  const old = contacts.get(cell)
  if (old?.tower !== tower || old.x !== x || old.y !== y || old.half !== half) {
    // The bounds may include a removed tower until the index is empty.
    // A loose bound only makes the exact sweep run more often.
    if (!contacts.size) {
      index.minX = index.maxX = x
      index.minY = index.maxY = y
    } else {
      index.minX = Math.min(index.minX, x)
      index.maxX = Math.max(index.maxX, x)
      index.minY = Math.min(index.minY, y)
      index.maxY = Math.max(index.maxY, y)
    }
    contacts.set(cell, { kind: 'tower', id: tower.id, tower, x, y, half, halfSize })
  }
}

/** 调试移除不退资源，也不留下可恢复的塔快照。 */
export function removeTowerFromBoard(state: GameState, tower: Tower): boolean {
  const index = state.towers.indexOf(tower)
  if (index < 0) return false
  state.towers.splice(index, 1)
  const cell = tower.cy * state.cols + tower.cx
  towerContacts.get(state)?.cells.delete(cell)
  return true
}
const enemyBuckets = new WeakMap<GameState, { time: number; bins: Map<number, Enemy[]> }>()

function enemiesInRange(state: GameState, x: number, y: number, radius: number): Enemy[] {
  let index = enemyBuckets.get(state)
  if (!index || index.time !== state.time) {
    const bins = new Map<number, Enemy[]>()
    for (const enemy of state.enemies) {
      const cx = Math.floor(enemy.x / state.cell)
      const cy = Math.floor(enemy.y / state.cell)
      const key = cy * state.cols + cx
      let bucket = bins.get(key)
      if (!bucket) bins.set(key, bucket = [])
      bucket.push(enemy)
    }
    index = { time: state.time, bins }
    enemyBuckets.set(state, index)
  }
  const minX = Math.floor((x - radius) / state.cell)
  const maxX = Math.floor((x + radius) / state.cell)
  const minY = Math.floor((y - radius) / state.cell)
  const maxY = Math.floor((y + radius) / state.cell)
  const candidates: Enemy[] = []
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) continue
      const bucket = index.bins.get(cy * state.cols + cx)
      if (bucket) candidates.push(...bucket)
    }
  }
  return candidates
}

/** 墙、污蚀等地形改动才更新流场。塔只更新独立的接触索引。 */
export function rebuildField(state: GameState): void {
  const old = navStates.get(state)
  const graph = createNavigation(state)
  const solids = Uint8Array.from(graph.terrain, pass => pass ? 0 : 1)
  for (const cell of graph.closed) solids[cell] = 1
  navStates.set(state, { ground: graph, solids, counters: old?.counters ?? new Map() })
  state.baseField = state.field = asFlowField(graph)
  const cost = Float32Array.from(graph.open.dist, d => d + 1)
  if (state.anchorCell >= 0) cost[state.anchorCell] = 0
  state.baseCost = state.cost = { cost, next: state.field.next, key: `nav|${tilesHash(graph.terrain)}` }

  // Terrain changes can alter the contact box on a road edge. Reuse unchanged entries
  // so enemies already touching a tower keep their encounter history.
  const contacts = towerContacts.get(state)?.cells
  if (contacts) {
    const live = new Set(state.towers)
    for (const [cell, { tower }] of contacts) {
      if (!live.has(tower) || cell !== tower.cy * state.cols + tower.cx) contacts.delete(cell)
    }
  }
  for (const tower of state.towers) indexTower(state, tower)

  for (const e of state.enemies) {
    const here = cellAtPos(state, e.x, e.y)
    const first = Math.max(0, e.pathIndex - 1)
    if (old && here >= 0 && Number.isFinite(graph.open.dist[here]) && first < e.path.length && graph.goals.has(e.path[e.path.length - 1])) {
      let i = first
      for (; i < e.path.length; i++) {
        const c = e.path[i]
        if (solids[c] !== 0 || (i > first && !navEdgeOpen(graph, e.path[i - 1], c))) break
      }
      if (i === e.path.length) continue
    }
    if (here >= 0 && old && old.ground.terrain[here] !== graph.terrain[here] && !graph.terrain[here]) {
      // An editor may replace the ground beneath an existing enemy. Never teleport through a wall.
      e.path = []
      e.pathIndex = 0
      continue
    }
    assignPath(state, e)
  }
}

function neighborsOf(state: GameState, cell: number): number[] {
  return cardinal(cell, state.cols, state.rows)
}

function terrainOpen(state: GameState, i: number): boolean {
  return i >= 0 && openTerrain(state.tiles[i], state.dirt[i])
}

function assignPath(state: GameState, e: Enemy): void {
  const nav = navStates.get(state)
  const here = cellAtPos(state, e.x, e.y)
  if (!nav) return
  e.cell = here
  const def = enemyDef(state, e.typeId)
  e.path = navigate(nav.ground, here, {
    vision: def.visionK ?? def.perceiveRadius ?? 4,
    near: (def.nearBias ?? 0) + (e.behavior === 'runner' ? 2 : 0),
    threat: 0,
    memory: e.memory,
    roll(at, exits) {
      const key = `${at}:${exits.join(',')}:${def.id}`
      const seq = nav.counters.get(key) ?? 0
      nav.counters.set(key, seq + 1)
      return ((seq + 0.5) * 0.6180339887498949) % 1
    },
  })
  e.pathIndex = e.path.length > 1 ? 1 : e.path.length
  if (e.path.length > 1) {
    const next = cellCenterOf(e.path[1], state.cols, state.cell)
    if (!freeSegment(state, e, next.x, next.y)) e.pathIndex = 0
  }
  e.stuckT = 0
}

/**
 * 碰撞箱半径：比视觉半径略大。
 * 画出来的五边形最远伸到 1.02r，这里再加 BODY_PAD_PX，实体才不会压出路面。
 */
export function bodyRadius(e: Enemy): number {
  return e.radius * 1.06 + BODY_PAD_PX
}

/**
 * 实心格对熵体的有效半宽（像素）。
 * 非路面占整格，塔由独立的接触检测处理。
 * 返回 0 表示这一格可以走。
 */
function solidHalf(state: GameState, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= state.cols || y >= state.rows) return state.cell * 0.5
  const i = y * state.cols + x
  const kind = navStates.get(state)?.solids[i] ?? (terrainOpen(state, i) ? 0 : 1)
  return kind === 0 ? 0 : state.cell * 0.5
}

/**
 * 把熵体推回路面内：圆 vs 实心格（AABB）的分离。
 * 这是 T4.0.1 的"碰撞箱"——身体绝不会压到路面外。
 * 两遍迭代，处理内凹拐角两堵墙同时顶住的情况。
 */
export function confineToRoad(state: GameState, e: Enemy): void {
  const contacts = towerContacts.get(state)?.cells
  const r = bodyRadius(e)
  const cell = state.cell
  for (let pass = 0; pass < 2; pass++) {
    const cx = Math.floor(e.x / cell)
    const cy = Math.floor(e.y / cell)
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        const half = solidHalf(state, x, y) || contacts?.get(y * state.cols + x)?.half || 0
        if (half <= 0) continue
        const bx0 = x * cell + (cell * 0.5 - half)
        const by0 = y * cell + (cell * 0.5 - half)
        pushOut(e, bx0, by0, bx0 + half * 2, by0 + half * 2, r)
      }
    }
  }
}

/** 圆心若与 AABB 相交，沿最短方向推出去 */
function pushOut(e: Enemy, bx0: number, by0: number, bx1: number, by1: number, r: number): void {
  const qx = clamp(e.x, bx0, bx1)
  const qy = clamp(e.y, by0, by1)
  const dx = e.x - qx
  const dy = e.y - qy
  const d2 = dx * dx + dy * dy
  if (d2 >= r * r) return
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2)
    const push = r - d
    e.x += (dx / d) * push
    e.y += (dy / d) * push
    return
  }
  // 圆心落在实心块里：往最近的一条边推
  const left = e.x - bx0
  const right = bx1 - e.x
  const up = e.y - by0
  const down = by1 - e.y
  const m = Math.min(left, right, up, down)
  if (m === left) e.x = bx0 - r
  else if (m === right) e.x = bx1 + r
  else if (m === up) e.y = by0 - r
  else e.y = by1 + r
}

function freeSegment(state: GameState, e: Enemy, x: number, y: number): boolean {
  return freeTerrainSegment(state, e.x, e.y, x, y, bodyRadius(e))
}

function freeTerrainSegment(state: GameState, ax: number, ay: number, x: number, y: number, r: number): boolean {
  const { cell: c, cols, rows } = state
  const solids = navStates.get(state)?.solids
  const minX = Math.floor((Math.min(ax, x) - r) / c), maxX = Math.floor((Math.max(ax, x) + r) / c)
  const minY = Math.floor((Math.min(ay, y) - r) / c), maxY = Math.floor((Math.max(ay, y) + r) / c)
  for (let gy = minY; gy <= maxY; gy++) {
    const row = gy * cols
    for (let gx = minX; gx <= maxX; gx++) {
      const kind = solids && gx >= 0 && gx < cols && gy >= 0 && gy < rows ? solids[row + gx] : undefined
      const half = kind === undefined ? solidHalf(state, gx, gy) : kind === 0 ? 0 : c * 0.5
      if (!half) continue
      if (segmentHitsBox(ax, ay, x, y, (gx + 0.5) * c, (gy + 0.5) * c, half, r)) return false
    }
  }
  return true
}

function touchesTower(x: number, y: number, contact: TowerContact, radius: number): boolean {
  const dx = Math.max(0, Math.abs(x - contact.x) - contact.half)
  const dy = Math.max(0, Math.abs(y - contact.y) - contact.half)
  return dx * dx + dy * dy <= radius * radius
}

/** Swept body test over the nearby tower index only. Reports the first contact. */
function sweepTowers(state: GameState, ax: number, ay: number, bx: number, by: number,
  radius: number, walking?: Enemy, approach?: TowerEncounter): boolean {
  const index = towerContacts.get(state)
  if (!index?.cells.size) return false
  if (walking && !approach && towerEncounters.has(walking)) return true
  const contacts = index.cells
  const c = state.cell
  const minX = Math.min(ax, bx), maxX = Math.max(ax, bx)
  const minY = Math.min(ay, by), maxY = Math.max(ay, by)
  const reach = radius + c * 0.5
  if (index.minX > maxX + reach || index.maxX < minX - reach ||
      index.minY > maxY + reach || index.maxY < minY - reach) return false
  const left = Math.max(0, Math.ceil((minX - reach) / c - 0.5))
  const right = Math.min(state.cols - 1, Math.floor((maxX + reach) / c - 0.5))
  const top = Math.max(0, Math.ceil((minY - reach) / c - 0.5))
  const bottom = Math.min(state.rows - 1, Math.floor((maxY + reach) / c - 0.5))
  let touched: TowerContact | undefined
  let fraction = 1
  for (let row = top; row <= bottom; row++) {
    for (let col = left; col <= right; col++) {
      const contact = contacts.get(row * state.cols + col)
      if (!contact) continue
      const margin = radius + contact.half
      if (contact.x < minX - margin || contact.x > maxX + margin ||
          contact.y < minY - margin || contact.y > maxY + margin) continue
      if (approach?.target === contact) {
        // A return ray already leaving the contact padding shouldn't register as a new hit.
        const nx = ax - clamp(ax, contact.x - contact.half, contact.x + contact.half)
        const ny = ay - clamp(ay, contact.y - contact.half, contact.y + contact.half)
        if (nx * nx + ny * ny >= (radius - CONTACT_PAD) ** 2 - 1e-8 &&
            nx * (bx - ax) + ny * (by - ay) >= 0) continue
      }
      const endTouches = touchesTower(bx, by, contact, radius)
      if (!endTouches && !segmentHitsBox(ax, ay, bx, by, contact.x, contact.y, contact.half, radius)) continue
      if (!walking) return true
      // Clip a stride that could enter the solid body or cross a whole rim.
      let at = 1
      if (!endTouches || touchesTower(bx, by, contact, radius - CONTACT_PAD) ||
          maxX - minX + maxY - minY > c * 0.12) {
        let lo = 0, hi = 1
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) * 0.5
          if (segmentHitsBox(ax, ay, ax + (bx - ax) * mid, ay + (by - ay) * mid,
            contact.x, contact.y, contact.half, radius)) hi = mid
          else lo = mid
        }
        at = lo
      }
      if (!touched || at < fraction) {
        touched = contact
        fraction = at
      }
    }
  }
  if (!touched || !walking) return false
  walking.x = ax + (bx - ax) * fraction
  walking.y = ay + (by - ay) * fraction
  if (approach?.target === touched && (approach.hits > 0 || walking.huntTower !== touched.id)) approach.touching = true
  else beginTowerEncounter(state, walking, touched, bx - ax, by - ay, true)
  return true
}

function moveEnemy(state: GameState, e: Enemy, dx: number, dy: number, walking = false, approach?: TowerEncounter): boolean {
  const x = e.x + dx, y = e.y + dy
  if ((dx === 0 && dy === 0) || !freeSegment(state, e, x, y)) return false
  if (walking) {
    // Contact stops the stride without triggering the stuck-route recovery.
    if (sweepTowers(state, e.x, e.y, x, y, bodyRadius(e) + CONTACT_PAD, e, approach)) return true
  } else if (sweepTowers(state, e.x, e.y, x, y, bodyRadius(e))) return false
  e.x = x
  e.y = y
  return true
}

/** Lock in the route leg at contact so returning from an offset cannot home in on the tower. */
function beginTowerEncounter(state: GameState, e: Enemy, target: TowerContact,
  dx: number, dy: number, touching: boolean): void {
  // A hunter can start a pursuit off the route. Once it touches the tower, use the route leg.
  if (touching) {
    const prev = e.path[e.pathIndex - 1], next = e.path[e.pathIndex]
    if (prev !== undefined && next !== undefined && next !== state.anchorCell && prev !== next) {
      dx = next % state.cols - prev % state.cols
      dy = Math.floor(next / state.cols) - Math.floor(prev / state.cols)
    }
  }
  if (dx === 0 && dy === 0) { dx = target.x - e.x; dy = target.y - e.y }
  const len = Math.hypot(dx, dy) || 1
  const forwardX = dx / len, forwardY = dy / len
  const extent = target.half * (Math.abs(forwardX) + Math.abs(forwardY)) + bodyRadius(e) + CONTACT_PAD
  const offset = (e.y - target.y) * forwardX - (e.x - target.x) * forwardY
  const trait = hashCell(e.id, target.id, 31)
  const side = Math.abs(offset) > 0.5 ? Math.sign(offset) : trait < 0.5 ? -1 : 1
  // A consistent side bias lets small angular changes accumulate. Vary the lateral
  // drift by individual and contact geometry while keeping each bounce shallow.
  const clearance = Math.max(0, extent - Math.abs(offset))
  const slip = clearance / (state.cell * RECOIL_PUSH) * (0.078 + hashCell(e.id, target.id, 67) * 0.077)
  towerRejoinLeg.delete(e)
  towerEncounters.set(e, { target, forwardX, forwardY, touching, extent, side, slip, hits: 0 })
  e.bumpT = 0
}

function towerRecoilAngle(state: GameState, e: Enemy, encounter: TowerEncounter): number {
  const { target, forwardX, forwardY, side, slip } = encounter
  const base = Math.atan2(-forwardY, -forwardX)
  const variation = hashCell(e.id, target.id, ++encounter.hits + 91)
  let bias = side * clamp(slip * (0.82 + variation * 0.36), 0.018, 0.43)
  if (e.behavior === 'runner') bias = side * (0.36 + variation * 0.16)
  else if (e.behavior === 'bloodthirsty') {
    const offset = (e.y - target.y) * forwardX - (e.x - target.x) * forwardY
    bias = clamp(-offset / (state.cell * RECOIL_PUSH) * 0.32 + (variation - 0.5) * 0.14, -0.18, 0.18)
  }
  const radius = bodyRadius(e)
  const travel = state.cell * RECOIL_PUSH
  // Walls and neighboring towers can cancel the angular drift. The radial fallback
  // still pushes a corner contact away from the collider if the route turns there.
  for (const angle of [base - bias, base - bias * 0.5, base,
    Math.atan2(e.y - target.y, e.x - target.x)]) {
    const x = e.x + Math.cos(angle) * travel, y = e.y + Math.sin(angle) * travel
    if (freeTerrainSegment(state, e.x, e.y, x, y, radius) &&
        !sweepTowers(state, e.x, e.y, x, y, radius)) return angle
  }
  return base
}

function endTowerEncounter(state: GameState, e: Enemy, encounter: TowerEncounter, passed: boolean): void {
  towerEncounters.delete(e)
  if (e.behavior === 'bloodthirsty') clearedHunterTower.set(e, encounter.target)
  e.huntTower = -1
  e.attacking = null
  e.bumpT = 0
  e.bumpK = 0
  e.bumpPhase = 0
  if (!passed || e.pathIndex >= e.path.length) return
  // Only advance waypoints on this leg that are physically behind us. The path
  // object and the following turn/fork remain the ones chosen before the encounter.
  const { forwardX, forwardY } = encounter
  while (e.pathIndex < e.path.length) {
    const next = e.path[e.pathIndex]
    if (next === state.anchorCell || (e.pathIndex === e.path.length - 1 && !nextToAnchor(state, e.cell))) break
    const point = cellCenterOf(next, state.cols, state.cell)
    if ((e.x - point.x) * forwardX + (e.y - point.y) * forwardY < 0) break
    e.pathIndex++
    const after = e.path[e.pathIndex]
    if (after === undefined) break
    const turn = cellCenterOf(after, state.cols, state.cell)
    if (Math.abs((turn.x - point.x) * forwardY - (turn.y - point.y) * forwardX) > 0.01 ||
        (turn.x - point.x) * forwardX + (turn.y - point.y) * forwardY <= 0) break
  }
  e.stuckT = 0
  towerRejoinLeg.set(e, e.path)
}

function stepTowerEncounter(state: GameState, e: Enemy, dt: number): boolean {
  const encounter = towerEncounters.get(e)
  if (!encounter) return false
  const { target, forwardX, forwardY } = encounter
  if (towerContacts.get(state)?.cells.get(target.tower.cy * state.cols + target.tower.cx) !== target) {
    endTowerEncounter(state, e, encounter, false)
    return false
  }
  e.attacking = target.id
  e.bumpK = 0.35
  const interval = Math.max(0.05, e.attackInterval)
  const recoilTime = interval * RECOIL_RATIO
  if (e.bumpT > 0) {
    e.bumpPhase = 1
    e.bumpT = Math.max(0, e.bumpT - dt)
    recoilStep(state, e, Math.cos(e.bumpAng), Math.sin(e.bumpAng), state.cell * RECOIL_PUSH,
      recoilTime, e.bumpT / Math.max(0.05, recoilTime), dt)
  } else if (encounter.touching) {
    e.bumpPhase = 0
    // Knockback can move a waiting enemy out of the contact rim before its next bite.
    if (!touchesTower(e.x, e.y, target, bodyRadius(e) + CONTACT_PAD + 0.05)) {
      encounter.touching = false
    } else if (landBite(state, e, target, interval)) {
      e.bumpAng = towerRecoilAngle(state, e, encounter)
      e.bumpT = recoilTime
      encounter.touching = false
    }
  } else {
    e.bumpPhase = 0
    e.vx = forwardX
    e.vy = forwardY
    const stride = enemySpeed(e) * state.cell * dt * 1.15
    if (stride <= 0) return true
    if (!moveEnemy(state, e, forwardX * stride, forwardY * stride, true, encounter)) {
      // The original route can turn at a wall. Hand movement back to its follower.
      endTowerEncounter(state, e, encounter, false)
      return false
    }
    e.cell = cellAtPos(state, e.x, e.y)
    const active = towerEncounters.get(e)
    if (active === encounter && !encounter.touching) {
      const ahead = (e.x - target.x) * forwardX + (e.y - target.y) * forwardY
      if (ahead > encounter.extent) endTowerEncounter(state, e, encounter, true)
    }
  }
  e.cell = cellAtPos(state, e.x, e.y)
  return true
}

/** 噬塔游絮沿用旧版的相邻可达目标，查格子索引以免遍历全场的塔。 */
function acquireHunterTarget(state: GameState, e: Enemy): boolean {
  e.huntTower = -1
  const contacts = towerContacts.get(state)?.cells
  if (!contacts?.size) return false
  const here = cellAtPos(state, e.x, e.y)
  const nav = navStates.get(state)?.ground
  if (!nav || !Number.isFinite(nav.open.dist[here])) return false
  const cleared = clearedHunterTower.get(e)
  if (cleared && Math.hypot(e.x - cleared.x, e.y - cleared.y) > state.cell * 1.85) clearedHunterTower.delete(e)
  let chosen: TowerContact | undefined
  for (const cell of neighborsOf(state, here)) {
    const target = contacts.get(cell)
    if (!target || target === cleared || (chosen && target.id > chosen.id)) continue
    const dx = e.x - target.x, dy = e.y - target.y
    const d = Math.hypot(dx, dy) || 1
    const rim = target.half * d / (Math.max(Math.abs(dx), Math.abs(dy)) || 1) + bodyRadius(e) + CONTACT_PAD
    const x = target.x + dx / d * rim, y = target.y + dy / d * rim
    if (d > rim && (!freeSegment(state, e, x, y) || sweepTowers(state, e.x, e.y, x, y, bodyRadius(e)))) continue
    chosen = target
  }
  if (!chosen) return false
  e.huntTower = chosen.id
  beginTowerEncounter(state, e, chosen, chosen.x - e.x, chosen.y - e.y, false)
  return true
}

/** Follow a visible stretch of the route with individual lateral drift in open space. */
function plazaStep(state: GameState, e: Enemy, nav: Nav, dt: number): boolean {
  const here = cellAtPos(state, e.x, e.y)
  if (nav.surface[here] !== ROAD_PLAZA || nav.sectors[here] || !Number.isFinite(nav.open.dist[here])) return false
  // Keep the selected route as a local guide. Stop the free-steering horizon
  // before a fork, breach or contact approach so corridor following owns it.
  const c = state.cell
  let guide: number | undefined
  for (let i = e.pathIndex; i < e.path.length; i++) {
    const cell = e.path[i]
    if (nav.surface[cell] !== ROAD_PLAZA || nav.sectors[cell] || nav.goals.has(cell)) break
    const p = cellCenterOf(cell, state.cols, c)
    if (Math.hypot(p.x - e.x, p.y - e.y) > c * 8 || !freeSegment(state, e, p.x, p.y)) break
    guide = cell
  }
  if (guide === undefined) return false
  const target = cellCenterOf(guide, state.cols, c)
  const dx = target.x - e.x, dy = target.y - e.y
  const d = Math.hypot(dx, dy)
  if (d <= state.cell * 1.8) return false
  const ux = dx / d, uy = dy / d

  const def = enemyDef(state, e.typeId)
  const age = e.age * Math.sqrt(e.speed)
  const sway = 0.16 * Math.sin(age * 1.26 + e.wobble) + 0.07 * Math.sin(age * 0.51 - e.wobble)
  const sense = Math.atan(Math.abs(def.nearBias ?? 0))
  const spread = Math.min(1, (d / state.cell - 1.8) / 5)
  // Bias each enemy away from its spawn-to-guide bearing, tapering as it nears the guide.
  const start = cellCenterOf(e.recent[0] ?? here, state.cols, state.cell)
  const length = Math.hypot(target.x - start.x, target.y - start.y) || state.cell
  const cross = ((e.y - start.y) * (target.x - start.x) - (e.x - start.x) * (target.y - start.y)) / length
  const trim = Math.min(1, d / length)
  const desired = Math.sin(Math.PI * trim) * length * e.lane * 0.8
  const spacing = Math.tanh((desired - cross) / (state.cell * 1.4))
  const turn = (spacing * (0.69 - sense * 0.12) + sway) * spread
  const wanted = Math.atan2(uy, ux) + turn
  const heading = Math.atan2(e.vy, e.vx)
  const stride = enemySpeed(e) * state.cell * dt
  const angle = heading + clamp(normalizeAngle(wanted - heading), -MAX_TURN_RATE * dt, MAX_TURN_RATE * dt)
  for (const a of [angle, wanted, Math.atan2(uy, ux)]) {
    const vx = Math.cos(a), vy = Math.sin(a)
    if (vx * ux + vy * uy < 0.48 || !moveEnemy(state, e, vx * stride, vy * stride, true)) continue
    e.vx = vx
    e.vy = vy
    e.stuckT = 0
    const cell = cellAtPos(state, e.x, e.y)
    if (cell !== here) {
      e.cell = cell
      // Keep combat prediction and the corridor fallback usable at the next cell.
      const next = e.path.indexOf(cell, Math.max(0, e.pathIndex - 1))
      if (next >= 0) e.pathIndex = next + 1
      else if (!towerEncounters.has(e)) assignPath(state, e)
    }
    return true
  }
  return false
}

/** 朝下一格摆正朝向（出生/自救时用） */
function faceNextCell(state: GameState, e: Enemy): void {
  const next = e.path[Math.min(e.pathIndex, e.path.length - 1)]
  if (next === undefined) return
  const c = cellCenterOf(next, state.cols, state.cell)
  const dx = c.x - e.x
  const dy = c.y - e.y
  const d = Math.hypot(dx, dy)
  if (d < 1e-3) return
  e.vx = dx / d
  e.vy = dy / d
}

export function cellAtPos(state: GameState, x: number, y: number): number {
  const cx = Math.floor(x / state.cell)
  const cy = Math.floor(y / state.cell)
  if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) return -1
  return cy * state.cols + cx
}

// ---------------------------------------------------------------- 可建性

export function buildCheck(
  state: GameState,
  cx: number,
  cy: number,
  cost = state.cfg.region.towerCost,
  towerType: TowerType = 'bolt',
): { ok: boolean; reason: string } {
  if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) return { ok: false, reason: '' }
  if (state.phase === 'won' || state.phase === 'lost') return { ok: false, reason: '本区已定' }
  const i = cy * state.cols + cx
  const tile = state.tiles[i]
  if (tile === TILE_EMPTY) return { ok: false, reason: '这里不属于地图' }
  if (tile === TILE_SPAWN) return { ok: false, reason: '刷怪点上立不住' }
  if (tile === TILE_ANCHOR) return { ok: false, reason: '序锚所在' }
  if (tile === TILE_WALL) return { ok: false, reason: '墙体 · 立不住' }
  if (!isBuildableTile(tile)) return { ok: false, reason: '此处无立足之基' }
  // T11α-b：资源塔只吃矿产（7）/ 矿脉（8）；普通 / 路面一律拒绝，且不扣序流。
  if (towerType === 'ore' && tile !== TILE_ORE && tile !== TILE_VEIN) {
    return { ok: false, reason: '资源塔只能立在矿产或矿脉上' }
  }
  if (state.dirt[i] > 0.001) return { ok: false, reason: '污浊地块 · 不可建' }
  if (state.towers.some(t => t.cx === cx && t.cy === cy)) return { ok: false, reason: '此处已有塔' }
  const c = cellCenter(cx, cy, state.cell)
  const half = state.cell * TOWER_SOLID
  if (state.enemies.some(e => {
    const r = bodyRadius(e)
    const dx = Math.abs(e.x - c.x), dy = Math.abs(e.y - c.y)
    return (dx <= state.cell * 0.5 && dy <= state.cell * 0.5) ||
      (dx < half + r && dy < half + r &&
        Math.max(0, dx - half) ** 2 + Math.max(0, dy - half) ** 2 < r * r)
  })) {
    return { ok: false, reason: '熵体正占着这格' }
  }
  if (state.energy < cost) return { ok: false, reason: '序流不足' }
  return { ok: true, reason: '' }
}

/**
 * 放塔态下点一格：该退出放置态，还是留在里面。
 *
 * 纯判定 —— 不扣钱、不放塔、不写任何状态。界面拿这个结果决定顺序：
 * `exit: true` 的先退出放置，**再**执行该目标原本的动作（点序锚 / 点塔）；
 * `exit: false` 的留在放置态，只给一句为什么立不住。
 *
 * 为什么分得这么细：放塔是「弱模式」—— 点到别的东西就该干脆退出，
 * 不能像以前那样点序锚只弹一句「序锚所在」又不退，点了像没反应还骂人。
 */
export type PlaceClick =
  /** 地图外 / 空置格：退出放置，不弹提示、不做别的 */
  | { exit: true; action: 'outside' }
  /** 序锚格：退出放置，交给界面走「平时点序锚」那一套 */
  | { exit: true; action: 'anchor'; x: number; y: number }
  /** 已有弹射塔：退出放置，选中它 */
  | { exit: true; action: 'tower'; x: number; y: number }
  /** 地图内但立不住（墙 / 刷怪点 / 污浊 / 熵体占格 / 序流不足）：留在放置态 */
  | { exit: false; action: 'blocked'; reason: string }
  /** 可建：交给 placeTower */
  | { exit: false; action: 'place' }

/** 立不住的短提示：统一成「这里放不了（…）」，别把内部原因原样抛给玩家 */
function placeBlockedReason(tile: number, fallback: string): string {
  if (tile === TILE_SPAWN) return '这里放不了（刷怪点）'
  if (tile === TILE_WALL) return '这里放不了（墙体）'
  if (fallback === '污浊地块 · 不可建') return '这里放不了（污浊地块）'
  if (fallback === '熵体正占着这格') return '这里放不了（熵体占格）'
  return fallback || '这里放不了'
}

export function classifyPlaceClick(
  state: GameState,
  cx: number,
  cy: number,
  cost = state.cfg.region.towerCost,
  towerType: TowerType = 'bolt',
): PlaceClick {
  if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) return { exit: true, action: 'outside' }
  const i = cy * state.cols + cx
  // 空置格 = 地图外的洞（TILE_EMPTY），和点出地图边界一样处理
  if (state.tiles[i] === TILE_EMPTY) return { exit: true, action: 'outside' }
  const tower = towerAtCell(state, cx, cy)
  if (tower) return { exit: true, action: 'tower', x: cx, y: cy }
  if (state.tiles[i] === TILE_ANCHOR) return { exit: true, action: 'anchor', x: cx, y: cy }
  const check = buildCheck(state, cx, cy, cost, towerType)
  if (!check.ok) {
    return { exit: false, action: 'blocked', reason: placeBlockedReason(state.tiles[i], check.reason) }
  }
  return { exit: false, action: 'place' }
}

/**
 * 放一座塔。`def` 来自 `towers.json`：决定造价与三段零件；
 * 不传就用关卡默认（初始塔、旧测试）。
 */
export function placeTower(state: GameState, cx: number, cy: number, def?: TowerDef): boolean {
  const cost = def?.cost ?? state.cfg.region.towerCost
  const type: TowerType = def?.type ?? 'bolt'
  if (state.unlocks && !state.unlocks.towers.has(def?.id ?? type)) return false
  const check = buildCheck(state, cx, cy, cost, type)
  if (!check.ok) return false
  const info = def
    ? { baseId: def.baseId, launcherId: def.launcherId, projectileId: def.projectileId }
    : undefined
  const { stats, parts } = composeTower(state.cfg.parts, info)
  const t = addTower(state, cx, cy, stats, parts, type, def?.id ?? type, cost)
  if (!t) return false
  if (!state.godLevelIgnore) state.energy -= cost
  state.stats.spent += cost
  const c = cellCenter(cx, cy, state.cell)
  pushFx(state, { kind: 'build', x: c.x, y: c.y })
  pushSfx(state, { kind: 'build' })
  pushEvent(state, 'build', type === 'ore' ? '一座资源塔开始采集' : '一座弹射塔被唤醒')
  return true
}

export function towerAtCell(state: GameState, cx: number, cy: number): Tower | null {
  if (cx < 0 || cy < 0 || cx >= state.cols || cy >= state.rows) return null
  return towerContacts.get(state)?.cells.get(cy * state.cols + cx)?.tower ?? null
}

/** 已落地的塔随控制器即时更新，保留原本的结构比例。 */
export function refreshTowerStats(state: GameState): void {
  for (const tower of [...state.towers, ...state.fallenTowers]) {
    const previousInterval = tower.stats.interval
    const fallen = tower.structure <= 0
    refitTower(state, tower, tower.loadout)
    if (fallen) tower.structure = 0
    if (previousInterval > 0) tower.cooldown *= tower.stats.interval / previousInterval
  }
}

export function sellTower(state: GameState, towerId: number, withParts: boolean): { ok: boolean; refund: number; resources: PartCost } {
  const index = state.towers.findIndex(t => t.id === towerId && t.structure > 0)
  if (index < 0 || state.phase !== 'running') return { ok: false, refund: 0, resources: zeroPartCost() }
  const tower = state.towers[index]
  const buildPaid = tower.buildPaid ?? 0
  const paid = { ...zeroPartCost(), energy: buildPaid + (tower.upgradePaid ?? 0) }
  // T8 仓库记的是总拥有量，移除塔即释放占用。随塔出售时才从总量扣除。
  if (withParts) {
    const used = usedParts([tower.loadout])
    for (const [id, count] of Object.entries(used)) {
      const part = partById(state.cfg.upgrades, id)
      if (!part || part.isDefault) continue
      const n = Math.min(count, state.upgrades.stock[id] ?? 0)
      state.upgrades.stock[id] = Math.max(0, (state.upgrades.stock[id] ?? 0) - n)
      paid.energy += n * Math.max(0, part.craft.cost)
    }
  }
  const stock = copyPartStock6(state.upgrades.stock6)
  for (const [id, count] of partCounts6(tower.assemble)) {
    const prices = Array.from({ length: count }, (_, i) => tower.partsPaid6?.[id]?.[i] ?? zeroPartCost())
    if (withParts) for (const price of prices) addCost6(paid, price)
    else (stock[id] ??= []).push(...prices)
  }
  state.upgrades.stock6 = stock
  const resources = zeroPartCost()
  addCost6(resources, paid, 0.5)
  if (!state.godLevelIgnore) state.energy += resources.energy
  if (!state.godLevelIgnore) state.stock.ore += resources.ore
  if (!state.godLevelIgnore) state.stock.rare += resources.rare
  removeTowerFromBoard(state, tower)
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  pushFx(state, { kind: withParts ? 'sellAll' : 'sell', ...c, value: buildPaid })
  pushSfx(state, { kind: withParts ? 'sellAll' : 'sell' })
  pushEvent(state, 'sell', `${withParts ? '连配件出售' : '出售 · 配件入库'} · +${showCost6(resources)}`)
  return { ok: true, refund: resources.energy, resources }
}

export interface EquipResult {
  ok: boolean
  reason: string
  /** 装不上的原因是"还没造"（面板据此提供「造」按钮） */
  needCraft?: boolean
}

/** 按当前等级 + 新装配重算一座塔的数值与机制（结构完整度按比例保留） */
function refitTower(state: GameState, tower: Tower, loadout: Record<string, string>): void {
  const data = state.cfg.upgrades
  const base = tuneTowerStats(composeTower(state.cfg.parts, tower.parts).stats, tower.definitionId ?? tower.type ?? 'bolt')
  const eff = applyParts(base, tower.level, loadout, data)
  const ratio = tower.maxStructure > 0 ? tower.structure / tower.maxStructure : 1
  tower.loadout = loadout
  // T9.6 装配件也能给射程（配重抛臂等 charge.range）；
  // applyParts 只看 T8 loadout，这里把 mech6 的射程补在最后，别漏。
  // 58 号：散热片的 haste 走同一条路 —— 装填时间 ×mul（0.85 = 快一档）。
  const combat = combatAssembly(tower)
  tower.mech6 = combat.mech
  const rangeAdd = tower.mech6?.charge?.range ?? 0
  const hasteMul = tower.mech6?.haste?.mul ?? 1
  const mods = combat.mech.stats
  const multipliers = combat.mech.statsMul
  const stat = (key: keyof NonNullable<Mechanics['statsMul']>, base: number, min: number): number =>
    mods?.[key] === undefined && multipliers?.[key] === undefined ? base
      : Math.max(min, (base + (mods?.[key] ?? 0)) * (multipliers?.[key] ?? 1))
  tower.stats = {
    ...eff,
    damage: mods?.damage === undefined ? eff.damage : Math.max(0, eff.damage + mods.damage),
    range: stat('range', eff.range + rangeAdd, 0),
    interval: stat('interval', eff.interval, 0.05) * Math.max(0.05, hasteMul),
    armorPen: mods?.armorPen === undefined && multipliers?.armorPen === undefined ? eff.armorPen : stat('armorPen', eff.armorPen ?? 0, 0),
    projectileSpeed: stat('projectileSpeed', eff.projectileSpeed, 0.01),
    structure: stat('structure', eff.structure, 1),
  }
  // T9.12：targeting / fireWhen 不走 mergeMechObjects（它不是数值字段），
  // 旧 loadout 机制与 T9.6 装配机制各搬一次，保证换件后开关不丢。
  const legacyMech = mergeMechanics(loadout, data)
  tower.mech = carrySwitches(
    carrySwitches(mergeMechObjects(legacyMech, tower.mech6 ?? {}), legacyMech),
    tower.mech6 ?? {},
  )
  tower.maxStructure = state.godLevelIgnore ? GOD_MAX : tower.stats.structure
  tower.structure = state.godLevelIgnore ? GOD_MAX : Math.max(1, Math.min(tower.maxStructure, tower.maxStructure * ratio))
  // T11α-b：换上钻头/矿灯后，下一次采集不要等旧间隔走完。
  if (tower.type === 'ore') {
    const iv = oreMineIntervalOf(tower)
    tower.mineT = Math.min(tower.mineT > 0 ? tower.mineT : iv, iv)
  }
}

/** 库存还剩几件能装（全局，一件零件同时只能装在一座塔上） */
export function stockAvailable(state: GameState, partId: string): number {
  const used = usedParts(state.towers.map((t) => t.loadout))
  const part = partById(state.cfg.upgrades, partId)
  if (part?.isDefault) return Infinity
  return Math.max(0, (state.upgrades.stock[partId] ?? 0) - (used[partId] ?? 0))
}

/** 已经装在塔上的零件数（面板按它算"还剩几件"） */
export function stockUsed(state: GameState): Record<string, number> {
  return usedParts(state.towers.map((t) => t.loadout))
}

// ---------------------------------------------------------------- 模板（T8.1 §9）

export interface SaveTemplateResult {
  ok: boolean
  reason: string
  template?: LoadoutTemplate
}

/** 把一座塔当前的装配存成命名模板（最多 8 个；最近保存的会成为"新塔默认"） */
export function saveTemplate(
  state: GameState,
  towerId: number,
  name: string,
): SaveTemplateResult {
  const tower = state.towers.find((t) => t.id === towerId)
  if (!tower) return { ok: false, reason: '塔不在了' }
  const check = checkTemplateSave(state.upgrades.templates, name)
  if (!check.ok) return { ok: false, reason: check.reason }

  // 没有删除功能，按序编号就够唯一
  const template: LoadoutTemplate = {
    id: `tpl-${state.upgrades.templates.length + 1}`,
    name: name.trim(),
    loadout: { ...tower.loadout },
  }
  state.upgrades.templates.push(template)
  state.upgrades.lastTemplateId = template.id
  pushEvent(state, 'build', `存为模板「${template.name}」`)
  return { ok: true, reason: '', template }
}

export interface ApplyTemplateResult {
  ok: boolean
  reason: string
  /** 实际套了几座塔（失败时 0） */
  applied: number
  missing: { partId: string; name: string; count: number }[]
}

/** 同类塔 = 三段零件（基座 / 发射机构 / 弹射物）完全一致 */
function sameTowerKind(a: BuildInfo, b: BuildInfo): boolean {
  return a.baseId === b.baseId && a.launcherId === b.launcherId && a.projectileId === b.projectileId
}

/**
 * 把一份模板套到"跟这这座塔同类"的全部塔上。
 *
 * **整批成功或整批不动**：先 `planTemplateApply` 验完等级 + 库存，
 * 任何一座装不上或零件不够就返回缺口（"缺 3 件重箭头"），一座塔都不改。
 */
export function applyTemplateToTowers(
  state: GameState,
  templateId: string,
  sourceTowerId: number,
): ApplyTemplateResult {
  const template = state.upgrades.templates.find((t) => t.id === templateId)
  if (!template) return { ok: false, reason: '模板不在了', applied: 0, missing: [] }
  const source = state.towers.find((t) => t.id === sourceTowerId)
  if (!source) return { ok: false, reason: '塔不在了', applied: 0, missing: [] }

  const targets = state.towers.filter((t) => sameTowerKind(t.parts, source.parts))
  if (targets.length === 0) return { ok: false, reason: '没有同类塔', applied: 0, missing: [] }

  const plan = planTemplateApply(
    template,
    targets.map((t) => ({ id: t.id, level: t.level, loadout: t.loadout })),
    state.upgrades.stock,
    stockUsed(state),
    state.cfg.upgrades,
  )
  if (!plan.ok) return { ok: false, reason: plan.reason, applied: 0, missing: plan.missing }

  for (const tower of targets) {
    const next = plan.loadouts[tower.id]
    if (!next) continue
    refitTower(state, tower, next)
    const c = cellCenter(tower.cx, tower.cy, state.cell)
    pushFx(state, { kind: 'build', x: c.x, y: c.y })
    // 模板套完也让每座塔当场打一发：一眼看出"这一批现在长什么样"
    fireTrial(state, tower)
  }
  state.upgrades.lastTemplateId = template.id
  pushEvent(state, 'build', `模板「${template.name}」套到 ${targets.length} 座同类塔`)
  return { ok: true, reason: '', applied: targets.length, missing: [] }
}

/**
 * 模板的库存检查：这份 `fit` 要几件、`current` 上现在占着几件。
 * 只算非默认件（默认件不占库存）。
 */
function templateStockOk(
  state: GameState,
  current: Record<string, string>,
  fit: Record<string, string>,
): boolean {
  const used = stockUsed(state)
  const demand: Record<string, number> = {}
  const freed: Record<string, number> = {}
  for (const partId of Object.values(fit)) {
    const part = partById(state.cfg.upgrades, partId)
    if (part && !part.isDefault) demand[partId] = (demand[partId] ?? 0) + 1
  }
  for (const partId of Object.values(current)) {
    const part = partById(state.cfg.upgrades, partId)
    if (part && !part.isDefault) freed[partId] = (freed[partId] ?? 0) + 1
  }
  for (const [partId, need] of Object.entries(demand)) {
    const available =
      (state.upgrades.stock[partId] ?? 0) - ((used[partId] ?? 0) - (freed[partId] ?? 0))
    if (available < need) return false
  }
  return true
}

/**
 * 新塔出生时会用的装配（**不产生副作用**）：放置预览与 `addTower` 共用同一套判断，
 * 免得"预览圈按模板算、实际塔因为缺件退回默认"。
 */
export function newTowerLoadout(state: GameState, level = 1): Record<string, string> {
  const fallback = defaultLoadout(state.cfg.upgrades)
  const id = state.upgrades.lastTemplateId
  if (!id) return fallback
  const template = state.upgrades.templates.find((t) => t.id === id)
  if (!template) return fallback
  const fit = templateFitForLevel(template, level, state.cfg.upgrades)
  if (!fit) return fallback
  return templateStockOk(state, fallback, fit.loadout) ? fit.loadout : fallback
}

/**
 * 新塔出生时自动套最近模板（T8.1 §9）。
 *
 * 只套这座塔此刻**装得上**的槽（Lv1 只有主干），库存不够就整份不套。
 * 返回 true = 真的套上了（调用方不需要再处理）。
 */
export function autoApplyTemplate(state: GameState, tower: Tower): boolean {
  const id = state.upgrades.lastTemplateId
  if (!id) return false
  const template = state.upgrades.templates.find((t) => t.id === id)
  if (!template) return false
  const fit = templateFitForLevel(template, tower.level, state.cfg.upgrades)
  if (!fit) return false
  if (!templateStockOk(state, tower.loadout, fit.loadout)) return false

  refitTower(state, tower, fit.loadout)
  pushEvent(state, 'build', `新塔套用模板「${template.name}」`)
  return true
}


export interface SaveTpl6Result {
  ok: boolean
  reason: string
  templateId?: string
}

/**
 * T9.6：把这座塔的整棵树存成命名模板（三根 + 树上的口 + 附槽，一起存）。
 * 和旧 `saveTemplate` 的区别：存的是 `tower.assemble`（树），不是 `tower.loadout`（平表）。
 */
export function saveTowerTemplate6(state: GameState, towerId: number, name: string): SaveTpl6Result {
  const tower = state.towers.find((t) => t.id === towerId)
  if (!tower) return { ok: false, reason: '塔不在了' }
  const r = saveTemplate6(state.upgrades.templates6, name, tower.assemble ?? defaultAssembleFor(tower.type))
  if (!r.ok || !r.template) return { ok: false, reason: r.reason }
  state.upgrades.templates6.push(r.template)
  state.upgrades.lastTemplate6 = r.template.id
  pushEvent(state, 'build', `存为模板「${r.template.name}」`)
  return { ok: true, reason: '', templateId: r.template.id }
}

export interface ApplyTpl6Result {
  ok: boolean
  reason: string
  applied: number
}

/**
 * 把 T9.6 模板套到"同类塔"上。**T9.6 只有一种塔（弹射塔）**，所以同类 = 场上每一座塔。
 *
 * 每座塔按自己的等级裁掉装不上的深层（Lv4 存的树套到 Lv1 的塔，只留三根）；
 * **整批先验后写**：任何一座建不起来就一座都不动，不留半套。
 */
export function applyTowerTemplate6(
  state: GameState,
  templateId: string,
  sourceTowerId: number,
  table: PartTable,
): ApplyTpl6Result {
  const tpl = state.upgrades.templates6.find((t) => t.id === templateId)
  if (!tpl) return { ok: false, reason: '模板不在了', applied: 0 }
  if (!state.towers.some((t) => t.id === sourceTowerId)) return { ok: false, reason: '塔不在了', applied: 0 }
  if (state.towers.length === 0) return { ok: false, reason: '场上没有塔', applied: 0 }

  // T9.9.7：星级不够的件跳过（fitAsm6 已裁掉），跳过的件数最后写进回执。
  // T11α-b：模板只套「同类塔」——塔型不同的直接跳过，避免资源塔配件落到弹射塔上。
  const source = state.towers.find((t) => t.id === sourceTowerId)!
  const sameType = state.towers.filter((t) => t.type === source.type)
  if (sameType.length === 0) return { ok: false, reason: '没有同类塔', applied: 0 }
  const plans: { tower: Tower; asm: Assemble; skipped: number }[] = []
  for (const t of sameType) {
    const fit = fitAsm6(tpl.asm, t.level, table, t.type)
    const check = checkAsm6(fit.asm, table, t.type)
    if (!check.ok) return { ok: false, reason: check.reason, applied: 0 }
    plans.push({ tower: t, asm: fit.asm, skipped: fit.skipped })
  }
  const skipped = plans.reduce((n, p) => n + p.skipped, 0)

  const applied = applyAssemblyBatch6(state,plans,table)
  if (!applied.ok) return {...applied, applied:0}
  for (const {tower} of plans) pushFx(state,{kind:'build',...cellCenter(tower.cx,tower.cy,state.cell)})
  state.upgrades.lastTemplate6 = tpl.id
  pushEvent(state, 'build', `模板「${tpl.name}」套到 ${plans.length} 座塔`)
  return {
    ok: true,
    reason: skipped > 0 ? `跳过 ${skipped} 件（星级不够或塔型不符）` : '',
    applied: plans.length,
  }
}

/**
 * T9.9.0：升级序锚（R / 顶栏按钮 / 点序锚格）。
 *
 * 序锚等级是塔等级的前置门槛：塔最多升到锚的等级。
 * 血量不随等级变化（Terry 没要求，别自己加）。
 */
export function upgradeAnchorLevel(state: GameState): { ok: boolean; reason: string } {
  const maxLevel = maxLevelOf(state.cfg.upgrades)
  if (state.anchorLevel >= maxLevel) return { ok: false, reason: '已满级' }
  const cost = costAt(state.cfg.upgrades.anchorCost, state.anchorLevel)
  if (state.energy < cost) {
    return { ok: false, reason: `序流不足（差 ${Math.ceil(cost - state.energy)}）` }
  }
  if (!state.godLevelIgnore) state.energy -= cost
  state.anchorLevel += 1
  // 特效本体由外观那一单接；本单只保证事件在这里发出。
  pushFx(state, { kind: 'levelUp', x: state.anchor.x, y: state.anchor.y, lv: state.anchorLevel })
  pushSfx(state, { kind: 'upgrade' })
  pushEvent(state, 'level', `序锚升到 Lv${state.anchorLevel}`)
  return { ok: true, reason: '' }
}

/**
 * T9.9.0：/god 开启那一刻把全部塔与序锚顶到 maxLevel。
 *
 * **只在开关处调一次**，不要每帧检查；/god off 不回退。
 */
const GOD_MAX = 2 ** 31 - 1

export function setGodMode(state: GameState, enabled: boolean): void {
  if (enabled) {
    state.godPrevious ??= { energy: state.energy, ...state.stock, maxIntegrity: state.maxIntegrity, stock: { ...state.upgrades.stock } }
    state.godLevelIgnore = true
    forceMaxLevels(state)
    state.energy = state.stock.ore = state.stock.rare = GOD_MAX
    state.integrity = state.maxIntegrity = GOD_MAX
    for (const tower of state.towers) tower.structure = tower.maxStructure = GOD_MAX
    for (const part of state.cfg.upgrades.parts) state.upgrades.stock[part.id] = GOD_MAX
  } else if (state.godPrevious) {
    const previous = state.godPrevious
    state.godPrevious = undefined
    state.godLevelIgnore = false
    state.energy = previous.energy
    state.stock.ore = previous.ore
    state.stock.rare = previous.rare
    state.upgrades.stock = previous.stock
    state.maxIntegrity = previous.maxIntegrity
    state.integrity = previous.maxIntegrity < 0 ? Math.max(1, state.cfg.region.integrity) : previous.maxIntegrity
    for (const tower of [...state.towers, ...state.fallenTowers]) tower.structure = tower.maxStructure = tower.stats.structure
  }
}

export function forceMaxLevels(state: GameState): void {
  const maxLevel = maxLevelOf(state.cfg.upgrades)
  const anchorChanged = state.anchorLevel < maxLevel
  state.anchorLevel = maxLevel
  for (const tower of state.towers) {
    if (tower.level >= maxLevel) continue
    tower.level = maxLevel
    refitTower(state, tower, tower.loadout)
    const c = cellCenter(tower.cx, tower.cy, state.cell)
    pushFx(state, { kind: 'levelUp', x: c.x, y: c.y, lv: tower.level })
  }
  if (anchorChanged) pushEvent(state, 'level', `序锚升到 Lv${maxLevel}`)
}

/** T9.5.4：玩家手动升级（Q）；等级上限读 upgrades.json 的 maxLevel；造价走 levelCost */
export function upgradeTowerLevel(state: GameState, towerId: number): { ok: boolean; reason: string } {
  const tower = state.towers.find((t) => t.id === towerId)
  if (!tower) return { ok: false, reason: '没有这座塔' }
  if (tower.structure <= 0) return { ok: false, reason: '这座塔已被遗忘' }
  const maxLevel = maxLevelOf(state.cfg.upgrades)
  // 满级提示优先：别让满级塔先看到"序锚等级不足"
  if (tower.level >= maxLevel) return { ok: false, reason: '已满级' }
  // T9.9.0：塔等级被序锚卡住（锚 Lv1 时塔不能升 2）
  if (tower.level >= state.anchorLevel) {
    return { ok: false, reason: `序锚等级不足（锚 Lv${state.anchorLevel}）` }
  }
  const cost = costAt(state.cfg.upgrades.levelCost, tower.level)
  if (state.energy < cost) return { ok: false, reason: `序流不足（差 ${Math.ceil(cost - state.energy)}）` }
  const before = maxDepthForLevel(tower.level, maxLevel)
  if (!state.godLevelIgnore) state.energy -= cost
  tower.upgradePaid = (tower.upgradePaid ?? 0) + cost
  state.stats.spent += cost
  tower.level += 1
  refitTower(state, tower, tower.loadout)
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  pushFx(state, { kind: 'levelUp', x: c.x, y: c.y, lv: tower.level })
  pushSfx(state, { kind: 'upgrade' })
  // 一条就够，别连发两条。只报"规则上限变了"，不报"树长深了" ——
  // 树到底长没长取决于装着的件有没有口：默认三件全是封口件，以前这里会连发
  // 三条"树长深了一层"，而树上纹丝不动（2026-11-08 Terry 实测）。
  if (maxDepthForLevel(tower.level, maxLevel) > before) {
    pushEvent(state, 'level', `升到 Lv${tower.level} · 层数上限第 ${maxDepthForLevel(tower.level, maxLevel)} 层（树上要有对应的口才用得上）`)
  } else {
    pushEvent(state, 'level', `弹射塔升到 Lv${tower.level}`)
  }
  return { ok: true, reason: '' }
}

export interface MigrateReport {
  ok: boolean
  reason: string
  /** T9.1 不再折算旧件；恒为 0（接口保留给旧调用方） */
  refund: number
  /** 参与折算的旧件 id（T9.1 恒为空） */
  refunded: string[]
}

/**
 * T9.1：把一份旧装配读进自由组合。
 *
 * 旧 6 槽与维度树没有对应关系，**不做兼容映射**：认不出的键直接丢弃，
 * 三棵树补默认起点件；不退款、不退回库存。规则见 `migrateLoadout`。
 */
export function adoptLegacyLoadout(
  state: GameState,
  towerId: number,
  raw: unknown,
): MigrateReport {
  const t = state.towers.find((x) => x.id === towerId)
  if (!t) return { ok: false, reason: '塔不在了', refund: 0, refunded: [] }
  const data = state.cfg.upgrades
  const migrated = migrateLoadout(raw, data)
  const next = pruneLoadout(migrated.loadout, t.level, data)
  refitTower(state, t, next)

  if (!state.godLevelIgnore) state.energy += migrated.refund
  state.stats.earned += migrated.refund
  const c = cellCenter(t.cx, t.cy, state.cell)
  pushFx(state, { kind: 'build', x: c.x, y: c.y })
  if (migrated.refund > 0) {
    pushEvent(state, 'migrate', `${migrated.refund} 序流（旧件折算）`)
  } else {
    pushEvent(state, 'migrate', '旧档装配已迁移')
  }
  return { ok: true, reason: '', refund: migrated.refund, refunded: migrated.refunded }
}

/**
 * T8：往槽里装 / 换 / 拆一件零件（partId 传 null = 拆下来放回库存）。
 *
 * 口径（规格 §8 / Terry 拍板）：
 *   · 库存全局，一件零件同时只能装在一座塔上
 *   · 拆回库存，不损耗、不返还
 *   · 默认件不占库存
 */
export function equipTower(
  state: GameState,
  towerId: number,
  key: string,
  partId: string | null,
): EquipResult {
  const t = state.towers.find((x) => x.id === towerId)
  if (!t) return { ok: false, reason: '塔不在了' }
  const data = state.cfg.upgrades
  if (partId !== null) {
    if (t.loadout[key] === partId) return { ok: true, reason: '' }
    const check = checkPart(partId, key, {
      data,
      level: t.level,
      loadout: t.loadout,
      god: state.godLevelIgnore,
      stock: state.upgrades.stock,
      used: stockUsed(state),
    })
    if (!check.ok) return { ok: false, reason: check.reason, needCraft: check.needCraft }
  } else if (!(key in t.loadout)) {
    return { ok: false, reason: '这个位置本来就是空的' }
  }

  const next = setSlot(t.loadout, key, partId, t.level, data)
  const same =
    Object.keys(next).length === Object.keys(t.loadout).length &&
    Object.keys(next).every((k) => t.loadout[k] === next[k])
  if (same) return { ok: true, reason: '' }

  refitTower(state, t, next)
  const c = cellCenter(t.cx, t.cy, state.cell)
  pushFx(state, { kind: 'build', x: c.x, y: c.y })
  const name = partId ? partById(data, partId)?.name ?? partId : '空'
  const label = isRootKey(key) ? rootName(data, treeOfRootKey(key)) : axisName(data, key)
  pushEvent(state, 'build', `${label} · ${name}`)
  // 换完件当场试射一发（真弹道；面板开着时 0.1 倍速，看得见穿/炸/追）
  fireTrial(state, t)
  return { ok: true, reason: '' }
}

/**
 * T8：花序流造一件零件，进库存，然后装到指定塔上（规格 §8）。
 *
 * 先证明"造出来装得上"再扣钱：否则玩家花 80 序流造了件装不进去的东西。
 * 扣钱之后装不上（理论上不会发生）库存里那件仍然留着 —— 钱不退，件还在。
 */
export function craftPart(
  state: GameState,
  towerId: number,
  slotId: string,
  partId: string,
): EquipResult {
  const data = state.cfg.upgrades
  const part = partById(data, partId)
  if (!part) return { ok: false, reason: '没有这件零件' }
  if (part.isDefault) return equipTower(state, towerId, slotId, partId)
  const t = state.towers.find((x) => x.id === towerId)
  if (!t) return { ok: false, reason: '塔不在了' }

  const stock = state.upgrades.stock
  const probe = checkPart(partId, slotId, {
    data,
    level: t.level,
    loadout: t.loadout,
    stock: { ...stock, [partId]: (stock[partId] ?? 0) + 1 },
    used: stockUsed(state),
  })
  if (!probe.ok) return { ok: false, reason: probe.reason, needCraft: false }

  const buy = craftCheck(part, state.energy)
  if (!buy.ok) return { ok: false, reason: buy.reason, needCraft: true }

  if (!state.godLevelIgnore) state.energy -= part.craft.cost
  state.stats.spent += part.craft.cost
  stock[partId] = (stock[partId] ?? 0) + 1
  pushEvent(state, 'craft', `造出 ${part.name} · 序流 −${part.craft.cost}`)
  return equipTower(state, towerId, slotId, partId)
}

export function towerAtIndex(state: GameState, cell: number): Tower | null {
  if (cell < 0 || cell >= state.cols * state.rows) return null
  return towerContacts.get(state)?.cells.get(cell)?.tower ?? null
}

// ---------------------------------------------------------------- 主循环

export function stepGame(state: GameState, dt: number): void {
  if (state.phase === 'won' || state.phase === 'lost') return
  if (dt <= 0) return
  // T10.2：等「部署完毕」。和 /stop 一样是"世界冻结、界面不锁"，
  // 复用在 loop 层的 stopped 判断之外，这里再兜一层，保证所有调用方都生效。
  if (state.deployPending) return
  // 54 号 V11：重档命中顿帧 40ms —— 只停模拟，渲染照常（画面会"卡"一下）
  if (state.hitStopT > 0) {
    state.hitStopT = Math.max(0, state.hitStopT - dt)
    return
  }
  state.hitStopCd = Math.max(0, state.hitStopCd - dt)
  state.time += dt

  // T10.2：一天走完（退潮结束）
  if (state.tide && state.time >= state.tide.total) {
    if (state.day < state.days) {
      // 中间天数：不吐息、不结算，恢复结构后进入下一天的潮前
      endDay(state)
      return
    }
    if (!state.breathDone) startBreath(state)
  }

  // T10.2 / T10.0.07：进入退潮 → 只是"不再有新的熵体"，场上熵体照常走向序锚。
  // 退潮不是倒流：已经出场的熵体不改速度、不掉头、不被赦免，走到锚边照样啃。
  // 相位只认名字，所以旧关卡补齐出来的退潮、以及新关卡显式写的退潮都走同一条路。
  const phaseName = tidePhaseNameAt(state.tide, state.time)
  if (phaseName === TIDE_EBB && !state.retreating) beginRetreat(state)

  if (state.breathT >= 0) updateBreath(state, dt)

  // 潮前不刷怪；退潮不再有新怪（已排队的也清掉）
  if (phaseName !== TIDE_PRE && phaseName !== TIDE_EBB) {
    activateWaves(state)
    spawnDue(state)
  }
  updateTowers(state, dt)
  updateProjectiles(state, dt)
  // 58 号（延时引信）：弹丸落地后 0.5s 才炸 —— 这里走的是"引信"，不是弹丸
  updateBlasts(state, dt)
  updateOil(state, dt)
  // 冻结：熵体停在原地（塔照常开火，方便看清弹道与伤害）
  if (state.freezeT > 0) {
    state.freezeT = Math.max(0, state.freezeT - dt)
  } else {
    updateEnemies(state, dt)
  }
  checkPhase(state)
}

/** 拉响一次吐息（整关最后一次；中间天数不许调用） */
function startBreath(state: GameState): void {
  state.breathDone = true
  state.breathT = 0
  state.breathSettle = true
  pushSfx(state, { kind: 'breath' })
  pushEvent(state, 'breath', '序锚呼气 · 冲刷')
}

/**
 * T10.2：结束一天（只在还有下一天时调用）。
 *
 * 1. 清场：不再保留任何熵体 / 弹丸 / 引信
 * 2. 塔结构全恢复：活着的修满，被拆掉的按快照放回原位
 * 3. 序锚恢复：血量回满（等级保留，φ 是整关口径不清）
 * 4. 天数 +1，回到潮前，等「部署完毕」
 */
function endDay(state: GameState): void {
  state.enemies = []
  state.projectiles = []
  state.blasts = []
  state.spawnQueue = []
  loopingWaves.delete(state)
  state.retreating = false
  state.retreatField = null

  restoreStructures(state)
  restoreAnchor(state)

  state.day += 1
  if (state.schedule) {
    // T10.0.05：新结构每天用自己的 `tides`；第 N 天不是复制第 1 天。
    const idx = Math.min(state.day - 1, state.schedule.days.length - 1)
    const dayNode = state.schedule.days[idx]
    state.tide = dayNode ? normalizeTide(tideDefFromDay(dayNode)) : null
    state.planWaves = flattenScheduleDay(state.schedule, idx, state.scheduleGroups)
    state.waves = []
  } else {
    // T10.0.04：每天各自一张潮表；缺的那天沿用最后一张（旧关卡没有 dayPhases 就不动）。
    const dayTables = levelDayPhases(state.cfg.level)
    if (dayTables && dayTables.length > 0) {
      const raw = dayTables[Math.min(state.day - 1, dayTables.length - 1)] ?? dayTables[0]!
      state.tide = normalizeTide(tideDefFromPhases(raw))
    }
  }
  state.time = 0
  state.wavesStarted = 0
  state.spawnCursor = 0
  state.breathT = -1
  state.breathDone = false
  state.breathSettle = false
  state.deployPending = true
  rebuildField(state)
  pushEvent(state, 'day', `第 ${state.day} 天 · 潮前`)
}

/** 塔结构恢复：活着的修满；被拆掉的按快照放回（同格已重建则不重复放） */
function restoreStructures(state: GameState): void {
  for (const t of state.towers) {
    t.structure = t.maxStructure = state.godLevelIgnore ? GOD_MAX : t.maxStructure
    t.hitFlash = 0
    t.flash = 0
    t.cooldown = 0
    t.burstLeft = 0
    t.burstT = 0
    t.windup = 0
    t.attackingCount = 0
  }
  for (const lost of state.fallenTowers) {
    const occupied = state.towers.some((t) => t.cx === lost.cx && t.cy === lost.cy)
    if (occupied) continue
    const t = cloneTower(lost)
    t.id = state.nextId++
    t.structure = t.maxStructure = state.godLevelIgnore ? GOD_MAX : t.maxStructure
    state.towers.push(t)
  }
  state.fallenTowers = []
}

/** 序锚恢复：血量回满；等级 / φ 记录保留 */
function restoreAnchor(state: GameState): void {
  if (state.maxIntegrity >= 0) state.integrity = state.maxIntegrity
  else state.integrity = Math.max(1, state.integrity)
}

/** 深拷贝一座塔（被拆时留快照，跨天复原用） */
function cloneTower(t: Tower): Tower {
  return {
    ...t,
    stats: { ...t.stats },
    partsPaid6: t.partsPaid6 && copyPartStock6(t.partsPaid6),
    parts: { ...t.parts },
    loadout: { ...t.loadout },
    mech: { ...t.mech },
    mech6: t.mech6 ? { ...t.mech6 } : undefined,
    assemble: t.assemble
      ? {
          roots: { ...t.assemble.roots },
          tree: { ...t.assemble.tree },
          slots: Object.fromEntries(
            Object.entries(t.assemble.slots).map(([k, v]) => [k, [...v]]),
          ),
        }
      : undefined,
  }
}

/** 部署完毕：从「潮前」开始推进这一天 */
export function deploy(state: GameState): void {
  if (!state.deployPending) return
  state.deployPending = false
  pushEvent(state, 'deploy', `第 ${state.day} 天 · 开始`)
}

/**
 * T10.2 / T10.0.07：退潮开始。
 *
 * 退潮的含义只有一条：**不再有新的熵体**。所以这里只做两件事：
 *   1. 标记退潮，后面 `stepGame` 不再激活波次 / 生成新怪；
 *   2. 清掉已经排队的批次。
 *
 * 场上已有的熵体**什么都不改**：不排回程路、不掉头、不改速度、不赦免。
 * 它们继续沿自己的路走向序锚，走到就照常啃、照常扣血。
 *
 * `Enemy.retreatPath / retreatIndex` 与 `state.retreatField` 只作为旧字段保留，
 * 现在**没有任何代码写入或读取** —— 留在这里是为了旧存档 / 旧测试构造的对象
 * 不需要迁移，不代表还有倒流逻辑。别再往这两个字段上接新功能。
 */
function beginRetreat(state: GameState): void {
  state.retreating = true
  state.spawnQueue = []
  loopingWaves.delete(state)
  state.retreatField = null
  pushEvent(state, 'ebb', '退潮 · 海面落下去，不再有新的熵体')
}

/** 吐息：从锚心向外扩散，先崩解熵体，再把塔修满 */
function updateBreath(state: GameState, dt: number): void {
  // 吐息按**真实时间**推进：倍速 3 时它不该三倍速冲完（用户要求）。
  // dt 是模拟时间，除以倍率才是这一帧真实过去的秒数。
  const realDt = dt / Math.max(0.1, state.speedFactor)
  state.breathT += realDt
  const maxR = Math.hypot(state.cols * state.cell, state.rows * state.cell) + state.cell
  const r = Math.min(maxR, (state.breathT / 1.6) * maxR)

  const keep: Enemy[] = []
  for (const e of state.enemies) {
    if (Math.hypot(e.x - state.anchor.x, e.y - state.anchor.y) <= r) {
      state.sinkEntropy += e.entropy
      state.stats.breathKills++
      pushFx(state, { kind: 'dissolve', x: e.x, y: e.y })
    } else {
      keep.push(e)
    }
  }
  state.enemies = keep

  for (const t of state.towers) {
    const c = cellCenterOf(t.cy * state.cols + t.cx, state.cols, state.cell)
    if (Math.hypot(c.x - state.anchor.x, c.y - state.anchor.y) <= r && t.structure < t.maxStructure) {
      t.structure = t.maxStructure
      t.hitFlash = 0
      pushFx(state, { kind: 'repair', x: c.x, y: c.y })
    }
  }

  // 扫完全图 → 需要结算就当场判胜（"潮水退了"）
  if (state.breathSettle && state.breathT >= 1.6 && state.phase !== 'won' && state.phase !== 'lost') {
    state.phase = 'won'
    state.result = { won: true, phi: state.stats.anchorHits === 0 }
    state.spawnQueue = []
    state.projectiles = []
    state.blasts = []
    pushEvent(state, 'win', '潮水退了')
  }
}

/**
 * T10.1：波次结算奖励出口（默认 0 = 完全不影响现有经济）。
 * 目前模拟里没有「一波打完」的独立结算点，统一在每波涌来时发放。
 */
function grantWaveReward(state: GameState): void {
  const reward = waveReward()
  if (reward === 0) return
  if (!state.godLevelIgnore) state.energy += reward
  state.stats.earned += reward
}

function queuePlanBatch(state: GameState, b: PlanBatchRuntime, at: number, until = Infinity): void {
  const count = Math.max(1, Math.round(b.count * b.countMul))
  const gap = b.gap ?? 0
  for (let k = 0; k < count; k++) {
    const when = at + (b.mode === 'burst' ? (gap > 0 ? Math.floor(k / 6) * gap : 0) : k * (gap || 0.8))
    if (when >= until) break
    const type = b.mix && b.mix.length > 0 ? pickMix(b.mix, state.nextId + k) : b.enemy ?? 'mote'
    state.spawnQueue.push({ at: when, type, speedMul: b.speedMul, hpMul: b.hpMul, burst: b.mode === 'burst', spread: b.spread ?? 1.4, cells: b.cells })
  }
}

type LoopCursor = { wave: PlanWaveRuntime; round: number; announced: boolean; repeats: number[] }
const loopingWaves = new WeakMap<GameState, LoopCursor[]>()

/** 只处理已经到点的批次和轮次；内存不随总潮长或轮数预增长。 */
function advanceWaveLoop(state: GameState, cursor: LoopCursor): boolean {
  const { wave } = cursor
  const loop = wave.loop!
  while (true) {
    const start = wave.at + (loop.every ?? 0) * cursor.round
    if (start >= loop.until) return false
    if (start > state.time) return true
    const next = wave.at + (loop.every ?? 0) * (cursor.round + 1)
    // 若周期小到无法在当前时刻的浮点精度下推进，不进入死循环。
    const hasNext = next > start && next < loop.until
    const until = next > start ? Math.min(next, loop.until) : loop.until
    if (!cursor.announced) {
      grantWaveReward(state)
      pushEvent(state, 'wave', `${wave.label} 涌来`)
      cursor.announced = true
    }
    let waiting = false
    wave.batches.forEach((b, i) => {
      const first = start + Math.max(0, b.delay ?? 0)
      const period = loop.batchPeriods[i]
      while (Number.isFinite(cursor.repeats[i])) {
        const at = first + (period ?? 0) * cursor.repeats[i]
        if (at >= until) break
        if (at > state.time) { waiting = true; break }
        queuePlanBatch(state, b, at, until)
        const n = cursor.repeats[i] + 1
        cursor.repeats[i] = period !== undefined && first + period * n > at ? n : Infinity
      }
    })
    if (waiting) return true
    if (!hasNext) return false
    cursor.round++
    cursor.announced = false
    cursor.repeats.fill(0)
  }
}

function activateWaves(state: GameState): void {
  // T3.1：自定义刷怪方案（每组独立计时、每批从本组格里出）
  if (state.planWaves.length > 0) {
    const active = loopingWaves.get(state) ?? []
    let started = false
    while (state.wavesStarted < state.planWaves.length && state.time >= state.planWaves[state.wavesStarted].at) {
      const w = state.planWaves[state.wavesStarted]
      if (w.loop) {
        if (!state.retreating) active.push({ wave: w, round: 0, announced: false, repeats: w.batches.map(() => 0) })
      } else {
        for (const b of w.batches) queuePlanBatch(state, b, w.at + (b.delay ?? 0))
        grantWaveReward(state)
        pushEvent(state, 'wave', `${w.label} 涌来`)
      }
      state.wavesStarted++
      started = true
    }
    if (active.length > 0) {
      const before = state.spawnQueue.length
      let remaining = 0
      for (const cursor of active) {
        if (advanceWaveLoop(state, cursor)) active[remaining++] = cursor
      }
      active.length = remaining
      if (remaining > 0) loopingWaves.set(state, active)
      else loopingWaves.delete(state)
      started ||= state.spawnQueue.length !== before
    }
    if (started) state.spawnQueue.sort((a, b) => a.at - b.at)
    return
  }
  while (state.wavesStarted < state.waves.length && state.time >= state.waves[state.wavesStarted].at) {
    const wave = state.waves[state.wavesStarted]
    for (const g of wave.groups) {
      const count = Math.max(1, Math.round(g.count))
      if ((g.mode ?? 'stream') === 'burst') {
        // T3：一次涌出同一批；大组按 gap 分批（每批最多 8 只），别糊成一堵墙
        const at = wave.at + g.delay
        const gap = g.gap ?? 0
        for (let k = 0; k < count; k++) {
          state.spawnQueue.push({
            at: at + (gap > 0 ? Math.floor(k / 6) * gap : 0),
            type: g.enemy,
            speedMul: wave.speedMul ?? 1,
            burst: true,
            spread: g.spread ?? 1.4,
          })
        }
      } else {
        for (let k = 0; k < count; k++) {
          state.spawnQueue.push({
            at: wave.at + g.delay + k * g.interval,
            type: g.enemy,
            speedMul: wave.speedMul ?? 1,
          })
        }
      }
    }
    state.spawnQueue.sort((a, b) => a.at - b.at)
    grantWaveReward(state)
    state.wavesStarted++
    pushEvent(state, 'wave', `${wave.label} 涌来`)
  }
}

function spawnDue(state: GameState): void {
  while (state.spawnQueue.length > 0 && state.spawnQueue[0].at <= state.time) {
    const item = state.spawnQueue.shift()!
    const pickCell =
      item.cells && item.cells.length > 0
        ? item.cells[Math.floor(hashCell(state.nextId, 3, 7) * item.cells.length)]
        : undefined
    const burstCell = pickCell ?? state.spawns[state.spawnCursor % Math.max(1, state.spawns.length)]
    spawnEnemy(state, item.type, item.speedMul ?? 1, pickCell, item.spread, item.hpMul ?? 1)
    if (item.burst && burstCell !== undefined) {
      const c = cellCenterOf(burstCell, state.cols, state.cell)
      pushFx(state, { kind: 'surge', x: c.x, y: c.y })
    }
  }
}

function pickMix(mix: { enemy: string; weight: number }[], seed: number): string {
  const sum = mix.reduce((a, m) => a + Math.max(0, m.weight), 0) || 1
  let u = hashCell(seed, 11, 5) * sum
  for (const m of mix) {
    if (u <= Math.max(0, m.weight)) return m.enemy
    u -= Math.max(0, m.weight)
  }
  return mix[0]?.enemy ?? 'mote'
}

/** 出生时套一次调试覆盖层（只影响之后出生的熵体） */
export function enemyDef(state: GameState, id: string): EnemyDef {
  const raw = state.cfg.enemies.find((e) => e.id === id) ?? state.cfg.enemies[0]
  // T10.1：先套调试中心的属性覆盖，再套游戏属性控制器（后者在出生时读一次，下一局 / 下一只生效）
  return applyEnemyTunables(applyEnemyBalance(raw, state.balance), getRuntimeTunables())
}

export function concentration(state: GameState): number {
  return state.sinkEntropy / Math.max(1e-6, state.sinkInitial)
}

/** 井里塞得越满，长出来的东西越硬 */
export function hpMultiplier(state: GameState): number {
  return clamp(1 + 0.16 * (concentration(state) - 1), 0.9, 1.7)
}

function spawnEnemy(
  state: GameState,
  typeId: string,
  speedMul: number,
  atCell?: number,
  spread?: number,
  hpMul = 1,
): void {
  if (atCell === undefined && state.spawns.length === 0) return
  const def = enemyDef(state, typeId)
  const hpMulGlobal = state.balance.globals?.enemyHpMul ?? 1
  const hp = Math.round(
    def.hp * state.cfg.difficulty.enemyHp * hpMultiplier(state) * hpMul * hpMulGlobal,
  )
  let spawnCell: number
  if (atCell !== undefined && atCell >= 0 && atCell < state.tiles.length && terrainOpen(state, atCell)) {
    spawnCell = atCell
  } else {
    if (state.spawns.length === 0) return
    spawnCell = state.spawns[state.spawnCursor % state.spawns.length]
    state.spawnCursor++
  }
  const id = state.nextId++
  let pos = cellCenterOf(spawnCell, state.cols, state.cell)

  // T3 burst：在刷怪格周围按半径随机撒点，落点不在路面就退回刷怪格中心
  if (spread && spread > 0) {
    const ang = hashCell(id, 31, 7) * Math.PI * 2
    const rad = Math.sqrt(hashCell(id, 37, 11)) * spread * state.cell
    const px = pos.x + Math.cos(ang) * rad
    const py = pos.y + Math.sin(ang) * rad
    const pc = cellAtPos(state, px, py)
    if (pc >= 0 && terrainOpen(state, pc)) {
      pos = { x: px, y: py }
      spawnCell = pc
    } else {
      // 落点出界/非路面：退回最近的可走邻格，并在格内抖一下，别叠成一个点
      const nb = neighborsOf(state, spawnCell).filter(
        (n) => terrainOpen(state, n),
      )
      if (nb.length > 0) {
        const n = nb[Math.floor(hashCell(id, 41, 13) * nb.length)]
        const c = cellCenterOf(n, state.cols, state.cell)
        pos = {
          x: c.x + (hashCell(id, 43, 17) - 0.5) * state.cell * 0.5,
          y: c.y + (hashCell(id, 47, 19) - 0.5) * state.cell * 0.5,
        }
        spawnCell = n
      }
    }
  }

  const e: Enemy = {
    id,
    typeId: def.id,
    name: def.name,
    hp,
    maxHp: hp,
    speed: def.speed * speedMul,
    radius: def.radius,
    bounty: def.bounty,
    dps: def.dps,
    attackInterval: def.attackInterval > 0 ? def.attackInterval : 1,
    defense: def.defense ?? 0,
    traits: def.traits,
    color: def.color,
    core: def.core,
    cell: spawnCell,
    path: [],
    pathIndex: 1,
    vx: 0,
    vy: 0,
    lane: (hashCell(id, 7, 3) - 0.5) * 0.6,
    entropy: def.entropy ?? 0.35,
    memory: new Map(),
    routeIndex: -1,
    recent: [spawnCell],
    lockUntil: 0,
    fails: 0,
    x: pos.x,
    y: pos.y,
    wobble: (hashCell(id, 3, 5) - 0.5) * 6,
    hitFlash: 0,
    age: 0,
    attacking: null,
    attackFlash: 0,
    bumpPhase: 0,
    bumpT: 0,
    bumpAng: 0,
    bumpK: 0,
    // 出生时把"上次攻击"推到间隔之前：一贴上去就能立刻咬第一口（E3）
    hitAt: state.time - (def.attackInterval > 0 ? def.attackInterval : 1),
    stuckT: 0,
    slowT: 0,
    slowPct: 0,
    markT: 0,
    markBonus: 0,
    hitBy: -1,
    squashT: 0,
    squashAng: 0,
    netT: 0,
    netMax: 0,
    // T10.6：行为分支在出生时定死；感知半径换算成格（visionK 优先，旧字段兜底）
    behavior: def.behavior ?? 'normal',
    huntRadius: Math.max(1, def.visionK ?? def.perceiveRadius ?? 4),
    returnCell: -1,
  }
  // Keep burst offsets inside the selected cell by the full body radius.
  const margin = Math.max(0, state.cell / 2 - bodyRadius(e) - 0.001)
  const middle = cellCenterOf(spawnCell, state.cols, state.cell)
  e.x = clamp(e.x, middle.x - margin, middle.x + margin)
  e.y = clamp(e.y, middle.y - margin, middle.y + margin)
  state.enemies.push(e)
  assignPath(state, e)
  // 出生就摆正朝向；撞塔方位角第一次撞之前再按塔心方位定
  faceNextCell(state, e)
  e.bumpAng = Number.NaN
  state.stats.pathLens.push(e.path.length)
  if (!state.spawnedTypes.includes(def.id)) state.spawnedTypes.push(def.id)
}

/** 测试命令：在指定格 burst 一批（带撒点半径） */
export function burstEnemiesAt(
  state: GameState,
  typeId: string,
  count: number,
  cell: number,
  spread = 1.6,
): number {
  if (cell < 0 || cell >= state.tiles.length || !terrainOpen(state, cell) || towerAtIndex(state, cell) !== null) return 0
  const n = Number.isSafeInteger(count) && count > 0 ? count : 0
  for (let i = 0; i < n; i++) spawnEnemy(state, typeId, 1, cell, spread)
  return n
}

/** 测试命令：立刻让序锚呼气（不等 110 秒） */
export function triggerBreath(state: GameState, settle = false): void {
  state.breathDone = true
  state.breathT = 0
  state.breathSettle = settle
  pushSfx(state, { kind: 'breath' })
  pushEvent(state, 'breath', '序锚呼气 · 冲刷')
}

/** 测试命令：在指定格刷一批熵体（格子不可走就返回 0） */
export function spawnEnemiesAt(state: GameState, typeId: string, count: number, cell: number): number {
  if (cell < 0 || cell >= state.tiles.length || !terrainOpen(state, cell) || towerAtIndex(state, cell) !== null) return 0
  const n = Number.isSafeInteger(count) && count > 0 ? count : 0
  for (let i = 0; i < n; i++) spawnEnemy(state, typeId, 1, cell)
  return n
}

/** 测试命令：/kill —— 不传条件清全场；可按类型或坐标 */
export function killEnemies(state: GameState, filter?: { type?: string; x?: number; y?: number }): number {
  const keep: Enemy[] = []
  let killed = 0
  const target =
    filter && filter.x !== undefined && filter.y !== undefined
      ? filter.y * state.cols + filter.x
      : -1
  for (const e of state.enemies) {
    let match = true
    if (filter?.type) match = e.typeId === filter.type || e.name === filter.type
    if (target >= 0) match = cellAtPos(state, e.x, e.y) === target
    if (match) {
      killed++
      pushFx(state, { kind: 'kill', x: e.x, y: e.y })
    } else {
      keep.push(e)
    }
  }
  state.enemies = keep
  return killed
}

/**
 * T9.12 目标选择。只在射程内挑，且**严格可复现**：同分一律再比
 * (路径剩余, enemy.id)，不用 `Math.random()`。
 *
 *   progress（缺省 = 现状）：路径剩余最小（最靠前），同分取 id 小
 *   near：与塔距离最近，同分取 id 小
 *   hp：当前 hp 最大，同分取更靠前，再同取 id 小
 *   low：当前 hp 最小，同分取更靠前，再同取 id 小
 */
export function targetForTower(state: GameState, tower: Tower): Enemy | null {
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  const reach = tower.stats.range * state.cell
  const candidates = enemiesInRange(state, c.x, c.y, reach)
  return selectTarget(state, candidates, c.x, c.y, reach, tower.mech.targeting ?? 'progress')
}

function selectTarget(
  state: GameState, candidates: Iterable<Enemy>, x: number, y: number, reach: number,
  mode: TargetingMode, skip?: ReadonlySet<number>,
): Enemy | null {
  let best: Enemy | null = null
  let bestKey: [number, number, number] | null = null
  for (const e of candidates) {
    if (e.hp <= 0 || skip?.has(e.id)) continue
    const dist = Math.hypot(e.x - x, e.y - y)
    if (dist > reach) continue
    const ci = cellAtPos(state, e.x, e.y)
    const remainRaw = ci >= 0 ? state.baseField.dist[ci] : -1
    // 离路的（remain < 0）当最靠后；和旧逻辑的 9999 口径一致
    const remain = remainRaw < 0 ? 9999 : remainRaw
    let key: [number, number, number]
    if (mode === 'near') key = [dist, 0, e.id]
    else if (mode === 'far') key = [-dist, 0, e.id]
    else if (mode === 'anchor') {
      // 到序锚的**直线**距离（不沿路径算），和默认的"路径剩余最短"是两件事
      const a = cellCenterOf(state.anchorCell, state.cols, state.cell)
      key = [Math.hypot(e.x - a.x, e.y - a.y), 0, e.id]
    }
    else if (mode === 'hp') key = [-e.hp, remain, e.id]
    else if (mode === 'low') key = [e.hp, remain, e.id]
    else key = [remain, 0, e.id]
    if (
      !bestKey ||
      key[0] < bestKey[0] ||
      (key[0] === bestKey[0] &&
        (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))
    ) {
      bestKey = key
      best = e
    }
  }
  return best
}

/**
 * T9.12 开火条件。在「已经拿到目标、冷却归零」之后、扣扳机之前判。
 * 不满足时只是不开火：冷却停在 0，下一帧继续判；连发已经在 burstLeft 里，
 * 由 updateTowers 的连发分支先打完，不经过这里。
 */
function fireAllowed(state: GameState, tower: Tower, target: Enemy): boolean {
  switch (tower.mech.fireWhen) {
    case 'full':
      return target.maxHp > 0 && target.hp / target.maxHp >= 0.8
    case 'low':
      return target.maxHp > 0 && target.hp / target.maxHp <= 0.3
    case 'close': {
      const c = cellCenter(tower.cx, tower.cy, state.cell)
      return Math.hypot(target.x - c.x, target.y - c.y) <= 1.5 * state.cell
    }
    default:
      return true
  }
}

/**
 * T11α-b：资源塔当前采集间隔（秒）。
 *
 * 基础 6 秒 × 钻头 0.8 = 4.8 秒；配件机制合并在 `tower.mech.mine`，
 * 由 `syncAssemble6` / `refitTower` 在装换件后重算。
 */
export function oreMineIntervalOf(tower: Tower): number {
  return mineIntervalOf(tower.mech.mine, tuneMineInterval(tower.definitionId ?? 'ore'))
}

/** 采集掷骰：确定性 PRNG，`seed ^ (塔 id, 第几次)`，不碰全局 Math.random。 */
function oreRoll(state: GameState, tower: Tower): number {
  state.oreRolls = (state.oreRolls + 1) >>> 0
  const seed =
    (state.oreSeed ^
      Math.imul(tower.id, 0x9e3779b1) ^
      Math.imul(state.oreRolls, 0x85ebca6b)) >>>
    0
  return mulberry32(seed)()
}

/**
 * 资源塔的一次采集结算。
 *
 * 不在 `updateTowers` 的战斗路径里：没有目标、没有冷却（`cooldown` 只给战斗塔）。
 * `minePulse` 是渲染层的"方块往上跳一下"，产出高阶时 `minePulseRare` 让画法变成两块。
 */
function updateOreTower(state: GameState, tower: Tower, dt: number): void {
  tower.minePulse = Math.max(0, tower.minePulse - dt)
  const interval = oreMineIntervalOf(tower)
  tower.mineT -= dt
  // 低帧率下的兜底：一帧最多补采 4 次，别在长 dt 里滚雪球
  let guard = 0
  while (tower.mineT <= 0 && guard < 4) {
    guard++
    const tile = state.tiles[tower.cy * state.cols + tower.cx]
    const h = harvestOf(tile, tower.mech.mine, oreRoll(state, tower), oreRoll(state, tower))
    if (!state.godLevelIgnore) state.stock.ore += h.ore
    if (!state.godLevelIgnore) state.stock.rare += h.rare
    tower.minePulse = 0.55
    tower.minePulseRare = h.rareHit
    tower.mineT += interval
  }
  // 极端调参（间隔 0.1s）下也别让倒计时永久为负
  if (tower.mineT < 0) tower.mineT = 0
}

function updateTowers(state: GameState, dt: number): void {
  for (const tower of state.towers) {
    // T9.6：主干缺平台/动力/载体 = 塔不成立，不开火（A30）
    if (!trunkState(combatAssembly(tower).asm.roots).ok) continue
    tower.cooldown = Math.max(0, tower.cooldown - dt)
    tower.flash = Math.max(0, tower.flash - dt)
    tower.hitFlash = Math.max(0, tower.hitFlash - dt / Math.max(1, state.visSpeed))

    // T11α-b：资源塔不找目标、不开火、不转炮口 —— 只走自己的采集节拍。
    if (tower.type === 'ore') {
      updateOreTower(state, tower, dt)
      continue
    }

    // T8 连发：上一轮扣下扳机之后，剩下的发数按 spacing 逐发打出去
    if (tower.burstLeft > 0) {
      tower.burstT -= dt
      if (tower.burstT <= 0) {
        const burstTarget = targetForTower(state, tower)
        if (burstTarget) {
          const c0 = cellCenter(tower.cx, tower.cy, state.cell)
          tower.aim = Math.atan2(burstTarget.y - c0.y, burstTarget.x - c0.x)
          const bn = Math.max(2, Math.floor(tower.mech.burst?.n ?? 2))
          // 第一发在扣扳机时已出（index 0）；burstLeft 从 n-1 倒数，所以这里是 n - burstLeft
          fireVolley(state, tower, burstTarget, bn - tower.burstLeft, bn)
          tower.burstLeft--
          tower.burstT = tower.mech.burst?.spacing ?? 0.12
        }
      }
    }

    const target = targetForTower(state, tower)
    if (!target) {
      // 蓄力·保持：目标离开后，蓄力按 hold 秒线性散掉（而不是当场清零）
      const hold = tower.mech.charge?.hold ?? 0
      tower.windup = hold > 0 ? Math.max(0, tower.windup - dt / hold) : 0
      continue
    }
    const c = cellCenter(tower.cx, tower.cy, state.cell)
    const want = Math.atan2(target.y - c.y, target.x - c.x)
    let diff = normalizeAngle(want - tower.aim)
    const maxTurn = tower.stats.turn * dt
    if (Math.abs(diff) <= maxTurn) {
      tower.aim = want
      diff = 0
    } else {
      tower.aim = normalizeAngle(tower.aim + Math.sign(diff) * maxTurn)
    }
    if (tower.cooldown > 0 || Math.abs(diff) >= 0.35) continue

    // T8 蓄能（晶座）：够得着更远，但每一发都要先蓄满 delay 才出去
    const delay = tower.mech.charge?.delay ?? 0
    if (delay > 0 && tower.windup < delay) {
      tower.windup += dt
      if (tower.windup < delay) continue
    }
    tower.windup = 0

    // T9.12：开火条件。不满足时**只扣住扳机**——冷却停在 0，下一帧继续判；
    // 追击与蓄力展示不受影响（上面已经转完炮口、蓄完力）。连发在上面单独分支，不经过这里。
    if (!fireAllowed(state, tower, target)) continue

    const burst = tower.mech.burst
    // 只有间距 / 装填的维度件也算连发：没写 n 时按 2 发算
    const n = burst ? Math.max(2, Math.floor(burst.n ?? 2)) : 1
    fireVolley(state, tower, target, 0, n)
    if (n > 1) {
      // 一次扣扳机打 n 发：前 n-1 发交给 burstLeft，整轮装填 = 间隔 × n × (1 + reload)
      tower.burstLeft = n - 1
      tower.burstT = burst?.spacing ?? 0.12
      tower.cooldown = tower.stats.interval * n * (1 + (burst?.reload ?? 0))
    } else {
      tower.cooldown = tower.stats.interval
    }
  }
}

/**
 * 一次开火：多发型（双弦 / 双发 / 窄扇 / 错开）同帧打出 n 枚。
 * 只有 spread / spacing 的维度件也算"多发型"：没写 n 时按 2 枚算。
 */
function explosiveSplash(splash: SplashSpec | null, shrapnel: number): SplashSpec {
  return {
    ...splash,
    radius: Math.max(0.5, splash?.radius ?? 0),
    ratio: Math.max(0.5, splash?.ratio ?? 0),
    targets: Math.max(shrapnel > 0 ? 8 : 3, splash?.targets ?? 0),
  }
}

function volleyOffset(angle: number, distance: number, radius: number): number {
  const maximum = radius * 0.65
  return maximum * Math.tanh(Math.tan(angle) * distance / Math.max(0.001, maximum))
}

function fireVolley(
  state: GameState,
  tower: Tower,
  target: Enemy,
  shotIndex = 0,
  shotCount = 1,
): void {
  const multi = tower.mech.multishot
  const n = multi ? Math.max(2, Math.floor(multi.n ?? 2)) : 1
  const ratio = multi?.ratio ?? 1
  if (n <= 1) {
    fire(state, tower, target, 1, 0, 0, false, shotIndex, shotCount)
    return
  }
  // 54 号 V9：多发是同一帧扇形张开（相邻 8°），不是连发的时间序列
  const fan = multi?.spread ?? 0.1396
  const gap = (multi?.spacing ?? 0) * state.cell
  for (let k = 0; k < n; k++) {
    const slot = k - (n - 1) / 2
    fire(state, tower, target, ratio, slot * fan, slot * gap, false, shotIndex, shotCount)
  }
}

function fire(
  state: GameState,
  tower: Tower,
  target: Enemy | null,
  scale = 1,
  angleOffset = 0,
  sideOffset = 0,
  trial = false,
  shotIndex = 0,
  shotCount = 1,
): void {
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  const muzzle = 0.42 * state.cell
  const ang = tower.aim + angleOffset
  let x = c.x + Math.cos(ang) * muzzle + Math.cos(ang + Math.PI / 2) * sideOffset
  let y = c.y + Math.sin(ang) * muzzle + Math.sin(ang + Math.PI / 2) * sideOffset
  // 54 号 V1：弹丸形态由整条装配链决定（轨迹 / 能量外观 / 弹体），开火时快照
  const {asm, form:baseForm, forks:installedForks} = combatAssembly(tower)
  if (!trunkState(asm.roots).ok || tower.type === 'ore') return
  const forks = installedForks.length ? installedForks : tower.mech.split ? [{spec:tower.mech.split}] : []
  // 54 号 V9：连发 4 发逐发变细（2.2px → ×0.85），像甩鞭；只在箭弹体上做，别把重石削细
  const form =
    shotCount > 1 && baseForm.body === 'arrow'
      ? { ...baseForm, widthMul: 2.2 * Math.pow(0.85, shotIndex), trail: Math.max(baseForm.trail, 0.35) }
      : baseForm
  const visual =
    partById(state.cfg.upgrades, tower.loadout['sl-proj'])?.visual
      ?.projectile ?? 'arrow'
  // 54 号 V5b：集束电流下，「穿透」不是直线多穿，而是弹跳传播。
  // 跳数对齐 pierce.count（一跳一条电弧）；半径 2 格、每跳 ×0.7。
  const pierce = tower.mech.pierce
  let chain = tower.mech.chain ?? null
  let pierceLeft = pierce?.count ?? 0
  if (form.glow === 'arc') {
    const targets = (chain?.count ?? 2) + Math.max(0,pierceLeft-1)
    chain = { count: targets, radius: chain?.radius ?? 2, falloff: chain?.falloff ?? 0.3 }
    pierceLeft = 0
  }
  // 54 号 V10：装药弹头 + 火药 → 命中爆炸；再挂钢珠 → 多目标小命中
  let splash = tower.mech.splash ?? null
  if (form.explosive) splash = explosiveSplash(splash, form.shrapnel)
  // 56 V23：离子束 3 发同轴，只有 ±1px 的错位，不许画成 3 条并列长线
  if (form.ion && shotCount > 1) {
    const off = (shotIndex - (shotCount - 1) / 2) * 1
    x += -Math.sin(ang) * off
    y += Math.cos(ang) * off
  }
  // 56 V24 聚焦环：发射后 0.08s，弹道两侧两条辅助线（长度 = 射程 40%）
  if (form.focus) {
    const len = tower.stats.range * state.cell * 0.4
    pushFx(state, {
      kind: 'focusLines',
      x,
      y,
      x2: x + Math.cos(ang) * len,
      y2: y + Math.sin(ang) * len,
    })
  }
  const dx0 = target ? target.x - x : 0
  const dy0 = target ? target.y - y : 0
  const d0 = target ? Math.hypot(dx0, dy0) || 1 : 1
  const shotSpeed = tower.stats.projectileSpeed * state.cell * form.speedMul
  // 58 号 M-77（Terry 三条）：
  //   「没有装载弹道追踪-持续的箭矢为什么会随着敌人的移动拐弯？」—— 因为以前**默认**就每帧转向。
  //   现在三档彻底分开：
  //     none       出手前按目标速度算**提前量**，方向定死，之后直飞（打不打得中看预判，不靠转向）
  //     once       方向定死在目标**现在**的位置，不预判、不修正
  //     continuous 才允许每帧修正（8°/帧）
  //   只有第三种会拐弯，而它必须真的装了「弹道追踪-持续」。
  const snap = form.homing === 'once' && target !== null
  let landingDist = target ? d0 : tower.stats.range * state.cell
  let dirX = Math.cos(ang)
  let dirY = Math.sin(ang)
  if (target && form.homing === 'none') {
    // 58 号 M-77：预判不是"直线外推"，是**沿敌人自己的路径往前推**。
    //   直线外推在敌人转弯时会算到墙外去（这正是没装追踪时最容易打空的地方）；
    //   沿路径推则连拐弯都能大致对上 —— Terry 要的"发射前大致算好落点"就是这个。
    //   落点比原地更远 → 飞行时间也更长，所以迭代两次让弹道收敛（收敛后误差 < 1px）。
    let tFly = d0 / Math.max(1, shotSpeed)
    let fx = target.x
    let fy = target.y
    for (let k = 0; k < 2; k++) {
      const fut = enemyAhead(state, target, tFly)
      fx = fut.x
      fy = fut.y
      tFly = Math.hypot(fx - x, fy - y) / Math.max(1, shotSpeed)
    }
    const adx = fx - x
    const ady = fy - y
    const ad = Math.hypot(adx, ady) || 1
    landingDist = ad
    dirX = adx / ad
    dirY = ady / ad
  } else if (snap) {
    dirX = dx0 / d0
    dirY = dy0 / d0
  }
  // 限制扇面的边缘仍可击中同一个目标。直飞段在发射时写入真实角度。
  let aimOffX = 0
  let aimOffY = 0
  if (target && angleOffset !== 0) {
    const off = volleyOffset(angleOffset, d0, target.radius * form.hitRadiusMul)
    const aimDirection = Math.atan2(dirY, dirX)
    aimOffX = -Math.sin(aimDirection) * off
    aimOffY = Math.cos(aimDirection) * off
    const dx = dirX * landingDist + aimOffX
    const dy = dirY * landingDist + aimOffY
    landingDist = Math.hypot(dx, dy) || 1
    dirX = dx / landingDist
    dirY = dy / landingDist
  }
  const p: Projectile = {
    id: state.nextId++,
    x,
    y,
    px: x,
    py: y,
    vx: dirX,
    vy: dirY,
    // 只有持续追踪才留 targetId（要每帧找它）；另外两种出手即自由飞行
    targetId: form.homing === 'continuous' && target ? target.id : -1,
    damage: tower.stats.damage * scale * form.damageMul * (form.net ? 0.18 : 1),
    armorPen: tower.stats.armorPen,
    speed: shotSpeed,
    life: form.jar ? Math.max(TICK, landingDist / Math.max(1,shotSpeed)) : 2.2,
    // 58 号 M-77：直飞弹不许飞满 2.2 秒。飞过射程 1.6 倍还没撞到人，就是这一发空了。
    // 穿透弹不设上限（它本来就要接着穿，2.2s 是它的收尾线）。
    maxDist: pierceLeft > 0 ? 0 : tower.stats.range * state.cell * 1.6,
    towerId: tower.id,
    /** 58 号 M-77：当前处于装配链的第几段（穿透一次进一段，决定这一段还追不追） */
    stageIdx: 0,
    pierceLeft,
    pierceFalloff: tower.mech.pierce?.falloff ?? 0,
    pierceLastFalloff: tower.mech.pierce?.lastFalloff ?? tower.mech.pierce?.falloff ?? 0,
    hitIds: [],
    // 只有持续追踪不是自由飞行；其余三档（含默认的预判直飞）出手即锁死方向
    free: form.homing !== 'continuous' || target === null,
    snap,
    splash,
    split: tower.mech.split ?? null,
    splitPlan: forks,
    splitDepth: 0,
    chain,
    slow: tower.mech.slow ?? null,
    mark: tower.mech.mark ?? null,
    knock: tower.mech.knock ?? null,
    trial,
    visual,
    form,
    mx: x,
    my: y,
    arcTotal: landingDist,
    flightAge: 0,
    arcT: 0,
    shotIndex,
    shotCount,
    aimOffX,
    aimOffY,
    pierceTotal: pierceLeft,
  }
  state.projectiles.push(p)
  tower.flash = 0.09
  // 试射不记"开火数"：它是演示，不该污染调平统计
  if (!trial) state.stats.fired++
}


/**
 * 58 号 M-77：把敌人沿它自己的路径往前推 t 秒，返回届时的大致位置。
 *
 * 为什么不用"当前位置 + 速度 × t"：敌人是沿折线走的，直线外推在拐角处会指到地图外面，
 * 于是没装追踪的弹丸在拐角附近必空。沿路径推虽然也只是一个近似（不考虑之后重新寻路），
 * 但足够"大致算好落点"，而且绝不会指到墙里。
 */
function enemyAhead(state: GameState, e: Enemy, tSec: number): { x: number; y: number } {
  const spd = Math.max(0.01, e.speed) * state.cell
  let remain = spd * tSec
  let x = e.x
  let y = e.y
  let idx = Math.max(0, e.pathIndex)
  while (remain > 0 && idx < e.path.length) {
    const nextPt = cellCenterOf(e.path[idx], state.cols, state.cell)
    const d = Math.hypot(nextPt.x - x, nextPt.y - y)
    if (d <= remain) {
      x = nextPt.x
      y = nextPt.y
      remain -= d
      idx++
    } else {
      x += ((nextPt.x - x) / Math.max(0.001, d)) * remain
      y += ((nextPt.y - y) / Math.max(0.001, d)) * remain
      remain = 0
    }
  }
  return { x, y }
}

/** 离某点最近的熵体（试射没有射程内目标时，找一个远一点的真靶子） */
function nearestEnemy(state: GameState, x: number, y: number, skip?: number[]): Enemy | null {
  let best: Enemy | null = null
  let bestD = Infinity
  for (const e of state.enemies) {
    if (e.hp <= 0) continue
    // 58 号 M-77：已经穿过的熵体不能再算"可锁定的目标"。
    // 不排掉的话，穿透 + 追踪的箭穿过去之后下一帧又锁定同一只、又"命中"一次，
    // 白烧一次穿透次数 —— 表现就是"穿透+追踪"永远打不出第二个人。
    if (skip && skip.includes(e.id)) continue
    const d = Math.hypot(e.x - x, e.y - y)
    if (d < bestD) {
      bestD = d
      best = e
    }
  }
  return best
}

/**
 * T8.1 试射：换件后**当场**打一发真弹道（§11.8 / §9）。
 *
 * 口径：
 *   · 用的是真的 `Projectile`（走 updateProjectiles / onProjectileHit），不是假的粒子
 *   · 零伤害：演示不该成为"换件白嫖 DPS"；但弹速/穿透/溅射/连锁/减速的行为快照全是真的
 *   · 不记 `stats.fired`，不改冷却 —— 换件不会打乱射速节奏
 *   · 面板开着时世界是 0.1 倍速，这一发会慢到肉眼能看清
 */
function fireTrial(state: GameState, tower: Tower): void {
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  const target = targetForTower(state, tower) ?? nearestEnemy(state, c.x, c.y)
  if (target) tower.aim = Math.atan2(target.y - c.y, target.x - c.x)
  fire(state, tower, target, 0, 0, 0, true)
  pushFx(state, { kind: 'trial', x: c.x, y: c.y })
}

/** 命中结算：伤害 + 溅射 + 连锁 + 拖拽 + 穿透续飞（每一条都在 §5 的"怎么看见"里） */
function onProjectileHit(state: GameState, p: Projectile, e: Enemy): void {
  const form = p.form ?? DEFAULT_FORM
  if (form.jar) {
    landOil(state, p, e.x, e.y)
    p.life = 0
    p.pierceLeft = 0
    return
  }
  const forks = p.splitPlan ?? (p.split && !p.splitDepth ? [{spec:p.split}] : [])
  const share = splitShare(forks)
  if (form.net) {
    if (!p.trial) {
      const spec = p.slow ?? {pct:0.85,time:1.5,radius:0.8}
      applyDamage(state, p.towerId, e, p.damage, p.armorPen, damageKindOf(form))
      applySlow(state, e, spec, true, p.form?.hitRadiusMul ?? 1)
      pushSfx(state, {kind:'hit'})
    }
    p.life = 0
    p.pierceLeft = 0
    return
  }
  applyDamage(state, p.towerId, e, p.damage * (1 - share), p.armorPen, damageKindOf(form), share > 0 || !!p.splitDepth)
  e.hitFlash = 0.12
  if (!p.trial) pushSfx(state, { kind: 'hit' })
  p.arcReserved?.delete(e.id)
  p.arcVisited?.add(e.id)
  const hops = p.chain ? applyChain(state, p, e, share) : []
  if (forks.length) {
    const visited = p.arcVisited ?? new Set([...p.hitIds, e.id, ...hops.map(([enemy]) => enemy.id)])
    if (form.glow === 'arc') { p.arcVisited = visited; p.arcReserved ??= new Set() }
    // 同一拍的电弧统一预约。后续拍可以再次打中仍存活的目标。
    const beats: SplitArcBeats = new Map()
    spawnSplit(state, p, e, p.damage * share, forks, visited, beats)
    for (const [enemy, damage] of hops) spawnSplit(state, p, enemy, damage * share, forks, visited, beats)
  }
  // 其他命中效果按留在主弹的份额结算；裂弹不复制主弹的挂件。
  if (p.splash) applySplash(state, p, e, p.damage * (1 - share))
  if (p.slow && !p.trial) applySlow(state, e, p.slow)
  // T9：标记 / 击退（同样不白送）
  if (p.mark && !p.trial) applyMark(state, e, p.mark)
  if (p.knock && !p.trial) applyKnock(state, e, p.knock)

  // 54 号 V11：命中四拍 —— 判（挤压 + 白点）/ 推（锥形）/ 刻（机制签名，渲染层延后 60ms）/ 散（留痕）
  // N19：等离子体退出 glow 争夺后只留 plasmaCore。命中表现（重档 / 烧穿 / 殉爆 / 焦痕）
  // 仍按「有没有等离子体」判 —— 只认表现，不改伤害、命中次数与弹跳结算。
  const plasmaCore = form.glow === 'plasma' || form.plasmaCore
  const heavy = form.body === 'stone' || form.explosive || plasmaCore
  const mid =
    heavy || form.glow === 'pulse' || form.glow === 'arc' || (p.pierceTotal ?? 0) > 0 || form.shrapnel > 0
  const tier = heavy ? 2 : mid ? 1 : 0
  const dx = p.vx
  const dy = p.vy
  e.squashT = 0.06
  e.squashAng = Math.atan2(dy, dx)
  pushFx(state, { kind: 'flash', x: e.x, y: e.y, value: tier })

  if (form.track === 'arc') {
    p.arcT = 1
    // 抛物线落地：一圈尘环（0.5 格，0.3s）
    pushFx(state, { kind: 'dust', x: e.x, y: e.y, r: 0.5 })
  }
  if (form.glow === 'pulse') {
    // 激光：整条线在抵达后淡出 + 目标处过曝白点 + 一撮细烟
    // 17:0x：把 widthMul 一起交给渲染层 —— 残影必须和飞行中的线同粗细（原来写死 5/2）
    pushFx(state, {
      kind: 'beam',
      x: p.mx ?? e.x,
      y: p.my ?? e.y,
      x2: e.x,
      y2: e.y,
      value: form.widthMul,
    })
    pushFx(state, { kind: 'smoke', x: e.x, y: e.y })
  }
  if (form.glow === 'arc') pushFx(state, { kind: 'zap', x: e.x, y: e.y })
  // 56 V16：磁轨两条轨道余辉（从炮口到命中点）
  if (form.rail) {
    pushFx(state, { kind: 'rail', x: p.mx ?? e.x, y: p.my ?? e.y, x2: e.x, y2: e.y })
  }
  // 56 V17：枪尖留在目标上 0.2s
  if (form.spear) pushFx(state, { kind: 'spearTip', x: e.x, y: e.y, x2: dx, y2: dy })
  // 56 V18：棱镜折光斑
  if (form.prism) pushFx(state, { kind: 'prism', x: e.x, y: e.y })
  // 56 V20：冰锥霜裂
  if (form.ice) pushFx(state, { kind: 'frostCrack', x: e.x, y: e.y })
  // 56 V22 制动索：一条朝后的虚线 + 两个残影点
  if (form.brake && p.knock) {
    pushFx(state, { kind: 'brake', x: e.x, y: e.y, x2: dx, y2: dy })
  }
  // 56 V22 破甲弹芯：目标身上两条裂纹
  if (form.armorCore && p.mark) pushFx(state, { kind: 'armorCrack', x: e.x, y: e.y })
  if (plasmaCore) {
    // 54 号 V6：烧穿孔 + 0.6 格殉爆
    pushFx(state, { kind: 'burn', x: e.x, y: e.y })
    pushFx(state, { kind: 'boom', x: e.x, y: e.y, r: 0.6 })
    if (!p.trial && !p.splitDepth) exposeFlame(state, e.x, e.y, 0.6)
  }
  if (form.explosive) {
    // 54 号 V10：火药爆炸环；再加钢珠散 8 颗
    pushFx(state, { kind: 'boom', x: e.x, y: e.y, r: 0.5 })
    if (!p.trial && !(p.splash?.delay && p.splash.delay > 0)) exposeFlame(state, e.x, e.y, p.splash?.radius ?? 0.5)
    if (form.shrapnel > 0) {
      pushFx(state, { kind: 'pelletBurst', x: e.x, y: e.y, value: form.shrapnel, r: 0.3 })
      applyShrapnel(state, p, e, p.damage * (1 - share))
    }
  }
  if (heavy) {
    pushFx(state, { kind: 'heavyHit', x: e.x, y: e.y })
    // 54 号 V11：顿帧只给重档，40ms；全局 0.2s 冷却，20 座重塔也不能把整局按停
    if (!p.trial && state.hitStopCd <= 0) {
      state.hitStopT = Math.max(state.hitStopT, 0.04)
      state.hitStopCd = 0.2
    }
  }
  if (form.body === 'stone' || form.explosive) pushDecal(state, 'crater', e.x, e.y, 0.25)
  if (!form.prism && (form.glow === 'pulse' || plasmaCore || form.explosive)) {
    pushDecal(state, 'burn', e.x, e.y, 0.2)
  }
  if (form.ice) pushDecal(state, 'frost', e.x, e.y, 0.22)

  // 54 号 V7：每穿一次留一条入口→出口的线，线宽 ×0.8，最后一穿留白点
  if (p.pierceLeft > 0) {
    const len = Math.hypot(p.vx, p.vy) || 1
    const ux = p.vx / len
    const uy = p.vy / len
    const stage = Math.max(0, (p.pierceTotal ?? 1) - p.pierceLeft)
    const w = Math.max(0.5, form.widthMul * Math.pow(0.8, stage))
    pushFx(state, {
      kind: 'pierceLine',
      x: e.x - ux * e.radius,
      y: e.y - uy * e.radius,
      x2: e.x + ux * e.radius,
      y2: e.y + uy * e.radius,
      value: w,
    })
    if (p.pierceLeft <= 1) {
      pushFx(state, { kind: 'flash', x: e.x + ux * e.radius, y: e.y + uy * e.radius, value: 0 })
    }
  }

  if (p.pierceLeft > 0) {
    p.pierceLeft -= 1
    p.hitIds.push(e.id)
    if (p.pierceLeft > 0) {
      // 还有次数：弹丸**不消失**，沿当前方向继续飞，打穿的下一个只吃衰减后的伤害
      // 最后一穿用 lastFalloff（透体 = 0，不卸力）
      const falloff = p.pierceLeft - 1 <= 1 ? p.pierceLastFalloff : p.pierceFalloff
      p.damage *= 1 - clamp(falloff, 0, 1)
      p.free = true
      p.targetId = -1
      p.x += p.vx * state.cell * 0.06
      p.y += p.vy * state.cell * 0.06
      return
    }
  }
  p.life = 0
}

/** 伤害记账：最后一击记到塔头上（击杀数与升级用），防御按 T5 口径扣 */
function applyDamage(
  state: GameState,
  towerId: number,
  e: Enemy,
  amount: number,
  armorPen = 0,
  kind: DamageKind = 'physical',
  derived = false,
): void {
  // 零伤害（试射）是真的零：不走 defenseDamage 的"最低 1 点"兜底
  if (!(amount > 0)) return
  const mul = e.markT > 0 ? 1 + e.markBonus : 1
  const effective = amount * mul
  const afterDefense = defenseDamage(effective, e.defense - armorPen)
  const damage = derived ? Math.min(effective, afterDefense) : afterDefense
  e.hp -= damage
  if (towerId > 0) e.hitBy = towerId
  pushDamageNumber(state, {
    x: e.x,
    y: e.y,
    damage,
    kind,
    targetId: e.id,
  })
}

/**
 * 溅射 / 分裂：命中点半径内的熵体按比例吃伤害。
 * `targets` 限制最多再打几个（分裂·数量），`repeat` 让她再裂一次（分裂·次数）。
 * 只有 targets 而没有 radius/ratio 时按 r=0.8 / 35% 结算，保证单件也能生效。
 */
function applySplash(state: GameState, p: Projectile, primary: Enemy, damage = p.damage): void {
  const spec: SplashSpec = p.splash ?? {}
  // 演示保留溅射形状，不能留下会伤害或点火的延时爆炸。
  if (p.trial) {
    splashAt(state,primary.x,primary.y,spec,0,p.towerId,p.form,primary.id,p.armorPen)
    return
  }
  if (!(damage > 0)) return
  const delay = spec.delay ?? 0
  if (delay > 0) {
    // 58 号（延时引信）：落地先不炸 —— 点、伤害、塔、形态全部当场快照，
    // 引信烧完再炸（updateBlasts）。躲不开：伤害总量一发没多、一发没少。
    state.blasts.push({
      x: primary.x,
      y: primary.y,
      t: delay,
      delay,
      spec,
      damage,
      armorPen: p.armorPen,
      towerId: p.towerId,
      form: p.form,
      primaryId: primary.id,
    })
    return
  }
  splashAt(state, primary.x, primary.y, spec, damage, p.towerId, p.form, primary.id, p.armorPen)
}

/**
 * 以某个**点**为中心结算一圈溅射。
 *
 * 从 `applySplash` 里拆出来，是为了让延时引信能在 0.5 秒后用同一段代码炸 ——
 * 不能因为它晚炸了就把算法抄一遍（抄一遍就是两套伤害口径）。
 */
function splashAt(
  state: GameState,
  x: number,
  y: number,
  spec: SplashSpec,
  damage: number,
  towerId: number,
  form: Form | undefined,
  primaryId: number,
  armorPen?: number,
): void {
  const radius = spec.radius ?? (spec.targets !== undefined || spec.repeat !== undefined ? 0.8 : 0)
  const baseRatio = spec.ratio ?? (spec.targets !== undefined || spec.repeat !== undefined ? 0.35 : 0)
  if (radius <= 0 || baseRatio <= 0) return
  const edge = clamp(spec.edgeFalloff ?? 0, 0, 1)
  const radPx = radius * state.cell
  const pulses = 1 + Math.max(0, Math.floor(spec.repeat ?? 0))
  for (let pulse = 0; pulse < pulses; pulse++) {
    const ratio = baseRatio * (pulse === 0 ? 1 : 0.5)
    // 54 号 V6/V8/V10：方形冲击波只在老弹丸（无 form）上兜底。
    // 等离子用殉爆环、装药用爆炸环、分裂用短线分叉 —— 它们各有各的形状，不再共用一个方框。
    if (!form) pushFx(state, { kind: 'splash', x, y, r: radius })
    const hits = state.enemies
      .filter((other) => {
        if (other.id === primaryId || other.hp <= 0) return false
        return Math.hypot(other.x - x, other.y - y) <= radPx + other.radius
      })
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
    const limit = spec.targets !== undefined ? Math.max(0, Math.floor(spec.targets)) : hits.length
    for (const other of hits.slice(0, limit)) {
      const d = Math.hypot(other.x - x, other.y - y)
      const fall = edge > 0 ? 1 - edge * clamp(d / Math.max(1, radPx), 0, 1) : 1
      applyDamage(state, towerId, other, damage * ratio * fall, armorPen, damageKindOf(form))
      other.hitFlash = 0.12
      // 54 号 V8：分裂的 N 条短线各指一个最近目标；电流下细一点（V5c），不画白点
      if (form && form.glow !== 'plasma' && !form.plasmaCore && !form.explosive) {
        pushFx(state, {
          kind: 'splitLine',
          x,
          y,
          x2: other.x,
          y2: other.y,
          value: form.glow === 'arc' ? 0.8 : 0.7,
        })
      }
    }
  }
}

/**
 * 「回响」：delay + targets 1 + **不写 radius** = 对原目标补刀，不是范围。
 *
 * 为什么不直接走 splashAt：溅射按定义**排除主目标**（`other.id === primaryId` 直接跳过），
 * 而回响要的恰恰是「同一目标慢半拍再吃一次」。所以这里只借用 `delay` 的**结算时机**
 * （PendingBlast 已经存了 primaryId），到点按 id 找回原目标；键集没动，也没有新机制。
 * 延时引信的 `{targets:2, radius:.8, delay}` 带 radius，不会落进这条分支。
 */
function isEchoSplash(spec: SplashSpec): boolean {
  return (spec.delay ?? 0) > 0 && spec.targets === 1 && spec.radius === undefined
}

/**
 * 回响到点：目标还活着才补这一下（死了就没有「同一目标」可打）。
 * 第二段走轻档命中反馈（flash value 0 → N05 的 HIT_FEEDBACK[0]），
 * 再加一条 `echo` 让渲染层画 1.5px 上浮方框；不炸圈、不留痕。
 */
function echoAt(state: GameState, b: PendingBlast): void {
  const target = state.enemies.find((e) => e.id === b.primaryId && e.hp > 0)
  if (!target) return
  const amount = b.damage * (b.spec.ratio ?? 0.5)
  if (!(amount > 0)) return
  applyDamage(state, b.towerId, target, amount, b.armorPen, damageKindOf(b.form))
  target.hitFlash = 0.12
  pushFx(state, { kind: 'flash', x: target.x, y: target.y, value: 0 })
  pushFx(state, { kind: 'echo', x: target.x, y: target.y })
  pushSfx(state, { kind: 'hit' })
}

/** 58 号（延时引信）：引信烧完的存量弹，到点就按存下来的点炸 */
/** 火星、光束和尘圈是画面；只有结算明确送来的明火才点燃油。 */
function exposeFlame(state: GameState, x: number, y: number, radius: number): void {
  ;(state.flames ??= []).push({x,y,radius,life:OIL.flameLife})
}

function landOil(state: GameState, p: Projectile, x: number, y: number): void {
  if (p.trial) return
  const patch: OilPatch = {x,y,life:OIL.life,lit:false,burnT:OIL.burnStep,towerId:p.towerId,
    damage:p.damage,armorPen:p.armorPen ?? 0,damageKind:p.form?.damageKind,spec:p.splash ?? {targets:3,radius:1,ratio:0.45}}
  ;(state.oil ??= []).push(patch)
  if (p.form?.igniter) exposeFlame(state,x,y,0)
  pushSfx(state,{kind:'hit'})
}

function updateOil(state: GameState, dt: number): void {
  if (!state.oil?.length && !state.flames?.length) return
  const flames = state.flames ??= []
  // Keep propagating while fresh pools ignite. Each pool burns only once.
  const pending = (state.oil ?? []).filter(p => !p.lit)
  for (const f of flames) {
    for (const p of pending) {
      if (p.lit || Math.hypot(p.x-f.x,p.y-f.y) > (OIL.radius + f.radius)*state.cell) continue
      p.lit = true
      pushFx(state,{kind:'boom',x:p.x,y:p.y,r:p.spec.radius ?? 1})
      pushFx(state,{kind:'embers',x:p.x,y:p.y})
      exposeFlame(state,p.x,p.y,p.spec.radius ?? 1)
      splashAt(state,p.x,p.y,p.spec,p.damage,p.towerId,{...DEFAULT_FORM,jar:true,damageKind:p.damageKind},-1,p.armorPen)
    }
  }
  state.flames = flames.filter(f => (f.life -= dt) > 0)
  state.oil = (state.oil ?? []).filter(p => {
    const liveDt = Math.min(dt,p.life)
    p.life -= dt
    if (!p.lit) return p.life > 0
    p.burnT -= liveDt
    const r = OIL.radius * state.cell
    // 把燃烧伤害摊在余下油圈寿命内，不按帧放大。
    const damage = p.damage * (p.spec.ratio ?? 0.45) * OIL.burnStep / OIL.life
    while (p.burnT <= 0) {
      p.burnT += OIL.burnStep
      for (const e of state.enemies) if (e.hp > 0 && Math.hypot(e.x-p.x,e.y-p.y) <= r) {
        applyDamage(state,p.towerId,e,damage,p.armorPen,p.damageKind ?? 'burn',true)
      }
    }
    return p.life > 0
  })
}

function updateBlasts(state: GameState, dt: number): void {
  if (state.blasts.length === 0) return
  const keep: PendingBlast[] = []
  for (const b of state.blasts) {
    b.t -= dt
    if (b.t > 0) {
      keep.push(b)
      continue
    }
    if (isEchoSplash(b.spec)) {
      echoAt(state, b)
      continue
    }
    // 炸了：一圈爆炸环 + 一块焦痕 + 同一段 splashAt（和即爆的弹丸一个算法）
    pushFx(state, { kind: 'boom', x: b.x, y: b.y, r: b.spec.radius ?? 0.8 })
    exposeFlame(state, b.x, b.y, b.spec.radius ?? 0.8)
    pushDecal(state, 'crater', b.x, b.y, 0.25)
    splashAt(state, b.x, b.y, b.spec, b.damage, b.towerId, b.form, b.primaryId, b.armorPen)
    pushSfx(state, { kind: 'hit' })
  }
  state.blasts = keep
}

/**
 * 54 号 V10：钢珠 8 颗 —— 每颗对半径 0.3 格内最近的一个未命中目标算一次小命中（12% 伤害）。
 * 伤害是真的，珠子只是它的视觉；打不到 8 个就少打几个，不硬凑。
 */
function applyShrapnel(state: GameState, p: Projectile, primary: Enemy, damage: number): void {
  const n = Math.max(1, Math.floor(p.form?.shrapnel ?? 8))
  const radPx = 0.3 * state.cell
  const hits = state.enemies
    .filter(
      (other) =>
        other !== primary &&
        other.hp > 0 &&
        Math.hypot(other.x - primary.x, other.y - primary.y) <= radPx + other.radius,
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x - primary.x, a.y - primary.y) -
        Math.hypot(b.x - primary.x, b.y - primary.y),
    )
    .slice(0, n)
  for (const other of hits) {
    applyDamage(state, p.towerId, other, damage * 0.12, p.armorPen, damageKindOf(p.form), true)
    other.hitFlash = 0.12
  }
}

/** 54 号 V11：地面留痕（上限 64，丢最旧）。独立数组，不参与碰撞/存档/判定 */
function pushDecal(
  state: GameState,
  kind: 'crater' | 'burn' | 'frost' | 'splat',
  x: number,
  y: number,
  radiusCells: number,
): void {
  const life = kind === 'crater' || kind === 'splat' ? 8 : 6
  state.decals.push({ kind, x, y, r: radiusCells * state.cell, life, maxLife: life })
  if (state.decals.length > 64) state.decals.shift()
}

/** 连锁：每跳找半径内最近的、还没打过的熵体，一跳一闪（折线交给渲染层） */
function applyChain(state: GameState, p: Projectile, primary: Enemy, share: number): [Enemy, number][] {
  const spec: ChainSpec = p.chain ?? {}
  const jumps = Math.max(0, Math.floor(spec.count ?? 1) - 1)
  const hops: [Enemy, number][] = []
  if (jumps <= 0) return hops
  const radiusPx = Math.max(0, spec.radius ?? 1.5) * state.cell
  const falloff = clamp(spec.falloff ?? 0.3, 0, 0.95)
  const hit = p.arcVisited ?? new Set<number>(p.hitIds)
  hit.add(primary.id)
  let from: Enemy = primary
  let damage = p.damage
  for (let k = 0; k < jumps; k++) {
    let best: Enemy | null = null
    let bestD = Infinity
    for (const other of state.enemies) {
      if (other.hp <= 0 || hit.has(other.id) || p.arcReserved?.has(other.id)) continue
      const d = Math.hypot(other.x - from.x, other.y - from.y)
      if (d > radiusPx || d >= bestD) continue
      bestD = d
      best = other
    }
    if (!best) break
    damage *= 1 - falloff
    hops.push([best,damage])
    applyDamage(state, p.towerId, best, damage * (1 - share), p.armorPen, damageKindOf(p.form), share > 0)
    best.hitFlash = 0.12
    pushFx(state, {
      kind: p.form?.bounce ? 'bounce' : 'chain',
      x: from.x,
      y: from.y,
      x2: best.x,
      y2: best.y,
    })
    hit.add(best.id)
    from = best
  }
  return hops
}

/** 拖拽：减速与持续时间都取更强的那个（不叠乘，免得两箭变龟速）；有半径就溅一圈 */
function applySlow(state: GameState, e: Enemy, spec: SlowSpec, net = false, radiusMul = 1): void {
  const pct = clamp(spec.pct ?? 0, 0, 0.9)
  const time = Math.max(0, spec.time ?? 0)
  if (pct <= 0 || time <= 0) return
  const radiusPx = Math.max(0, spec.radius ?? 0) * state.cell * radiusMul
  const targets = radiusPx > 0
    ? state.enemies.filter(
        (other) => other.hp > 0 && Math.hypot(other.x - e.x, other.y - e.y) <= radiusPx,
      )
    : [e]
  for (const other of targets) {
    other.slowPct = Math.max(other.slowPct, pct)
    other.slowT = Math.max(other.slowT, time)
    if (net) {
      other.netT = Math.max(other.netT, time)
      other.netMax = other.netT
      other.netRadius = radiusPx / state.cell
    } else pushFx(state, { kind: 'slow', x: other.x, y: other.y })
  }
}

/** 熵体这一帧实走的速度（拖拽按比例打折） */
function enemySpeed(e: Enemy): number {
  return e.slowT > 0 ? e.speed * (1 - e.slowPct) : e.speed
}

/** 标记：命中挂标记，持续时间内受伤放大；取更强、刷新时间；有半径就标一圈 */
function applyMark(state: GameState, e: Enemy, spec: MarkSpec): void {
  const time = Math.max(0, spec.time ?? 3)
  const bonus = clamp(spec.bonus ?? 0.25, 0, 1)
  if (time <= 0 || bonus <= 0) return
  const radiusPx = Math.max(0, spec.radius ?? 0) * state.cell
  const targets = radiusPx > 0
    ? state.enemies.filter(
        (other) => other.hp > 0 && Math.hypot(other.x - e.x, other.y - e.y) <= radiusPx,
      )
    : [e]
  for (const other of targets) {
    other.markT = Math.max(other.markT, time)
    other.markBonus = Math.max(other.markBonus, bonus)
  }
  void state
}

/**
 * T9 击退：沿"上一个路点"方向回退 d 格，夹在出发点之后。
 * 只动位置，不改路线枚举；下一帧 updateEnemies 会按最近路点重新对齐 pathIndex。
 */
function applyKnock(state: GameState, e: Enemy, spec: KnockSpec): void {
  const dist = clamp(spec.distance ?? 0, 0, 0.4)
  if (dist <= 0 || e.path.length < 2) return
  const start = cellCenterOf(e.path[0], state.cols, state.cell)
  const prevIdx = Math.max(0, Math.min(e.pathIndex - 2, e.path.length - 1))
  const prev = cellCenterOf(e.path[prevIdx], state.cols, state.cell)
  let dx = prev.x - e.x
  let dy = prev.y - e.y
  if (Math.hypot(dx, dy) < 1e-3) {
    dx = -e.vx
    dy = -e.vy
  }
  const len = Math.hypot(dx, dy) || 1
  let step = Math.min(dist * state.cell, len)
  // 夹在出发点：已经贴着起点时，最多退到起点中心
  const toStart = Math.hypot(e.x - start.x, e.y - start.y)
  if (e.pathIndex <= 1 && step > toStart) step = Math.max(0, toStart)
  if (step <= 0) return
  moveEnemy(state, e, (dx / len) * step, (dy / len) * step)
}


/**
 * 58 号 M-77：穿过去之后进「下一段」。
 *
 * Terry 的原话：「每个附槽只管宿主节点，比如制式箭矢附槽加了弹道追踪-持续，
 * 穿透节点没有装，那么穿透过一个敌人的箭就不会再持续瞄准敌人了。」
 *
 * 所以追踪不是"这一发弹丸的属性"，是"这一段的属性"。穿透命中一次就往下走一个节点，
 * 用那个节点**自己**的附槽重新决定还追不追。
 */
function advanceStage(p: Projectile, stages: FormHoming[] | undefined): Projectile {
  if (stages && stages.length > 0) {
    p.stageIdx = Math.min((p.stageIdx ?? 0) + 1, stages.length - 1)
  }
  const idx = p.stageIdx ?? 0
  const h = stages && stages.length > 0 ? (stages[Math.min(idx, stages.length - 1)] ?? 'none') : (p.form?.homing ?? 'none')
  p.free = h !== 'continuous'
  p.targetId = -1
  return p
}

function updateProjectiles(state: GameState, dt: number): void {
  const keep: Projectile[] = []
  // 58 号 M-74（Terry 报的「等离子体没打到敌人会残留几秒」）：
  //   ① 飞出地图的弹丸再也撞不到谁 —— 当场删，不再按 life 硬飞 2.2 秒；
  //   ② 追踪弹丢了目标就彻底废了（能撞人的只有穿透 / 单次追踪，那两种出手即 free），
  //      只留 MISS_FADE 让渲染层淡出，不许在场上继续画一条白线。
  const pad = state.cell * 2
  const maxX = state.cols * state.cell + pad
  const maxY = state.rows * state.cell + pad
  const shots = state.projectiles
  state.projectiles = [] // 裂弹从下一帧起飞；不会在迭代主弹的同一帧连环命中。
  for (const p of shots) {
    if (p.launchDelay && p.launchDelay > 0) {
      p.launchDelay = Math.max(0, p.launchDelay - dt)
      if (p.launchDelay > 0) { keep.push(p); continue }
    }
    p.flightAge = (p.flightAge ?? 0) + dt
    p.px = p.x
    p.py = p.y
    if (p.arcTargetId != null) {
      const end = state.enemies.find(e => e.id === p.arcTargetId && e.hp > 0 && !p.arcVisited?.has(e.id))
      if (!end || p.life <= 0) { p.arcReserved?.delete(p.arcTargetId); continue }
      const dx = end.x - p.x, dy = end.y - p.y, dist = Math.hypot(dx,dy)
      const step = p.speed * dt
      p.vx = dx / (dist || 1); p.vy = dy / (dist || 1)
      if (dist <= step + end.radius) {
        pushFx(state,{kind:'chain',x:p.mx ?? p.x,y:p.my ?? p.y,x2:end.x,y2:end.y,value:p.form?.widthMul})
        onProjectileHit(state,p,end)
      } else {
        p.x += p.vx*step; p.y += p.vy*step; p.life -= dt
        if (Math.hypot(p.x-(p.mx??p.x),p.y-(p.my??p.y)) <= (p.maxDist ?? Infinity)) keep.push(p)
        else p.arcReserved?.delete(p.arcTargetId)
      }
      continue
    }
    // 58 号 M-77：这一段追不追，看**当前节点自己**的附槽。
    // 穿透一次就进下一段 —— 箭矢节点装了持续追踪、穿透节点没装，穿过去之后就是直飞。
    const stages = p.form?.homingStages
    const stage = stages && stages.length > 0 ? Math.min(p.stageIdx ?? 0, stages.length - 1) : -1
    const homing = stage >= 0 ? (stages![stage] ?? 'none') : (p.form?.homing ?? 'none')
    const tracks = homing === 'continuous'
    let target = tracks
      ? (state.enemies.find(
          (e) => e.id === p.targetId && e.hp > 0 && !p.hitIds.includes(e.id),
        ) ?? nearestEnemy(state, p.x, p.y, p.hitIds))
      : null
    // 持续追踪换了目标就记住新的（下一帧先按 id 找，省一次扫描）
    if (target && p.targetId !== target.id) p.targetId = target.id

    if (target) {
      // 54 号 V9：多发每发瞄身体上的不同落点
      const dx = target.x + (p.aimOffX ?? 0) - p.x
      const dy = target.y + (p.aimOffY ?? 0) - p.y
      const d = Math.hypot(dx, dy) || 1
      if (tracks) {
        // 51 A32 持续追踪：每帧最多修正 8°，不是瞬间贴脸
        const want = Math.atan2(dy, dx)
        const cur = Math.atan2(p.vy, p.vx)
        let da = normalizeAngle(want - cur)
        const maxTurn = (8 * Math.PI) / 180
        if (Math.abs(da) > maxTurn) da = Math.sign(da) * maxTurn
        p.vx = Math.cos(cur + da)
        p.vy = Math.sin(cur + da)
      }
      const stepLen = p.speed * dt
      if (d <= stepLen + (target.radius * 0.7 + (p.form?.net ? netHalfWidth(p.flightAge) * state.cell : 0)) * (p.form?.hitRadiusMul ?? 1)) {
        onProjectileHit(state, p, target)
        // 穿透还有次数 → 弹丸留着继续飞；否则原地消失
        if (p.life > 0 && p.pierceLeft > 0) {
          keep.push(advanceStage(p, stages))
        }
        continue
      }
      p.x += p.vx * stepLen
      p.y += p.vy * stepLen
    } else {
      // 无追踪（预判直飞 / 单次锁定 / 穿透续飞 / 目标没了）：沿直线走，撞到谁算谁
      if (!p.free) {
        p.free = true
        // 刚刚丢掉目标的那一帧：这一发已经不可能再命中任何东西了（见上面 ②）
        if (!(p.pierceLeft > 0 || p.snap)) p.life = Math.min(p.life, MISS_FADE)
      }
      const moveDt = p.form?.jar ? Math.min(dt,p.life) : dt
      p.x += p.vx * p.speed * moveDt
      p.y += p.vy * p.speed * moveDt
      // 直飞弹（预判 / 单次锁定 / 穿透续飞）：撞到谁算谁 —— 谁的弹丸撞上都得疼
      const struck = pierceHitAt(state, p)
      if (struck) {
        onProjectileHit(state, p, struck)
        if (p.life > 0 && p.pierceLeft > 0) {
          keep.push(advanceStage(p, stages))
          continue
        }
        continue
      }
    }
    // 54 号 V3：抛物线只是表现，进度只给渲染层用（伤害/命中半径/结算时机全不变）
    if (p.form?.jar || (p.form?.track === 'arc' && p.free)) {
      p.arcT = clamp(Math.hypot(p.x - (p.mx ?? p.x), p.y - (p.my ?? p.y)) / Math.max(1, p.arcTotal ?? 1),0,1)
    } else if (p.form?.track === 'arc') {
      const tgt = state.enemies.find((e) => e.id === p.targetId && e.hp > 0)
      if (tgt) {
        const total = p.arcTotal ?? 0
        const rem = Math.hypot(tgt.x - p.x, tgt.y - p.y)
        p.arcT = total > 0 ? clamp(1 - rem / total, 0, 1) : 0
      }
    }
    p.life -= dt
    if (p.life <= 0) {
      if (p.form?.jar && p.x >= 0 && p.x < state.cols*state.cell && p.y >= 0 && p.y < state.rows*state.cell) landOil(state,p,p.x,p.y)
      continue
    }
    // 出界即消：图外两格以外不可能再有熵体（全部在图内），留着只是"残影"
    if (p.x < -pad || p.x > maxX || p.y < -pad || p.y > maxY) continue
    // 58 号 M-77：飞过射程就收（直飞弹命中靠预判，预判丢了还继续画就是"残影"）
    if (p.maxDist && Math.hypot(p.x - (p.mx ?? p.x), p.y - (p.my ?? p.y)) > p.maxDist) {
      if (p.form?.jar && p.x >= 0 && p.x < state.cols*state.cell && p.y >= 0 && p.y < state.rows*state.cell) landOil(state,p,p.x,p.y)
      continue
    }
    keep.push(p)
  }
  state.projectiles = keep.concat(state.projectiles)
}

/** 每个分裂口都能参与，但把当次直击的同一份能量摊开。 */
function splitShare(forks: SplitBranch[]): number {
  return forks.length ? forks.reduce((sum, b) => sum + (b.spec.n === 0 ? 0 : clamp(b.spec.ratio ?? 0.55,0,1)),0) / forks.length : 0
}

type SplitArcBeats = Map<number, { visited: Set<number>; reserved: Set<number> }>

function spawnSplit(
  state: GameState, p: Projectile, e: Enemy, damage: number, forks: SplitBranch[], skip: Set<number>, beats: SplitArcBeats,
): void {
  const weight = forks.reduce((sum, b) => sum + (b.spec.n === 0 ? 0 : clamp(b.spec.ratio ?? 0.55, 0, 1)), 0)
  if (!(weight > 0)) return
  const base = Math.atan2(p.vy, p.vx)
  const inherited = [...skip]
  for (const { spec, outputs, defaultOutput } of forks) {
    const n = Math.floor(spec.n ?? 2)
    if (n < 1) continue
    const spread = spec.spread ?? 0.7
    const pay = damage * clamp(spec.ratio ?? 0.55, 0, 1) / (weight * n)
    if (!(pay > 0) && !p.trial) continue
    for (let i = 0; i < n; i++) {
      const stage = outputs?.[i] ?? defaultOutput
      const mech = stage?.mech ?? {}
      const downstream = stage?.forks ?? []
      const form = stage ? { ...stage.form } : p.form && {
        ...p.form, homing:'none' as const, homingStages:undefined, explosive:false, shrapnel:0,
        plasmaCore:false, focus:false, rail:false, armorCore:false, brake:false,
      }
      if (form) form.track = 'line'
      const arc = form?.glow === 'arc'
      if (arc && form) form.widthMul *= 0.65
      const u = n === 1 ? 0 : i / (n - 1) - 0.5
      const j = Math.sin((p.id * 31 + i * 17) * 12.9898) * 43758.5453
      const jitter = ((j - Math.floor(j)) - 0.5) * (spread / Math.max(2, n))
      const heading = base + u * 2 * spread + jitter
      const multi = mech.multishot
      const volley = multi ? Math.max(2, Math.floor(multi.n ?? 2)) : 1
      const burst = mech.burst ? Math.max(2, Math.floor(mech.burst.n ?? 2)) : 1
      const pierce = mech.pierce
      const count = pierce?.count ?? 0
      const reach = state.cell * Math.max(0, (arc ? (p.chain?.radius ?? 2) : 2) + (mech.charge?.range ?? 0))
      const mode = mech.targeting
      const candidates = !arc && (mode || form?.homing !== 'none') ? enemiesInRange(state, e.x, e.y, reach) : []
      const preferred = mode ? selectTarget(state, candidates, e.x, e.y, reach, mode, skip) : null
      for (let shot = 0; shot < burst; shot++) {
        let beat = arc ? beats.get(shot) : undefined
        if (arc && !beat) {
          beat = shot === 0
            ? { visited: p.arcVisited ?? new Set(skip), reserved: p.arcReserved ?? new Set() }
            : { visited: new Set(skip), reserved: new Set() }
          beats.set(shot, beat)
        }
        for (let ray = 0; ray < volley; ray++) {
          const lane = ray - (volley - 1) / 2
          let angle = heading + lane * (multi?.spread ?? 0.1396)
          let target = preferred
          if (!arc && !target && form?.homing !== 'none') {
            target = selectTarget(state, candidates, e.x, e.y, reach, 'near', skip)
          }
          if (beat) {
            target = splitArcTarget(state, e, angle, reach, beat.visited, beat.reserved, mode)
            if (!target) continue
            beat.reserved.add(target.id)
          }
          if (target) {
            angle = Math.atan2(target.y - e.y, target.x - e.x)
            if (!arc && multi) {
              const distance = Math.hypot(target.x - e.x, target.y - e.y)
              const offset = volleyOffset(lane * (multi.spread ?? 0.1396), distance, target.radius * (form?.hitRadiusMul ?? 1))
              angle += Math.atan2(offset, distance)
            }
          }
          const side = lane * (multi?.spacing ?? 0) * state.cell
          const x = e.x - Math.sin(angle) * side, y = e.y + Math.cos(angle) * side
          const continuous = !arc && form?.homing === 'continuous'
          let splash = mech.splash ?? null
          if (form?.explosive) splash = explosiveSplash(splash, form.shrapnel)
          state.projectiles.push({
            ...p, id:state.nextId++, x, y, px:x, py:y, vx:Math.cos(angle), vy:Math.sin(angle),
            form, damage:pay * (form?.damageMul ?? 1) * (multi?.ratio ?? 1) / volley / burst,
            speed:stage ? p.speed * (form?.speedMul ?? 1) / (p.form?.speedMul ?? 1) : p.speed,
            life:1.2, targetId:continuous ? (target?.id ?? -1) : -1, free:!continuous, snap:true,
            launchDelay:(mech.charge?.delay ?? 0) + shot * (mech.burst?.spacing ?? 0.12) * (mech.haste?.mul ?? 1),
            pierceLeft:arc ? 0 : count, pierceTotal:arc ? 0 : count, stageIdx:0,
            pierceFalloff:pierce?.falloff ?? 0, pierceLastFalloff:pierce?.lastFalloff ?? pierce?.falloff ?? 0,
            hitIds:inherited.slice(), splitPlan:downstream, split:downstream[0]?.spec ?? null, splitDepth:(p.splitDepth ?? 0) + 1,
            splash, chain:mech.chain ?? (arc && count ? {count, radius:reach / state.cell, falloff:0.3} : null),
            slow:mech.slow ?? null, mark:mech.mark ?? null, knock:mech.knock ?? null,
            arcTargetId:arc ? target?.id : undefined, arcVisited:beat?.visited, arcReserved:beat?.reserved,
            mx:x, my:y, maxDist:arc || mech.charge?.range ? reach : 0, arcTotal:0, arcT:0, flightAge:0, aimOffX:0, aimOffY:0,
          })
        }
      }
    }
  }
}

function splitArcTarget(
  state: GameState, origin: Enemy, heading: number, reach: number,
  visited: ReadonlySet<number>, reserved: ReadonlySet<number>, mode?: TargetingMode,
): Enemy | null {
  const candidates = enemiesInRange(state, origin.x, origin.y, reach)
    .filter(other => other.hp > 0 && !visited.has(other.id) && !reserved.has(other.id))
  if (mode) return selectTarget(state, candidates, origin.x, origin.y, reach, mode)
  let nearest: Enemy | null = null
  let cost = Infinity
  for (const other of candidates) {
    const dx = other.x - origin.x, dy = other.y - origin.y
    const distance = Math.hypot(dx, dy)
    if (distance > reach) continue
    const delta = normalizeAngle(Math.atan2(dy, dx) - heading)
    const score = distance + Math.abs(delta) * state.cell * 0.15
    if (score < cost) { cost = score; nearest = other }
  }
  return nearest
}

function pierceHitAt(state: GameState, p: Projectile): Enemy | null {
  // 58 号 M-77：改成"上一帧位置 → 这一帧位置"的线段判定。
  // 原来只测当前点：激光 speedMul 3.2 一帧飞 27px，敌人半径才 10px，会直接从身上穿过去不触发。
  const ax = p.px
  const ay = p.py
  const dx = p.x - ax
  const dy = p.y - ay
  const len2 = dx * dx + dy * dy || 1
  let best: Enemy | null = null
  let bestT = Infinity
  const expansion = p.form?.net ? netHalfWidth(p.flightAge ?? 0) * state.cell : 3
  for (const e of state.enemies) {
    if (e.hp <= 0 || p.hitIds.includes(e.id)) continue
    const t = clamp(((e.x - ax) * dx + (e.y - ay) * dy) / len2, 0, 1)
    const cx = ax + dx * t
    const cy = ay + dy * t
    const d = Math.hypot(e.x - cx, e.y - cy)
    if (d > (e.radius + expansion) * (p.form?.hitRadiusMul ?? 1)) continue
    if (t < bestT) {
      bestT = t
      best = e
    }
  }
  return best
}

/**
 * T10.0.10b：实时演算的「序锚吸收」。
 *
 * 打到锚边的熵体直接消散：不啃、不扣血、不触发终局，只记一条 `vanished`。
 * 返回 true = 已经移除（调用方不要再 keep / bumpAnchor）。
 */
function vanishAtAnchor(state: GameState, e: Enemy): boolean {
  if (state.realtime !== true) return false
  state.stats.vanished++
  pushEvent(state, 'vanish', `${e.name} 触及序锚 · 演算消散`)
  return true
}

function updateEnemies(state: GameState, dt: number): void {
  const keep: Enemy[] = []
  const ground = navStates.get(state)?.ground
  const maxTurn = Math.min(Math.PI, MAX_TURN_RATE * dt)
  const turnCos = Math.cos(maxTurn)
  const turnSin = Math.sin(maxTurn)
  const visDt = dt / Math.max(1, state.visSpeed)
  for (const e of state.enemies) {
    if (e.hp <= 0) {
      // T10.1：击杀掉落倍率（默认 1，不影响原数值）
      const gain = Math.round(e.bounty * (1 + state.cfg.difficulty.bountyPct) * bountyMultiplier())
      if (!state.godLevelIgnore) state.energy += gain
      state.stats.kills++
      state.stats.earned += gain
      // T8：击杀记账 —— 最后一击是谁打的，经验就归谁（反射击杀也算塔的）
      const killer = e.hitBy > 0 ? state.towers.find((t) => t.id === e.hitBy) : null
      if (killer) killer.kills++
      pushFx(state, { kind: 'kill', x: e.x, y: e.y, value: gain })
      pushSfx(state, { kind: 'kill' })
      continue
    }

    // 纯视觉计时按真实时间衰减（除以倍速）：三倍速下 0.12s 的受击闪红
    // 若按模拟时间走只剩 2~3 帧，怪群会红色频闪（用户报过"一闪一闪"）
    e.hitFlash = Math.max(0, e.hitFlash - visDt)
    e.attackFlash = Math.max(0, e.attackFlash - visDt)
    e.squashT = Math.max(0, e.squashT - visDt)
    e.netT = Math.max(0, e.netT - visDt)
    e.age += dt
    // T8 拖拽：减速按模拟时间走，归零时把速度还原
    if (e.slowT > 0) {
      e.slowT = Math.max(0, e.slowT - dt)
      if (e.slowT <= 0) e.slowPct = 0
    }
    // T9 标记：到期把受伤放大还原
    if (e.markT > 0) {
      e.markT = Math.max(0, e.markT - dt)
      if (e.markT <= 0) e.markBonus = 0
    }

    // T10.0.07：退潮不再改变场上熵体的行为。
    // 以前这里有一条"沿 retreatPath 倒流回刷怪点"的分支，已删除：
    // 退潮只是不再刷新怪，不是让所有敌人往回走。

    if (stepTowerEncounter(state, e, dt)) {
      keep.push(e)
      continue
    }
    const nextCell = e.path[e.pathIndex]
    if (e.pathIndex >= e.path.length || nextCell === state.anchorCell) {
      const here = cellAtPos(state, e.x, e.y)
      if (nextToAnchor(state, here)) {
        if (e.attacking !== -1) {
          sweepTowers(state, e.x, e.y, e.x, e.y, bodyRadius(e) + CONTACT_PAD, e)
          if (stepTowerEncounter(state, e, dt)) { keep.push(e); continue }
        }
        if (vanishAtAnchor(state, e)) continue
        bumpAnchor(state, e, anchorBumpTarget(state), dt)
      } else {
        e.attacking = null
        // Recoil at the anchor can put the body back on a non-contact cell.
        // Resume from its actual position instead of waiting on an exhausted route.
        if (e.path.length > 0 || here !== e.cell) assignPath(state, e)
      }
      keep.push(e)
      continue
    }

    if (e.behavior === 'bloodthirsty' && acquireHunterTarget(state, e)) {
      stepTowerEncounter(state, e, dt)
      keep.push(e)
      continue
    }

    e.attacking = null
    e.bumpT = 0
    e.bumpK = 0
    e.bumpPhase = 0
    // Go back to the saved waypoint after passing. Plaza steering can choose a
    // new path when it crosses into a neighboring cell, before the rejoin is complete.
    const rejoin = towerRejoinLeg.get(e)
    const rejoining = rejoin === e.path
    if (rejoin && !rejoining) towerRejoinLeg.delete(e)
    if (rejoining) {
      const point = cellCenterOf(nextCell, state.cols, state.cell)
      const dx = point.x - e.x, dy = point.y - e.y
      const d = Math.hypot(dx, dy)
      const stride = Math.min(d, enemySpeed(e) * state.cell * dt)
      if (d < 1e-6 || (stride > 0 && moveEnemy(state, e, dx / d * stride, dy / d * stride, true))) {
        if (d >= 1e-6) { e.vx = dx / d; e.vy = dy / d }
        e.cell = cellAtPos(state, e.x, e.y)
        e.stuckT = 0
        if (d <= stride + 1e-6 && !towerEncounters.has(e)) {
          e.pathIndex++
          towerRejoinLeg.delete(e)
        }
        keep.push(e)
        continue
      }
    }
    if (!rejoining && ground && plazaStep(state, e, ground, dt)) {
      const w = windStep(state, e.x, e.y, dt)
      if (w.x !== e.x || w.y !== e.y) moveEnemy(state, e, w.x - e.x, w.y - e.y, true)
      e.cell = cellAtPos(state, e.x, e.y)
      keep.push(e)
      continue
    }
    const next = cellCenterOf(nextCell, state.cols, state.cell)
    const speed = enemySpeed(e) * state.cell
    const step = speed * dt
    const dx = next.x - e.x, dy = next.y - e.y
    const d = Math.sqrt(dx * dx + dy * dy)
    const near = Math.min(state.cell * 0.16, Math.max(step, state.cell * 0.035))
    if (d <= near && (e.pathIndex !== 0 || d < 0.001 || moveEnemy(state, e, dx, dy, true))) {
      if (!towerEncounters.has(e)) {
        e.pathIndex++
        e.cell = nextCell
      }
      keep.push(e)
      continue
    }
    // Follow a point ahead of the body, not the center of every cell. The
    // corridor still determines which turn is legal; steering only shapes it.
    let aimX = dx, aimY = dy
    let rollThrough = false
    if (e.pathIndex > 0) {
      const prev = cellCenterOf(e.path[e.pathIndex - 1], state.cols, state.cell)
      const legX = next.x - prev.x, legY = next.y - prev.y
      const len = Math.sqrt(legX * legX + legY * legY)
      if (len > 0) {
        const ux = legX / len, uy = legY / len
        const along = (e.x - prev.x) * ux + (e.y - prev.y) * uy
        const ahead = Math.max(0, along) + state.cell * 0.95
        const after = e.path[e.pathIndex + 1]
        const keepMoving = after !== undefined
        let x = prev.x + ux * Math.min(ahead, len)
        let y = prev.y + uy * Math.min(ahead, len)
        let nx = ux, ny = uy
        if (keepMoving && ahead > len) {
          const end = cellCenterOf(after, state.cols, state.cell)
          const endX = end.x - next.x, endY = end.y - next.y
          const leg = Math.sqrt(endX * endX + endY * endY)
          const reach = Math.min(ahead - len, leg)
          x = next.x + endX * (reach / leg)
          y = next.y + endY * (reach / leg)
          const blend = Math.min(1, reach / (state.cell * 0.7))
          nx += (endX / leg - ux) * blend
          ny += (endY / leg - uy) * blend
        }
        // Continuous, individual sway. Unequal phases and rhythms keep a wave
        // from marching in lockstep; clearance cancels the sway at a tight bend.
        const time = e.age * (0.78 + e.lane * 0.46) * Math.sqrt(e.speed)
        const drift = e.lane * 0.52 + 0.32 * Math.sin(time * 1.53 + e.wobble)
          + 0.11 * Math.sin(time * 0.63 - e.wobble * 1.7)
        const taper = keepMoving ? 1 : clamp((len - along) / (state.cell * 0.85), 0, 1)
        const kind = ground?.surface[e.cell]
        const wide = kind === ROAD_WIDE || kind === ROAD_PLAZA
        const offset = drift * taper * state.cell * (wide ? 2.0 : 1)
        const tx = x - ny * offset, ty = y + nx * offset
        if ((tx - e.x) * ux + (ty - e.y) * uy > 0 && freeSegment(state, e, tx, ty)) {
          aimX = tx - e.x; aimY = ty - e.y
          rollThrough = keepMoving && ahead > len
        } else if ((x - e.x) * ux + (y - e.y) * uy > 0 && freeSegment(state, e, x, y)) {
          aimX = x - e.x; aimY = y - e.y
          rollThrough = keepMoving && ahead > len
        }
        // Advance only after physically entering the waypoint's cell. An
        // outside bend never skips a blocked gate or bypasses the chosen fork.
        if (rollThrough && along >= len - state.cell * 0.24 && cellAtPos(state, e.x, e.y) === nextCell) e.pathIndex++
      }
    }
    // Rotate unit headings only when the requested turn exceeds this step's
    // angular budget. The dot and cross products give both decisions directly.
    const aimLength = Math.sqrt(aimX * aimX + aimY * aimY) || 1
    let vx = aimX / aimLength, vy = aimY / aimLength
    const forward = e.vx * vx + e.vy * vy
    if (forward < turnCos && (e.vx !== 0 || e.vy !== 0)) {
      const signedSin = e.vx * vy - e.vy * vx < 0 ? -turnSin : turnSin
      vx = e.vx * turnCos - e.vy * signedSin
      vy = e.vy * turnCos + e.vx * signedSin
    }
    const stride = Math.min(step, d)
    let moved = false
    if (vx * dx + vy * dy >= d * 0.62) {
      moved = moveEnemy(state, e, vx * stride, vy * stride, true)
      if (moved) { e.vx = vx; e.vy = vy }
    }
    if (!moved) {
      moved = moveEnemy(state, e, dx / d * stride, dy / d * stride, true)
      if (moved) { e.vx = dx / d; e.vy = dy / d }
    }
    if (!moved && stride > 0) {
      e.stuckT += dt
      if (e.stuckT >= 0.2) assignPath(state, e)
    } else e.stuckT = 0
    const w = windStep(state, e.x, e.y, dt)
    if (w.x !== e.x || w.y !== e.y) moveEnemy(state, e, w.x - e.x, w.y - e.y, true)
    e.cell = cellAtPos(state, e.x, e.y)
    keep.push(e)
  }
  state.enemies = keep
  if (state.integrity < 0) state.integrity = 0

  const attackingCounts = new Map<number, number>()
  for (const e of state.enemies) {
    if (e.attacking === null || e.attacking < 0) continue
    attackingCounts.set(e.attacking, (attackingCounts.get(e.attacking) ?? 0) + 1)
  }
  for (const tower of state.towers) tower.attackingCount = attackingCounts.get(tower.id) ?? 0
}

/** 序锚作为撞击目标：半尺寸 0.5 格（和塔同源，视觉上占一格） */
function anchorBumpTarget(state: GameState): Extract<BumpTarget, { kind: 'anchor' }> {
  return { kind: 'anchor', id: -1, x: state.anchor.x, y: state.anchor.y, halfSize: ANCHOR_SOLID }
}

/** 这一格是不是序锚的 4 邻格（路径终点就在这上面） */
function nextToAnchor(state: GameState, cell: number): boolean {
  if (cell < 0 || cell >= state.cols * state.rows) return false
  const acx = state.anchorCell % state.cols
  const acy = Math.floor(state.anchorCell / state.cols)
  const cx = cell % state.cols
  const cy = Math.floor(cell / state.cols)
  return Math.abs(cx - acx) + Math.abs(cy - acy) === 1
}

/**
 * 回弹的一步：沿径向外退，速度随进度线性衰减。
 *
 * `s` 是回弹进度（1 = 刚咬完，0 = 退到位）。
 */
function recoilStep(
  state: GameState,
  e: Enemy,
  ux: number,
  uy: number,
  travel: number,
  recoilTime: number,
  s: number,
  dt: number,
): void {
  const out = ((2 * travel) / Math.max(0.05, recoilTime)) * s
  e.vx = ux
  e.vy = uy
  moveEnemy(state, e, ux * out * dt, uy * out * dt)
}

/** 序锚沿用径向回弹，再回到锚边啃咬。 */
function bumpAnchor(state: GameState, e: Enemy, target: Extract<BumpTarget, { kind: 'anchor' }>, dt: number): void {
  const interval = Math.max(0.05, e.attackInterval)
  const recoilTime = interval * RECOIL_RATIO
  if (e.attacking !== target.id) { e.bumpAng = Number.NaN; e.bumpT = 0 }
  e.attacking = target.id
  if (e.bumpAng !== e.bumpAng) e.bumpAng = Math.atan2(e.y - target.y, e.x - target.x)

  const ca = Math.cos(e.bumpAng)
  const sa = Math.sin(e.bumpAng)
  const rim = (state.cell * target.halfSize) / Math.max(0.35, Math.max(Math.abs(ca), Math.abs(sa)))
  const contact = rim + bodyRadius(e) + CONTACT_PAD
  const distNow = Math.hypot(e.x - target.x, e.y - target.y) || 1
  const ux = (e.x - target.x) / distNow
  const uy = (e.y - target.y) / distNow
  // 攻击态：标记"正在啃"。渲染层据此做啃咬形变 ——
  // 等待冷却期间**位置不能动**（动了会破坏判定、还会推挤邻居），
  // 但形状可以动，所以"在动"由形变表达。
  e.bumpK = 0.35

  // ① 回弹：沿径向外退，总位移 ≈ RECOIL_PUSH 格
  //
  // 速度曲线：原来是从起速**线性衰减到 0**，尾巴那几帧位移不到 0.05px —— 看着就是
  // "退到一半定住了"（用户报"回退完会停顿"）。现在给尾速留一个下限（RECOIL_TAIL），
  // 尾巴仍在退、只是慢。为保持整段位移量不变，速度曲线按新形状重新归一化。
  if (e.bumpT > 0) {
    e.bumpPhase = 1
    e.bumpT = Math.max(0, e.bumpT - dt)
    const travel = state.cell * RECOIL_PUSH
    const s = e.bumpT / Math.max(0.05, recoilTime) // 1 → 0
    recoilStep(state, e, ux, uy, travel, recoilTime, s, dt)
    return
  }
  e.bumpPhase = 0

  // ② 贴上之后
  if (distNow <= contact + state.cell * 0.08) {
    if (landBite(state, e, target, interval)) {
      e.bumpT = recoilTime
      e.bumpAng = pickBumpAngle(state, e, target, e.bumpAng)
      return
    }
    // ③ 咬合间隙：贴住塔，等下一口的冷却走完
    //
    // 原来这里是直接 return —— 位置一帧不动，高倍速下就是肉眼可见的卡顿
    // （用户报"触塔后有停顿"）。现在让它**沿切向磨蹭**：像在磨塔身，
    // 每帧都有位移，但径向距离不变（仍然是"贴住"），不影响伤害判定。
    //
    // 切向位移用**正弦**（位置项），不是速度项 —— 位置项不会累积漂移，
    // 而且正弦的两端速度为零，摩擦感自然。
    // 贴住塔等冷却的这段时间：**位置不动**。
    //
    // 这里试过在位置层做文章（切向磨蹭 / 径向呼吸 / 单向外移），全部失败：
    //   · 切向横移 → 密集堆里互相推挤，一群怪被顶成原地打转（t401）
    //   · 径向呼吸 → 反向时撞塔被弹回，高频抖动，更糟
    //   · 单向外移 → 累积外移，脱离接触距离，跳出攻击态再来一遍
    // 结论：**位置层的任何"假动作"都会破坏判定或制造推挤**。
    //
    // 所以"在动"这件事交给**渲染层**：啃咬形变（挤压 + 抖动），
    // 轮廓在动、位置完全不动 → 零副作用。sim 层只把"正在啃"这个状态记下来。
    return
  }

  // ④ 冲撞：略快于平时，朝接触点撞过去
  const tx = target.x + ca * contact
  const ty = target.y + sa * contact
  const dx = tx - e.x
  const dy = ty - e.y
  const d = Math.hypot(dx, dy)
  if (d > 1e-3) {
    e.vx = dx / d
    e.vy = dy / d
    // 冲撞也吃拖拽：被减速的熵体冲得更慢（不然"减速"只影响走路、不影响啃塔）
    const speed = enemySpeed(e) * state.cell * dt * 1.15
    const step = Math.min(d, speed)
    if (!moveEnemy(state, e, e.vx * step, e.vy * step)) {
      // A jittered contact angle can be occluded by the inside of a bend.
      // Return to the corridor center before trying a different approach.
      e.bumpAng = Math.atan2(uy, ux)
      const here = cellAtPos(state, e.x, e.y)
      if (terrainOpen(state, here)) {
        const c = cellCenterOf(here, state.cols, state.cell)
        const back = Math.hypot(c.x - e.x, c.y - e.y)
        if (back > 0) moveEnemy(state, e, (c.x - e.x) * Math.min(1, speed / back), (c.y - e.y) * Math.min(1, speed / back))
      }
    }
  }
}

/** Both targets consume the same attack cooldown, including after a target change. */
function landBite(state: GameState, e: Enemy, target: BumpTarget, interval: number): boolean {
  if (state.time - e.hitAt < interval - 1e-6) return false
  e.hitAt = state.time
  e.attackFlash = 0.24
  if (target.kind === 'tower') {
    pushFx(state, { kind: 'towerHit', x: e.x, y: e.y })
    damageTower(state, target.tower, e.dps * e.attackInterval, e)
  } else {
    biteAnchor(state, e)
  }
  return true
}

/** 撞完换一个略微偏移的方位角；偏移后站不下的角度丢弃 */
function pickBumpAngle(state: GameState, e: Enemy, target: BumpTarget, base: number): number {
  const r = bodyRadius(e)
  const jitter = (hashCell(e.id, Math.floor(state.time * 97) + 3, 29) - 0.5) * 2 * BUMP_JITTER
  for (const a of [base + jitter, base - jitter * 0.6, base]) {
    const rim = (state.cell * target.halfSize) / Math.max(0.35, Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))))
    const d = rim + r + CONTACT_PAD
    const x = target.x + Math.cos(a) * d, y = target.y + Math.sin(a) * d
    if (circleFitsRoad(state, x, y, r) && !sweepTowers(state, x, y, x, y, r)) return a
  }
  return base
}

/** 圆是否完全落在路面内（用于选撞击方位，避免一头撞进墙里） */
function circleFitsRoad(state: GameState, x: number, y: number, r: number): boolean {
  const cell = state.cell
  const cx = Math.floor(x / cell)
  const cy = Math.floor(y / cell)
  for (let gy = cy - 1; gy <= cy + 1; gy++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      const half = solidHalf(state, gx, gy)
      if (half <= 0) continue
      const bx0 = gx * cell + (cell * 0.5 - half)
      const by0 = gy * cell + (cell * 0.5 - half)
      const qx = clamp(x, bx0, bx0 + half * 2)
      const qy = clamp(y, by0, by0 + half * 2)
      if (Math.hypot(x - qx, y - qy) < r) return false
    }
  }
  return true
}

/**
 * 塔挨一口。
 *
 * T8：多一个攻击者参数 —— 「石座·反弹」要把这一口的一部分还给那只熵体
 * （塔闪一下 + 熵体同时闪红掉血，两边都看得见）。
 */
function damageTower(state: GameState, tower: Tower, amount: number, attacker?: Enemy): void {
  if (!state.godLevelIgnore) tower.structure -= amount
  tower.hitFlash = Math.min(0.4, tower.hitFlash + 0.18)
  const spec = tower.mech.reflect
  let back = spec?.ratio ?? 0
  // 反噬·触发：结构比例低于阈值时翻倍（残血时咬回去更重）
  if (spec?.trigger !== undefined && tower.maxStructure > 0) {
    if (tower.structure / tower.maxStructure <= spec.trigger) back *= 2
  }
  if (attacker && back > 0) {
    const dmg = Math.max(1, amount * back)
    applyDamage(state, tower.id, attacker, dmg, tower.stats.armorPen)
    attacker.hitFlash = Math.max(attacker.hitFlash, 0.18)
    pushFx(state, { kind: 'reflect', x: attacker.x, y: attacker.y })
    // 反噬·范围：咬你的那一口，周围一圈也一起还（半额）
    const radiusPx = Math.max(0, spec?.radius ?? 0) * state.cell
    if (radiusPx > 0) {
      const center = cellCenter(tower.cx, tower.cy, state.cell)
      for (const other of state.enemies) {
        if (other === attacker || other.hp <= 0) continue
        if (Math.hypot(other.x - center.x, other.y - center.y) > radiusPx) continue
        applyDamage(state, tower.id, other, dmg * 0.5, tower.stats.armorPen)
        other.hitFlash = Math.max(other.hitFlash, 0.15)
        pushFx(state, { kind: 'reflect', x: other.x, y: other.y })
      }
    }
  }
  if (tower.structure <= 0) destroyTower(state, tower)
  else pushSfx(state, { kind: 'towerHit' })
}

function destroyTower(state: GameState, tower: Tower): void {
  if (!removeTowerFromBoard(state, tower)) return
  // T10.2：拆掉的塔留一份快照，跨天按原样放回（结构 / 附槽里的件都在）
  state.fallenTowers.push(cloneTower(tower))
  state.stats.towersLost++
  const c = cellCenter(tower.cx, tower.cy, state.cell)
  pushFx(state, { kind: 'towerDown', x: c.x, y: c.y })
  pushSfx(state, { kind: 'towerDown' })
  pushEvent(state, 'lost', `一座弹射塔被拆解 · (${tower.cx}, ${tower.cy})`)
}

/**
 * T5 E1：啃序锚。熵体**不消失**，停在锚边按 `attackInterval` 一直啃。
 * 单次伤害 = dps × attackInterval；上限 -1 = 无限血时照样记账、照样播特效，但血量不掉。
 */
function biteAnchor(state: GameState, e: Enemy): void {
  const amount = e.dps * e.attackInterval
  state.stats.anchorHits++
  state.stats.anchorDamage += amount
  if (!state.godLevelIgnore && state.maxIntegrity >= 0) state.integrity -= amount
  pushFx(state, { kind: 'anchorHit', x: state.anchor.x, y: state.anchor.y, value: amount })
  pushSfx(state, { kind: 'anchorHit' })
  pushEvent(state, 'anchorHit', `${e.name} 在啃序锚 · 棱晶 −${Math.round(amount)}`)
}

export function dirtCells(state: GameState): number {
  let n = 0
  for (let i = 0; i < state.dirt.length; i++) if (state.dirt[i] > 0.001) n++
  return n
}

export function dirtEntropy(state: GameState): number {
  let sum = 0
  for (let i = 0; i < state.dirt.length; i++) sum += state.dirt[i]
  return sum
}

export function tideStatus(state: GameState): TideStatus | null {
  return describeTide(state.tide, state.time, state.cfg.level.boss)
}

export function describeTide(tide: TideDef | null, time: number, boss = false): TideStatus | null {
  if (!tide) return null
  const { phases, total } = tide
  const t = Math.min(time, total)
  const phaseIndex = tidePhaseIndexAt(tide, t)
  if (phaseIndex < 0) return null
  const phaseFrom = phaseIndex === 0 ? 0 : phases[phaseIndex - 1].to
  const phaseTo = phases[phaseIndex].to
  const snow = boss && phaseIndex === phases.length - 1 && t < total
  return {
    total,
    now: t,
    phases: phases.map((p, i) => ({
      name: p.name,
      from: i === 0 ? 0 : phases[i - 1].to,
      to: p.to,
      color: p.color,
    })),
    phaseIndex,
    phaseProgress: clamp((t - phaseFrom) / Math.max(0.001, phaseTo - phaseFrom), 0, 1),
    remain: Math.max(0, total - t),
    snow,
  }
}

function checkPhase(state: GameState): void {
  // 上限为 -1（无限）时永远不碎
  if (state.maxIntegrity < 0) {
    state.integrity = Math.max(state.integrity, 0)
  } else if (state.realtime === true) {
    // T10.0.10b：实时演算里序锚不会炸。熵体碰锚就消散，不会把血打到 0；
    // 这里再兜一层，避免残留的 0 血状态在开关切换后立刻判负。
    state.integrity = Math.max(state.integrity, 0)
  } else if (state.integrity <= 0) {
    state.integrity = 0
    state.phase = 'lost'
    state.result = { won: false, phi: false }
    state.enemies = []
    state.projectiles = []
    state.blasts = []
    pushSfx(state, { kind: 'shatter' })
    pushEvent(state, 'lose', '序锚碎裂，这片秩序被遗忘了')
    return
  }

  if (state.phase === 'won') return

  // T5：唯一的胜利条件就是撑到潮汐结束。
  //
  // 注意：有潮汐表时**不在这里直接判胜** —— 吐息冲刷要先演完（1.6 秒），
  // 由 updateBreath 里的 breathSettle 收尾。这里判胜会把冲刷演出直接跳过。
  // T10.2：多天关卡只有**最后一天**走完才结算；中间天数由 endDay 接走。
  if (state.tide && state.day >= state.days && state.time >= state.tide.total && !state.breathDone) {
    win(state)
  }
}

function win(state: GameState): void {
  state.phase = 'won'
  // T5 D：φ = 本局序锚从未被击中过（与血量上限/调试命令无关）
  const phi = state.stats.anchorHits === 0
  state.result = { won: true, phi }
  state.projectiles = []
    state.blasts = []
  state.enemies = []
  state.spawnQueue = []
  pushEvent(state, 'win', phi ? 'φ · 序锚无损' : '潮水退了')
}

// ---------------------------------------------------------------- 小工具

/**
 * T5 G5：换掉属性覆盖层。
 * **只对之后出生的熵体生效**：场上已有的按出生那一刻的数值走（不改写已有实体）。
 */
export function setBalance(state: GameState, cfg: BalanceConfig): void {
  state.balance = cfg
}

/** 测试模式：直接改序流 */
export function setEnergy(state: GameState, value: number): void {
  if (!state.godLevelIgnore && Number.isFinite(value)) state.energy = Math.max(0, Math.floor(value))
}

/** 测试模式：跳到第 n 波（1 起） */
export function jumpToWave(state: GameState, n: number): boolean {
  const waves = state.planWaves.length ? state.planWaves : state.waves
  if (!Number.isInteger(n) || n < 1 || n > waves.length) return false
  const index = n - 1
  state.wavesStarted = index
  state.time = waves[index].at
  state.spawnQueue = []
  loopingWaves.delete(state)
  state.enemies = []
  state.projectiles = []
  state.blasts = []
  return true
}

/** 测试模式：直接结算 */
export function forceEnd(state: GameState, won: boolean): void {
  state.phase = won ? 'won' : 'lost'
  state.result = { won, phi: won && state.stats.anchorHits === 0 }
  state.projectiles = []
    state.blasts = []
  state.enemies = []
  state.spawnQueue = []
  if (!won) {
    state.integrity = 0
    pushSfx(state, { kind: 'shatter' })
  }
  pushEvent(state, won ? 'win' : 'lose', won ? 'φ · 序锚无损（测试）' : '序锚碎裂（测试）')
}

export function normalizeAngle(a: number): number {
  let x = a
  while (x > Math.PI) x -= Math.PI * 2
  while (x < -Math.PI) x += Math.PI * 2
  return x
}

function pushEvent(state: GameState, kind: string, text: string): void {
  state.events.push({ id: state.nextId++, t: state.time, kind, text })
  if (state.events.length > MAX_EVENTS) state.events.shift()
}

function pushFx(state: GameState, fx: FxEvent): void {
  state.fx.push(fx)
  if (state.fx.length > MAX_FX) state.fx.shift()
}

function pushDamageNumber(state: GameState, event: DamageNumberEvent): void {
  if (!Number.isFinite(event.damage) || event.damage <= 0) return
  const queue = state.damageNumbers ?? (state.damageNumbers = [])
  queue.push(event)
  if (queue.length > DAMAGE_FEEDBACK.maxLabels) {
    queue.splice(0, queue.length - DAMAGE_FEEDBACK.maxLabels)
  }
}

/** 音效提示：主循环每帧取走，所以这里只排个队、不做去重（去重交给音频层限速） */
function pushSfx(state: GameState, cue: GameState['sfx'][number]): void {
  if (state.sfx.length >= MAX_SFX) return
  state.sfx.push(cue)
}

/**
 * 编辑器绿线：以最短路为骨架，**只在手绘岔口处分叉**。
 *
 * 没有标岔口的地方只有一条线（那里本来也没得选）；标了岔口，每个出口各画一条。
 */
export function routeVariants(state: GameState): number[][] {
  return navigationPreview(createNavigation(state), state.spawns)
}

/** 给编辑器用的实时校验：每个刷怪点都有一条到序锚的路 */
export function mapValidation(state: GameState): { ok: boolean; errors: string[]; paths: number[][] } {
  const errors: string[] = []
  let anchors = 0
  let spawns = 0
  for (let i = 0; i < state.tiles.length; i++) {
    if (state.tiles[i] === TILE_ANCHOR) anchors++
    if (state.tiles[i] === TILE_SPAWN) spawns++
  }
  if (anchors !== 1) errors.push(anchors === 0 ? '缺少序锚' : '序锚只能有一个')
  if (spawns < 1) errors.push('至少需要一个刷怪点')

  const nav = createNavigation(state)
  const field = asFlowField(nav)
  const paths = navigationPreview(nav, state.spawns)
  const reached = new Set<number>()
  for (const p of paths) for (const c of p) reached.add(c)

  for (const s of state.spawns) {
    if (reached.has(s) || field.dist[s] < 0) {
      if (field.dist[s] < 0) {
        errors.push(`刷怪点 (${(s % state.cols) + 1}, ${Math.floor(s / state.cols) + 1}) 无法抵达序锚`)
      }
      continue
    }
  }
  return { ok: errors.length === 0, errors, paths }
}

// ---------------------------------------------------------------- 界面快照

export function makeSnapshot(state: GameState): Snapshot {
  const waveTotal = state.waves.length
  const waveIndex = waveTotal === 0 ? 0 : clamp(state.wavesStarted - 1, 0, waveTotal - 1)
  const waveDef: WaveDef | undefined = state.waves[waveIndex]

  const towers: TowerSummary[] = state.towers.map((t) => {
    const base = state.cfg.parts.bases.find((b) => b.id === t.parts.baseId)
    const launcher = state.cfg.parts.launchers.find((l) => l.id === t.parts.launcherId)
    const proj = state.cfg.parts.projectiles.find((p) => p.id === t.parts.projectileId)
    return {
      id: t.id,
      cx: t.cx,
      cy: t.cy,
      baseName: base?.name ?? '—',
      launcherName: launcher?.name ?? '—',
      projectileName: proj?.name ?? '—',
      damage: t.stats.damage,
      interval: t.stats.interval,
      range: t.stats.range,
      structure: Math.max(0, Math.round(t.structure)),
      maxStructure: t.maxStructure,
      kills: t.kills,
      level: t.level,
      xp: t.xp,
      xpNext: xpToNext(t.level, t.xp, maxLevelOf(state.cfg.upgrades)),
    }
  })

  const enemies = state.enemies.map((e) => ({
    id: e.id,
    typeId: e.typeId,
    name: e.name,
    hp: Math.max(0, Math.round(e.hp)),
    maxHp: e.maxHp,
    speed: e.speed,
    dps: e.dps,
    traits: e.traits,
    x: e.x,
    y: e.y,
    radius: e.radius,
    color: e.color,
    attacking: e.attacking !== null,
  }))

  return {
    phase: state.phase,
    difficulty: state.cfg.difficulty.id,
    time: state.time,
    stock: { ore: Math.max(0, Math.floor(state.stock.ore)), rare: Math.max(0, Math.floor(state.stock.rare)) },
    day: state.day,
    days: state.days,
    deployPending: state.deployPending,
    integrity: Math.max(0, Math.round(state.integrity)),
    maxIntegrity: state.maxIntegrity,
    energy: Math.floor(state.energy),
    towerCost: state.cfg.region.towerCost,
    concentration: concentration(state),
    hpBonus: hpMultiplier(state) - 1,
    dirtCells: dirtCells(state),
    entropyTotal: dirtEntropy(state),
    waveIndex,
    waveTotal,
    waveLabel: waveDef?.label ?? '—',
    waveName: waveDef?.name ?? '—',
    remaining: state.enemies.length + state.spawnQueue.length,
    tide: tideStatus(state),
    towers,
    enemies,
    anchorCell: { x: state.anchorCell % state.cols, y: Math.floor(state.anchorCell / state.cols) },
    anchorLevel: state.anchorLevel,
    anchorMaxLevel: maxLevelOf(state.cfg.upgrades),
    kills: state.stats.kills,
    anchorHits: state.stats.anchorHits,
    towersLost: state.stats.towersLost,
    vanished: state.stats.vanished,
    realtime: state.realtime === true,
    events: state.events.slice(-6).reverse(),
    result: state.result,
  }
}
