import type { DifficultyId, StockState } from '../core/types'

export interface Settings {
  grid: boolean
  ranges: boolean
  /** T7：音效开关（默认开）。调低/关掉只影响听觉，不影响任何规则 */
  sfx: boolean
  /** T7.1：背景音乐开关（默认开）。音乐是外挂文件，缺文件时本来就没声 */
  music: boolean
  sfxVolume: number
  musicVolume: number
  speed: 1 | 2 | 3
  fpsLimit: 0 | 30 | 60 | 90 | 120 | 144
}

export interface LevelRecord {
  plays: number
  wins: number
  bestClearDifficulty?: DifficultyId
  phi: boolean
  bestTime: number | null
  bestIntegrity: number | null
}

export interface ClearRewards { towers: string[]; parts: string[] }

export interface SaveData {
  rewards?: ClearRewards
  version: string
  codex: string[]
  records: Record<string, LevelRecord>
  unlockedLevels: string[]
  lastLevel: string | null
  /** 上次开局的完整参数：继续游戏按这套恢复 */
  lastRun?: RunSetup | null
  /**
   * T11α：资源库存（基础矿物 / 高阶矿产）。
   * 旧存档没有这两个数 —— normalize 一律补 0，不许崩。
   */
  stock: StockState
  settings: Settings
  [key: string]: unknown
}

/** 空库存：基础矿物 / 高阶矿产都是 0 */
export function emptyStock(): StockState {
  return { ore: 0, rare: 0 }
}

export const DEFAULT_SETTINGS: Settings = {
  grid: true,
  ranges: true,
  sfx: true,
  music: true,
  sfxVolume: 80,
  musicVolume: 28,
  speed: 1,
  fpsLimit: 120,
}

export const SAVE_KEY = 'cunxu.save'
/** 旧名《序界·棱境》时期的键：启动时若新键为空会搬过来，旧键保留不删 */
export const LEGACY_SAVE_KEY = 'xujie.save.t1'

export function emptySave(version: string): SaveData {
  return {
    version,
    codex: [],
    rewards: { towers: [], parts: [] },
    records: {},
    unlockedLevels: ['0-1'],
    lastLevel: null,
    lastRun: null,
    stock: emptyStock(),
    settings: { ...DEFAULT_SETTINGS },
  }
}

export function emptyRecord(): LevelRecord {
  return { plays: 0, wins: 0, phi: false, bestTime: null, bestIntegrity: null }
}

/** 用于界面展示的一次性参数（T5 起没有「模式」） */
export interface RunSetup {
  levelId: string
  difficulty: DifficultyId
}
