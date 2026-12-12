// T10.0.05：天 → 潮 → 波 → 批 的纯数据层。
//
// 这里只做四件事，不碰 DOM / localStorage / React：
//   1. 旧关卡（`level.spawn` + `tide.phases`）读的时候迁移成 `ScheduleDef`
//   2. 旧调试方案（`SpawnPlan.groups[].waves[]`）同样迁移成 `ScheduleDef`
//   3. 把某一天的 `ScheduleDef` 摊平成引擎认识的 `PlanWaveRuntime[]`
//   4. `validateSchedule` 返回带 path 的结构化问题，下一单界面直接拿去定位芯片
//
// 迁移**只在读的时候发生**：旧文件一个字段都不回写。

import type {
  BatchNode,
  DayNode,
  LevelDef,
  PlanBatchRuntime,
  PlanWaveRuntime,
  ScheduleDef,
  ScheduleGroupDef,
  ScheduleTitle,
  SpawnPlan,
  SpawnWaveDef,
  TideDef,
  TideNode,
  TidePhaseDef,
  WaveDef,
  WaveNode,
  WaveGroupDef,
} from './types'
import { normalizeTide, phaseColor, phaseSeconds, phaseStartTime, tideDefFromPhases } from './tide'

/** 旧关卡没有组 id 时，所有批次默认落到这一个组（与 `defaultPlan` 的 `g0` 对齐） */
export const SCHEDULE_DEFAULT_GROUP = 'g0'

/** 这两个潮是部署 / 收尾，不刷怪是正常状态，不报「没有波」 */
const TIDE_NO_WAVES_OK = new Set(['潮前', '退潮'])

export const SCHEDULE_TITLE_MAX = 32
export const SCHEDULE_SUBTITLE_MAX = 64
export const TITLE_SECONDS_MIN = 1
export const TITLE_SECONDS_MAX = 120
export const TITLE_NOTE_LIMIT = 6
export const TITLE_NOTE_LENGTH = 48

export function normalizeTitleNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((line): line is string => typeof line === 'string')
    .map(line => Array.from(line.trim().replace(/\s+/g, ' ')).slice(0, TITLE_NOTE_LENGTH).join('').trimEnd())
    .filter(Boolean).slice(0, TITLE_NOTE_LIMIT)
}

export function normalizeScheduleTitle(raw: unknown): ScheduleTitle | undefined {
  if (!raw || typeof raw !== 'object' || !('text' in raw) || typeof raw.text !== 'string') return
  const text = Array.from(raw.text.replace(/\s+/g, ' ').trim()).slice(0, SCHEDULE_TITLE_MAX).join('').trimEnd()
  if (!text) return
  const tier = 'tier' in raw && (raw.tier === 'grand' || raw.tier === 'epic') ? raw.tier : 'brief'
  const subtitle = 'subtitle' in raw && typeof raw.subtitle === 'string'
    ? Array.from(raw.subtitle.replace(/\s+/g, ' ').trim()).slice(0, SCHEDULE_SUBTITLE_MAX).join('').trimEnd()
    : ''
  const seconds = 'durationSeconds' in raw ? raw.durationSeconds : undefined
  const durationSeconds = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? Math.max(TITLE_SECONDS_MIN, Math.min(TITLE_SECONDS_MAX, Math.round(seconds * 10) / 10)) : undefined
  const notes = normalizeTitleNotes('notes' in raw ? raw.notes : undefined)
  const color = 'color' in raw && typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color)
    ? raw.color.toLowerCase() : undefined
  return { text, tier, ...(subtitle && { subtitle }), ...(durationSeconds && { durationSeconds }),
    ...(notes.length && { notes }), ...(color && { color }) }
}

// ---------------------------------------------------------------- 时间轴

/** 每个潮在**当天**的起点（秒）：前面所有潮的 seconds 累加 */
export function tideStarts(tides: TideNode[]): number[] {
  const out: number[] = []
  let acc = 0
  for (const t of tides) {
    out.push(acc)
    acc += Math.max(0, Number.isFinite(t.seconds) ? t.seconds : 0)
  }
  return out
}

/** `at` 落在第几个潮（0 起）；超出末尾归最后一个潮，没有潮返回 -1 */
export function findTideIndexAt(tides: TideNode[], at: number): number {
  if (tides.length === 0) return -1
  const starts = tideStarts(tides)
  let idx = 0
  for (let i = 0; i < tides.length; i++) {
    const sec = Math.max(0, Number.isFinite(tides[i]!.seconds) ? tides[i]!.seconds : 0)
    if (at < starts[i]! + sec) return i
    idx = i
  }
  return idx
}

