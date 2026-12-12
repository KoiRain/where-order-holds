export type Role = 'player' | 'cheat' | 'tester' | 'developer'
export type Scope = 'game' | 'profile' | 'tester'
export const roles: readonly Role[]
export const roleKey: string
export const levelsKey: string
export const tunablesKey: string
export const partsKey: string
export function isTestLevel(id: string): boolean
export function scopeFor(role: Role, key: string): Scope | null
export function officialLevel(game: Record<string, unknown>, id: string): boolean
export function canWriteScope(role: Role, scope: Scope, key: string, game: Record<string, unknown>): boolean
export function testerValue(key: string, value: unknown, game?: Record<string, unknown>): unknown
export function testerRead(key: string, official: unknown, draft: unknown, game?: Record<string, unknown>): unknown

export const devSalt: string, devIterations: number, devVerifier: string
