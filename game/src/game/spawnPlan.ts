import { projectStorage } from '../save/fileStorage'
import { normalizeScheduleTitle } from '../core/schedule'
// T3.1 刷怪方案：默认方案、校验、相位解析、存档。纯数据，不碰 DOM（localStorage 由 save 层调用）。
import { LEVEL_BOOK } from '../data'
import type {
  BatchNode,
  DayNode,
  LevelDef,
  PlanWaveRuntime,
  ScheduleDef,
  SpawnGroupDef,
  SpawnPlan,
  SpawnWaveDef,
  TideDef,
  TideNode,
  WaveNode,
} from '../core/types'
import { phaseStartTime } from '../core/tide'

export const PLAN_KEY = (levelId: string): string => `cunxu.spawn.${levelId}`
/**
 * T10.0.06：波次排程的唯一真源。
 *
 * 为什么不塞进 `cunxu.tunables.v1`：调参表刻意做成「平铺的标量」，
 * 而天→潮→波→批是四层嵌套；硬塞成 JSON 字符串会让读盘归一化、导入导出、
 * 回读校验三处都要特殊照顾。单独一个键可以整份原子写、整份回读比对，
 * 也不会因为「清空游戏属性」把玩家辛苦排的波一起删掉。
 */
export const SCHEDULE_KEY = (levelId: string): string => `cunxu.schedule.v1.${levelId}`
export const PANEL_KEY = 'cunxu.spawn.panel'
export const PANEL_PREFS_KEY = 'cunxu.spawn.prefs'

export function findLevel(levelId: string): LevelDef | null {
  for (const sector of LEVEL_BOOK.sectors) {
    for (const level of sector.levels) if (level.id === levelId) return level
  }
  return null
}

/** 把一关的默认波次转成一套方案：所有刷怪格一个组 */
export function defaultPlan(levelId: string, cells: number[], cols: number, rows: number): SpawnPlan {
  const level = findLevel(levelId)
  const waves = level?.spawn ?? []
  const group: SpawnGroupDef = {
    id: 'g0',
    name: '组 A',
    cells: [...cells],
    waves: waves.map((w) => ({
      label: w.label,
      name: w.name,
      at: w.at,
      speedMul: w.speedMul ?? 1,
      hpMul: 1,
      countMul: 1,
      batches: w.groups.map((g) => ({
        enemy: g.enemy,
        count: g.count,
        mode: g.mode ?? 'burst',
        spread: g.spread ?? 1.4,
        gap: g.gap ?? 0,
        delay: g.delay ?? 0,
      })),
    })),
  }
  return { cols, rows, groups: [group] }
}

/**
 * 相位起点：按名字找对应段的起点（T10.0.04 起四段表也正确）。
 * 旧两段表的退回口径在 `phaseStartTime` 里统一处理，行为不变。
 */
const PHASE_START = (tide: TideDef | null, phase: 'rise' | 'peak' | 'ebb'): number =>
  phaseStartTime(tide?.phases ?? [], phase)

export function resolvePlan(plan: SpawnPlan, tide: TideDef | null): PlanWaveRuntime[] {
  const out: PlanWaveRuntime[] = []
  for (const g of plan.groups) {
    for (const w of g.waves) {
      const base =
        w.phase !== undefined ? PHASE_START(tide, w.phase) + (w.phaseOffset ?? 0) : w.at ?? 0
      out.push({
        at: base,
        label: w.label || '未命名波',
        batches: w.batches.map((b) => ({
          enemy: b.enemy,
          mix: b.mix,
          count: Math.max(1, Math.round(b.count)),
          mode: b.mode,
          spread: b.spread,
          gap: b.gap,
          delay: b.delay,
          cells: [...g.cells],
          speedMul: w.speedMul ?? 1,
          hpMul: w.hpMul ?? 1,
          countMul: w.countMul ?? 1,
        })),
      })
    }
  }
  out.sort((a, b) => a.at - b.at)
  return out
}

export function planTotal(plan: SpawnPlan): number {
  let n = 0
  for (const g of plan.groups)
    for (const w of g.waves) for (const b of w.batches) n += Math.round(b.count * (w.countMul ?? 1))
  return n
}