/** 当天总时长 */
export function daySeconds(day: DayNode | null | undefined): number {
  if (!day) return 0
  return day.tides.reduce((n, t) => n + Math.max(0, Number.isFinite(t.seconds) ? t.seconds : 0), 0)
}

// ---------------------------------------------------------------- 迁移：旧关卡

export interface LevelMigrationOptions {
  /** 旧关卡没有刷怪组 id；缺省全部落到 `['g0']` */
  groupIds?: string[]
  /** 覆盖天数（缺省用 level.days / dayPhases 长度） */
  days?: number
}

/**
 * 把旧 `LevelDef`（`spawn[]` + `tide.phases[]`，可选 `dayPhases`）迁移成新结构。
 *
 * - 旧波按 **绝对** `at` 落进覆盖它的那个潮，迁移后 `at` 改成相对潮起点
 * - 旧批次的 `group`（不存在）→ 统一绑 `groupIds`；未来从 `SpawnPlan` 迁时保留组 id
 * - 多天：每天用自己的潮表；没有 `dayPhases` 则每天都用 `level.tide`
 * - 不写回任何东西，返回一份新对象
 */
export function scheduleFromLevel(level: LevelDef, opts: LevelMigrationOptions = {}): ScheduleDef {
  const groupIds = opts.groupIds && opts.groupIds.length > 0 ? [...new Set(opts.groupIds)] : [SCHEDULE_DEFAULT_GROUP]
  const dayCount = Math.max(
    1,
    Math.floor(opts.days ?? level.days ?? 1),
    level.dayPhases?.length ?? 0,
  )
  const tables = levelTideTables(level, dayCount)
  const days: DayNode[] = []
  for (let d = 0; d < dayCount; d++) {
    const tideDef = tables[d] ?? null
    const tides = tideNodesFromDef(tideDef, d)
    placeWaves(
      tides,
      level.spawn.map((w) => waveFromLegacyWave(w, groupIds)),
      d,
    )
    days.push({ id: `day-${d + 1}`, name: `第 ${d + 1} 天`, tides })
  }
  return { days }
}

/** 每天一张归一化后的潮表；缺的天沿用最后一张 / 基础表 */
function levelTideTables(level: LevelDef, dayCount: number): (TideDef | null)[] {
  const raw = Array.isArray(level.dayPhases) ? level.dayPhases : []
  const out: (TideDef | null)[] = []
  for (let d = 0; d < dayCount; d++) {
    const table = raw[d] ?? raw[raw.length - 1] ?? level.tide.phases
    out.push(normalizeTide(tideDefFromPhases(table)))
  }
  return out
}

interface RawWave {
  label: string
  name?: string
  /** 当天绝对秒数（迁移前） */
  at: number
  speedMul?: number
  hpMul?: number
  countMul?: number
  batches: Omit<BatchNode, 'id'>[]
}

function waveFromLegacyWave(w: WaveDef, groupIds: string[]): RawWave {
  return {
    label: w.label,
    name: w.name,
    at: Number.isFinite(w.at) ? w.at : 0,
    speedMul: w.speedMul,
    batches: w.groups.map((g) => batchFromLegacyGroup(g, groupIds)),
  }
}

function batchFromLegacyGroup(g: WaveGroupDef, groupIds: string[]): Omit<BatchNode, 'id'> {
  const mode = g.mode ?? 'stream'
  // 旧口径：burst 用 gap 分批，stream 用 interval 逐只。新结构合成一个 interval。
  return {
    enemy: g.enemy,
    count: g.count,
    mode,
    interval: mode === 'stream' ? g.interval : (g.gap ?? 0),
    spread: g.spread,
    delay: g.delay,
    groups: [...groupIds],
  }
}

// ---------------------------------------------------------------- 迁移：旧调试方案

export interface PlanMigrationOptions {
  /** 旧方案的潮表；缺省用 `dayPhases` 或一个兜底「全天」 */
  tide?: TideDef | null
  dayPhases?: TidePhaseDef[][]
  days?: number
}

/**
 * 把旧 `SpawnPlan.groups[].waves[]` 迁移成新结构。
 *
 * - 每个组原本各排各的波；迁移后合成同一条天→潮→波链
 * - 批次的组 id **保留**为 `[group.id]`
 * - `phase` / `phaseOffset` 绑相位的波先解析成绝对秒，再落进覆盖它的潮
 * - 旧方案每天重放，迁移后同样每天复制一份（`dayPhases` 可让每天潮表不同）
 */
