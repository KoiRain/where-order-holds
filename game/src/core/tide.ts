// T10.0.04：潮汐表的纯数据层。
//
// 为什么单开一个文件：
//   · 场景（引擎）和调试中心（面板）必须对「时长 / 颜色 / 按天独立」用**同一套**算法；
//   · core/ 只放纯函数，不碰 DOM / localStorage。
//
// 旧关卡只写了 `to`（累计终点）。这里统一按 `to - 上一段 to` 反推时长，
// 不要求磁盘上的数据先迁移；只有用户真的改了某一项，才在覆盖层里写 `seconds`。

import type { LevelDef, TideDef, TidePhaseDef } from './types'

/** 默认四潮：名字与颜色一一对应（顺序就是面板上的顺序） */
export const TIDE_DEFAULT_NAMES = ['潮前', '涨潮', '满潮', '退潮'] as const
export const TIDE_DEFAULT_COLORS = ['#35c6a8', '#4a90e2', '#a0509e', '#c2415e'] as const
/** 第 5 个及以后的新潮按顺序取这些备用色 */
export const TIDE_SPARE_COLORS = ['#d8a24a', '#57a773', '#7d6ad6', '#d2694a'] as const
/** 颜色面板的 8 个预设：默认四色 + 备用四色 */
export const TIDE_PRESET_COLORS = [...TIDE_DEFAULT_COLORS, ...TIDE_SPARE_COLORS] as const

// T11α-j：允许 0 秒 —— 0 表示本关没有这个潮，界面上仍然保留芯片方便再加回来
export const TIDE_MIN_SECONDS = 0
export const TIDE_NEW_SECONDS = 20

/** T10.2：旧两段潮汐自动补齐时，潮前 / 退潮的默认长度（秒） */
export const DEFAULT_PRE_TIDE = 20
export const DEFAULT_EBB_TIDE = 20
/** 四段相位的标准名字（判相位只认名字，不认下标） */
export const TIDE_PRE = '潮前'
export const TIDE_EBB = '退潮'

/**
 * T10.2：把任意潮汐表补齐成四段。
 *
 * - 已有「潮前」→ 不再插；否则在最前插一段，旧相位整体后移 `preTide` 秒
 * - 已有「退潮」→ 不再补；否则在最后补一段 `ebbTide` 秒
 * - `total` 永远以最后一段的 `to` 为准
 *
 * **不动 `cfg.level.tide`**：配置仍是原样，归一化后的表放 `state.tide`。
 * 这样旧关卡的数据结构不被改写，HUD / 存档读到的都是补齐后的运行表。
 *
 * T10.0.05：实现从 `core/sim.ts` 下沉到这里，让 `core/schedule.ts` 也能用；
 * `sim.ts` 仍然 re-export，旧导入路径不变。
 */
export function normalizeTide(tide: TideDef | null | undefined): TideDef | null {
  if (!tide) return null
  const raw = tide.phases
    .filter((p) => Number.isFinite(p.to))
    .map((p) => ({ ...p, name: p.name, to: Math.max(0, p.to) }))
    .sort((a, b) => a.to - b.to)
  if (raw.length === 0) return null
  // T10.0.04：带 seconds / color / id 的表是调试中心编辑过的**显式表**，
  // 名字可以任意取；不再自动补「潮前 / 退潮」，否则改名会被强行加回两段。
  const explicit = raw.some(
    (p) => p.seconds !== undefined || p.color !== undefined || p.id !== undefined,
  )
  let phases = raw
  let shift = 0
  if (!explicit) {
    if (!raw.some((p) => p.name.includes(TIDE_PRE))) {
      const pre = Math.max(0, tide.preTide ?? DEFAULT_PRE_TIDE)
      if (pre > 0) {
        shift = pre
        phases = [{ name: TIDE_PRE, to: pre }, ...raw.map((p) => ({ ...p, to: p.to + pre }))]
      }
    }
    if (!phases.some((p) => p.name.includes(TIDE_EBB))) {
      const ebb = Math.max(0, tide.ebbTide ?? DEFAULT_EBB_TIDE)
      if (ebb > 0) {
        const last = phases.length > 0 ? phases[phases.length - 1].to : 0
        phases = [...phases, { name: TIDE_EBB, to: last + ebb }]
      }
    }
  }
  const lastTo = phases.length > 0 ? phases[phases.length - 1].to : Math.max(0, tide.total)
  return {
    total: explicit ? lastTo : Math.max(lastTo, tide.total + shift),
    phases,
    preTide: tide.preTide,
    ebbTide: tide.ebbTide,
  }
}


