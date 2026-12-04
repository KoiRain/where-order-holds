import { placePart } from './assemble6'
import type { Assemble, PartTable } from './part6'
import { ROOT_KEYS, clearBelow, requiredPartLevel } from './partRules6.mjs'
import { addCost6, planParts6, zeroPartCost, type PartCost } from './partStock6'
import { occupiedSlots, stableTemplateJSON, templateIdAt, type PortableTemplate } from './portableTemplate'
import { applyAssemblyBatch6, assemblyUnlockIssue, defaultAssembleFor, syncAssemble6 } from './sim'
import { checkAsm6, cloneAsm } from './template6'
import { getTunablesRev, tunedPartTable } from './tunables'
import type { GameState, Tower } from './types'

type Step = [path: string, part: string | null]
type PlanRow = { tower: Tower; asm: Assemble }
const empty = (): Assemble => ({roots: {platform: null, power: null, carrier: null}, tree: {}, slots: {}, baseId: null})
const asmOf = (t: Tower) => t.assemble ?? defaultAssembleFor(t.type)
const depth = (path: string) => path.split('#')[0]!.split('/').length
const order = (a: Step, b: Step) => depth(a[0]) - depth(b[0]) || Number(a[0].includes('#')) - Number(b[0].includes('#')) || (a[0] < b[0] ? -1 : a[0] === b[0] ? 0 : 1)
const below = (path: string, base: string) => path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}#`)
const available = (s: GameState, cost: PartCost) => cost.energy <= s.energy && cost.ore <= s.stock.ore && cost.rare <= s.stock.rare
function blocked(t: Tower, p: PortableTemplate) {
  if (t.type !== p.snapshot.tower) return '模板与目标塔型不同'
  if (Object.values(p.snapshot.extensions).some(x => x.affectsFit)) return '有无法识别的装配扩展，只能收存或导出'
  if (p.snapshot.asm.baseId) return '旧单根没有到现行升级树的迁移规则'
  return ''
}
function desired(p: PortableTemplate, asm = empty()): Step[] {
  const want = p.snapshot.asm
  const paths = new Set([...Object.keys(want.roots).map(k => k === 'platform' ? 'p' : k === 'power' ? 'w' : 'c'), ...occupiedSlots(asm).map(e => e[0]),
    ...occupiedSlots(want).map(e => e[0]), ...Object.entries(want.slots).flatMap(([path, ids]) => ids.map((_, i) => `${path}#${i}`))])
  return [...paths].map(path => [path, templateIdAt(want, path)] as Step).sort(order)
}
function parentPath(path: string): string | null {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('#'))
  return i < 0 ? null : path.slice(0, i)
}
/** Replay the same placement checks as a manual edit, plus explicit live slot existence. */
function editSlot(t: Tower, asm: Assemble, table: PartTable, path: string, id: string | null, estimate = false) {
  const fail = (error: string, waiting = false) => ({asm, error, waiting})
  const p = id ? table.parts.find(x => x.id === id) : undefined
  if (id && !p) return fail(`配件已退役或不存在：${id}`)
  // A hard conflict must not be misclassified as a temporary level gate.
  const placed = placePart(asm, table, path, id, undefined, t.type)
  if (placed.errors.length) return fail(placed.errors.join(' · '))
  if (!estimate && p && requiredPartLevel(p,path,t.type) > t.level) return fail(`等级不足：需要 Lv${requiredPartLevel(p,path,t.type)}`, true)
  return {asm: placed.asm, error: '', waiting: false}
}
function live(state: GameState, tower: Tower) { return state.phase === 'running' && state.towers.includes(tower) && tower.structure > 0 }
export interface TemplatePreview {
  targets: number[]
  changes: { tower: number; path: string; from: string | null; to: string | null }[]
  waiting: string[]
  cost: PartCost | null
  pendingCost?: PartCost | null
  pendingParts?: { id: string; count: number }[]
  error: string
  signature: string
}
function previewRows(state: GameState, rows: PlanRow[], table: PartTable, error = '', waiting: string[] = []): TemplatePreview {
  const cost = zeroPartCost()
  let stock = state.upgrades.stock6
  const changes: TemplatePreview['changes'] = []
  for (const {tower, asm} of rows) {
    const current = asmOf(tower)
    const plan = planParts6(stock, current, tower.partsPaid6, asm, table)
    stock = plan.stock
    addCost6(cost, plan.cost)
    const paths = new Set([...occupiedSlots(current).map(e => e[0]), ...occupiedSlots(asm).map(e => e[0])])
    for (const path of paths) {
      const from = templateIdAt(current,path), to = templateIdAt(asm,path)
      if (from !== to) changes.push({tower: tower.id, path, from, to})
    }
  }
  const result = { targets: rows.map(r => r.tower.id), changes, waiting, cost: error ? null : cost, error }
  return {...result, signature: stableTemplateJSON(result)}
}
function exact(state: GameState, source: Tower, p: PortableTemplate, input: PartTable, batch: boolean) {
  const table = tunedPartTable(input)
  const rows: PlanRow[] = []
  let error = live(state, source) ? blocked(source, p) : '塔已不在场上'
  const targets = batch ? state.towers.filter(t => t.type === source.type && live(state,t)) : [source]
  for (const tower of targets) {
    if (error) break
    const full = checkAsm6(p.snapshot.asm, table, tower.type, tower.level)
    if (!full.ok) { error = `塔 ${tower.id} · ${full.reason}`; break }
    rows.push({tower, asm:cloneAsm(p.snapshot.asm)})
  }
  const preview = previewRows(state, rows, table, error)
  if (preview.cost && !available(state, preview.cost)) preview.error = '资源不足，未应用'
  return {rows, preview, table}
}
export function previewTemplate(state: GameState, source: Tower, p: PortableTemplate, table: PartTable, batch = false): TemplatePreview {
  if (p.format !== 'CX3') return exact(state,source,p,table,batch).preview
  const t = { ...source, assemble: cloneAsm(asmOf(source)) }
  const shadow = { ...state, towers: state.towers.map(x => x === source ? t : x), stock: {...state.stock}, upgrades: {...state.upgrades} }
  const plan = createFillPlan(shadow,t,p,table)
  const run = evaluateFill(shadow, plan, table)
  const peek = previewRows(state, [{tower:source,asm:run.asm}], table, plan.error, [...run.waiting, ...run.impossible])
  // CX3 charges each intermediate transaction, not just the final part count delta.
  const cost = plan.error ? null : run.cost
  const futureTower = {...t, assemble:run.asm, partsPaid6:run.paid}
  const futureState = {...shadow, upgrades:{...shadow.upgrades, stock6:run.stock}}
  const future = evaluateFill(futureState, {...plan, tower:futureTower, steps:run.pending}, table, 'estimate')
  const counts = new Map<string,number>()
  for (const [,id] of run.pending) if (id) counts.set(id,(counts.get(id) ?? 0)+1)
  const pendingParts = [...counts].map(([id,count]) => ({id,count}))
  const pendingCost = plan.error || future.impossible.length ? null : future.cost
  const result = {...peek, cost, pendingCost, pendingParts, targets: [source.id]}
  return {...result,signature: stableTemplateJSON([result.targets, result.changes, result.waiting, cost, pendingCost, pendingParts, result.error])}
}
export function commitTemplate(state: GameState, tower: Tower, p: PortableTemplate, table: PartTable, batch: boolean, approved: TemplatePreview) {
  const next = exact(state,tower,p,table,batch)
  if (p.format === 'CX3' || next.preview.signature !== approved.signature || next.preview.error) return {ok:false, reason: next.preview.error || '条件已变化，请重新预览'}
  return applyAssemblyBatch6(state,next.rows,next.table)
}