export function scheduleFromPlan(plan: SpawnPlan, opts: PlanMigrationOptions = {}): ScheduleDef {
  const dayCount = Math.max(1, Math.floor(opts.days ?? opts.dayPhases?.length ?? 1))
  const tables = planTideTables(opts, dayCount)
  const days: DayNode[] = []
  for (let d = 0; d < dayCount; d++) {
    const tideDef = tables[d] ?? null
    const tides = tideNodesFromDef(tideDef, d)
    const raw: RawWave[] = []
    for (const group of plan.groups ?? []) {
      for (const w of group.waves ?? []) {
        raw.push(waveFromPlanWave(w, group.id, tideDef))
      }
    }
    placeWaves(tides, raw, d)
    days.push({ id: `day-${d + 1}`, name: `第 ${d + 1} 天`, tides })
  }
  return { days }
}

function planTideTables(opts: PlanMigrationOptions, dayCount: number): (TideDef | null)[] {
  const raw = Array.isArray(opts.dayPhases) ? opts.dayPhases : []
  const out: (TideDef | null)[] = []
  for (let d = 0; d < dayCount; d++) {
    const table = raw[d] ?? raw[raw.length - 1]
    out.push(normalizeTide(table ? tideDefFromPhases(table) : opts.tide))
  }
  return out
}

function waveFromPlanWave(w: SpawnWaveDef, groupId: string, tide: TideDef | null): RawWave {
  const at =
    w.phase !== undefined
      ? phaseStartTime(tide?.phases ?? [], w.phase) + (w.phaseOffset ?? 0)
      : (w.at ?? 0)
  return {
    label: w.label || '未命名波',
    name: w.name,
    at: Number.isFinite(at) ? at : 0,
    speedMul: w.speedMul,
    hpMul: w.hpMul,
    countMul: w.countMul,
    batches: (w.batches ?? []).map((b) => ({
      enemy: b.enemy,
      mix: b.mix,
      count: b.count,
      mode: b.mode ?? 'burst',
      interval: b.gap ?? 0,
      spread: b.spread,
      delay: b.delay,
      groups: [groupId],
    })),
  }
}

// ---------------------------------------------------------------- 潮 → TideDef

/** 一个 TideNode → 引擎用的 TideDef（显式 seconds / color / id，不再被自动补段） */
export function tideDefFromNode(tide: TideNode, index = 0): TideDef {
  const sec = Math.max(0, Number.isFinite(tide.seconds) ? tide.seconds : 0)
  return {
    total: round3(sec),
    phases: [
      {
        id: tide.id || `tide-${index}`,
        name: tide.name,
        seconds: sec,
        color: tide.color || phaseColor(undefined, index),
        to: round3(sec),
      },
    ],
  }
}

/** 某一天的潮表 → TideDef；没有这一天返回 null */
export function tideDefForDay(schedule: ScheduleDef, dayIndex: number): TideDef | null {
  const day = schedule.days[clampIndex(dayIndex, schedule.days.length)]
  if (!day) return null
  return tideDefFromDay(day)
}

/** 一整天的多个 TideNode → TideDef（每个 TideNode 是一段潮） */
export function tideDefFromDay(day: DayNode): TideDef {
  const phases: TidePhaseDef[] = []
  let acc = 0
  day.tides.forEach((tide, i) => {
    const sec = Math.max(0, Number.isFinite(tide.seconds) ? tide.seconds : 0)
    acc += sec
    phases.push({
      id: tide.id || `tide-${i}`,
      name: tide.name,
      seconds: sec,
      color: tide.color || phaseColor(undefined, i),
      to: round3(acc),
    })
  })
  return { total: round3(acc), phases }
}

// ---------------------------------------------------------------- 显示名

/**
 * 波的显示名（T10.0.10）：
 *
 * - **玩家自己改过 `name`** → 显示 `name`（已有存档里的名字一律保留）
 * - 没改过 → 按它在所属潮里的序号显示「波次 N」
 * - 旧 `label`（`第 2 波 · 满潮`）只是迁移备注，不参与显示
 *
 * 面板新建的波 `label` 就是「波次 N」，沿用它可以保持引擎事件与面板一致；
 * 其余 label（旧关卡 / 旧方案留下的）一律退回序号。
 */