/** 地图覆盖只移除失效的格子，保留组及其排程引用。 */
export function pruneSpawnCells(plan: SpawnPlan, map: { cols: number; rows: number; spawns: readonly number[] }): SpawnPlan {
  if (plan.cols !== map.cols || plan.rows !== map.rows) return plan
  const live = new Set(map.spawns)
  let changed = false
  const groups = plan.groups.map((group) => {
    const cells = group.cells.filter((cell) => live.has(cell))
    if (cells.length === group.cells.length) return group
    changed = true
    return { ...group, cells }
  })
  return changed ? { ...plan, groups } : plan
}

export function validatePlan(
  plan: SpawnPlan,
  draftCells: number[],
  opts: { cellsOnly?: boolean } = {},
): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const owner = new Map<number, string>()
  for (const g of plan.groups) {
    if (g.cells.length === 0) warnings.push(`${g.name} 没有可用刷怪格，对应批次暂不刷怪`)
    for (const c of g.cells) {
      const prev = owner.get(c)
      if (prev && prev !== g.id) errors.push(`(${c % plan.cols}, ${Math.floor(c / plan.cols)}) 已属于另一个组`)
      owner.set(c, g.id)
      if (!draftCells.includes(c)) errors.push(`组 ${g.name} 的 (${c % plan.cols}, ${Math.floor(c / plan.cols)}) 不是刷怪格`)
    }
    // T10.0.06：波和批已经搬进 ScheduleDef；这里只校验「刷怪格归组」。
    if (opts.cellsOnly) continue
    for (const w of g.waves) {
      // T10.0.04：波次数组顺序 = 引导条上的显示顺序，时间各自独立；
      // 引擎在 resolvePlan 里会按 at 重排。旧版这里强制数组递增，
      // 导致拖动引导条改顺序后「完成」被禁用 —— 那已经不是有效约束了。
      if (w.batches.length === 0) errors.push(`${g.name} 的「${w.label}」没有批次`)
      for (const b of w.batches) {
        if (b.mix && b.mix.reduce((a, m) => a + m.weight, 0) <= 0) errors.push('批次没有可生成类型')
        if (!b.mix && !b.enemy) errors.push('批次没有敌人类型')
      }
    }
    if (g.waves.length === 0) warnings.push(`${g.name} 没有波次，本局不会有怪`)
  }
  return { errors, warnings }
}

export function exportPlan(plan: SpawnPlan): string {
  return JSON.stringify(plan, null, 2)
}

export function parsePlan(text: string): SpawnPlan | null {
  try {
    const p = JSON.parse(text) as SpawnPlan
    if (!p || !Array.isArray(p.groups) || typeof p.cols !== 'number') return null
    return p
  } catch {
    return null
  }
}

/** 只用到这三个方法；测试里可以注入内存实现（node 环境没有 localStorage） */
export interface ScheduleStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const storage = (): ScheduleStore | null => {
  try {
    return typeof window === 'undefined' ? null : projectStorage()
  } catch {
    return null
  }
}

export function loadSpawnPlan(levelId: string): SpawnPlan | null {
  try {
    const raw = storage()?.getItem(PLAN_KEY(levelId))
    return raw ? parsePlan(raw) : null
  } catch {
    return null
  }
}

export function saveSpawnPlan(levelId: string, plan: SpawnPlan): boolean {
  try {
    const store = storage()
    if (!store) return false
    const key = PLAN_KEY(levelId)
    const text = JSON.stringify(plan)
    if (store.getItem(key) !== text) store.setItem(key, text)
    return store.getItem(key) === text
  } catch {
    return false
  }
}

export function clearSpawnPlan(levelId: string): void {
  try {
    storage()?.removeItem(PLAN_KEY(levelId))
  } catch {
    /* 忽略 */
  }
}

// ---------------------------------------------------------------- T10.0.06 排程存盘

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

const asString = (v: unknown, fallback: string): string =>
  typeof v === 'string' && v.trim().length > 0 ? v : fallback

const finiteOrUndefined = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

/** 非法数字保留成 NaN：写盘后变 null，回读校验会把它当成「没存好」 */
const finiteOrNaN = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : NaN

