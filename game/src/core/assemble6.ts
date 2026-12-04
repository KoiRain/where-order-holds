// 装配图与放置操作读取构造台共用的通道规则；错误原位保留，便于修旧树。
import type { Assemble, Part6, PartTable, TowerType } from './part6'
import { fitsTower, starOf, trunkState } from './part6'
import {
  assemblyIssues, depthOfPath, idAtPath, parentOfPath, partProfile, placeInAssembly, changedAssemblyIssue,
  previewPlacement as inspectPlacement, ROOT_KEYS, ROOT_LABELS, ROOT_PATHS,
  type AssemblyIssue, type PlacementPreview, type RootPath,
} from './partRules6.mjs'
import { tunedPartTable } from './tunables'

export type RootSlot = RootPath
export const ROOT_AXIS = ROOT_KEYS
export const ROOT_NAME = ROOT_LABELS
export const parentPath = parentOfPath

export const assemblyMap = (table: PartTable): Map<string, Part6> =>
  new Map(tunedPartTable(table).parts.map(p => [p.id, p]))

export interface AsmNode {
  path: string
  part: Part6
  slot: RootSlot
  depth: number
  parent: string | null
  attached: string[]
}
export interface AsmSlotView {
  path: string
  kind: 'root' | 'port' | 'attach'
  slot: RootSlot
  depth: number
  state: 'filled' | 'empty' | 'end'
  host: string | null
  candidates: string[]
  blocked: Record<string, string>
  removals: Record<string, AssemblyIssue[]>
}
export interface AsmView {
  nodes: AsmNode[]
  slots: AsmSlotView[]
  missing: ('平台' | '动力' | '载体')[]
  issues: AssemblyIssue[]
  ok: boolean
}

export function buildView(asm: Assemble, table: PartTable, tower?: TowerType, level?: number): AsmView {
  const nodes: AsmNode[] = [], slots: AsmSlotView[] = []
  const map = assemblyMap(table)
  const catalog = [...map.values()].filter(p => !tower || fitsTower(p, tower))
  const opts = { tower, level }
  const addSlot = (path: string, kind: AsmSlotView['kind'], host: string | null, id?: string | null): void => {
    const slot = path[0] as RootSlot
    const depth = depthOfPath(path)
    const state = id && kind === 'port' && level === depth ? 'end' : id ? 'filled' : 'empty'
    const eligible = catalog.filter(p => kind === 'attach' ? p.pos.includes('attach')
      : kind === 'port' ? p.pos.includes('body')
      : p.pos.includes('base') && (p.axes.includes(ROOT_AXIS[slot]) || (slot === 'w' && partProfile(p).axisPower)))
    const blocked: Record<string, string> = Object.create(null)
    const removals: Record<string, AssemblyIssue[]> = Object.create(null)
    for (const p of eligible) {
      const result = inspectPlacement(asm, map, path, p.id, opts)
      if (result.errors.length) blocked[p.id] = result.errors[0]
      else if (result.removed.length) removals[p.id] = result.removed
    }
    slots.push({path, kind, slot, host, depth, state, candidates: eligible.map(p => p.id), blocked, removals})
    const part = id && map.get(id)
    if (part && kind !== 'attach') nodes.push({path, slot, depth, part, parent:host, attached:asm.slots[path] ?? []})
  }
  for (const path of ROOT_PATHS) addSlot(path, 'root', null, idAtPath(asm, path))
  // nodes 按根到叶迭代；只显示由现存宿主长出的开口/附槽。旧掉枝记录留给 issues。
  for (let i = 0; i < nodes.length; i++) {
    const {path, part, depth} = nodes[i]
    const role = depth === 1 ? 'base' : 'body'
    for (let j = 0; j < (part.portsBy[role] ?? 0); j++) {
      const key = `${path}/${j}`
      if (level != null && depth >= level && !idAtPath(asm, key)) continue
      addSlot(key, 'port', path, idAtPath(asm, key))
    }
    for (let j = 0; j < (part.attachBy[role] ?? 0); j++) addSlot(`${path}#${j}`, 'attach', path, asm.slots[path]?.[j])
  }
  const trunk = trunkState(asm.roots)
  const issues = assemblyIssues(asm, map, opts)
  return {nodes, slots, missing:trunk.missing, ok:trunk.ok && !issues.length, issues}
}

/** 删除可清理无效的旧槽；失败和同件重试不改树，更不会清掉下游。 */
export function placePart(
  asm: Assemble, table: PartTable, path: string, partId: string | null, level?: number, tower?: TowerType,
): { asm: Assemble; errors: string[] } {
  const map = assemblyMap(table)
  const opts = {level, tower}
  return placeInAssembly(asm, map, path, partId, opts)
}


export function previewPlacement(asm: Assemble, table: PartTable, path: string, partId: string | null, level?: number, tower?: TowerType): PlacementPreview {
  return inspectPlacement(asm, assemblyMap(table), path, partId, {level, tower})
}

export function assemblyChangeIssue(before: Assemble, after: Assemble, map: ReadonlyMap<string, Part6>, tower?: TowerType, level?: number) {
  return changedAssemblyIssue(before,after,map,{tower,level})
}

export { clearBelow } from './partRules6.mjs'
export const nodeStar = (n: AsmNode): number => starOf(n.part)
