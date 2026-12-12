export const roles = ['player', 'cheat', 'tester', 'developer']
export const roleKey = 'cunxu.role.v1'
export const levelsKey = 'cunxu.levels.v1'
export const tunablesKey = 'cunxu.tunables.v1'
export const partsKey = 'cunxu.parts.v1'
export const isTestLevel = id => /^test-[a-z0-9-]+$/.test(id)
const levelKey = /^(?:cunxu\.(?:map|schedule\.v1|spawn)|xujie\.map)\.([a-z0-9-]+)$/i
const personal = new Set([
  roleKey, 'cunxu.save', 'xujie.save.t1', 'cunxu.templates.v1',
  'cunxu.spawn.panel', 'cunxu.spawn.prefs', 'cunxu.spawn.min.v1',
  'cunxu.tunables.panel.v1', 'cunxu.tunables.prefs.v1', 'cunxu.tunables.min.v1',
])

export function scopeFor(role, key) {
  if (personal.has(key)) return 'profile'
  if (role === 'tester' && (key === levelsKey || key === tunablesKey || key === partsKey || isTestLevel(levelKey.exec(key)?.[1] ?? ''))) return 'tester'
  if (role === 'developer' && (key === levelsKey || key === tunablesKey || key === partsKey || key === 'cunxu.balance.v1' || levelKey.test(key))) return 'game'
  return null
}

export function officialLevel(game, id) {
  const book = game[levelsKey]
  return [...book?.levels ?? [], ...book?.added ?? []].some(row => row.id === id || row.code === id) ||
    Object.keys(game).some(key => levelKey.exec(key)?.[1] === id) || Object.hasOwn(game[tunablesKey]?.levels ?? {}, id)
}

export function canWriteScope(role, scope, key, game) {
  if (scope === 'tester') {
    const id = levelKey.exec(key)?.[1]
    return (role === 'tester' || role === 'developer') && scopeFor('tester', key) === scope && (!id || !officialLevel(game, id))
  }
  return scopeFor(role, key) === scope
}

export function testerValue(key, value, game = {}) {
  if (value === null) return null
  const ownLevel = id => isTestLevel(id) && !officialLevel(game, id)
  if (key === levelsKey) {
    return {
      version: 1,
      sectors: [],
      levels: value.levels.filter(row => ownLevel(row.id) && (!row.code || row.code === row.id)),
      added: value.added.filter(row => ownLevel(row.id) && row.code === row.id),
    }
  }
  if (key === tunablesKey) {
    return { version: 1, levels: Object.fromEntries(Object.entries(value.levels ?? {}).filter(([id]) => ownLevel(id))) }
  }
  if (key === partsKey) {
    const ids = new Set((game[partsKey] ?? []).map(row => row.id))
    return value.filter(row => typeof row.id === 'string' && isTestLevel(row.id) && !ids.has(row.id))
  }
  return value
}

export function testerRead(key, official, draft, game = {}) {
  if (draft == null || !canWriteScope('tester', 'tester', key, game)) return official
  draft = testerValue(key, draft, game)
  if (key === levelsKey) return {
    version: 1,
    sectors: official?.sectors ?? [],
    levels: [...official?.levels ?? [], ...draft.levels],
    added: [...official?.added ?? [], ...draft.added],
  }
  if (key === tunablesKey) return { ...official, version: 1, levels: { ...draft.levels, ...official?.levels } }
  if (key === partsKey) return [...official ?? [], ...draft]
  return draft
}

// Public verifier only. The session proof and plaintext password never belong in game data.
export const devSalt = 'bd08d4798e03bb31a60f542c18c13b26'
export const devIterations = 600000
export const devVerifier = 'b47e20856bfe04e0f2dce06d416e7b2a30f16b1885bffd0abc550bc56bada05b'
