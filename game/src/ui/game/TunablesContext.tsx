// T10.1：游戏属性控制器的 React 上下文。
//
// 挂在 App 的 GameScreen 外层：进入对局前就把 `cunxu.tunables.v1` 读进
// `core/tunables` 的运行时内存，`createGame()` / `makeConfig()` 才能拿到覆盖值。

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import {
  emptyTunables,
  getRuntimeTunables,
  normalizeTunables,
  parseTunables,
  serializeTunables,
  setLevelOverride,
  subscribeTunables,
  type TunableValue,
  type TunablesData,
} from '../../core/tunables'
import { persistTunables } from './tunablesStore'

export interface TunablesContextValue {
  /** 当前关卡 code（本关面板按它隔离） */
  levelId: string
  data: TunablesData
  /** 整份替换（全局控制器 / 导入用）：更新内存 + 写盘 + 触发重渲染 */
  replace(next: TunablesData): void
  /** 本关覆盖的一个键：value = null 表示恢复默认 */
  setLevel(key: string, value: TunableValue | null): void
  setLevels(keys: Record<string, TunableValue | null>): void
  /** 清掉本关全部覆盖 */
  clearLevel(): void
  exportJson(): string
  importJson(text: string): boolean
}

const noop = (): void => {}
const emptyValue: TunablesContextValue = {
  levelId: '',
  data: emptyTunables(),
  replace: noop,
  setLevel: noop,
  setLevels: noop,
  clearLevel: noop,
  exportJson: () => '',
  importJson: () => false,
}

const TunablesContext = createContext<TunablesContextValue>(emptyValue)

export function useTunables(): TunablesContextValue {
  return useContext(TunablesContext)
}

export function TunablesProvider({ levelId, children }: { levelId: string; children: ReactNode }) {
  // main.tsx loads the saved snapshot before React mounts, so child screens can read it immediately.
  const data = useSyncExternalStore(subscribeTunables, getRuntimeTunables, getRuntimeTunables)

  const replace = useCallback((next: TunablesData) => {
    persistTunables(normalizeTunables(next))
  }, [])

  const setLevel = useCallback(
    (key: string, value: TunableValue | null) => {
      const next = setLevelOverride(getRuntimeTunables(), levelId, key, value)
      persistTunables(next)
    },
    [levelId],
  )

  const setLevels = useCallback(
    (keys: Record<string, TunableValue | null>) => {
      let next = getRuntimeTunables()
      for (const [key, value] of Object.entries(keys)) next = setLevelOverride(next, levelId, key, value)
      persistTunables(next)
    },
    [levelId],
  )

  const clearLevel = useCallback(() => {
    const current = getRuntimeTunables()
    const next: TunablesData = { ...current, levels: { ...current.levels } }
    delete next.levels[levelId]
    persistTunables(next)
  }, [levelId])

  const exportJson = useCallback(() => serializeTunables(data), [data])

  const importJson = useCallback(
    (text: string) => {
      const parsed = parseTunables(text)
      if (!parsed) return false
      replace(parsed)
      return true
    },
    [replace],
  )

  const value = useMemo<TunablesContextValue>(
    () => ({ levelId, data, replace, setLevel, setLevels, clearLevel, exportJson, importJson }),
    [levelId, data, replace, setLevel, setLevels, clearLevel, exportJson, importJson],
  )

  return <TunablesContext.Provider value={value}>{children}</TunablesContext.Provider>
}