function normalizeBatch(raw: unknown, di: number, wi: number, bi: number): BatchNode | null {
  if (!isRecord(raw)) return null
  const batch: BatchNode = {
    id: asString(raw.id, `batch-${di + 1}-${wi + 1}-${bi + 1}`),
    count: finiteOrNaN(raw.count),
    groups: Array.isArray(raw.groups)
      ? raw.groups.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [],
  }
  if (typeof raw.enemy === 'string' && raw.enemy) batch.enemy = raw.enemy
  if (Array.isArray(raw.mix)) {
    const mix = raw.mix
      .filter(isRecord)
      .map((m) => ({ enemy: typeof m.enemy === 'string' ? m.enemy : '', weight: finiteOrNaN(m.weight) }))
      .filter((m) => m.enemy.length > 0)
    if (mix.length > 0) batch.mix = mix
  }
  if (raw.mode === 'burst' || raw.mode === 'stream') batch.mode = raw.mode
  const interval = finiteOrUndefined(raw.interval)
  if (interval !== undefined) batch.interval = interval
  const spread = finiteOrUndefined(raw.spread)
  if (spread !== undefined) batch.spread = spread
  const delay = finiteOrUndefined(raw.delay)
  if (delay !== undefined) batch.delay = delay
  const repeatEvery = finiteOrUndefined(raw.repeatEvery)
  if (repeatEvery !== undefined) batch.repeatEvery = repeatEvery
  if (typeof raw.name === 'string') batch.name = raw.name
  return batch
}

function normalizeWave(raw: unknown, di: number, wi: number): WaveNode | null {
  if (!isRecord(raw) || !Array.isArray(raw.batches)) return null
  const wave: WaveNode = {
    id: asString(raw.id, `wave-${di + 1}-${wi + 1}`),
    label: asString(raw.label, `波次 ${wi + 1}`),
    batches: [],
  }
  if (typeof raw.name === 'string') wave.name = raw.name
  const at = finiteOrUndefined(raw.at)
  if (at !== undefined) wave.at = at
  for (const key of ['speedMul', 'hpMul', 'countMul', 'repeatEvery'] as const) {
    const v = finiteOrUndefined(raw[key])
    if (v !== undefined) wave[key] = v
  }
  raw.batches.forEach((batch, bi) => {
    const node = normalizeBatch(batch, di, wi, bi)
    if (node) wave.batches.push(node)
  })
  return wave
}

/**
 * 读盘 / 回读共用的结构归一化：坏节点丢弃，缺省值补齐。
 * 返回 null = 根本不是一份排程（上层按「没有存档」处理，绝不崩）。
 */
export function normalizeSchedule(raw: unknown): ScheduleDef | null {
  if (!isRecord(raw) || !Array.isArray(raw.days)) return null
  const days: DayNode[] = []
  raw.days.forEach((rawDay, di) => {
    if (!isRecord(rawDay) || !Array.isArray(rawDay.tides)) return
    const tides: TideNode[] = []
    rawDay.tides.forEach((rawTide, ti) => {
      if (!isRecord(rawTide) || !Array.isArray(rawTide.waves)) return
      const waves: WaveNode[] = []
      rawTide.waves.forEach((rawWave, wi) => {
        const wave = normalizeWave(rawWave, di, wi)
        if (wave) waves.push(wave)
      })
      const title = normalizeScheduleTitle(rawTide.title)
      tides.push({
        id: asString(rawTide.id, `tide-${di + 1}-${ti + 1}`),
        name: asString(rawTide.name, `第 ${ti + 1} 潮`),
        seconds: finiteOrUndefined(rawTide.seconds) ?? 0,
        color: asString(rawTide.color, '#7fe6ff'),
        ...(title && { title }),
        waves,
      })
    })
    const title = normalizeScheduleTitle(rawDay.title)
    days.push({
      id: asString(rawDay.id, `day-${di + 1}`),
      name: asString(rawDay.name, `第 ${di + 1} 天`),
      ...(title && { title }),
      tides,
    })
  })
  if (days.length === 0) return null
  const out: ScheduleDef = { days }
  if (Array.isArray(raw.palette)) {
    const palette = raw.palette.filter((c): c is string => typeof c === 'string')
    if (palette.length > 0) out.palette = palette
  }
  return out
}

export interface ScheduleSaveResult {
  ok: boolean
  errors: string[]
}

/**
 * 回读校验：写完之后立刻读回来，逐层比对条数 / id / 关键字段。
 *
 * 这是「绝不能显示已保存但其实没存」的最后一道闸：
 * 只要有一处对不上，`saveSchedule` 返回 ok=false，界面显示「未保存」。
 */
