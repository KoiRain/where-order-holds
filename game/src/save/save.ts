import { projectStorage } from './fileStorage'
import { VERSION } from '../data'
import type { DifficultyId, StockState } from '../core/types'
import { clearRank, parseClearDifficulty } from './campaign'
import { DEFAULT_SETTINGS, LEGACY_SAVE_KEY, SAVE_KEY, emptyRecord, emptySave } from './types'
import type { ClearRewards, LevelRecord, RunSetup, SaveData, Settings } from './types'

// ---------------------------------------------------------------- 读写

const storage = projectStorage

/** 改名迁移：新键为空时，把旧名时期的存档搬过来（旧键保留，容错） */
function migrateLegacySave(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): void {
  try {
    if (store.getItem(SAVE_KEY)) return
    const old = store.getItem(LEGACY_SAVE_KEY)
    if (old) store.setItem(SAVE_KEY, old)
  } catch {
    /* ignore */
  }
}

export function loadSave(): SaveData {
  const store = storage()
  if (!store) return emptySave(VERSION)
  try {
    migrateLegacySave(store)
    const raw = store.getItem(SAVE_KEY)
    if (!raw) return emptySave(VERSION)
    const parsed = normalize(JSON.parse(raw))
    return parsed ?? emptySave(VERSION)
  } catch {
    return emptySave(VERSION)
  }
}

export function persistSave(data: SaveData): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(SAVE_KEY, JSON.stringify(data))
  } catch {
    // 存不进去就算了，别把游戏弄崩
  }
}

export function clearSave(): void {
  const store = storage()
  if (!store) return
  try {
    // 旧键也清掉，否则"重置存档"会被迁移逻辑又搬回来
    store.removeItem(SAVE_KEY)
    store.removeItem(LEGACY_SAVE_KEY)
  } catch {
    /* ignore */
  }
}

function parseLastRun(raw: unknown): RunSetup | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  // T5 迁移：旧记录里的 mode 字段直接忽略（不读、不写）
  const difficulty =
    r.difficulty === 'steadfast' ||
    r.difficulty === 'balanced' ||
    r.difficulty === 'shifting' ||
    r.difficulty === 'collapsing'
      ? r.difficulty
      : null
  if (typeof r.levelId !== 'string' || !difficulty) return null
  return { levelId: r.levelId, difficulty }
}

