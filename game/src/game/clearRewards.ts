import { starterRoots } from '../core/partRules6.mjs'
import type { TunablesData } from '../core/tunables'
import { TOWERS } from '../data'
import { getRole } from '../save/fileStorage'
import { canEditLevel } from '../save/permissions'
import { PARTS6 } from '../data/parts6'
import { normalizeClearRewards } from '../save/save'
import type { ClearRewards } from '../save/types'

export const CLEAR_REWARDS_KEY = 'clearRewards'

export function clearRewardsFor(data: TunablesData, levelId: string): ClearRewards {
  const raw = data.levels[levelId]?.[CLEAR_REWARDS_KEY]
  try { return normalizeClearRewards(typeof raw === 'string' ? JSON.parse(raw) : null) }
  catch { return normalizeClearRewards(null) }
}

export function availableUnlocks(saved?: ClearRewards, levelId?: string) {
  const towers = new Set(['bolt', ...(saved?.towers ?? [])])
  const parts = new Set(saved?.parts ?? [])
  if (getRole() === 'tester' && levelId && canEditLevel('tester', levelId)) for (const part of PARTS6.parts) if (part.id.startsWith('test-')) parts.add(part.id)
  for (const tower of TOWERS) if (towers.has(tower.id)) {
    for (const id of Object.values(starterRoots(tower.type))) if (id) parts.add(id)
  }
  return { towers, parts }
}

export function catalogRewards(rewards: ClearRewards): ClearRewards {
  const towers = new Set(TOWERS.map(tower => tower.id))
  const parts = new Set(PARTS6.parts.map(part => part.id))
  return { towers: rewards.towers.filter(id => towers.has(id)), parts: rewards.parts.filter(id => parts.has(id)) }
}
