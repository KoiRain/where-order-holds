import { projectStorage } from '../../save/fileStorage'
// T10.1：游戏属性的持久化 + 游戏属性控制器窗口的几何状态。
//
// 只有 UI 层能碰 localStorage（AGENTS：core/ 不许读 localStorage）。
// 键名带版本号；读盘 / 导入统一走 normalizeTunables，坏数据不白屏。

import {
  emptyTunables,
  hasAnyTunables,
  normalizeTunables,
  serializeTunables,
  setRuntimeTunables,
  type TunablesData,
} from '../../core/tunables'

export const TUNABLES_KEY = 'cunxu.tunables.v1'
export const TUNE_PANEL_KEY = 'cunxu.tunables.panel.v1'
export const TUNE_PANEL_PREFS_KEY = 'cunxu.tunables.prefs.v1'

const storage = projectStorage

/** 读到的可能是 JSON 文本，也可能是「被再编码一次的 JSON 文本」；两层都剥掉 */
export function parseTunablesText(raw: string | null | undefined): unknown {
  if (!raw) return null
  let value: unknown = JSON.parse(raw)
  for (let depth = 0; depth < 3 && typeof value === 'string'; depth += 1) {
    const head = value.trim()[0]
    if (head !== '{' && head !== '[') break
    value = JSON.parse(value)
  }
  return value
}

/** 读盘并**立刻**装进 core 的运行时内存；返回归一化后的数据 */
export function loadTunables(): TunablesData {
  const store = storage()
  if (!store) {
    setRuntimeTunables(emptyTunables())
    return emptyTunables()
  }
  try {
    const raw = store.getItem(TUNABLES_KEY)
    const data = raw ? normalizeTunables(parseTunablesText(raw)) : emptyTunables()
    setRuntimeTunables(data)
    return data
  } catch {
    const data = emptyTunables()
    setRuntimeTunables(data)
    return data
  }
}

/** 写盘 + 更新运行时内存（顺序固定：内存先更新，再存） */
export function persistTunables(data: TunablesData, updateRuntime = true): boolean {
  const normalized = normalizeTunables(data)
  if (updateRuntime) setRuntimeTunables(normalized)
  const store = storage()
  if (!store) return false
  try {
    const text = !hasAnyTunables(normalized) ? null : serializeTunables(normalized)
    const before = store.getItem(TUNABLES_KEY)
    if (before !== text && (before === null || text === null || serializeTunables(JSON.parse(before)) !== text)) {
      if (text === null) store.removeItem(TUNABLES_KEY)
      else store.setItem(TUNABLES_KEY, text)
    }
    const after = store.getItem(TUNABLES_KEY)
    return after === text || (after !== null && text !== null && serializeTunables(JSON.parse(after)) === text)
  } catch {
    return false
  }
}

export function clearTunablesStorage(): void {
  try {
    storage()?.removeItem(TUNABLES_KEY)
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------- 窗口几何

export interface TunePanelBox {
  x: number
  y: number
  w?: number
  h?: number
}

export interface TunePanelState extends TunePanelBox {
  collapsed: boolean
}

export const TUNE_PANEL_MIN_W = 360
export const TUNE_PANEL_MIN_H = 260

export function loadTunePanel(): TunePanelState | null {
  try {
    const raw = storage()?.getItem(TUNE_PANEL_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as TunePanelState
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return null
    const w = typeof p.w === 'number' && p.w >= TUNE_PANEL_MIN_W ? p.w : undefined
    const h = typeof p.h === 'number' && p.h >= TUNE_PANEL_MIN_H ? p.h : undefined
    return { x: p.x, y: p.y, collapsed: p.collapsed === true, w, h }
  } catch {
    return null
  }
}

export function saveTunePanel(state: TunePanelState): void {
  try {
    storage()?.setItem(TUNE_PANEL_KEY, JSON.stringify(state))
  } catch {
    /* ignore */
  }
}

export interface TunePanelPrefs {
  alpha: number
  zoom: number
}

export const DEFAULT_TUNE_PREFS: TunePanelPrefs = { alpha: 0.96, zoom: 1 }

export function loadTunePrefs(): TunePanelPrefs {
  try {
    const raw = storage()?.getItem(TUNE_PANEL_PREFS_KEY)
    if (!raw) return { ...DEFAULT_TUNE_PREFS }
    const p = JSON.parse(raw) as Partial<TunePanelPrefs>
    const alpha = typeof p.alpha === 'number' ? Math.max(0.35, Math.min(1, p.alpha)) : DEFAULT_TUNE_PREFS.alpha
    const zoom = typeof p.zoom === 'number' ? Math.max(0.85, Math.min(1.3, p.zoom)) : DEFAULT_TUNE_PREFS.zoom
    return { alpha, zoom }
  } catch {
    return { ...DEFAULT_TUNE_PREFS }
  }
}

export function saveTunePrefs(prefs: TunePanelPrefs): void {
  try {
    storage()?.setItem(TUNE_PANEL_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore */
  }
}