export function waveDisplayName(wave: WaveNode, indexInTide: number): string {
  const name = (wave.name ?? '').trim()
  if (name) return name
  const label = (wave.label ?? '').trim()
  if (/^波次\s/.test(label)) return label
  return `波次 ${indexInTide + 1}`
}

// ---------------------------------------------------------------- 摊平

export function repeatPeriod(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined
}

/**
 * 把某一天摊平成引擎的刷怪事件。
 *
 * `事件时刻 = 当天前面各潮 seconds 累加 + 波 at`；批的 `delay` 仍由引擎在
 * `activateWaves` 里加（和旧 `PlanWaveRuntime` 口径一致）。
 * 批次绑多个组时，可出怪格是这些组格子的并集。
 */
export function flattenScheduleDay(
  schedule: ScheduleDef,
  dayIndex: number,
  groups: ScheduleGroupDef[] = [],
): PlanWaveRuntime[] {
  const day = schedule.days[clampIndex(dayIndex, schedule.days.length)]
  if (!day) return []
  const cellMap = new Map(groups.map((g) => [g.id, g.cells]))
  const out: PlanWaveRuntime[] = []
  const starts = tideStarts(day.tides)
  day.tides.forEach((tide, ti) => {
    // 潮前是部署时间，不刷怪。潮前底下的波不排事件，也不许顺延到下一个潮偷偷出来。
    if (tide.name === '潮前') return
    // 0 秒 = 本关没有这个潮，同样不排事件
    if (!(tide.seconds > 0)) return
    const start = starts[ti] ?? 0
    tide.waves.forEach((wave, wi) => {
      const batches: PlanBatchRuntime[] = wave.batches.map((b) => ({
        enemy: b.enemy,
        mix: b.mix?.map((m) => ({ ...m })),
        count: Math.max(1, Math.round(Number.isFinite(b.count) ? b.count : 0)),
        mode: b.mode ?? 'burst',
        spread: b.spread,
        gap: b.interval ?? 0,
        delay: b.delay,
        cells: cellsForGroups(b.groups, cellMap) ?? [],
        speedMul: wave.speedMul ?? 1,
        hpMul: wave.hpMul ?? 1,
        countMul: wave.countMul ?? 1,
      })).filter((batch) => groups.length === 0 || batch.cells.length > 0)
      const at = round3(start + Math.max(0, Number.isFinite(wave.at) ? wave.at! : 0))
      const until = round3(start + tide.seconds)
      const every = repeatPeriod(wave.repeatEvery)
      const batchPeriods = wave.batches.map(b => repeatPeriod(b.repeatEvery))
      const looping = every !== undefined || batchPeriods.some(p => p !== undefined)
      if (looping && (at >= until || tide.name === '退潮' || batches.length === 0)) return
      out.push({
        at,
        label: waveDisplayName(wave, wi),
        batches,
        ...(looping ? { loop: { until, every, batchPeriods } } : {}),
      })
    })
  })
  out.sort((a, b) => a.at - b.at)
  return out
}

/** 一批绑多个组：可出怪格 = 各组格子的并集（去重保序） */
function cellsForGroups(groupIds: string[], cells: Map<string, number[]>): number[] | undefined {
  if (groupIds.length === 0) return undefined
  const out: number[] = []
  const seen = new Set<number>()
  for (const id of groupIds) {
    for (const c of cells.get(id) ?? []) {
      if (seen.has(c)) continue
      seen.add(c)
      out.push(c)
    }
  }
  return out.length > 0 ? out : undefined
}

// ---------------------------------------------------------------- 读入口

/** 本关的新结构：显式 `schedule` 优先，否则从旧 `spawn` 迁移（每次读都重算，不回写） */
export function scheduleOf(
  level: LevelDef,
  opts: LevelMigrationOptions = {},
): ScheduleDef {
  if (level.schedule && Array.isArray(level.schedule.days)) return level.schedule
  return scheduleFromLevel(level, opts)
}

// ---------------------------------------------------------------- 内部：建潮 / 放波

function tideNodesFromDef(tide: TideDef | null, dayIndex: number): TideNode[] {
  const def = normalizeTide(tide)
  if (!def) return []
  let prevTo = 0
  return def.phases.map((p, i) => {
    const sec = phaseSeconds(p, prevTo)
    prevTo += sec
    return {
      id: `tide-${dayIndex + 1}-${i + 1}`,
      name: p.name,
      seconds: sec,
      color: phaseColor(p, i),
      waves: [],
    }
  })
}