/** T11α：旧存档没 stock 字段 → 0；手改档里的负数 / NaN 也夹回 0 */
function parseStock(raw: unknown): StockState {
  if (!raw || typeof raw !== 'object') return { ore: 0, rare: 0 }
  const r = raw as Record<string, unknown>
  const count = (v: unknown): number => {
    const n = Math.floor(Number(v))
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  return { ore: count(r.ore), rare: count(r.rare) }
}

function parseVolume(raw: unknown, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  return Math.min(100, Math.max(0, Math.round(raw)))
}

function normalize(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const base = emptySave(VERSION)
  const settings = { ...DEFAULT_SETTINGS, ...(typeof obj.settings === 'object' && obj.settings ? obj.settings : {}) }
  const data: SaveData = {
    version: VERSION,
    codex: Array.isArray(obj.codex) ? obj.codex.filter((x): x is string => typeof x === 'string') : base.codex,
    records: {},
    rewards: normalizeClearRewards(obj.rewards),
    unlockedLevels: Array.isArray(obj.unlockedLevels)
      ? obj.unlockedLevels.filter((x): x is string => typeof x === 'string')
      : base.unlockedLevels,
    lastLevel: typeof obj.lastLevel === 'string' ? obj.lastLevel : null,
    lastRun: parseLastRun(obj.lastRun),
    stock: parseStock(obj.stock),
    settings: {
      grid: settings.grid !== false,
      ranges: settings.ranges !== false,
      sfx: settings.sfx !== false,
      music: settings.music !== false,
      sfxVolume: parseVolume(settings.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
      musicVolume: parseVolume(settings.musicVolume, DEFAULT_SETTINGS.musicVolume),
      speed: settings.speed === 2 ? 2 : settings.speed === 3 ? 3 : 1,
      fpsLimit: settings.fpsLimit === 0 || settings.fpsLimit === 30 || settings.fpsLimit === 60 || settings.fpsLimit === 90 || settings.fpsLimit === 144
        ? settings.fpsLimit
        : settings.fpsLimit === 120 ? 120 : DEFAULT_SETTINGS.fpsLimit,
    },
  }
  if (obj.records && typeof obj.records === 'object') {
    for (const [k, v] of Object.entries(obj.records as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue
      const r = v as Record<string, unknown>
      data.records[k] = {
        plays: Number(r.plays) || 0,
        wins: Number(r.wins) || 0,
        bestClearDifficulty: parseClearDifficulty(r.bestClearDifficulty),
        phi: r.phi === true,
        bestTime: typeof r.bestTime === 'number' ? r.bestTime : null,
        bestIntegrity: typeof r.bestIntegrity === 'number' ? r.bestIntegrity : null,
      }
    }
  }
  return data
}

export function exportText(data: SaveData): string {
  return JSON.stringify(data, null, 2)
}

export function parseText(text: string): SaveData | null {
  try {
    return normalize(JSON.parse(text))
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 结算入档

export interface RunOutcome {
  levelId: string
  won: boolean
  phi: boolean
  time: number
  integrity: number
  spawnedTypes: string[]
  difficulty?: DifficultyId
  /** 通关后推进到的下一关 */
  nextLevelId?: string | null
  rewards?: ClearRewards
}

export interface ApplyResult {
  save: SaveData
  firstClear: boolean
  newRecord: boolean
  newRewards: ClearRewards
  newlyDiscovered: string[]
}

export function normalizeClearRewards(raw: unknown): ClearRewards {
  const row = raw && typeof raw === 'object' ? raw as Partial<ClearRewards> : {}
  const ids = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.filter((id): id is string => typeof id === 'string' && id.length > 0))] : []
  return { towers: ids(row.towers), parts: ids(row.parts) }
}

export function applyRun(prev: SaveData, outcome: RunOutcome): ApplyResult {
  const owned = normalizeClearRewards(prev.rewards)
  const offered = normalizeClearRewards(outcome.won ? outcome.rewards : null)
  const newRewards = { towers: offered.towers.filter(id => !owned.towers.includes(id)), parts: offered.parts.filter(id => !owned.parts.includes(id)) }
  const save: SaveData = {
    ...prev,
    rewards: { towers: [...owned.towers, ...newRewards.towers], parts: [...owned.parts, ...newRewards.parts] },
    codex: [...prev.codex],
    records: { ...prev.records },
    unlockedLevels: [...prev.unlockedLevels],
    lastLevel: outcome.levelId,
  }

  const old: LevelRecord = save.records[outcome.levelId] ?? emptyRecord()
  const record: LevelRecord = { ...old, plays: old.plays + 1 }
  let newRecord = false

  if (outcome.won) {
    record.wins = old.wins + 1
    if (clearRank(outcome.difficulty) > clearRank(old.bestClearDifficulty)) {
      record.bestClearDifficulty = outcome.difficulty
    }
    if (outcome.phi && !old.phi) {
      record.phi = true
      newRecord = true
    }
    if (old.bestTime === null || outcome.time < old.bestTime) {
      record.bestTime = Math.round(outcome.time * 10) / 10
      if (old.bestTime !== null) newRecord = true
    }
    if (old.bestIntegrity === null || outcome.integrity > old.bestIntegrity) {
      record.bestIntegrity = outcome.integrity
      if (old.bestIntegrity !== null) newRecord = true
    }
    if (outcome.nextLevelId && !save.unlockedLevels.includes(outcome.nextLevelId)) {
      save.unlockedLevels.push(outcome.nextLevelId)
    }
  }
  save.records[outcome.levelId] = record

  const newlyDiscovered: string[] = []
  for (const id of outcome.spawnedTypes) {
    if (!save.codex.includes(id)) {
      save.codex.push(id)
      newlyDiscovered.push(id)
    }
  }

  return {
    save,
    firstClear: outcome.won && old.wins === 0,
    newRecord,
    newlyDiscovered,
    newRewards,
  }
}

export function updateSettings(prev: SaveData, patch: Partial<Settings>): SaveData {
  return { ...prev, settings: { ...prev.settings, ...patch } }
}

/**
 * T11α：把局内资源写回存档。
 * 采集循环落地后，退出 / 结算时调用它即可；这里先把入口留好。
 */
export function setStock(prev: SaveData, stock: StockState): SaveData {
  const clean = (v: number): number => {
    const n = Math.floor(Number(v))
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  return { ...prev, stock: { ore: clean(stock.ore), rare: clean(stock.rare) } }
}

export function markLastLevel(prev: SaveData, levelId: string): SaveData {
  return prev.lastLevel === levelId ? prev : { ...prev, lastLevel: levelId }
}

/** 记住这一局的完整参数，继续游戏时原样恢复 */
export function markLastRun(prev: SaveData, setup: RunSetup): SaveData {
  return {
    ...prev,
    lastLevel: setup.levelId,
    lastRun: { levelId: setup.levelId, difficulty: setup.difficulty },
  }
}
