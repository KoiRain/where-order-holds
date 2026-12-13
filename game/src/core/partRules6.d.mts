import type { Assemble, Axis, Part6, TowerType } from './part6'
export type TechRole = 'innovation' | 'extension' | 'terminal'
export const TECH_ROLES: Readonly<Record<TechRole, string>>
export type StageId = '目标' | '瞄准' | '开火' | '装填' | '发射' | '飞行' | '命中' | '生效' | '残留'
export type OwnerAxis = 'platform' | 'power' | 'carrier'
export const STAGE_OWNER: Readonly<Record<StageId, OwnerAxis>>
export const STAGE_LABEL: Readonly<Record<StageId, string>>
export const STAGE_ORDER: readonly StageId[]
export const MECH_AXIS: Readonly<Record<string, OwnerAxis | null>>
export function mechanismOwnershipIssues(axes: readonly string[], mechanisms: readonly string[]): { mech: string; owner: OwnerAxis }[]
export function stageOwnershipIssues(part: { axes?: readonly string[]; axis?: string; effects?: Record<string, unknown>; effects2?: Record<string, unknown> }): { stage: StageId; owner: OwnerAxis; field: string }[]
export function axesWithOwners(part: { axes?: readonly string[]; axis?: string; effects?: Record<string, unknown>; effects2?: Record<string, unknown> }): OwnerAxis[]
export function stageSaidValue(value: unknown): boolean
export function techRoleOf(part: Part6): TechRole | undefined
export function techRoleError(part: Part6, required?: boolean): string
export type RootPath = 'p' | 'w' | 'c'
export type Channel = 'arrow' | 'heavy' | 'pellet' | 'oil' | 'net' | 'arc' | 'beam' | 'prism' | 'singularity'
export type Socket = 'aim' | 'sensor' | 'scope' | 'string' | 'control' | 'sentry' | 'powder' | 'fragment' | 'core'
export interface PartProfile {
  shape?: 'multishot' | 'burst' | 'split'
  kind?: 'support' | 'launcher' | 'payload' | 'field' | 'modifier' | 'adapter' | 'attachment' | 'mining'
  channel?: Channel | 'inherit'
  launch?: Channel[]
  body?: Channel[]
  socket?: Socket[]
  attach?: Socket
  attachClass?: '心' | '架' | '力' | '件' | '场'
  mount?: 'bow' | 'thrower' | 'air' | 'rail' | 'optic'
  relay?: boolean
  fork?: boolean
  bridge?: boolean
  axisPower?: boolean
}
export interface MatchOptions { tower?: TowerType; level?: number; maxDepth?: number; skipPair?: boolean }
export interface AssemblyIssue { path: string; id: string; reason: string }
export const ROOT_KEYS: Record<RootPath, Axis>
export const ROOT_LABELS: Record<RootPath, '平台' | '动力' | '载体'>
export const TRAINING_ROOTS: Readonly<Record<Axis,string>>
export const ORE_START_ROOTS: Readonly<Record<Axis,string>>
export function starterRoots(tower?: TowerType): Readonly<Record<Axis,string>>
export function requiredPartLevel(part: Part6,path: string,tower?: TowerType): number
export const DEFAULT_TOWER_LEVEL: number
export const ROOT_PATHS: readonly ['p', 'w', 'c']
export const CHANNEL_LABELS: Record<Channel | 'inherit', string>
export const SOCKET_LABELS: Record<Socket, string>
export const KIND_LABELS: Record<NonNullable<PartProfile['kind']>, string>
export const EFFECT_NOTES: Readonly<Record<string, string | undefined>>
export const heart: { name: string; self: string[]; need: string[] }
export function partBehaviorKey(part: Part6): string
export function partProfile(part?: Part6 | null): PartProfile
export function profileError(fit: unknown): string
export function depthOfPath(path: string): number
export function parentOfPath(path: string): string | null
export function validHostPath(path: string): boolean
export function idAtPath(asm: Assemble, path: string): string | null | undefined
export function interfaceError(child: Part6, host: { name: string; self: string[] }): string
export function rootChannel(asm: Assemble, byId: ReadonlyMap<string, Part6>): Channel | undefined
export function rootPairError(asm: Assemble, byId: ReadonlyMap<string, Part6>, tower?: TowerType): string
export function partsAtHost(host: Part6, path: string): ('root'|'mid'|'tip')[]
export function canAttachClass(part: Part6, host: Part6): boolean
export function placementError(asm: Assemble, byId: ReadonlyMap<string, Part6>, path: string, part: Part6 | null, options?: MatchOptions): string
export function assemblyIssues(asm: Assemble, byId: ReadonlyMap<string, Part6>, options?: MatchOptions): AssemblyIssue[]
export function activeAssembly(asm: Assemble, byId: ReadonlyMap<string, Part6>, options?: MatchOptions): Assemble

export function clearBelow(asm: Assemble, path: string): void
export function changedAssemblyIssue(before: Assemble, after: Assemble, map: ReadonlyMap<string, Part6>, opts?: MatchOptions): AssemblyIssue | undefined
export function placeInAssembly(asm: Assemble, map: ReadonlyMap<string, Part6>, path: string, id: string | null, opts?: MatchOptions): {asm: Assemble; errors: string[]}
export interface PlacementPreview { asm: Assemble; errors: string[]; removed: AssemblyIssue[] }
export function previewPlacement(asm: Assemble, map: ReadonlyMap<string, Part6>, path: string, id: string | null, opts?: MatchOptions): PlacementPreview
