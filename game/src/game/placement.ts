// T5 B2：一键放置的纯逻辑（不碰 React / DOM）。
//
// 界面只做三件事：数字键/点引导条进放置态 → 左键交给 tryPlaceTower → 按结果 toast / 退出。

import { buildCheck, newTowerLoadout, placeTower, towerAtCell } from '../core/sim'
import { composeTower, tuneTowerStats } from '../core/parts'
import { applyParts } from '../core/upgrades'
import type { GameState, TowerDef } from '../core/types'

/** 放置态：正在放哪座塔（null = 没在放置） */
export interface PlacementState {
  towerId: string | null
}

export type PlaceAttempt =
  /** 放下了（保持放置态，可连放） */
  | { kind: 'placed' }
  /** 点到已有塔：打开信息窗，不叠加不拆除 */
  | { kind: 'tower'; x: number; y: number }
  /** 放不了：给一句原因；exitPlacing = 该不该自动退出放置态 */
  | { kind: 'blocked'; reason: string; exitPlacing: boolean }

/** 数字键按引导条顺序取塔（1..9） */
export function towerForHotkey(towers: TowerDef[], key: string): TowerDef | null {
  if (!/^[1-9]$/.test(key)) return null
  const byHotkey = towers.find((t) => t.hotkey === key)
  if (byHotkey) return byHotkey
  return towers[Number(key) - 1] ?? null
}

/**
 * 这座塔的射程（格）：用于放置态的半透明射程圈。
 *
 * T8.1：Lv1 射程 = base × 0.72，模板还可能带晶座（+0.6 格）。
 * 预览必须跟"实际会放下的那座塔"用同一份装配，否则圈会骗人。
 */
export function towerRange(state: GameState, def: TowerDef): number {
  // T11α-b：资源塔不攻击，放置态不画射程圈。
  if ((def.type ?? 'bolt') === 'ore') return 0
  const base = composeTower(state.cfg.parts, {
    baseId: def.baseId,
    launcherId: def.launcherId,
    projectileId: def.projectileId,
  }).stats
  return applyParts(tuneTowerStats(base, def.id), 1, newTowerLoadout(state, 1), state.cfg.upgrades).range
}

/** 按数字键：选塔进放置态；再按同一座 = 取消放置 */
export function pressTowerKey(state: PlacementState, towers: TowerDef[], key: string): PlacementState {
  const def = towerForHotkey(towers, key)
  if (!def) return state
  return { towerId: state.towerId === def.id ? null : def.id }
}

/**
 * 放置态下点一格。
 *
 * - 已有塔 → 交给界面开信息窗（不叠加、不拆除）
 * - 可建 → 立刻放下、扣序流，**保持放置态**（连放）
 * - 不可建 → toast 原因；**保持放置态**（序流不够只是"钱不够"，
 *   不是"这个塔选错了"，不该把玩家的放置态踢掉 —— 改成用红色提示）
 */
export function tryPlaceTower(
  state: GameState,
  def: TowerDef,
  x: number,
  y: number,
): PlaceAttempt {
  if (towerAtCell(state, x, y)) return { kind: 'tower', x, y }
  const check = buildCheck(state, x, y, def.cost, def.type ?? 'bolt')
  if (!check.ok) {
    // 一律**不**退出放置态：序流不足只是钱不够，玩家可能等几秒就攒够了。
    // 想要"没钱就别放"的反馈，用红色（塔引导条 + 落点预览）表达。
    return {
      kind: 'blocked',
      reason: check.reason || '这里立不了塔',
      exitPlacing: false,
    }
  }
  if (!placeTower(state, x, y, def)) {
    return { kind: 'blocked', reason: '这里立不了塔', exitPlacing: false }
  }
  return { kind: 'placed' }
}

/**
 * 放下之后还要不要再退出放置态。
 *
 * 恒为 false：序流不够也留在放置态里（钱在涨，随时能接着放），
 * 钱不够这件事用红色表达，而不是把玩家的选择踢掉。
 */
export function shouldExitAfterPlace(state: GameState, def: TowerDef): boolean {
  void state
  void def
  return false
}