/** 一个潮的默认颜色：显式 color 优先，其次按位置取默认 / 备用色 */
export function phaseColor(phase: TidePhaseDef | undefined, index: number): string {
  if (phase?.color && /^#[0-9a-fA-F]{6}$/.test(phase.color)) return phase.color
  if (index < TIDE_DEFAULT_COLORS.length) return TIDE_DEFAULT_COLORS[index]
  return TIDE_SPARE_COLORS[(index - TIDE_DEFAULT_COLORS.length) % TIDE_SPARE_COLORS.length]
}

/** 新潮的默认名字：`新潮 N`（N 按当前表里已有的「新潮」数递增） */
export function nextTideName(phases: TidePhaseDef[]): string {
  let n = 1
  const used = new Set(phases.map((p) => p.name))
  while (used.has(`新潮 ${n}`)) n += 1
  return `新潮 ${n}`
}

/** 新潮的默认颜色：按当前表长度取备用色 */
export function nextTideColor(phases: TidePhaseDef[]): string {
  const i = phases.length
  if (i < TIDE_DEFAULT_COLORS.length) return TIDE_DEFAULT_COLORS[i]
  return TIDE_SPARE_COLORS[(i - TIDE_DEFAULT_COLORS.length) % TIDE_SPARE_COLORS.length]
}

/** 稳定 id：只用于 React key / 数据往返，旧数据没有也能算出来 */
export function phaseId(phase: TidePhaseDef | undefined, index: number): string {
  return phase?.id && phase.id.length > 0 ? phase.id : `tide-${index}`
}

/**
 * 一段的时长（秒）。
 * 显式 `seconds` 优先；否则按 `to - 上一段 to` 反推（第一段从 0 起）。
 */
export function phaseSeconds(phase: TidePhaseDef | undefined, prevTo: number): number {
  if (!phase) return 0
  if (typeof phase.seconds === 'number' && Number.isFinite(phase.seconds)) {
    return Math.max(0, phase.seconds)
  }
  const to = Number.isFinite(phase.to) ? phase.to : prevTo
  return Math.max(0, to - prevTo)
}

/** 把表摊成「每段多少秒」 */
export function phaseSecondsList(phases: TidePhaseDef[]): number[] {
  const out: number[] = []
  let acc = 0
  for (const p of phases) {
    const sec = phaseSeconds(p, acc)
    out.push(sec)
    acc += sec
  }
  return out
}

/** 当天总时长 = 各段时长之和 */
export function tideTotal(phases: TidePhaseDef[]): number {
  return phaseSecondsList(phases).reduce((n, s) => n + s, 0)
}

/** 每段的起止（秒）：起 = 上一段终点，止 = 起 + 时长 */
export function phaseRanges(phases: TidePhaseDef[]): { from: number; to: number; seconds: number }[] {
  const out: { from: number; to: number; seconds: number }[] = []
  let acc = 0
  for (const p of phases) {
    const sec = phaseSeconds(p, acc)
    out.push({ from: acc, to: acc + sec, seconds: sec })
    acc += sec
  }
  return out
}

/**
 * 把所有段的时长固化成 `seconds`（结构变化前调用）。
 *
 * 为什么必须固化：删除 / 插入 / 拖动会改变「上一段 to」，
 * 若后续段仍靠 `to - 上一段 to` 反推，时长会被悄悄改写。
 */
export function materializePhases(phases: TidePhaseDef[]): TidePhaseDef[] {
  let acc = 0
  return phases.map((p, i) => {
    const sec = phaseSeconds(p, acc)
    acc += sec
    return {
      ...p,
      id: phaseId(p, i),
      seconds: round3(sec),
      color: phaseColor(p, i),
      to: round3(acc),
    }
  })
}

/**
 * 按当前 `seconds` 重算所有 `to`。
 * 没有 `seconds` 的段仍按旧 `to - 上一段 to` 反推 —— 所以改一段时长，
 * 后面的段会自动顺延而**不会**被压缩。
 */
export function recalcTo(phases: TidePhaseDef[]): TidePhaseDef[] {
  let acc = 0
  return phases.map((p) => {
    const sec = phaseSeconds(p, acc)
    acc += sec
    return { ...p, to: round3(acc) }
  })
}

/** 改某一段的时长（秒），返回重算后的表（有 `seconds` 的段保持自己的时长） */
export function withPhaseSeconds(
  phases: TidePhaseDef[],
  index: number,
  seconds: number,
): TidePhaseDef[] {
  const sec = Math.max(TIDE_MIN_SECONDS, Number.isFinite(seconds) ? seconds : TIDE_MIN_SECONDS)
  const materialized = materializePhases(phases)
  const target = materialized[index]
  if (!target) return materialized
  target.seconds = round3(sec)
  return recalcTo(materialized)
}

/** 改某一段的名字（空名由调用方在失焦时回填） */
export function withPhaseName(
  phases: TidePhaseDef[],
  index: number,
  name: string,
): TidePhaseDef[] {
  const materialized = materializePhases(phases)
  const target = materialized[index]
  if (!target) return materialized
  target.name = name
  return recalcTo(materialized)
}

/** 改某一段的名字 / 颜色 */
export function withPhasePatch(
  phases: TidePhaseDef[],
  index: number,
  patch: Partial<Pick<TidePhaseDef, 'name' | 'color' | 'seconds'>>,
): TidePhaseDef[] {
  const materialized = materializePhases(phases)
  const target = materialized[index]
  if (!target) return materialized
  if (patch.name !== undefined) target.name = patch.name
  if (patch.color !== undefined) target.color = patch.color
  if (patch.seconds !== undefined) {
    target.seconds = Math.max(TIDE_MIN_SECONDS, Number.isFinite(patch.seconds) ? patch.seconds : TIDE_MIN_SECONDS)
  }
  return recalcTo(materialized)
}

/** 追加一个新潮：默认 20 秒，颜色按顺序取备用色 */
export function appendPhase(phases: TidePhaseDef[], index = phases.length): TidePhaseDef[] {
  const materialized = materializePhases(phases)
  const at = Math.max(0, Math.min(index, materialized.length))
  const phase: TidePhaseDef = {
    id: uniquePhaseId(materialized, 'tide-new'),
    name: nextTideName(materialized),
    seconds: TIDE_NEW_SECONDS,
    color: nextTideColor(materialized),
    to: 0,
  }
  materialized.splice(at, 0, phase)
  return recalcTo(materialized)
}

/** 删一段（至少留一段；调用方负责拦住最后一段） */
export function removePhase(phases: TidePhaseDef[], index: number): TidePhaseDef[] {
  if (phases.length <= 1) return phases
  const materialized = materializePhases(phases)
  materialized.splice(index, 1)
  return recalcTo(materialized)
}

/** 拖动排序：同表内移动 */
export function movePhase(phases: TidePhaseDef[], from: number, to: number): TidePhaseDef[] {
  if (from === to) return phases
  const materialized = materializePhases(phases)
  if (from < 0 || from >= materialized.length || to < 0 || to >= materialized.length) return materialized
  const [item] = materialized.splice(from, 1)
  if (!item) return materialized
  materialized.splice(to, 0, item)
  return recalcTo(materialized)
}

/**
 * 补齐成当天可用的表。
 * 旧两段潮汐（只有涨潮 / 满潮）在最前补「潮前」、最后补「退潮」，
 * 和 `core/sim.ts` 的 `normalizeTide` 同口径；显式表（带 seconds / color / id）原样保留。
 */
export function completePhases(
  phases: TidePhaseDef[],
  opts: { preTide?: number; ebbTide?: number } = {},
): TidePhaseDef[] {
  if (phases.length === 0) return []
  const explicit = phases.some(
    (p) => p.seconds !== undefined || p.id !== undefined || p.color !== undefined,
  )
  if (explicit) return materializePhases(phases)
  const pre = Math.max(0, opts.preTide ?? 20)
  const ebb = Math.max(0, opts.ebbTide ?? 20)
  let out = phases.map((p) => ({ ...p }))
  if (pre > 0 && !out.some((p) => p.name.includes('潮前'))) {
    out = [{ name: '潮前', to: pre }, ...out.map((p) => ({ ...p, to: p.to + pre }))]
  }
  if (ebb > 0 && !out.some((p) => p.name.includes('退潮'))) {
    const last = out.length > 0 ? out[out.length - 1].to : 0
    out = [...out, { name: '退潮', to: last + ebb }]
  }
  return materializePhases(out)
}

/** 用一张潮表造 TideDef（total 永远以最后一段为准） */
export function tideDefFromPhases(phases: TidePhaseDef[]): TideDef {
  return {
    total: tideTotal(phases),
    phases: phases.map((p) => ({ ...p })),
  }
}

/**
 * 绑相位（涨潮 / 满潮 / 退潮）的波，从哪一秒起算。
 *
 * 以**名字**找对应段的起点。旧两段表没有「潮前 / 退潮」时退回旧口径
 * （涨潮 0、满潮第一段终点、退潮末段终点），行为不变。
 */
export function phaseStartTime(phases: TidePhaseDef[], phase: 'rise' | 'peak' | 'ebb'): number {
  const label = phase === 'rise' ? '涨潮' : phase === 'peak' ? '满潮' : '退潮'
  const idx = phases.findIndex((p) => p.name.includes(label))
  if (idx >= 0) {
    const ranges = phaseRanges(phases)
    return ranges[idx]?.from ?? 0
  }
  if (phase === 'rise') return 0
  if (phase === 'peak') return phases[0]?.to ?? 0
  return phases[phases.length - 1]?.to ?? phases[0]?.to ?? 0
}

/** 这一关按天独立的潮表；没有 `dayPhases` 返回 null */
export function levelDayPhases(level: LevelDef): TidePhaseDef[][] | null {
  const tables = level.dayPhases
  if (!Array.isArray(tables) || tables.length === 0) return null
  return tables.filter((t) => Array.isArray(t)).map((t) => t.map((p) => ({ ...p })))
}

/** 缺的天用最后一天 / 基础表补齐（不会返回空数组） */
export function fillDayTables(
  tables: TidePhaseDef[][],
  days: number,
  base: TidePhaseDef[],
): TidePhaseDef[][] {
  const out: TidePhaseDef[][] = []
  for (let d = 0; d < Math.max(1, Math.floor(days)); d++) {
    const t = tables[d] ?? tables[tables.length - 1] ?? base
    out.push(t.map((p) => ({ ...p })))
  }
  return out
}

// ---------------------------------------------------------------- 覆盖层序列化

/** 从 tunables 的字符串里读出按天潮表；坏数据一律返回 null */
export function parseDayPhases(raw: unknown): TidePhaseDef[][] | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return null
    const out: TidePhaseDef[][] = []
    for (const row of parsed) {
      if (!Array.isArray(row)) continue
      const phases: TidePhaseDef[] = []
      for (const p of row) {
        if (!p || typeof p !== 'object') continue
        const item = p as Record<string, unknown>
        if (typeof item.name !== 'string') continue
        const to = typeof item.to === 'number' && Number.isFinite(item.to) ? item.to : 0
        const phase: TidePhaseDef = { name: item.name, to }
        if (typeof item.seconds === 'number' && Number.isFinite(item.seconds)) phase.seconds = item.seconds
        if (typeof item.color === 'string') phase.color = item.color
        if (typeof item.id === 'string') phase.id = item.id
        phases.push(phase)
      }
      if (row.length === 0 || phases.length > 0) out.push(phases)
    }
    return out.length > 0 ? out : null
  } catch {
    return null
  }
}

