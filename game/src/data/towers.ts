// T10.1.02：塔的**建造造价**读取层（纯函数，不改 towers.json 的数值）。
//
// 造价覆盖不走新的存档段，直接放在 `upgrades['towerCost.<塔 id>']` 里：
//   · 归一化 / 导出 / 导入 / 全部恢复默认都复用现成的一套；
//   · 不认识的键在 applyUpgradesTunables 里会被忽略，不会影响升级梯度。
//
// 关卡里真正扣序流的地方（GameScreen / sim）都从这里读，不再直接吃 `TOWERS[i].cost`。

import { getRuntimeTunables, type TunablesData } from '../core/tunables'
import type { TowerDef } from '../core/types'
import { TOWERS } from './index'

/** 造价覆盖的键名。写进 TunablesData.upgrades，和升级造价共用一份存盘。 */
export function towerCostKey(id: string): string {
  return `towerCost.${id}`
}

/** 当前生效的建造造价：有覆盖用覆盖，没有就回 towers.json。 */
export function towerBuildCost(
  def: TowerDef,
  data: TunablesData = getRuntimeTunables(),
): number {
  const v = data.upgrades[towerCostKey(def.id)]
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : def.cost
}

/**
 * 给 UI 用的一份塔列表：只替换 cost，其余字段原样透传。
 * 没被改过的塔返回原对象，避免无意义的重渲染。
 */
export function towersWithBuildCost(
  data: TunablesData = getRuntimeTunables(),
): TowerDef[] {
  return TOWERS.map((t) => {
    const cost = towerBuildCost(t, data)
    return cost === t.cost ? t : { ...t, cost }
  })
}