/**
 * 波名里点名了某个潮时，优先按名字归潮（T10.0.06）。
 *
 * 旧关卡里有「第 1 波 · 涨潮」这种 `at=0` 的波：按秒数落点会掉进「潮前」，
 * 名字明明写着涨潮却长在潮前下面。名字能对上就按名字，名字对不上再按 `at`。
 * 多个潮名同时出现时取最长的那个（避免「潮」这类短名抢先）。
 */
function tideIndexByName(tides: TideNode[], w: RawWave): number {
  const hay = `${w.name ?? ''}\n${w.label ?? ''}`
  let best = -1
  let bestLen = 0
  tides.forEach((t, i) => {
    const name = t.name?.trim()
    if (!name) return
    if (!hay.includes(name)) return
    if (name.length > bestLen) {
      best = i
      bestLen = name.length
    }
  })
  return best
}

/** 把绝对秒数的旧波塞进覆盖它的潮，改成相对 `at`，并生成唯一 id */
function placeWaves(tides: TideNode[], raw: RawWave[], dayIndex: number): void {
  if (raw.length === 0) return
  if (tides.length === 0) {
    // 旧方案有波却没潮时，迁移仍需有个容器来保留这些波。
    const end = raw.reduce((max, w) => Math.max(max, w.at), 0)
    tides.push(...tideNodesFromDef(fallbackTide(end + 30), dayIndex))
  }
  const starts = tideStarts(tides)
  const sorted = raw
    .map((w, i) => ({ w, i }))
    .sort((a, b) => a.w.at - b.w.at || a.i - b.i)
    .map((x) => x.w)
  sorted.forEach((w, wi) => {
    const named = tideIndexByName(tides, w)
    const ti = named >= 0 ? named : findTideIndexAt(tides, w.at)
    const tide = tides[Math.max(0, ti)]!
    const start = starts[Math.max(0, ti)] ?? 0
    const node: WaveNode = {
      id: `wave-${dayIndex + 1}-${wi + 1}`,
      // 旧 label 留作备注，不写进 name：旧关卡的 `name` 是「这波属于哪个潮」的
      // 匹配提示（满潮 / 终潮…），不是玩家起过的波名，写进显示名会串味。
      label: w.label || `波次 ${wi + 1}`,
      at: round3(Math.max(0, w.at - start)),
      speedMul: w.speedMul,
      hpMul: w.hpMul,
      countMul: w.countMul,
      batches: w.batches.map((b, bi) => ({
        ...b,
        id: `batch-${dayIndex + 1}-${wi + 1}-${bi + 1}`,
        groups: [...b.groups],
        mix: b.mix?.map((m) => ({ ...m })),
      })),
    }
    tide.waves.push(node)
  })
  // 同潮内按 at 再排一次（跨潮顺序由潮顺序决定）
  for (const tide of tides) tide.waves.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
}

function fallbackTide(seconds: number): TideDef {
  const sec = Math.max(1, Math.ceil(seconds))
  return {
    total: sec,
    phases: [{ id: 'tide-all', name: '全天', seconds: sec, color: phaseColor(undefined, 0), to: sec }],
  }
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return -1
  return Math.max(0, Math.min(length - 1, Math.floor(index)))
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}

// ---------------------------------------------------------------- 校验

export interface ScheduleIssue {
  level: 'error' | 'warn'
  /** `['day', id, 'tide', id, 'wave', id, 'batch', id]` 的截断形状 */
  path: string[]
  message: string
}

/**
 * 结构化校验。传 `LevelDef` 时先按 `scheduleOf` 取（或迁移）结构；
 * 传 `ScheduleDef` 时直接校验。
 *
 * `groupIds` 给了才会检查「批次引用了不存在的组 id」——旧关卡迁移时
 * 默认组 `g0` 是否真的存在，由调用方（调试面板 / 引擎）决定。
 */
