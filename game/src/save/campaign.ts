import type { DifficultyId } from '../core/types'
import { isTestLevel } from './file-rules.mjs'
import type { LevelRecord } from './types'

const difficulties: readonly DifficultyId[] = ['steadfast', 'balanced', 'shifting', 'collapsing']

export function clearRank(difficulty?: DifficultyId): number {
  return difficulty === undefined ? 0 : difficulties.indexOf(difficulty) + 1
}

export function parseClearDifficulty(raw: unknown): DifficultyId | undefined {
  return difficulties.find(difficulty => difficulty === raw)
}

/** The first unfinished mission is playable. A legacy win still counts once reached. */
export function campaignFront(sectors: readonly {
  locked: boolean
  levels: readonly { id: string }[]
}[], records: Readonly<Record<string, LevelRecord>>) {
  const route = sectors.filter(sector => !sector.locked)
    .flatMap(sector => sector.levels.map(level => level.id).filter(id => !isTestLevel(id)))
  const firstUnfinished = route.findIndex(id => !(records[id]?.wins > 0))
  const frontier = firstUnfinished < 0 ? null : route[firstUnfinished]
  const unlocked = new Set(firstUnfinished < 0 ? route : route.slice(0, firstUnfinished + 1))
  return { frontier, unlocked }
}