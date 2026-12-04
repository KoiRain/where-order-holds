import { isTestLevel } from './file-rules.mjs'
import { canEditLevel } from './permissions'
import { getRole, projectStorage } from './fileStorage'
/**
 * T11β-b：关卡书的运行时覆盖层。
 *
 * 代码里的 `LEVEL_BOOK`（`src/data/levels.ts`）是**只读底表**，这里不改它一行。
 * 选关页开发者模式做的改名 / 排序 / 删除 / 新增，全部落在 localStorage 的
 * `cunxu.levels.v1` 里；读取时把覆盖层合回底表，得到"当前生效的关卡书"。
 *
 * 为什么单独一个键：
 *  - `cunxu.save` 是玩家的战绩，删关卡不许动它；
 *  - 关卡 id / code 同时是 `cunxu.map.<id>`、`cunxu.schedule.v1.<id>` 的键，
 *    所以排序只改 `order`，永远不改 id。
 *
 * 写盘后立刻回读校验（条数 + 关键字段）。校验不过就返回 `ok:false`，
 * 界面显示「未保存」，绝不假报成功。
 */
import { LEVEL_BOOK as BASE_BOOK } from '../data/levels'
import { getRuntimeTunables, normalizeTunables, setRuntimeTunables, type TunableValue } from '../core/tunables'
import type { LevelBook, LevelDef, SectorDef, WaveDef } from '../core/types'
import { TUNABLES_KEY } from '../ui/game/tunablesStore'

export const LEVELS_KEY = 'cunxu.levels.v1'
export const LEVELS_VERSION = 1

export interface LevelsOverlaySector {
  id: string
  name?: string
  order: number
}

export interface LevelsOverlayLevel {
  id: string
  code?: string
  name?: string
  order: number
  sectorId: string
  hidden?: boolean
}

export interface LevelsOverlay {
  version: 1
  sectors: LevelsOverlaySector[]
  levels: LevelsOverlayLevel[]
  added: LevelDef[]
}

export interface LevelsSaveStatus {
  ok: boolean
  error: string | null
}

/** 选关页开发者模式的动作表（界面只调这些，不直接碰 localStorage） */
export interface LevelDevActions {
  renameLevel(levelId: string, name: string): void
  moveLevel(levelId: string, direction: -1 | 1): void
  reorderLevel(levelId: string, targetId: string, after: boolean): void
  deleteLevel(levelId: string): void
  renameSector(sectorId: string, name: string): void
  moveSector(sectorId: string, direction: -1 | 1): void
  addLevel(sectorId: string): void
}

/** 本模块里每个变更都返回同一份状态对象，界面直接显示 `error`（已带「未保存」前缀） */
const OK_STATUS: LevelsSaveStatus = { ok: true, error: null }

const storage = projectStorage

const MAP_KEY = (levelId: string): string => `cunxu.map.${levelId}`
const LEGACY_MAP_KEY = (levelId: string): string => `xujie.map.${levelId}`
const SCHEDULE_KEY = (levelId: string): string => `cunxu.schedule.v1.${levelId}`
const PLAN_KEY = (levelId: string): string => `cunxu.spawn.${levelId}`
const overrideKeys = [MAP_KEY, SCHEDULE_KEY, PLAN_KEY] as const

const EMPTY_SCHEDULE = { days: [{ id: 'day-1', name: '第 1 天', tides: [] }] } as const

export interface LevelClipboard {
  sectorId: string
  def: LevelDef
  overrides: (string | null)[]
  tunables: Record<string, unknown> | null
}

