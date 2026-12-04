import { projectStorage } from './fileStorage'
// T5 G5：调试属性覆盖的持久化（独立 key `cunxu.balance.v1`）。
// 读盘 / 导出一律走 normalizeBalance：任何损坏都退回默认，不许白屏。

import { balanceHasOverrides, emptyBalance, normalizeBalance } from '../core/balance'
import type { BalanceConfig } from '../core/types'

export const BALANCE_KEY = 'cunxu.balance.v1'

const storage = projectStorage

export function loadBalance(): BalanceConfig {
  const store = storage()
  if (!store) return emptyBalance()
  try {
    const raw = store.getItem(BALANCE_KEY)
    if (!raw) return emptyBalance()
    return normalizeBalance(JSON.parse(raw))
  } catch {
    return emptyBalance()
  }
}

export function persistBalance(cfg: BalanceConfig): boolean {
  const store = storage()
  if (!store) return false
  try {
    const text = !balanceHasOverrides(cfg) ? null : JSON.stringify(cfg)
    if (store.getItem(BALANCE_KEY) !== text) {
      if (text === null) store.removeItem(BALANCE_KEY)
      else store.setItem(BALANCE_KEY, text)
    }
    return store.getItem(BALANCE_KEY) === text
  } catch {
    return false
  }
}

export function clearBalance(): void {
  try {
    storage()?.removeItem(BALANCE_KEY)
  } catch {
    /* ignore */
  }
}
