// T9.6 配件系统数据层（51 号 §一/§三/§四/§七/§十一）
// 判定只用 axes / pos / slotParts / portsBy / attachBy / stars / tags；兼容位不参与判定。
import { getRuntimeTunables } from './tunables'
import type { Mechanics } from './types'
import { heart, interfaceError, validHostPath, type PartProfile, type TechRole } from './partRules6.mjs'
import { TRAINING_ROOTS } from './partRules6.mjs'

export type Axis = 'platform' | 'power' | 'carrier'
export type Pos = 'base' | 'body' | 'attach'
export type SlotPart = 'root' | 'mid' | 'tip' | 'any'
export type Stage = '装填' | '发射' | '飞行' | '命中' | '生效' | '残留'
export type EffectCell = { t: string; n: string; u: string }

/**
 * T11α-b：塔型。资源塔（ore）只立在矿产 / 矿脉上，配件也按塔型分开。
 * 数据缺省按 `bolt` 读（和 towers.json / Part6 的老件兼容）。
 */
export type TowerType = 'bolt' | 'ore'

export interface Part6 {
  id: string
  name: string
  v: number
  /**
   * T11α-b：这件配件适配哪种塔。
   * **老件没有这个字段**：读归属时按 `bolt`（缺省口径），
   * 但装配面板把它当「通用件」——两种塔都能装，避免旧模板 / 旧档当场失效。
   */
  tower?: TowerType
  axes: Axis[]
  /** 兼容位，判定禁用 */
  axis?: Axis
  pos: Pos[]
  /** 兼容位，判定禁用 */
  kind?: Pos
  slotParts: SlotPart[]
  portsBy: { base?: number; body?: number }
  attachBy: { base?: number; body?: number }
  /** 兼容位，判定禁用 */
  ports?: number
  /** 兼容位，判定禁用 */
  attach?: number
  /** 派生值，判定禁用 */
  form?: 'fork' | 'end'
  stars: number[]
  /** 兼容位，判定禁用 */
  star?: number
  /** 接口类：我是什么（往下给出什么形态）。五类：心 / 架 / 力 / 件 / 场 */
  self: string[]
  /** 接口类：我能接在什么后面。**空 = 不设限** */
  need: string[]
  tags: string[]
  slotTags: string[]
  /** 附槽的接口类约束：这件身上的附槽只收哪些类。**空 = 不限**（老件默认） */
  attachClasses: string[]
  effects: Partial<Record<Stage, EffectCell>>
  note?: string
  /** 构造台对内置通道的覆盖；缺的字段沿用配件 id 对应的内置规则。 */
  fit6?: PartProfile
  techRole?: TechRole
  /** 工作台可改的实际战斗参数，不和人工六段文字混写。 */
  mech6?: Mechanics
}

export interface Assemble {
  roots: { platform: string | null; power: string | null; carrier: string | null }
  tree: Record<string, string>
  slots: Record<string, string[]>
  /** 兼容位：旧存档单根 */
  baseId?: string | null
}

export interface PartTable {
  version: number
  parts: Part6[]
}

export const DEFAULT_ROOTS = TRAINING_ROOTS

export function defaultAssemble(): Assemble {
  return { roots: { ...DEFAULT_ROOTS }, tree: {}, slots: {} }
}

/** 这件配件的归属塔型。缺字段按 `bolt`（缺省口径，见 Part6.tower 注释）。 */
export function towerOf(part: Part6): TowerType {
  return part.tower === 'ore' ? 'ore' : 'bolt'
}

/**
 * 这件配件能不能装到这种塔上。
 *
 * 口径（T11α-b）：
 *   · 写了 `tower` 的件 → 只认自己那种塔；
 *   · **老件没写** → 通用件，两种塔都能装（否则旧模板、旧装备当场全废）。
 * 这与 `towerOf` 的「缺省 bolt」不矛盾：前者是数据归属，后者是兼容策略。
 */
export function fitsTower(part: Part6, tower: TowerType): boolean {
  if (part.tower !== 'bolt' && part.tower !== 'ore') return true
  return part.tower === tower
}

/** 一棵装配里跟当前塔型不符的件（面板据此给提示；不改装好的树）。 */
export function mismatchedParts(
  asm: Assemble,
  table: PartTable,
  tower: TowerType,
): Part6[] {
  const byId = new Map(table.parts.map((p) => [p.id, p]))
  const ids: string[] = []
  for (const k of ['platform', 'power', 'carrier'] as const) {
    const id = asm.roots[k]
    if (id) ids.push(id)
  }
  for (const id of Object.values(asm.tree)) if (id) ids.push(id)
  for (const arr of Object.values(asm.slots)) for (const id of arr) if (id) ids.push(id)
  const seen = new Set<string>()
  const out: Part6[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    const p = byId.get(id)
    if (p && !fitsTower(p, tower)) out.push(p)
  }
  return out
}