function readTunables(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Record<string, unknown> {
  const raw = store.getItem(TUNABLES_KEY)
  if (raw === null) return { version: 1, levels: {} }
  const doc: unknown = JSON.parse(raw)
  if (!isRecord(doc) || (doc.levels != null && !isRecord(doc.levels))) throw new Error('Invalid tunables')
  return doc
}

function levelStorageError(message: string): void {
  status = { ok: false, error: `未保存：${message}` }
  notify()
}

export function copyLevel(levelId: string): LevelClipboard | null {
  ensureLoaded()
  const found = locate(book, levelId)
  if (!found) return null
  const store = storage()
  try {
    if (!store) throw new Error('Storage unavailable')
    const overrides = overrideKeys.map((key) => store.getItem(key(levelId)))
    overrides[0] ??= store.getItem(LEGACY_MAP_KEY(levelId))
    const row = (readTunables(store).levels as Record<string, unknown> | undefined)?.[found.level.code]
    return { sectorId: found.sector.id, def: clone(found.level), overrides, tunables: isRecord(row) ? row : null }
  } catch {
    levelStorageError('无法读取被复制关卡的覆盖数据')
    return null
  }
}

function syncLevelTunables(code: string, row?: Record<string, TunableValue>): void {
  const current = getRuntimeTunables()
  if (!row && !Object.hasOwn(current.levels, code)) return
  const levels = { ...current.levels }
  if (row) levels[code] = row
  else delete levels[code]
  setRuntimeTunables({ ...current, levels })
}

function clearLevelOverrides(levelId: string, code: string): void {
  const store = storage()
  if (!store) return
  try {
    for (const key of overrideKeys) store.removeItem(key(levelId))
    store.removeItem(LEGACY_MAP_KEY(levelId))
    const doc = readTunables(store)
    const rows = doc.levels as Record<string, unknown> | undefined
    if (!rows || !Object.hasOwn(rows, code)) return
    delete rows[code]
    const text = JSON.stringify(doc)
    store.setItem(TUNABLES_KEY, text)
    if (store.getItem(TUNABLES_KEY) !== text) return
  } catch {
    return
  }
  syncLevelTunables(code)
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function emptyOverlay(): LevelsOverlay {
  return { version: 1, sectors: [], levels: [], added: [] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

/** 只收我们认识的字段；手改坏的数据最多被丢掉，不许把游戏带崩 */
function normalizeOverlay(raw: unknown): LevelsOverlay | null {
  if (!isRecord(raw) || raw.version !== LEVELS_VERSION) return null
  if (!Array.isArray(raw.sectors) || !Array.isArray(raw.levels) || !Array.isArray(raw.added)) return null

  const sectors: LevelsOverlaySector[] = []
  for (const item of raw.sectors) {
    if (!isRecord(item) || typeof item.id !== 'string' || !Number.isFinite(item.order)) continue
    const row: LevelsOverlaySector = { id: item.id, order: Number(item.order) }
    if (typeof item.name === 'string') row.name = item.name
    sectors.push(row)
  }

  const levels: LevelsOverlayLevel[] = []
  for (const item of raw.levels) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.sectorId !== 'string' ||
      !Number.isFinite(item.order)
    ) {
      continue
    }
    const row: LevelsOverlayLevel = {
      id: item.id,
      order: Number(item.order),
      sectorId: item.sectorId,
    }
    if (typeof item.code === 'string') row.code = item.code
    if (typeof item.name === 'string') row.name = item.name
    if (item.hidden === true) row.hidden = true
    levels.push(row)
  }

  const added: LevelDef[] = []
  for (const item of raw.added) {
    const def = normalizeAdded(item)
    if (def) added.push(def)
  }

  return { version: LEVELS_VERSION, sectors, levels, added }
}

function normalizeAdded(raw: unknown): LevelDef | null {
  if (!isRecord(raw)) return null
  if (
    typeof raw.id !== 'string' ||
    typeof raw.code !== 'string' ||
    typeof raw.name !== 'string' ||
    typeof raw.region !== 'string' ||
    !isRecord(raw.tide) ||
    !Array.isArray(raw.spawn)
  ) {
    return null
  }
  const def = clone(raw) as unknown as LevelDef
  def.subtitle = typeof raw.subtitle === 'string' ? raw.subtitle : ''
  def.enemies = Array.isArray(raw.enemies)
    ? raw.enemies.filter((x): x is string => typeof x === 'string')
    : []
  def.boss = raw.boss === true
  def.spawn = (raw.spawn as unknown[]).filter(isRecord) as unknown as WaveDef[]
  if (def.spawn.length === 0 && raw.spawn.length > 0) return null
  def.days = typeof raw.days === 'number' && raw.days > 0 ? raw.days : 1
  return def
}

// ---------------------------------------------------------------- 合并

function buildBook(overlay: LevelsOverlay): LevelBook {
  const sectorMeta = new Map(overlay.sectors.map((s) => [s.id, s]))
  const levelMeta = new Map(overlay.levels.map((l) => [l.id, l]))

  const rows = BASE_BOOK.sectors.map((base, baseIndex) => {
    const meta = sectorMeta.get(base.id)
    const items: { level: LevelDef; order: number; tie: number }[] = []

    base.levels.forEach((level, index) => {
      const lm = levelMeta.get(level.id)
      if (lm?.hidden) return
      items.push({
        level: lm?.name !== undefined ? { ...level, name: lm.name } : level,
        order: lm?.order ?? index,
        tie: index,
      })
    })

    // 新增关卡：完整定义在 `added`，排序 / 改名 / 归属在 `levels` 元数据里
    overlay.added.forEach((def, index) => {
      const lm = levelMeta.get(def.id)
      if (!lm || lm.sectorId !== base.id || lm.hidden) return
      const level: LevelDef = {
        ...def,
        code: lm.code ?? def.code,
        name: lm.name ?? def.name,
      }
      items.push({ level, order: lm.order, tie: base.levels.length + index })
    })

    items.sort((a, b) => a.order - b.order || a.tie - b.tie)

    return {
      sector: {
        ...base,
        name: meta?.name ?? base.name,
        levels: items.map((item) => item.level),
      } satisfies SectorDef,
      order: meta?.order ?? baseIndex,
      tie: baseIndex,
    }
  })

  rows.sort((a, b) => a.order - b.order || a.tie - b.tie)
  return { version: BASE_BOOK.version, sectors: rows.map((row) => row.sector) }
}

// ---------------------------------------------------------------- 模块状态

let overlay: LevelsOverlay = emptyOverlay()
let book: LevelBook = buildBook(overlay)
let rev = 0
let loaded = false
let status: LevelsSaveStatus = OK_STATUS
const listeners = new Set<() => void>()

function ensureLoaded(): void {
  if (loaded) return
  loaded = true
  const store = storage()
  if (!store) return
  try {
    const text = store.getItem(LEVELS_KEY)
    if (!text) return
    const parsed = normalizeOverlay(JSON.parse(text))
    if (!parsed) {
      status = { ok: false, error: '未保存：关卡覆盖层数据损坏，已按内置关卡显示' }
      return
    }
    overlay = parsed
    book = buildBook(overlay)
  } catch {
    status = { ok: false, error: '未保存：关卡覆盖层读取失败，已按内置关卡显示' }
  }
}

function notify(): void {
  rev += 1
  for (const fn of listeners) fn()
}

/**
 * 写盘 → 回读 → 校验。
 * 无论成功失败，内存里都保留这次改动（用户看得见自己刚做的事）；
 * 失败时 `status.ok = false`，界面必须显示「未保存」。
 */
function commit(next: LevelsOverlay): LevelsSaveStatus {
  overlay = next
  book = buildBook(next)

  const store = storage()
  if (!store) {
    status = { ok: false, error: '未保存：本地存储不可用' }
    notify()
    return status
  }

  let text: string
  try {
    text = JSON.stringify(next)
  } catch {
    status = { ok: false, error: '未保存：覆盖层序列化失败' }
    notify()
    return status
  }

  try {
    store.setItem(LEVELS_KEY, text)
  } catch {
    status = { ok: false, error: '未保存：写入本地存储失败' }
    notify()
    return status
  }

  try {
    const back = store.getItem(LEVELS_KEY)
    if (back === null) {
      status = { ok: false, error: '未保存：回读内容与写入不一致' }
      notify()
      return status
    }
    const parsed = normalizeOverlay(JSON.parse(back))
    const expected = getRole() === 'tester' ? normalizeOverlay(JSON.parse(text)) : next
    if (!parsed || !expected) throw new Error('Invalid level readback')
    if (getRole() === 'tester') {
      const own = (value: LevelsOverlay): LevelsOverlay => ({ ...value, sectors: [], levels: value.levels.filter(row => isTestLevel(row.id)), added: value.added.filter(row => isTestLevel(row.id)) })
      const problem = verifyReadback(own(parsed), own(expected))
      if (problem) throw new Error(problem)
      overlay = parsed
      book = buildBook(parsed)
    }
    const problem = getRole() === 'tester' ? null : verifyReadback(parsed, expected)
    if (problem) {
      status = { ok: false, error: `未保存：${problem}` }
      notify()
      return status
    }
  } catch {
    status = { ok: false, error: '未保存：回读校验失败' }
    notify()
    return status
  }

  status = OK_STATUS
  notify()
  return status
}

/** 回读校验：条数 + 关键字段。不通过就返回原因，空串表示通过。 */
function verifyReadback(raw: unknown, expected: LevelsOverlay): string {
  if (!isRecord(raw)) return '回读不是对象'
  if (raw.version !== LEVELS_VERSION) return '版本号不对'
  if (!Array.isArray(raw.sectors) || !Array.isArray(raw.levels) || !Array.isArray(raw.added)) {
    return '回读结构不完整'
  }
  if (raw.sectors.length !== expected.sectors.length) return `扇区条数不符（${raw.sectors.length}/${expected.sectors.length}）`
  if (raw.levels.length !== expected.levels.length) return `关卡元数据条数不符（${raw.levels.length}/${expected.levels.length}）`
  if (raw.added.length !== expected.added.length) return `新增关卡条数不符（${raw.added.length}/${expected.added.length}）`

  for (let i = 0; i < expected.sectors.length; i += 1) {
    const got = raw.sectors[i]
    const want = expected.sectors[i]
    if (!isRecord(got) || got.id !== want.id || got.order !== want.order || (got.name ?? null) !== (want.name ?? null)) {
      return `扇区 ${i} 关键字段不符`
    }
  }

  for (let i = 0; i < expected.levels.length; i += 1) {
    const got = raw.levels[i]
    const want = expected.levels[i]
    if (
      !isRecord(got) ||
      got.id !== want.id ||
      got.order !== want.order ||
      got.sectorId !== want.sectorId ||
      (got.code ?? null) !== (want.code ?? null) ||
      (got.name ?? null) !== (want.name ?? null) ||
      Boolean(got.hidden) !== Boolean(want.hidden)
    ) {
      return `关卡元数据 ${i} 关键字段不符`
    }
  }

  for (let i = 0; i < expected.added.length; i += 1) {
    const got = raw.added[i]
    const want = expected.added[i]
    if (
      !isRecord(got) ||
      got.id !== want.id ||
      got.code !== want.code ||
      got.name !== want.name ||
      got.days !== want.days ||
      !Array.isArray(got.spawn) ||
      got.spawn.length !== want.spawn.length ||
      !isRecord(got.tide) ||
      got.tide.total !== want.tide.total
    ) {
      return `新增关卡 ${i} 关键字段不符`
    }
  }

  return ''
}

// ---------------------------------------------------------------- 公开读接口

export function getLevelsRev(): number {
  ensureLoaded()
  return rev
}

export function subscribeLevels(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getEffectiveBook(): LevelBook {
  ensureLoaded()
  return book
}

export function getLevelsSaveStatus(): LevelsSaveStatus {
  ensureLoaded()
  return status
}

/** 只读快照：测试 / 导出用。返回副本，外面改不到内部状态。 */
export function getLevelsOverlay(): LevelsOverlay {
  ensureLoaded()
  return clone(overlay)
}

/** 是否是运行时新增的关卡（不是内置关卡） */
export function isAddedLevel(levelId: string): boolean {
  ensureLoaded()
  return overlay.added.some((level) => level.id === levelId)
}

/**
 * 重新读盘。正常游戏不会调（启动时懒加载一次）；
 * 测试 / 外部导入覆盖层后用它同步内存。
 */
export function reloadLevels(): void {
  loaded = false
  status = OK_STATUS
  overlay = emptyOverlay()
  ensureLoaded()
  book = buildBook(overlay)
  notify()
}

// ---------------------------------------------------------------- 内部定位

interface Located {
  sector: SectorDef
  sectorIndex: number
  index: number
  level: LevelDef
}

function locate(target: LevelBook, levelId: string): Located | null {
  for (let s = 0; s < target.sectors.length; s += 1) {
    const sector = target.sectors[s]
    const index = sector.levels.findIndex((level) => level.id === levelId)
    if (index >= 0) {
      return { sector, sectorIndex: s, index, level: sector.levels[index] }
    }
  }
  return null
}

function locateSector(target: LevelBook, sectorId: string): { sector: SectorDef; index: number } | null {
  const index = target.sectors.findIndex((sector) => sector.id === sectorId)
  if (index < 0) return null
  return { sector: target.sectors[index], index }
}

function levelMetaOf(next: LevelsOverlay, levelId: string): LevelsOverlayLevel | undefined {
  return next.levels.find((row) => row.id === levelId)
}

/** 所有 id / code 都算占用，新增关卡绝不许撞内置键 */
function collectUsedCodes(): Set<string> {
  const used = new Set<string>()
  const add = (level: LevelDef): void => {
    used.add(level.id)
    used.add(level.code)
  }
  for (const sector of BASE_BOOK.sectors) sector.levels.forEach(add)
  for (const sector of book.sectors) sector.levels.forEach(add)
  for (const level of overlay.added) add(level)
  for (const row of overlay.levels) {
    used.add(row.id)
    if (row.code) used.add(row.code)
  }
  return used
}

function sectorPrefix(sectorId: string, index: number): string {
  const matched = /^sector-(\d+)$/.exec(sectorId)
  return matched ? matched[1] : String(index)
}

// ---------------------------------------------------------------- 变更接口

function renameLevelImpl(levelId: string, rawName: string): LevelsSaveStatus {
  ensureLoaded()
  const name = rawName.trim()
  if (!name) return status
  const found = locate(book, levelId)
  if (!found) return status
  if (found.level.name === name) return status

  const next = clone(overlay)
  const meta = levelMetaOf(next, levelId)
  if (meta) {
    meta.name = name
  } else {
    next.levels.push({ id: levelId, name, order: found.index, sectorId: found.sector.id })
  }
  const added = next.added.find((level) => level.id === levelId)
  if (added) added.name = name
  return commit(next)
}

function renameSectorImpl(sectorId: string, rawName: string): LevelsSaveStatus {
  ensureLoaded()
  const name = rawName.trim()
  if (!name) return status
  const found = locateSector(book, sectorId)
  if (!found) return status
  if (found.sector.name === name) return status

  const next = clone(overlay)
  const meta = next.sectors.find((row) => row.id === sectorId)
  if (meta) {
    meta.name = name
  } else {
    next.sectors.push({ id: sectorId, name, order: found.index })
  }
  return commit(next)
}

function moveLevelImpl(levelId: string, direction: -1 | 1): LevelsSaveStatus {
  ensureLoaded()
  const found = locate(book, levelId)
  if (!found) return status
  const target = found.index + direction
  if (target < 0 || target >= found.sector.levels.length) return status

  return reorderLevel(levelId, found.sector.levels[target]!.id, direction === 1)
}

export function reorderLevel(levelId: string, targetId: string, after: boolean): LevelsSaveStatus {
  ensureLoaded()
  const found = locate(book, levelId)
  if (!found || levelId === targetId) return status
  const order = found.sector.levels.filter((level) => level.id !== levelId)
  const target = order.findIndex((level) => level.id === targetId)
  if (target < 0) return status
  const index = target + Number(after)
  if (index === found.index) return status
  order.splice(index, 0, found.level)

  const next = clone(overlay)
  order.forEach((level, index) => {
    const meta = levelMetaOf(next, level.id)
    if (meta) {
      meta.order = index
      meta.sectorId = found.sector.id
    } else {
      next.levels.push({ id: level.id, order: index, sectorId: found.sector.id })
    }
  })
  return commit(next)
}

function moveSectorImpl(sectorId: string, direction: -1 | 1): LevelsSaveStatus {
  ensureLoaded()
  const found = locateSector(book, sectorId)
  if (!found) return status
  const target = found.index + direction
  if (target < 0 || target >= book.sectors.length) return status

  const order = [...book.sectors]
  ;[order[found.index], order[target]] = [order[target], order[found.index]]

  const next = clone(overlay)
  order.forEach((sector, index) => {
    const meta = next.sectors.find((row) => row.id === sector.id)
    if (meta) meta.order = index
    else next.sectors.push({ id: sector.id, order: index })
  })
  return commit(next)
}

function deleteLevelImpl(levelId: string): LevelsSaveStatus {
  ensureLoaded()
  const found = locate(book, levelId)
  if (!found || !canEditLevel(getRole(), levelId)) return status

  const next = clone(overlay)
  const addedIndex = next.added.findIndex((level) => level.id === levelId)
  if (addedIndex >= 0) {
    // 运行时新增的关卡：连同完整定义一起真删
    next.added.splice(addedIndex, 1)
    next.levels = next.levels.filter((row) => row.id !== levelId)
    const result = commit(next)
    // 删成功才清地图 / 排程覆盖，避免写盘失败时把还能读回来的东西先清了
    if (result.ok) clearLevelOverrides(levelId, found.level.code)
    return result
  }

  // 内置关卡只做「隐藏」，底表不动，存档里的战绩也不动
  const meta = levelMetaOf(next, levelId)
  if (meta) {
    meta.hidden = true
  } else {
    next.levels.push({
      id: levelId,
      order: found.index,
      sectorId: found.sector.id,
      hidden: true,
    })
  }
  return commit(next)
}

function writeOverrides(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, id: string, clipboard: LevelClipboard | null): () => void {
  const changes = new Map<string, string | null>(overrideKeys.map((key, i) => [
    key(id),
    clipboard ? clipboard.overrides[i] ?? null : key === SCHEDULE_KEY ? JSON.stringify(EMPTY_SCHEDULE) : null,
  ]))
  changes.set(LEGACY_MAP_KEY(id), null)
  const doc = readTunables(store)
  const rows = { ...doc.levels as Record<string, unknown> | undefined }
  if (clipboard?.tunables || Object.hasOwn(rows, id)) {
    if (clipboard?.tunables) rows[id] = clipboard.tunables
    else delete rows[id]
    changes.set(TUNABLES_KEY, JSON.stringify({ ...doc, levels: rows }))
  }

  const previous = new Map([...changes.keys()].map((key) => [key, store.getItem(key)]))
  const write = (key: string, value: string | null): void => {
    if (value === null) store.removeItem(key)
    else store.setItem(key, value)
  }
  const attempted: string[] = []
  const rollback = (): void => {
    for (const key of attempted.reverse()) {
      try { write(key, previous.get(key) ?? null) } catch { /* 原写入错误仍由调用方显示 */ }
    }
  }
  try {
    for (const [key, value] of changes) {
      if (previous.get(key) === value) continue
      attempted.push(key)
      write(key, value)
      const stored = store.getItem(key)
      if (stored !== value && (stored === null || value === null || JSON.stringify(JSON.parse(stored)) !== JSON.stringify(JSON.parse(value)))) { throw new Error('Level override readback mismatch') }
    }
  } catch (error) {
    rollback()
    throw error
  }
  return rollback
}

function insertLevel(sectorId: string, clipboard: LevelClipboard | null): string | null {
  if (!['developer', 'tester'].includes(getRole())) return null
  ensureLoaded()
  const found = locateSector(book, sectorId)
  if (!found) return null
  const { sector, index } = found

  const prefix = (getRole() === 'tester' ? 'test-' : '') + sectorPrefix(sectorId, index)
  const used = collectUsedCodes()
  let n = 1
  while (used.has(`${prefix}-${n}`)) n += 1
  const id = `${prefix}-${n}`
  const name = `新关卡 ${n}`
  const def = clipboard
    ? { ...clone(clipboard.def), id, code: id, name }
    : emptyLevelDef(sector, id, id, name)

  const store = storage()
  let rollback: () => void
  let priorBook: string | null
  try {
    if (!store) throw new Error('Storage unavailable')
    priorBook = store.getItem(LEVELS_KEY)
    rollback = writeOverrides(store, id, clipboard)
  } catch {
    levelStorageError('关卡覆盖数据写入或回读失败')
    return null
  }
  const previous = overlay
  const next = clone(overlay)
  next.added.push(def)
  const order = sector.levels.reduce((max, level, i) => Math.max(max, levelMetaOf(next, level.id)?.order ?? i), -1) + 1
  next.levels.push({ id, code: id, name, order, sectorId })
  const result = commit(next)
  if (result.ok) {
    syncLevelTunables(id, normalizeTunables({ levels: { [id]: clipboard?.tunables } }).levels[id])
    return id
  }

  rollback()
  overlay = previous
  book = buildBook(previous)
  try {
    if (store.getItem(LEVELS_KEY) !== priorBook) {
      if (priorBook === null) store.removeItem(LEVELS_KEY)
      else store.setItem(LEVELS_KEY, priorBook)
    }
  } catch { /* 保留 commit 返回的未保存状态 */ }
  notify()
  return null
}

export function addLevel(sectorId: string): string | null {
  return insertLevel(sectorId, null)
}

export function pasteLevel(clipboard: LevelClipboard): string | null {
  return insertLevel(clipboard.sectorId, clipboard)
}

/** 全空关卡：没有任何地块、潮、波、敌种；序锚只保留一个内部占位格，不画出来 */
function emptyLevelDef(sector: SectorDef, id: string, code: string, name: string): LevelDef {
  return {
    id,
    code,
    name,
    subtitle: '',
    region: sector.levels[0]?.region ?? 'marsh-edge',
    enemies: [],
    boss: false,
    tide: { total: 0, phases: [] },
    spawn: [],
    days: 1,
    emptyMap: true,
  }
}

export const renameLevel = renameLevelImpl
export const renameSector = renameSectorImpl
export const moveLevel = moveLevelImpl
export const moveSector = moveSectorImpl
export const deleteLevel = deleteLevelImpl
