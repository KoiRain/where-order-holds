import type { BuildInfo, PartsConfig, TowerStats } from './types'
import { getRuntimeTunables, type TunablesData } from './tunables'
import { ORE_MINE_INTERVAL } from './tiles'

/** 把三层零件合成为一座塔的数值。每层只负责一类属性维度（铁律 1）。 */
export function composeTower(
  parts: PartsConfig,
  info?: Partial<BuildInfo>,
): { stats: TowerStats; parts: BuildInfo } {
  const base = parts.bases.find((b) => b.id === info?.baseId) ?? parts.bases[0]
  const launcher = parts.launchers.find((l) => l.id === info?.launcherId) ?? parts.launchers[0]
  const proj = parts.projectiles.find((p) => p.id === info?.projectileId) ?? parts.projectiles[0]

  return {
    stats: {
      range: base.range,
      structure: base.structure,
      interval: launcher.interval,
      turn: launcher.turn,
      damage: proj.damage,
      armorPen: 0,
      projectileSpeed: proj.speed,
    },
    parts: { baseId: base.id, launcherId: launcher.id, projectileId: proj.id },
  }
}

/** 先覆盖塔的裸值，再叠等级、配件和机制。 */
export const TOWER_STAT_FIELDS = ['damage', 'armorPen', 'interval', 'range', 'turn', 'projectileSpeed', 'structure'] as const
export type TowerStatField = typeof TOWER_STAT_FIELDS[number]

export function towerStatKey(id: string, field: TowerStatField | 'mineInterval'): string {
  return `towerStat.${id}.${field}`
}

export function tuneTowerStats(base: TowerStats, id: string, tune: TunablesData = getRuntimeTunables()): TowerStats {
  const out = { ...base }
  for (const field of TOWER_STAT_FIELDS) {
    const n = tune.upgrades[towerStatKey(id, field)]
    if (!Number.isFinite(n)) continue
    out[field] = normalizeTowerStat(field, n)
  }
  return out
}

export function normalizeTowerStat(field: TowerStatField, n: number): number {
  const min = field === 'interval' ? 0.05 : field === 'structure' ? 1 : 0
  return Math.max(min, n)
}

export function tuneMineInterval(id: string, tune: TunablesData = getRuntimeTunables()): number {
  return Math.max(0.1, tune.upgrades[towerStatKey(id, 'mineInterval')] ?? ORE_MINE_INTERVAL)
}
