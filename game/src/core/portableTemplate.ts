import { attachOf, portOf, type Assemble, type PartTable, type TowerType } from './part6'
import { cloneAsm } from './template6'

export type TemplateFormat = 'CX1' | 'CX2' | 'CX3'
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
export const ROOTS = { p: 'platform', w: 'power', c: 'carrier' } as const
export interface HistoricalPart { name: string; revision: number; note?: string; stars: number[] }
export interface HistoricalNode { path: string; part: string; ports: number; attachments: number }
// CX1:1 is frozen. Additional tree features are named extensions, not executable data.
export interface TemplateSnapshot {
  schema: 1
  name: string
  tower: TowerType
  level: number
  catalog: number
  asm: Assemble
  parts: Record<string, HistoricalPart>
  nodes: HistoricalNode[]
  extensions: Record<string, { affectsFit: boolean; data: JsonValue }>
}
export interface PortableTemplate { format: TemplateFormat; snapshot: TemplateSnapshot; original?: string; renamed?: boolean }
export const rootOf = (path: string) => ROOTS[path as keyof typeof ROOTS]
export function templateIdAt(asm: Assemble, path: string): string | null {
  const [host, index] = path.split('#')
  if (index !== undefined) return asm.slots[host]?.[Number(index)] || null
  const root = rootOf(path)
  return (root ? asm.roots[root] : asm.tree[path]) || null
}
export function occupiedSlots(asm: Assemble): [string, string][] {
  return [...Object.keys(ROOTS).map(path => [path, templateIdAt(asm, path)] as const), ...Object.entries(asm.tree),
    ...Object.entries(asm.slots).flatMap(([path, ids]) => ids.map((id, n) => [ `${path}#${n}`, id ] as const))]
    .filter((e): e is readonly [string, string] => Boolean(e[1])).map(([path,id]) => [path,id])
}
export function snapshotTemplate(name: string, tower: TowerType, level: number, tree: Assemble, table: PartTable): TemplateSnapshot {
  const asm = cloneAsm(tree)
  const parts = new Map<string, HistoricalPart>()
  const catalog = new Map(table.parts.map(p => [p.id, p]))
  const nodes: HistoricalNode[] = []
  const recordPart = (id: string) => {
    const p = catalog.get(id)
    parts.set(id, p ? {name: p.name, revision: p.v, stars: [...p.stars], ...(p.note ? { note: p.note } : {})} : {name: id, revision: 0, stars: []})
    return p
  }
  for (const [path, id] of occupiedSlots(asm)) {
    const p = recordPart(id)
    if (path.includes('#')) continue
    const pos = path.includes('/') ? 'body' : 'base'
    nodes.push({ path, part: id, ports: p ? portOf(p, pos) ?? 0 : 0, attachments: Math.max(p ? attachOf(p, pos) ?? 0 : 0, asm.slots[path]?.length ?? 0) })
  }
  if (asm.baseId) recordPart(asm.baseId)
  return {schema: 1, name: name.trim(), tower, level, catalog: table.version, asm, parts: Object.fromEntries(parts), nodes, extensions: {}}
}

