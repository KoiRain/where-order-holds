import { TILE_ORE, TILE_VEIN } from './types'

// T11α / T11α-b：矿产 / 矿脉的采集口径。
//
// 这一层只做纯函数：这格能不能采、采出什么、装了配件之后间隔/产量怎么变。
// 资源塔的计时与库存写回在 `sim.ts`，掷骰由调用方传入两个 0~1 的随机数，
// 这样固定种子测试可以直接喂序列，不用碰全局 `Math.random`。

/** 资源塔基础采集间隔（秒）。暂定值，等调平再动。 */
export const ORE_MINE_INTERVAL = 6

/** 矿产每次结算给的基础矿物 */
export const ORE_COMMON_ORE = 1
/** 矿脉每次结算给的基础矿物（T11α-b：与矿产同为 1，肥在 35% 高阶） */
// 矿脉比矿产肥：同一轮多挖一块基础矿物（暂定值）
export const VEIN_COMMON_ORE = 2
/** 矿脉触发高阶矿产的概率（0~1）。资源塔那单负责掷骰 */
export const VEIN_RARE_CHANCE = 0.35
/** 触发时给几个高阶矿产 */
export const VEIN_RARE_AMOUNT = 1

/** 资源塔采集修饰（与 `MineSpec` 同形，避免 core 纯函数反向依赖界面） */
export interface MineMods {
  intervalMul?: number
  yieldAdd?: number
  rareChance?: number
  bonusChance?: number
}

/**
 * 采集间隔：基础 6 秒 × 配件倍率（钻头 0.8 → 4.8 秒）。
 * 下限 0.1 秒，防止调参表把间隔压成 0 后一帧无限采。
 */
export function mineIntervalOf(mine?: MineMods, base = ORE_MINE_INTERVAL): number {
  const mul = mine?.intervalMul
  const m = typeof mul === 'number' && Number.isFinite(mul) && mul > 0 ? mul : 1
  return Math.max(0.1, base * m)
}

export interface HarvestResult {
  /** 本次实际给的基础矿物（含矿斗 / 矿灯） */
  ore: number
  /** 本次实际给的高阶矿产 */
  rare: number
  /** 本次生效的高阶概率（矿产为 0） */
  rareChance: number
  /** 高阶是否真的触发了 */
  rareHit: boolean
  /** 矿灯是否额外加了一块 */
  bonusHit: boolean
}

/**
 * 一次采集结算。
 *
 * `rareRoll` / `bonusRoll` 是调用方给的 0~1 随机数：
 *   · 只有矿脉掷高阶；分选盘把 35% 覆盖成 55%。
 *   · 矿灯对两种矿格都生效：25% 概率额外 +1 基础矿物。
 */
export function harvestOf(
  tile: number,
  mine: MineMods | undefined,
  rareRoll: number,
  bonusRoll: number,
): HarvestResult {
  const base = oreYieldOf(tile)
  if (base.ore <= 0) {
    return { ore: 0, rare: 0, rareChance: 0, rareHit: false, bonusHit: false }
  }
  const yieldAdd = typeof mine?.yieldAdd === 'number' && Number.isFinite(mine.yieldAdd) ? mine.yieldAdd : 0
  const rareChance =
    tile === TILE_VEIN
      ? typeof mine?.rareChance === 'number' && Number.isFinite(mine.rareChance)
        ? Math.max(0, Math.min(1, mine.rareChance))
        : base.rareChance
      : 0
  const bonusChance =
    typeof mine?.bonusChance === 'number' && Number.isFinite(mine.bonusChance)
      ? Math.max(0, Math.min(1, mine.bonusChance))
      : 0
  const rareHit = rareChance > 0 && rareRoll < rareChance
  const bonusHit = bonusChance > 0 && bonusRoll < bonusChance
  return {
    ore: Math.max(0, base.ore + yieldAdd) + (bonusHit ? 1 : 0),
    rare: rareHit ? base.rare : 0,
    rareChance,
    rareHit,
    bonusHit,
  }
}

export interface OreYield {
  /** 必定给的基础矿物 */
  ore: number
  /** 触发高阶矿产时给的数量（没触发给 0） */
  rare: number
  /** 出高阶矿产的概率（0~1）；矿产为 0 */
  rareChance: number
}

/** 这格是不是可采地块（矿产 / 矿脉） */
export function isOreTile(tile: number): boolean {
  return tile === TILE_ORE || tile === TILE_VEIN
}

/**
 * 这格采出什么。
 * 矿产：只给基础矿物；矿脉：基础矿物更多，另有 `rareChance` 概率给高阶矿产。
 * 非矿产格返回全 0。
 */
export function oreYieldOf(tile: number): OreYield {
  if (tile === TILE_ORE) {
    return { ore: ORE_COMMON_ORE, rare: 0, rareChance: 0 }
  }
  if (tile === TILE_VEIN) {
    return { ore: VEIN_COMMON_ORE, rare: VEIN_RARE_AMOUNT, rareChance: VEIN_RARE_CHANCE }
  }
  return { ore: 0, rare: 0, rareChance: 0 }
}
