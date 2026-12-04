import { projectStorage } from './fileStorage'
import { stableTemplateJSON, validSnapshot, type PortableTemplate } from '../core/portableTemplate'

export const TEMPLATE_LIBRARY_KEY = 'cunxu.templates.v1'
export interface LibraryTemplate extends PortableTemplate { id: string }

export function loadTemplateLibrary(store = projectStorage()!): LibraryTemplate[] {
  const raw = store.getItem(TEMPLATE_LIBRARY_KEY)
  if (raw === null) return []
  const doc = JSON.parse(raw)
  if (doc?.version !== 1 || !Array.isArray(doc.entries) || !doc.entries.every((e: LibraryTemplate) =>
    e && typeof e.id === 'string' && ['CX1','CX2','CX3'].includes(e.format) && validSnapshot(e.snapshot) &&
    (e.original === undefined || typeof e.original === 'string')) || new Set(doc.entries.map((e: LibraryTemplate) => e.id)).size !== doc.entries.length) {
    throw new Error('本机模板库无法读取，未覆盖原数据')
  }
  return doc.entries
}

export function updateTemplateLibrary(update: (current: LibraryTemplate[]) => LibraryTemplate[], store = projectStorage()!): LibraryTemplate[] {
  const current = loadTemplateLibrary(store)
  const next = update(current)
  if (next === current) return current
  const text = JSON.stringify({ version: 1, entries: next })
  store.setItem(TEMPLATE_LIBRARY_KEY, text)
  if (store.getItem(TEMPLATE_LIBRARY_KEY) !== text) throw new Error('本机模板库写入后回读不一致')
  return loadTemplateLibrary(store)
}

export function mergeTemplates(current: LibraryTemplate[], incoming: PortableTemplate[]): LibraryTemplate[] {
  const keys = new Set(current.map(e => e.format + stableTemplateJSON(e.snapshot)))
  const fresh: LibraryTemplate[] = []
  for (const entry of incoming) {
    const key = entry.format + stableTemplateJSON(entry.snapshot)
    if (keys.has(key)) continue
    keys.add(key)
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    fresh.push({ ...entry, id: Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') })
  }
  return fresh.length ? [...current, ...fresh] : current
}