export function verifyScheduleReadback(expected: ScheduleDef, actual: unknown): ScheduleSaveResult {
  if (!isRecord(actual) || !Array.isArray(actual.days)) {
    return { ok: false, errors: ['回读不是一份排程（days 缺失）'] }
  }
  const errors: string[] = []
  const days = actual.days
  if (days.length !== expected.days.length) {
    errors.push(`天数不一致：写 ${expected.days.length}，读 ${days.length}`)
  }

  const eq = (a: unknown, b: unknown): boolean =>
    typeof a === 'number' && typeof b === 'number' ? Object.is(a, b) : a === b

  const checkTitle = (label: string, raw: unknown, expected: DayNode['title']) => {
    const matches = expected
      ? isRecord(raw) && raw.text === expected.text && raw.tier === expected.tier && raw.subtitle === expected.subtitle
        && raw.durationSeconds === expected.durationSeconds && JSON.stringify(raw.notes) === JSON.stringify(expected.notes)
        && raw.color === expected.color
      : raw === undefined
    if (!matches) {
      errors.push(`${label}入场标题不一致`)
    }
  }

  const count = Math.min(days.length, expected.days.length)
  for (let di = 0; di < count; di++) {
    const day = days[di]
    const wantDay = expected.days[di]!
    if (!isRecord(day) || !Array.isArray(day.tides)) {
      errors.push(`第 ${di + 1} 天回读结构坏了`)
      continue
    }
    if (!eq(day.id, wantDay.id)) errors.push(`第 ${di + 1} 天 id 不一致：${String(day.id)}`)
    if (!eq(day.name, wantDay.name)) errors.push(`第 ${di + 1} 天名字不一致`)
    checkTitle(`第 ${di + 1} 天`, day.title, wantDay.title)
    const tides = day.tides
    if (tides.length !== wantDay.tides.length) {
      errors.push(`第 ${di + 1} 天潮数不一致：写 ${wantDay.tides.length}，读 ${tides.length}`)
    }
    const tideCount = Math.min(tides.length, wantDay.tides.length)
    for (let ti = 0; ti < tideCount; ti++) {
      const tide = tides[ti]
      const wantTide = wantDay.tides[ti]!
      if (!isRecord(tide) || !Array.isArray(tide.waves)) {
        errors.push(`第 ${di + 1} 天第 ${ti + 1} 潮回读结构坏了`)
        continue
      }
      if (!eq(tide.id, wantTide.id)) errors.push(`潮 id 不一致：${String(tide.id)}`)
      if (!eq(tide.seconds, wantTide.seconds)) {
        errors.push(`「${String(tide.name ?? wantTide.name)}」时长不一致：写 ${wantTide.seconds}，读 ${String(tide.seconds)}`)
      }
      checkTitle(`第 ${di + 1} 天第 ${ti + 1} 潮`, tide.title, wantTide.title)
      const waves = tide.waves
      if (waves.length !== wantTide.waves.length) {
        errors.push(`「${wantTide.name}」波数不一致：写 ${wantTide.waves.length}，读 ${waves.length}`)
      }
      const waveCount = Math.min(waves.length, wantTide.waves.length)
      for (let wi = 0; wi < waveCount; wi++) {
        const wave = waves[wi]
        const wantWave = wantTide.waves[wi]!
        if (!isRecord(wave) || !Array.isArray(wave.batches)) {
          errors.push(`「${wantTide.name}」第 ${wi + 1} 波回读结构坏了`)
          continue
        }
        if (!eq(wave.id, wantWave.id)) errors.push(`波 id 不一致：${String(wave.id)}`)
        if (!eq(wave.at ?? 0, wantWave.at ?? 0)) {
          errors.push(`「${String(wave.label ?? wantWave.label)}」at 不一致`)
        }
        if (!eq(wave.repeatEvery, wantWave.repeatEvery)) errors.push(`「${wantWave.label}」波循环间隔不一致`)
        if (!eq(wave.speedMul ?? 1, wantWave.speedMul ?? 1) || !eq(wave.hpMul ?? 1, wantWave.hpMul ?? 1) || !eq(wave.countMul ?? 1, wantWave.countMul ?? 1)) errors.push(`「${wantWave.label}」波次倍率不一致`)
        const batches = wave.batches
        if (batches.length !== wantWave.batches.length) {
          errors.push(`「${String(wave.label ?? wantWave.label)}」批数不一致：写 ${wantWave.batches.length}，读 ${batches.length}`)
        }
        const batchCount = Math.min(batches.length, wantWave.batches.length)
        for (let bi = 0; bi < batchCount; bi++) {
          const batch = batches[bi]
          const wantBatch = wantWave.batches[bi]!
          if (!isRecord(batch)) {
            errors.push(`批次 ${bi + 1} 回读结构坏了`)
            continue
          }
          if (!eq(batch.id, wantBatch.id)) errors.push(`批 id 不一致：${String(batch.id)}`)
          if (!eq(batch.repeatEvery, wantBatch.repeatEvery)) errors.push(`批次 ${bi + 1} 循环间隔不一致`)
          if (!eq(batch.delay ?? 0, wantBatch.delay ?? 0)) errors.push(`批次 ${bi + 1} 起始偏移不一致`)
          if (!eq(batch.count, wantBatch.count)) {
            errors.push(`批次数量不一致：写 ${String(wantBatch.count)}，读 ${String(batch.count)}`)
          } else if (typeof batch.count !== 'number' || !Number.isFinite(batch.count)) {
            errors.push(`批次数量不是有效数字（${String(batch.count)}）`)
          }
          if (!eq(batch.mode ?? 'burst', wantBatch.mode ?? 'burst') || !eq(batch.interval ?? 0, wantBatch.interval ?? 0) || !eq(batch.spread ?? 1.4, wantBatch.spread ?? 1.4)) errors.push(`批次 ${bi + 1} 出怪方式或间隔不一致`)
          if (JSON.stringify(batch.groups ?? []) !== JSON.stringify(wantBatch.groups)) {
            errors.push(`批次组绑定不一致：写 ${JSON.stringify(wantBatch.groups)}，读 ${JSON.stringify(batch.groups ?? [])}`)
          }
          if (!eq(batch.enemy ?? '', wantBatch.enemy ?? '')) errors.push('批次敌人类型不一致')
          if (JSON.stringify(batch.mix ?? []) !== JSON.stringify(wantBatch.mix ?? [])) errors.push(`批次 ${bi + 1} 混编权重不一致`)
        }
      }
    }
  }

  return { ok: errors.length === 0, errors }
}