export function validateSchedule(
  input: LevelDef | ScheduleDef,
  groupIds?: Iterable<string>,
): ScheduleIssue[] {
  const schedule = isSchedule(input) ? input : scheduleOf(input)
  const known = groupIds ? new Set(groupIds) : null
  const issues: ScheduleIssue[] = []
  const seen = new Set<string>()

  const checkId = (kind: string, id: string | undefined, path: string[]): void => {
    const key = id ?? ''
    if (!key) return
    if (seen.has(key)) {
      issues.push({ level: 'error', path, message: `${kind} id 重复：${key}` })
      return
    }
    seen.add(key)
  }

  schedule.days.forEach((day) => {
    const dayPath = ['day', day.id]
    checkId('天', day.id, dayPath)
    if (day.tides.length === 0) {
      issues.push({ level: 'warn', path: dayPath, message: '这一天没有潮' })
    } else if (!day.tides.some((t) => t.seconds > 0)) {
      issues.push({ level: 'warn', path: dayPath, message: '这一天总时长为 0，不会有怪出场' })
    }
    day.tides.forEach((tide) => {
      const tidePath = [...dayPath, 'tide', tide.id]
      checkId('潮', tide.id, tidePath)
      // 潮前是部署时间、退潮是收尾，本来就不该有波。只按名字跳过，不猜位置。
      if (tide.waves.length === 0 && !TIDE_NO_WAVES_OK.has((tide.name ?? '').trim())) {
        issues.push({ level: 'warn', path: tidePath, message: `「${tide.name}」没有波` })
      }
      // 0 秒是合法的（= 本关没有这个潮），负数 / NaN 才算无效
      if (!(Number.isFinite(tide.seconds) && tide.seconds >= 0)) {
        issues.push({ level: 'warn', path: tidePath, message: `「${tide.name}」时长无效` })
      }
      tide.waves.forEach((wave, wi) => {
        const wavePath = [...tidePath, 'wave', wave.id]
        const waveName = waveDisplayName(wave, wi)
        checkId('波', wave.id, wavePath)
        const at = wave.at ?? 0
        if (!Number.isFinite(at) || at < 0 || at > tide.seconds) {
          issues.push({
            level: 'warn',
            path: wavePath,
            message: `「${waveName}」的 at=${at} 超出「${tide.name}」的 ${tide.seconds} 秒`,
          })
        }
        const hasUsableGroup = wave.batches.some(batch => batch.groups.some(id => !known || known.has(id)))
        if (wave.batches.length === 0) {
          issues.push({ level: 'warn', path: wavePath, message: `「${waveName}」没有批次` })
        }
        if (wave.repeatEvery !== undefined && repeatPeriod(wave.repeatEvery) === undefined) {
          issues.push({ level: 'error', path: wavePath, message: '波次循环间隔必须大于 0；无效时不循环' })
        }
        const looping = repeatPeriod(wave.repeatEvery) !== undefined || wave.batches.some(b => repeatPeriod(b.repeatEvery) !== undefined)
        const loopWindow = Math.min(tide.seconds - at, repeatPeriod(wave.repeatEvery) ?? Infinity)
        const cannotSpawn = TIDE_NO_WAVES_OK.has(tide.name) || loopWindow <= 0
        if (looping && cannotSpawn) {
          issues.push({ level: 'warn', path: wavePath, message: '本波的循环没有可刷怪的时间' })
        }
        wave.batches.forEach((batch) => {
          const batchPath = [...wavePath, 'batch', batch.id]
          checkId('批', batch.id, batchPath)
          if (batch.repeatEvery !== undefined && repeatPeriod(batch.repeatEvery) === undefined) {
            issues.push({ level: 'error', path: batchPath, message: '批次循环间隔必须大于 0；无效时不循环' })
          }
          if (looping && !cannotSpawn && (batch.delay ?? 0) >= loopWindow) {
            issues.push({ level: 'warn', path: batchPath, message: '起始偏移落在本轮或本潮结束后，这批不会出怪' })
          }
          if (!(Number.isFinite(batch.count) && batch.count > 0)) {
            issues.push({ level: 'error', path: batchPath, message: `批次数量必须大于 0（当前 ${batch.count}）` })
          }
          if (batch.groups.length === 0 && hasUsableGroup) {
            issues.push({ level: 'error', path: batchPath, message: '批次没有绑定任何刷怪组' })
          }
          if (known) {
            for (const gid of batch.groups) {
              if (!known.has(gid)) {
                issues.push({ level: 'error', path: batchPath, message: `批次引用了不存在的组 id：${gid}` })
              }
            }
          }
          if (!batch.enemy && !(batch.mix && batch.mix.length > 0)) {
            issues.push({ level: 'error', path: batchPath, message: '批次没有敌人类型' })
          }
        })
      })
    })
  })

  return issues
}

function isSchedule(input: LevelDef | ScheduleDef): input is ScheduleDef {
  return Array.isArray((input as ScheduleDef).days)
}
