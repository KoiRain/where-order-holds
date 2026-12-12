// 界面与规则之间的唯一契约。UI 组件只依赖这里和 core/types。
import type { DifficultyDef, DifficultyId } from '../core/types'
import type { LevelRecord, Settings } from '../save/types'

// 顺手把 UI 常用的枚举/配置类型再导出，组件可以只从 contracts 取
export type { DifficultyDef, DifficultyId, LevelRecord, Settings }

// ---------------------------------------------------------------- 开始界面

export interface StartScreenProps {
  blocked: boolean
  version: string
  canContinue: boolean
  onContinue(): void
  onLevelSelect(): void
  onSettings(): void
  onAbout(): void
}

// ---------------------------------------------------------------- 选关

export interface LevelEntryView {
  id: string
  code: string
  name: string
  unlocked: boolean
  phi: boolean
  cleared: boolean
  clearRank?: number
  bestIntegrity: number | null
}

export interface SectorView {
  id: string
  name: string
  title: string
  locked: boolean
  levels: LevelEntryView[]
}

export interface LevelSelectProps {
  version: string
  sectors: SectorView[]
  onBack(): void
  onOpenLevel(levelId: string): void
  onSettings(): void
}

// ---------------------------------------------------------------- 关卡详情卡

export interface CodexEntryView {
  id: string
  known: boolean
  name: string
  hp: number
  speed: number
  traits: string
  color: string
  core: string
  radius: number
}

export interface LevelDetailView {
  code: string
  name: string
  sectorName: string
  sectorTitle: string
  codex: CodexEntryView[]
  difficulties: DifficultyDef[]
  difficulty: DifficultyId
  record: LevelRecord
  /** T11β-d：空关卡进不了对局时，这里写缺什么；非空关卡为 null */
  setupHint?: string | null
}

export interface LevelDetailProps {
  view: LevelDetailView
  onDifficulty(id: DifficultyId): void
  onStart(): void
  /** 空关卡：先进去画地图（进去即打开图编） */
  onStartEdit?(): void
  onClose(): void
}

// ---------------------------------------------------------------- 设置 / 关于

export interface SettingsProps {
  settings: Settings
  version: string
  inGame: boolean
  onChange(patch: Partial<Settings>): void
  onResetSave(): void
  onExport(): void
  onImport(file: File): void
  onClose(): void
  onMainMenu?: () => void
}

export interface AboutProps {
  version: string
  onClose(): void
}

// ---------------------------------------------------------------- 游戏内 HUD

export interface TideView {
  total: number
  /** color：潮自己的主题色（没有则由 HUD 按顺序取色板） */
  phases: { name: string; from: number; to: number; color?: string }[]
  now: number
  phaseIndex: number
  snow: boolean
}

export interface TopHudProps {
  levelIdentity: string
  remaining: number
  energy: number
  /** T11α：资源读数（基础矿物 / 高阶矿产）；没采到也显示 0 */
  stock: { ore: number; rare: number }
  paused: boolean
  speed: number
  tide: TideView | null
  /** T10.2：第几天 / 共几天（沿用潮汐表那一行显示） */
  day: number
  days: number
  /** T10.2：这一天还没开始，按钮区显示「部署完毕」 */
  /** T9.9.0：序锚等级 / 上限 / 下一级造价（满级时 null） */
  anchorLevel: number
  anchorMaxLevel: number
  anchorCost: number | null
  /** 序流够不够点这一下（只用来把文字变暗，不做灰罩） */
  canAffordAnchor: boolean
  /** 升级序锚（顶栏按钮 / R / 点序锚格共用同一个动作） */
  onUpgradeAnchor(): void
  /** 测试模式：序流数字可点 */
  testMode?: boolean
  onEditEnergy?: () => void
  onTogglePause(): void
  onCycleSpeed(): void
  onOpenSettings(): void
}

// ---------------------------------------------------------------- 点选弹窗

export interface TowerInfoView {
  kind: 'tower'
  /** T8：等级与升级进度 */
  level: number
  xp: number
  xpNext: number
  attack: number
  interval: number
  range: number
  structure: number
  maxStructure: number
  kills: number
  /** T11β：本关最高等级，弹出层别写死 4 */
  maxLevel?: number
}

export interface AnchorInfoView {
  kind: 'anchor'
  integrity: number
  /** 上限；-1 = 无限（界面显示 ∞） */
  maxIntegrity: number
  /** T5：本局序锚被啃的次数（φ = 0） */
  anchorHits: number
  concentration: number
  hpBonus: number
  remaining: number
}

export interface EnemyInfoView {
  kind: 'enemy'
  name: string
  hp: number
  maxHp: number
  speed: number
  dps: number
  traits: string
  color: string
}

export type InfoView = TowerInfoView | AnchorInfoView | EnemyInfoView

export interface InfoPopupProps {
  onTemplates?(): void
  view: InfoView | null
  onClose(): void
  onUpgrade(): void
}

// ---------------------------------------------------------------- 结算

export interface ResultView {
  won: boolean
  phi: boolean
  difficulty: DifficultyId
  difficultyName: string
  integrity: number
  /** T5：序锚受击次数（φ 的口径） */
  anchorHits: number
  kills: number
  towersLost: number
  time: number
  firstClear: boolean
  newRecord: boolean
  newlyDiscovered: string[]
  newlyUnlocked?: string[]
}

export interface ResultOverlayProps {
  view: ResultView
  onRetry(): void
  onLevelSelect(): void
}

export interface ToastProps {
  message: string | null
}
