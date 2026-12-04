const LEGACY_ROOT: Record<string, string> = {
  'tree-projectile': BASE_SLOTS[0],
  'tree-launcher': BASE_SLOTS[1],
  'tree-base': BASE_SLOTS[2],
}
/** 旧测试的树名 → T9.4 基础槽实例 */
export const rootKey = (k: string): string => LEGACY_ROOT[k] ?? k

import { craftPart, equipTower } from '../src/core/sim'
import { BASE_SLOTS, partsForSlotDef, visibleNodes } from '../src/core/tree94'
import type { GameState } from '../src/core/types'

/** 按件 id 自动找「当前可达 + accept 命中 + 还空着」的第一个槽实例 */
export function slotForPart(
  data: GameState['cfg']['upgrades'],
  loadout: Record<string, string>,
  partId: string,
): string | null {
  const part = data.parts.find((p) => p.id === partId)
  const cands = visibleNodes(loadout, data as never).filter(
    (n) =>
      n.kind === 'slot' &&
      n.slotDef &&
      n.depth === part?.depth &&
      partsForSlotDef(data as never, n.slotDef, n.depth).some((p) => p.id === partId),
  )
  const node = cands.find((n) => !loadout[n.id]) ?? cands[0]
  return node?.id ?? null
}

/** 旧测试用：丢掉轴 key，按件 id 找槽再装。
 *
 * T9.4 的树是逐层长的：一件第 3/4 层的件要先把它上面那几节装上去。
 * 这个 helper 负责把整条链一次装完（产品里是玩家一层层点，测试里没必要分步）。
 */
export function equipPart(s: GameState, towerId: number, partId: string): { ok: boolean; reason: string } {
  const t = s.towers.find((x) => x.id === towerId)
  if (!t) return { ok: false, reason: '没有这座塔' }
  const data = s.cfg.upgrades as never
  const chain: string[] = []
  let cursor = partId
  for (let guard = 0; guard < 8; guard++) {
    if (slotForPart(s.cfg.upgrades, t.loadout, cursor)) break
    const cur = s.cfg.upgrades.parts.find((p) => p.id === cursor)
    if (!cur) return { ok: false, reason: '没有这件配件' }
    const parent = s.cfg.upgrades.parts.find(
      (p) =>
        p.depth === cur.depth - 1 &&
        (p.openSlots ?? []).some((defId) =>
          partsForSlotDef(data, defId, p.depth + 1).some((x) => x.id === cursor),
        ),
    )
    if (!parent) return { ok: false, reason: `${cursor} 在树上无处可装` }
    chain.unshift(parent.id)
    cursor = parent.id
  }
  if (!slotForPart(s.cfg.upgrades, t.loadout, cursor)) {
    return { ok: false, reason: `${partId} 在树上无处可装` }
  }
  for (const id of [...chain, partId]) {
    const slot = slotForPart(s.cfg.upgrades, t.loadout, id)
    if (!slot) return { ok: false, reason: `${id} 在树上无处可装` }
    const r = equipTower(s, towerId, slot, id)
    if (!r.ok) return r
  }
  return { ok: true, reason: '' }
}

/** 按件 id 列表顺序自动铺一条枝 */
export function armByParts(
  data: GameState['cfg']['upgrades'],
  loadout: Record<string, string>,
  partIds: string[],
): Record<string, string> {
  const out = { ...loadout }
  for (const id of partIds) {
    const slot = slotForPart(data, out, id)
    if (!slot) throw new Error(`${id} 在树上无处可装`)
    out[slot] = id
  }
  return out
}

/** 造并装：旧测试的 craftPart(key) 换成按件找槽 */
export function craftPart94(s: GameState, towerId: number, partId: string): { ok: boolean; reason: string } {
  const t = s.towers.find((x) => x.id === towerId)
  if (!t) return { ok: false, reason: '没有这座塔' }
  const slot = slotForPart(s.cfg.upgrades, t.loadout, partId)
  if (!slot) return { ok: false, reason: `${partId} 在树上无处可装` }
  return craftPart(s, towerId, slot, partId)
}
