import region from './region.json'
import parts from './parts.json'
import enemies from './enemies.json'
import towers from './towers.json'
import upgrades from './upgrades.json'
import { LEVEL_BOOK as BASE_LEVEL_BOOK, DIFFICULTIES } from './levels'
import { getEffectiveBook, subscribeLevels } from '../save/levels'
import {
  applyEnemyTunables,
  applyLevelTunables,
  applyUpgradesTunables,
  getRuntimeTunables,
  levelMaxLevel,
} from '../core/tunables'
import { applyEnemyBalance, emptyBalance } from '../core/balance'
import type { BalanceConfig } from '../core/types'
import type {
  DifficultyDef,
  DifficultyId,
  EnemyDef,
  GameConfig,
  LevelBook,
  LevelDef,
  PartsConfig,
  RegionDef,
  SectorDef,
  TowerDef,
  TowersConfig,
  UpgradesData,
} from '../core/types'

export const VERSION = 'T11.11.0'
export const REGION = region as unknown as RegionDef
export const PARTS = parts as unknown as PartsConfig
/** T8 升级树（旧的 `ITEMS` / `items.json` 已退场） */
export const UPGRADES = upgrades as unknown as UpgradesData
export const ENEMIES: EnemyDef[] = (enemies as { enemies: EnemyDef[] }).enemies
export const TOWERS: TowerDef[] = (towers as TowersConfig).towers

/**
 * T11β-b：`LEVEL_BOOK` / `SECTORS` 是**当前生效的关卡书**（底表 + 覆盖层）。
 *
 * 用 `export let` 是为了让 ES module 的 live binding 生效：
 * `spawnPlan.findLevel()` 这类直接 `import { LEVEL_BOOK }` 的地方不用改，
 * 覆盖层一变，它们下次调用就拿合并后的结果。底表本身在 `data/levels.ts`，
 * 这个文件一行都不改它。
 */
export let LEVEL_BOOK: LevelBook = getEffectiveBook()
export let SECTORS: SectorDef[] = LEVEL_BOOK.sectors

subscribeLevels(() => {
  LEVEL_BOOK = getEffectiveBook()
  SECTORS = LEVEL_BOOK.sectors
})

export { DIFFICULTIES }
/** 底表（只读）：调试 / 测试需要对照原始关卡时用 */
export { BASE_LEVEL_BOOK }

export function findLevel(levelId: string): LevelDef | null {
  for (const s of SECTORS) {
    const l = s.levels.find((x) => x.id === levelId)
    if (l) return l
  }
  return null
}

export function findSector(levelId: string): SectorDef | null {
  for (const s of SECTORS) {
    if (s.levels.some((l) => l.id === levelId)) return s
  }
  return null
}

export function findDifficulty(id: DifficultyId): DifficultyDef {
  return DIFFICULTIES.find((d) => d.id === id) ?? DIFFICULTIES[1]
}

/**
 * 取敌人定义时一律套上属性覆盖层。
 *
 * T11β：以前这里返回裸数据，于是「属性页改的血量」只在引擎里生效，
 * 关卡详情的敌人图鉴还显示 64。现在所有读敌人都走这一个入口。
 */
export function findEnemy(id: string): EnemyDef | null {
  const def = ENEMIES.find((e) => e.id === id)
  return def ? applyEnemyTunables(def) : null
}

/** 全部敌人（套过覆盖层），UI 列表用 */
export function allEnemies(): EnemyDef[] {
  return ENEMIES.map((e) => applyEnemyTunables(e))
}

/**
 * 给界面用的"最终数值"：先套调试属性页的 balance，再套游戏属性控制器的 tunables。
 * 顺序与引擎（sim.enemyStats）保持一致，两处永远同一份数。
 */
export function effectiveEnemy(id: string, balance?: BalanceConfig | null): EnemyDef | null {
  const base = ENEMIES.find((e) => e.id === id)
  if (!base) return null
  return applyEnemyTunables(applyEnemyBalance(base, balance ?? emptyBalance()), getRuntimeTunables())
}

export function findTower(id: string): TowerDef | null {
  return TOWERS.find((t) => t.id === id) ?? null
}

export function makeConfig(levelId: string, difficultyId: DifficultyId): GameConfig {
  const level = findLevel(levelId)
  if (!level) throw new Error(`未知关卡：${levelId}`)
  // T10.1：游戏属性控制器的覆盖在这里一次性套进配置。
  // 关卡按 `code` 隔离；敌种保留底表，出生时读取最新覆盖。
  const tune = getRuntimeTunables()
  const upgrades = applyUpgradesTunables(UPGRADES, tune)
  // T11β-c：最高等级是**本关覆盖**（`levels[code].maxLevel`）。
  // 有值就盖到 upgrades 上，引擎只认 `maxLevelOf(cfg.upgrades)` 这一处。
  const levelMax = levelMaxLevel(tune, level.code)
  return {
    level: applyLevelTunables(level, tune),
    region: REGION,
    parts: PARTS,
    enemies: ENEMIES,
    difficulty: findDifficulty(difficultyId),
    upgrades: levelMax === undefined ? upgrades : { ...upgrades, maxLevel: levelMax },
  }
}