// Wire limit is part of revision 1, not a game limit. 16 MiB is above the tree dimensions of the shipped catalog.
const MAX_BYTES = 16 * 1024 * 1024
const enc = new TextEncoder()
const pathPattern = /^[pwc](?:\/(?:0|[1-9]\d*))*$/
const isRecord = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0
const isId = (x: unknown): x is string => isText(x) && !['__proto__', 'prototype', 'constructor'].includes(x)
const natural = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
const json = (x: unknown): x is JsonValue => {
  const stack = [x]
  while (stack.length) {
    const v = stack.pop()
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v)) continue
    if (Array.isArray(v)) for (const i of v) stack.push(i)
    else if (isRecord(v)) for (const i of Object.values(v)) stack.push(i)
    else return false
  }
  return true
}
const fields = (x: Record<string, unknown>, allowed: string[]) => Object.keys(x).every(k => allowed.includes(k))
export function validSnapshot(x: unknown): x is TemplateSnapshot {
  if (!isRecord(x) || !fields(x, ['schema','name','tower','level','catalog','asm','parts','nodes','extensions']) || x.schema !== 1 || !isText(x.name) || !x.name.trim() || (x.tower !== 'bolt' && x.tower !== 'ore') || !natural(x.level) || x.level < 1 || !natural(x.catalog)) return false
  const { asm, parts, nodes, extensions } = x
  if (!isRecord(asm) || !fields(asm, ['roots','tree','slots','baseId']) || !isRecord(asm.roots) || !isRecord(asm.tree) || !isRecord(asm.slots) || !isRecord(parts) || !isRecord(extensions) || !Array.isArray(nodes)) return false
  const { roots, tree, slots, baseId } = asm
  const hasPart = (id: unknown) => isId(id) && Object.hasOwn(parts, id)
  if (Object.keys(roots).length !== 3 || Object.values(ROOTS).some(k => !Object.hasOwn(roots, k) || roots[k] !== null && !hasPart(roots[k]))) return false
  if (baseId !== undefined && baseId !== null && !hasPart(baseId)) return false
  if (!Object.entries(tree).every(([path, id]) => path.includes('/') && pathPattern.test(path) && hasPart(id))) return false
  if (!Object.entries(slots).every(([path, ids]) => pathPattern.test(path) && Array.isArray(ids) && ids.every(id => id === '' || hasPart(id)))) return false
  if (!Object.values(parts).every(p => isRecord(p) && fields(p, ['name','revision','stars','note']) && isText(p.name) && natural(p.revision) && Array.isArray(p.stars) && p.stars.every(natural) && (p.note === undefined || typeof p.note === 'string'))) return false
  if (!Object.values(extensions).every(e => isRecord(e) && typeof e.affectsFit === 'boolean' && Object.hasOwn(e, 'data') && json(e))) return false
  const ids = new Map<string, unknown>(Object.entries(tree))
  for (const [key, root] of Object.entries(ROOTS)) if (roots[root]) ids.set(key, roots[root])
  const seen = new Set<string>()
  for (const n of nodes) {
    if (!isRecord(n) || !fields(n, ['path','part','ports','attachments']) || !isText(n.path) || seen.has(n.path) || ids.get(n.path) !== n.part || !hasPart(n.part) || !natural(n.ports) || !natural(n.attachments)) return false
    seen.add(n.path)
  }
  return seen.size === ids.size
}
export function stableTemplateJSON(x: unknown): string {
  return JSON.stringify(x, (_, v: unknown) => isRecord(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
}
function checksum(s: Uint8Array): string {
  let c = 0xffffffff
  for (const b of s) {
    c ^= b
    for (let j = 0; j < 8; j++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0)
  }
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
}
function to64(bytes: Uint8Array) {
  let str = ''
  for (let i = 0; i < bytes.length; i += 0x4000) str += String.fromCharCode(...bytes.subarray(i, i + 0x4000))
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function from64(s: string) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }
async function limited(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const read = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await read.read()
      if (done) break
      size += value.length
      if (size > MAX_BYTES) { await read.cancel(); throw new Error('模板数据超过此编码的容量') }
      chunks.push(value)
    }
  } finally { read.releaseLock() }
  const out = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length }
  return out
}
export async function encodeTemplate(s: TemplateSnapshot, format: TemplateFormat = 'CX2'): Promise<string> {
  if (!validSnapshot(s)) throw new Error('模板结构不完整，请检查名称和升级树')
  const raw = enc.encode(stableTemplateJSON(s))
  if (raw.length > MAX_BYTES) throw new Error('模板数据超过此编码的容量')
  const seal = checksum(raw)
  const plain = `${format}:1.r.${to64(raw)}.${seal}`
  if (format === 'CX1' || typeof CompressionStream === 'undefined') return plain
  // gzip backreferences are self-contained; no lookup by catalog index.
  const zip = await limited(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')))
  const compressed = `${format}:1.g.${to64(zip)}.${seal}`
  return compressed.length < plain.length ? compressed : plain
}
export async function decodeTemplate(input: string): Promise<PortableTemplate> {
  const code = input.trim()
  if (code.length > Math.ceil(MAX_BYTES * 4 / 3) + 32) throw new Error('模板码超过此编码的容量')
  const match = /^(CX[123]):(\d+)\.([rg])\.([\w-]+)\.([0-9a-f]{8})$/.exec(code)
  if (!match) throw new Error('无法识别这条模板码')
  const [, format, rev, mode, data, seal] = match
  if (rev !== '1' || format === 'CX1' && mode !== 'r') throw new Error('暂不支持该模板码修订')
  const packed = from64(data)
  if (packed.length > MAX_BYTES || to64(packed) !== data) throw new Error('模板码格式损坏')
  const raw = mode === 'r' ? packed : await limited(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')))
  if (checksum(raw) !== seal) throw new Error('模板码校验不符')
  const snapshot: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw))
  if (!validSnapshot(snapshot)) throw new Error('模板快照结构不合法')
  return { format: format as TemplateFormat, snapshot, original: code }
}
