// T9.6 装配模板：把整棵树（三根 + 树上的口 + 附槽）存成名字，一键套到同类塔。
//
// 为什么另起一份而不是复用 `sim.ts` 里的 `saveTemplate` / `applyTemplateToTowers`：
// 那套存的是 T8 的 `loadout`（装配键 → 零件 id 的平表），T9.6 的树是
// `{ roots, tree, slots }` 三层结构，它既不认识也不该认识。两套并存，互不干扰
// （旧函数的 `lastTemplateId` 永远为空，所以 `autoApplyTemplate` 不会误套）。
import type { Assemble, PartTable, TowerType } from './part6'
import { fitsTower } from './part6'
import { assemblyMap } from './assemble6'
import { assemblyIssues, depthOfPath, requiredPartLevel, ROOT_KEYS, ROOT_PATHS as MATCH_ROOTS } from './partRules6.mjs'
import type { Template6 } from './types'

/** 最多存几个模板 */
/** 名字最长几个字（和旧模板一致） */

export const ROOT_PATHS = MATCH_ROOTS
export const PATH_ROOT = ROOT_KEYS
export const depthOf = depthOfPath

export function cloneAsm(asm: Assemble): Assemble {
  return {
    ...asm,
    roots: { ...asm.roots },
    tree: { ...asm.tree },
    slots: Object.fromEntries(Object.entries(asm.slots).map(([k, v]) => [k, [...v]])),
    baseId: asm.baseId ?? null,
  }
}

/** 装着的件数：三根 + 树上的口 + 附槽里的（空串不算） */
export function countAsm(asm: Assemble): number {
  let n = 0
  for (const k of ['platform', 'power', 'carrier'] as const) if (asm.roots[k]) n++
  for (const id of Object.values(asm.tree)) if (id) n++
  for (const arr of Object.values(asm.slots)) for (const id of arr) if (id) n++
  return n
}

/** 按等级裁掉装不上的深层：模板是 Lv4 存的，套到 Lv1 的塔上只留三根 */
export function fitAsmToLevel(asm: Assemble, level: number): Assemble {
  const max = level
  const out = cloneAsm(asm)
  for (const k of Object.keys(out.tree)) {
    if (depthOf(k) > max) delete out.tree[k]
  }
  for (const k of Object.keys(out.slots)) {
    const host = k.split('#')[0]
    if (depthOf(host) > max) delete out.slots[k]
  }
  return out
}

/** 删掉 path 连同它的整棵子树和附槽；返回删掉了几件（path 自己也算） */
function dropBranch(asm: Assemble, path: string): number {
  let dropped = 0
  for (const k of Object.keys(asm.tree)) {
    if (k !== path && !k.startsWith(`${path}/`)) continue
    if (asm.tree[k]) dropped++
    delete asm.tree[k]
  }
  for (const k of Object.keys(asm.slots)) {
    if (k !== path && !k.startsWith(`${path}/`)) continue
    dropped += asm.slots[k].filter(Boolean).length
    delete asm.slots[k]
  }
  return dropped
}

export interface FitAsm6Result {
  asm: Assemble
  /** 因为星级不够而跳过的件数（被牵连的子树、附槽也算在内） */
  skipped: number
}

/**
 * T9.9.7：模板套到低等级塔 —— 先按层裁（原有规则），再按「塔等级 ≥ 配件星级」裁。
 *
 * 星级不够的件**不静默丢**：跳过的件数回传给调用方，回执里写「跳过 N 件（星级不够）」。
 * 被牵连的子树（父件装不上，子件就没有宿主）也计入 N，因为它们同样是因为星级没上成。
 */
export function fitAsm6(
  asm: Assemble,
  level: number,
  table: PartTable,
  tower?: TowerType,
): FitAsm6Result {
  const out = fitAsmToLevel(asm, level)
  const map = assemblyMap(table)
  const levelOf = (id: string, path: string): number => {
    const p = map.get(id)
    return p ? requiredPartLevel(p,path,tower) : depthOfPath(path)
  }
  /** T11α-b：塔型不符的件和星级不够一样裁掉（不静默留下） */
  const typeOk = (id: string | null | undefined): boolean => {
    if (!tower || !id) return true
    const p = map.get(id)
    return p ? fitsTower(p, tower) : true
  }
  let skipped = countAsm(asm) - countAsm(out)

  const rootPaths: Record<'platform' | 'power' | 'carrier', 'p' | 'w' | 'c'> = {
    platform: 'p',
    power: 'w',
    carrier: 'c',
  }
  for (const key of ['platform', 'power', 'carrier'] as const) {
    const id = out.roots[key]
    if (!id || (levelOf(id,rootPaths[key]) <= level && typeOk(id))) continue
    out.roots[key] = null
    skipped += 1 + dropBranch(out, rootPaths[key])
  }

  // 由浅到深：父件先裁，子树由 dropBranch 一并带走
  const paths = Object.keys(out.tree).sort((a, b) => depthOf(a) - depthOf(b))
  for (const path of paths) {
    const id = out.tree[path]
    if (!id || !(path in out.tree)) continue
    if (levelOf(id,path) <= level && typeOk(id)) continue
    skipped += dropBranch(out, path)
  }

  // 附槽：只清掉那几格，宿主和别的格子不动
  for (const [host,arr] of Object.entries(out.slots)) {
    for (let i = 0; i < arr.length; i++) {
      const id = arr[i]
      if (!id || (levelOf(id,`${host}#${i}`) <= level && typeOk(id))) continue
      arr[i] = ''
      skipped++
    }
  }

  return { asm: out, skipped }
}

export interface Check6 {
  ok: boolean
  reason: string
}

/** 解码和存储可保留旧树；只有应用才要求通过现行规则。 */
export function checkAsm6(asm: Assemble, table: PartTable, tower?: TowerType, level?: number): Check6 {
  const issue = assemblyIssues(asm, assemblyMap(table), {tower, level})[0]
  return issue ? {ok:false, reason:`模板已过期或不适配 · ${issue.path}：${issue.reason}`} : {ok:true, reason:''}
}

export interface SaveTemplate6Result {
  ok: boolean
  reason: string
  template?: Template6
}

/** 存模板：名字去重、空树不许存 */
export function saveTemplate6(
  list: Template6[],
  name: string,
  asm: Assemble,
): SaveTemplate6Result {
  const n = name.trim()
  if (!n) return { ok: false, reason: '先给模板起个名' }
  if (list.some((t) => t.name === n)) return { ok: false, reason: '已有同名模板' }
  const count = countAsm(asm)
  if (count === 0) return { ok: false, reason: '树上一件都没装，没东西可存' }
  const template: Template6 = {
    // 没有删除功能，但 id 仍要唯一：用「已存个数 + 1」会在满 8 个后重复
    id: `tpl6-${list.length + 1}-${count}`,
    name: n,
    asm: cloneAsm(asm),
    count,
  }
  return { ok: true, reason: '', template }
}

/** 列表里那行小字：几件、最高几层 */
export function describeAsm6(asm: Assemble): string {
  const depths = [
    ...Object.keys(asm.tree).map(depthOf),
    ...Object.keys(asm.slots).map((k) => depthOf(k.split('#')[0])),
    1,
  ]
  return `${countAsm(asm)} 件 · 第 ${Math.max(...depths, 1)} 层`
}