/** 读一份存档；没有 / 坏了都返回 null（调用方走迁移） */
export function loadSchedule(levelId: string, store: ScheduleStore | null = storage()): ScheduleDef | null {
  try {
    const raw = store?.getItem(SCHEDULE_KEY(levelId))
    return raw ? normalizeSchedule(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/**
 * 写盘 + **立刻回读比对**。返回 ok=false 时界面必须显示「未保存」。
 */
export function saveSchedule(
  levelId: string,
  schedule: ScheduleDef,
  store: ScheduleStore | null = storage(),
): ScheduleSaveResult {
  const normalized = normalizeSchedule(schedule)
  if (!normalized) return { ok: false, errors: ['排程结构非法，未写入'] }
  if (!store) return { ok: false, errors: ['浏览器存储不可用，未写入'] }
  const key = SCHEDULE_KEY(levelId)
  try {
    store.setItem(key, JSON.stringify(normalized))
  } catch {
    return { ok: false, errors: ['写入失败（存储不可用或已满）'] }
  }
  let actual: unknown = null
  try {
    const back = store.getItem(key)
    if (!back) return { ok: false, errors: ['写入后回读为空'] }
    actual = JSON.parse(back)
  } catch {
    return { ok: false, errors: ['写入后回读解析失败'] }
  }
  return verifyScheduleReadback(normalized, actual)
}

export function clearSchedule(levelId: string, store: ScheduleStore | null = storage()): void {
  try {
    store?.removeItem(SCHEDULE_KEY(levelId))
  } catch {
    /* 忽略 */
  }
}

/**
 * 读存档；没有就调用一次 `migrate` 并写入。
 *
 * 幂等保证：迁移结果落盘后，下一次进来直接命中 `loadSchedule`，
 * `migrate` 不会第二次执行（旧关卡迁移只发生一次）。
 */
export function loadOrMigrateSchedule(
  levelId: string,
  migrate: () => ScheduleDef,
  store: ScheduleStore | null = storage(),
): { schedule: ScheduleDef; migrated: boolean; save: ScheduleSaveResult } {
  const existing = loadSchedule(levelId, store)
  if (existing) return { schedule: existing, migrated: false, save: { ok: true, errors: [] } }
  const raw = migrate()
  const schedule = normalizeSchedule(raw) ?? raw
  const save = saveSchedule(levelId, schedule, store)
  return { schedule, migrated: true, save }
}

/** 面板的最小可缩放尺寸（再小就放不下一行输入框） */
export const PANEL_MIN_W = 300
export const PANEL_MIN_H = 220

/** 窗口的位置与大小（受控状态，父层持有） */
export interface PanelBox {
  x: number
  y: number
  /** 面板尺寸（拖右下角缩放）。没有这两项 → 用 CSS 默认宽度、按内容自适应高度 */
  w?: number
  h?: number
}

export interface PanelPos extends PanelBox {
  collapsed: boolean
}

export function loadPanelPos(): PanelPos | null {
  try {
    const raw = storage()?.getItem(PANEL_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as PanelPos
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return null
    const w = typeof p.w === 'number' && p.w >= PANEL_MIN_W ? p.w : undefined
    const h = typeof p.h === 'number' && p.h >= PANEL_MIN_H ? p.h : undefined
    return { x: p.x, y: p.y, collapsed: p.collapsed === true, w, h }
  } catch {
    return null
  }
}

export function savePanelPos(pos: PanelPos): void {
  try {
    storage()?.setItem(PANEL_KEY, JSON.stringify(pos))
  } catch {
    /* 忽略 */
  }
}

/** 调试中心的外观设置（用户可调） */
export interface PanelPrefs {
  /** 面板背景不透明度：0.35 ~ 1（文字始终清晰，只有底色变淡） */
  alpha: number
  /** 界面缩放：0.85 ~ 1.3（CSS zoom） */
  zoom: number
  /** 是否记住窗口位置与大小 */
  remember: boolean
}

export const DEFAULT_PANEL_PREFS: PanelPrefs = { alpha: 1, zoom: 1, remember: true }

export function loadPanelPrefs(): PanelPrefs {
  try {
    const raw = storage()?.getItem(PANEL_PREFS_KEY)
    if (!raw) return { ...DEFAULT_PANEL_PREFS }
    const p = JSON.parse(raw) as Partial<PanelPrefs>
    const alpha = typeof p.alpha === 'number' ? Math.max(0.35, Math.min(1, p.alpha)) : DEFAULT_PANEL_PREFS.alpha
    const zoom = typeof p.zoom === 'number' ? Math.max(0.85, Math.min(1.3, p.zoom)) : DEFAULT_PANEL_PREFS.zoom
    const remember = typeof p.remember === 'boolean' ? p.remember : DEFAULT_PANEL_PREFS.remember
    return { alpha, zoom, remember }
  } catch {
    return { ...DEFAULT_PANEL_PREFS }
  }
}

export function savePanelPrefs(prefs: PanelPrefs): void {
  try {
    storage()?.setItem(PANEL_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* 忽略 */
  }
}

export function makeGroupId(): string {
  return `g${Math.floor(Math.random() * 1e9).toString(36)}`
}

export function emptyGroup(name: string): SpawnGroupDef {
  return { id: makeGroupId(), name, cells: [], waves: [] }
}

export function emptyWave(): SpawnWaveDef {
  return { label: '新波次', at: 0, speedMul: 1, hpMul: 1, countMul: 1, batches: [] }
}

/**
 * 地图长网格之后，把方案里的刷怪格下标一起搬过去。
 *
 * 为什么必须做：`SpawnGroupDef.cells` 存的是 `y*cols+x`，地图一扩边 cols 就变，
 * 不搬的话所有组都会指向错的格子 —— 界面报「组 A 的 (x,y) 不是刷怪格」。
 */
export function growPlan(plan: SpawnPlan, grow: { left: number; top: number; oldCols: number; newCols: number; newRows: number }): SpawnPlan {
  const { left, top, oldCols, newCols } = grow
  if (!left && !top && plan.cols === newCols) return plan
  const remap = (i: number): number => {
    const x = i % oldCols
    const y = Math.floor(i / oldCols)
    return (y + top) * newCols + (x + left)
  }
  return {
    ...plan,
    cols: newCols,
    rows: grow.newRows,
    groups: plan.groups.map((g) => ({ ...g, cells: g.cells.map(remap) })),
  }
}