export interface FillPlan {
  run: GameState
  tower: Tower
  template: PortableTemplate
  steps: Step[]
  waiting: string[]
  impossible: string[]
  paused: boolean
  error: string
  fingerprint?: { energy: number; ore: number; rare: number; level: number; stock: GameState['upgrades']['stock6']; asm: Tower['assemble']; rev: number }
}
export function createFillPlan(state: GameState, tower: Tower, p: PortableTemplate, table: PartTable): FillPlan {
  const valid = checkAsm6(p.snapshot.asm, table, tower.type)
  return {run: state, tower, template:p, steps:desired(p, asmOf(tower)), waiting:[], impossible:[], paused:false,
    error: !live(state,tower) ? '塔已不在场上' : p.format !== 'CX3' ? '只有 CX3 可以自动补齐' : blocked(tower, p) || valid.reason}
}
export function releaseManualSlots(plan: FillPlan, paths: string[]) {
  plan.steps = plan.steps.filter(([path]) => !paths.some(base => below(path,base) || below(base,path)))
  plan.fingerprint = undefined
}
function evaluateFill(state: GameState, plan: FillPlan, input: PartTable, mode: 'preview' | 'commit' | 'estimate' = 'preview') {
  const t = plan.tower, table = tunedPartTable(input)
  const commit = mode === 'commit'
  let asm = cloneAsm(asmOf(t)), stock = state.upgrades.stock6, paid = t.partsPaid6
  const cost = zeroPartCost()
  const waiting: string[] = [], impossible: string[] = [], pending: Step[] = []
  const status = new Map<string, 'waiting' | 'impossible'>()
  const hold = (step: Step, why: string, later: boolean) => {
    status.set(step[0], later ? 'waiting' : 'impossible')
    if (later) { pending.push(step); waiting.push(`${step[0]}：${why}`) }
    else impossible.push(`${step[0]}：${why}`)
  }
  if (plan.error) return {asm,cost,waiting,impossible,pending,stock,paid}
  // Plan and charge both roots in one transaction. An incompatible intermediate is never installed.
  const pairSteps = plan.steps.filter(([path,id]) => (path === 'w' || path === 'c') && templateIdAt(asm,path) !== id)
  const apply = (next: Assemble) => {
    const locked = assemblyUnlockIssue(state, t, next)
    if (locked) return { error: locked, waiting: false }
    const tx = planParts6(stock,asm,paid,next,table)
    const total = {...cost}; addCost6(total,tx.cost)
    if (mode !== 'estimate' && !available(state,commit ? tx.cost : total)) return {error:'当前资源不足',waiting:true}
    if (commit) {
      const r = syncAssemble6(state,t,next,table)
      if (!r.ok) return {error:r.reason,waiting:false}
    }
    asm = next; stock = tx.stock; paid = tx.paid; addCost6(cost,tx.cost)
    return null
  }
  for (const step of plan.steps) {
    const [path, id] = step
    if (pairSteps.length === 2 && (path === 'w' || path === 'c')) {
      if (path !== pairSteps[0]![0]) continue
      let pair = cloneAsm(asm)
      for (const root of ['w','c'] as const) { pair.roots[ROOT_KEYS[root]] = null; clearBelow(pair,root) }
      let problem: {error:string;waiting:boolean} | null = null
      for (const [root,part] of pairSteps) {
        const placed = editSlot(t,pair,table,root,part,mode === 'estimate')
        if (placed.error) { problem = placed; break }
        pair = placed.asm
      }
      problem ??= apply(pair)
      if (problem) for (const root of pairSteps) hold(root,problem.error,problem.waiting)
      continue
    }
    const parent = parentPath(path)
    if (parent && (status.has(parent) || templateIdAt(asm,parent) !== templateIdAt(plan.template.snapshot.asm,parent))) {
      // No mutation under the wrong parent. An already-cleared empty slot needs no work.
      if (!id && !templateIdAt(asm,path)) continue
      hold(step, '等待目标父件', status.get(parent) === 'waiting')
      continue
    }
    if (templateIdAt(asm,path) === id) continue
    const next = editSlot(t,asm,table,path,id,mode === 'estimate')
    if (next.error) { hold(step,next.error,next.waiting); continue }
    const problem = apply(next.asm)
    if (problem) hold(step,problem.error,problem.waiting)
  }
  return {asm,cost,waiting,impossible,pending,stock,paid}
}
/** Object identities cover purchases/sales/manual edits; primitive values cover currency and level changes. */
export function advanceFill(state: GameState, plan: FillPlan, table: PartTable) {
  if (plan.error || plan.paused || !plan.steps.length || plan.run !== state || !live(state,plan.tower)) return
  const t = plan.tower
  const current = () => ({energy:state.energy,ore:state.stock.ore,rare:state.stock.rare,level:t.level,stock:state.upgrades.stock6,asm:t.assemble,rev:getTunablesRev()})
  const sig = current(), prev = plan.fingerprint
  if (prev && prev.energy === sig.energy && prev.ore === sig.ore && prev.rare === sig.rare && prev.level === sig.level && prev.stock === sig.stock && prev.asm === sig.asm && prev.rev === sig.rev) return
  const result = evaluateFill(state,plan,table,'commit')
  plan.steps = result.pending
  plan.waiting = result.waiting
  plan.impossible.push(...result.impossible)
  plan.fingerprint = current()
}