/** 标签分隔：逗号/中文逗号/顿号/斜杠/空格；去重保序 */
export function parseTags(...raw: (string | string[] | undefined)[]): string[] {
  const out: string[] = []
  const push = (s: string): void => {
    const t = s.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  for (const r of raw) {
    if (!r) continue
    if (Array.isArray(r)) for (const x of r) push(String(x))
    else for (const x of String(r).split(/[,，、/ ]+/)) push(x)
  }
  return out
}

export function formOf(part: Part6): 'fork' | 'end' {
  return (portOf(part, 'base') ?? 0) > 0 || (portOf(part, 'body') ?? 0) > 0 ? 'fork' : 'end'
}

/**
 * 未填 = undefined；封口 = 0。两者必须分开。
 *
 * T10.1：运行时先查 `core/tunables` 的配件覆盖 —— 这样装配 / 面板 / 模拟
 * 三处读到的口数永远是同一份，不用各自记得「先套覆盖」。
 */
export function portOf(part: Part6, pos: 'base' | 'body'): number | undefined {
  const v = getRuntimeTunables().parts[part.id]?.[`ports.${pos}`]
  return typeof v === 'number' && Number.isFinite(v) ? v : part.portsBy[pos]
}

export function attachOf(part: Part6, pos: 'base' | 'body'): number | undefined {
  const v = getRuntimeTunables().parts[part.id]?.[`attach.${pos}`]
  return typeof v === 'number' && Number.isFinite(v) ? v : part.attachBy[pos]
}

/** T9.6：星级唯一来源，返回最小档；缺失 / 0 按 1★ 处理（T9.9.7） */
export function starOf(part: Part6): number {
  const override = getRuntimeTunables().parts[part.id]?.star
  if (typeof override === 'number' && override > 0) return override
  const star = part.stars[0]
  return typeof star === 'number' && star > 0 ? star : 1
}

/**
 * T9.9.7：塔等级 ≥ 配件星级才装得上。
 * Lv1 只能装 1★；Lv2 能装 1~2★；Lv4 能装 1~4★（5/6★ 要等 5/6 级开放）。
 */
export function starFits(part: Part6, level: number): boolean {
  return starOf(part) <= level
}

/** 星级门槛的拒装理由：UI、placePart、回执共用同一句话，别各写各的 */
export function starGateError(part: Part6, level: number): string {
  return `Lv${level} 的塔装不了 ${starOf(part)}★ 配件`
}

/** V1–V4：只看深度、位置、身份；星级/效果/族/kind/axis 一律不参与 */
export function canFill(
  part: Part6,
  opts: { depth: number; pos: 'base' | 'body'; rootAxis?: Axis },
): boolean {
  if (opts.depth < 1) return false
  if (!part.pos.includes(opts.pos)) return false
  if (opts.pos === 'base' && opts.rootAxis && !part.axes.includes(opts.rootAxis)) return false
  return true
}

/** V5-① 部位硬判定：slotParts 含 any 或命中节点的部位（root/mid/tip） */
export function canAttachHard(part: Part6, nodeParts: ('root' | 'mid' | 'tip')[]): boolean {
  return part.slotParts.includes('any') || nodeParts.some((x) => part.slotParts.includes(x))
}

/** 塔心：虚拟节点，系统给、玩家填不了。存在的唯一理由是让第 1 层不用特判 */
export const HEART = heart

/** 树上父子能不能接：子件 need 空 = 不设限；否则要和父件的 self 有交集 */
export function linkOk(child: Part6, parent: { self: string[] }): boolean {
  if (child.need.length === 0) return true
  return child.need.some((t) => parent.self.includes(t))
}

/** 接不上时说清缺什么（不许只说「装不上」） */
export function linkWhy(child: Part6, parent: { name: string; self: string[] }): string {
  return interfaceError(child, parent)
}

/** 根件能不能直接接塔心 */
export const rootLinkOk = (part: Part6): boolean =>
  part.need.length === 0 || part.need.includes('心')

/** V5-② 标签软过滤：宿主 slotTags 空 = 谁都能贴；否则需与件的 tags 有交集 */
export function attachListed(part: Part6, host: Part6): boolean {
  if (host.slotTags.length === 0) return true
  return part.tags.some((t) => host.slotTags.includes(t))
}

/**
 * 附槽的类约束：宿主没写 = 不限；写了则配件 self 至少要命中一个。
 * 和 slotTags 的区别：slotTags 看件的自由标签，这里看件的接口类（心/架/力/件/场）。
 */
export { canAttachClass } from './partRules6.mjs'

/** 主干：平台 → 动力 → 载体，缺一不成立 */
export function trunkState(roots: Assemble['roots']): { ok: boolean; missing: ('平台' | '动力' | '载体')[] } {
  const missing: ('平台' | '动力' | '载体')[] = []
  if (!roots.platform) missing.push('平台')
  if (!roots.power) missing.push('动力')
  if (!roots.carrier) missing.push('载体')
  return { ok: missing.length === 0, missing }
}

/** 旧件迁移：只加不删，兼容位保留 */
export function migratePart(raw: Record<string, unknown>): Part6 {
  const pos = (raw.pos as Pos[] | undefined)?.length
    ? (raw.pos as Pos[])
    : raw.kind
      ? [raw.kind as Pos]
      : []
  const axes = (raw.axes as Axis[] | undefined)?.length
    ? (raw.axes as Axis[])
    : raw.axis
      ? [raw.axis as Axis]
      : []
  const stars = (raw.stars as number[] | undefined)?.length
    ? (raw.stars as number[])
    : raw.star
      ? [raw.star as number]
      : [1]
  const portsBy = (raw.portsBy as Part6['portsBy'] | undefined) ??
    (raw.ports !== undefined ? Object.fromEntries(pos.filter((p) => p !== 'attach').map((p) => [p, raw.ports as number])) : {})
  const attachBy = (raw.attachBy as Part6['attachBy'] | undefined) ??
    (raw.attach !== undefined ? Object.fromEntries(pos.map((p) => [p, raw.attach as number])) : {})
  const part: Part6 = {
    ...(raw as unknown as Part6),
    v: Number(raw.v ?? 6),
    axes,
    pos,
    slotParts: (raw.slotParts as SlotPart[] | undefined) ?? [],
    portsBy,
    attachBy,
    stars: [...stars].sort((a, b) => a - b),
    self: parseTags(raw.self as string | string[] | undefined),
    need: parseTags(raw.need as string | string[] | undefined),
    tags: parseTags(raw.tags as string | string[] | undefined),
    slotTags: parseTags(raw.slotTags as string | string[] | undefined),
    attachClasses: parseTags(raw.attachClasses as string | string[] | undefined),
    effects: (raw.effects as Part6['effects'] | undefined) ?? {},
  }
  part.form = formOf(part)
  part.star = part.stars[0]
  part.axis = part.axes[0]
  part.kind = part.pos[0]
  part.ports = portsBy[pos[0] as 'base' | 'body'] ?? 0
  part.attach = attachBy[pos[0] as 'base' | 'body'] ?? 0
  return part
}

/** 旧装配迁移：r → c，baseId → roots.carrier；测试版不做存档兼容，保留函数只为校验口径 */
export function migrateAssemble(raw: Record<string, unknown> | null | undefined): Assemble {
  const src = raw && typeof raw === 'object' ? raw : {}
  const out: Assemble = { roots: { platform: null, power: null, carrier: null }, tree: {}, slots: {} }
  const roots = (src.roots as Assemble['roots'] | undefined) ?? null
  if (roots) out.roots = { platform: roots.platform ?? null, power: roots.power ?? null, carrier: roots.carrier ?? null }
  if (!roots && typeof src.baseId === 'string') out.roots.carrier = src.baseId
  const tree = (src.tree as Record<string, string> | undefined) ?? {}
  for (const [k, v] of Object.entries(tree)) {
    const path = k === 'r' ? 'c' : k.startsWith('r/') ? 'c' + k.slice(1) : k
    if (path.includes('/') && validHostPath(path) && typeof v === 'string') out.tree[path] = v
  }
  const slots = (src.slots as Record<string, string[]> | undefined) ?? {}
  for (const [k, v] of Object.entries(slots)) {
    const path = k === 'r' ? 'c' : k.startsWith('r/') ? 'c' + k.slice(1) : k
    if (validHostPath(path) && Array.isArray(v)) out.slots[path] = v.map(id => typeof id === 'string' ? id : '')
  }
  out.baseId = null
  return out
}