/** 写回 tunables：只存编辑过的干净字段 */
export function serializeDayPhases(tables: TidePhaseDef[][]): string {
  return JSON.stringify(
    tables.map((row) =>
      row.map((p) => {
        const out: Record<string, unknown> = { name: p.name, to: p.to }
        if (p.seconds !== undefined) out.seconds = p.seconds
        if (p.color !== undefined) out.color = p.color
        if (p.id !== undefined) out.id = p.id
        return out
      }),
    ),
  )
}

/** 两张表是否等价（只比名字 / 终点；id 和颜色变化也算改过） */
export function samePhaseTables(a: TidePhaseDef[][], b: TidePhaseDef[][]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]
    const y = b[i]
    if (x.length !== y.length) return false
    for (let j = 0; j < x.length; j++) {
      if (x[j].name !== y[j].name || Math.abs(x[j].to - y[j].to) > 1e-6) return false
      if ((x[j].color ?? '') !== (y[j].color ?? '')) return false
    }
  }
  return true
}

function uniquePhaseId(phases: TidePhaseDef[], prefix: string): string {
  const used = new Set(phases.map((p) => p.id).filter(Boolean) as string[])
  let n = used.size + 1
  while (used.has(`${prefix}-${n}`)) n += 1
  return `${prefix}-${n}`
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}
