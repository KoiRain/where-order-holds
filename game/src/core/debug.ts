// 调试命令的**实现层**（纯状态操作，不碰界面）。
//
// 约定（全作统一）：
//   -1 = 无限
//    0 = 立刻失败（序锚血量 / 上限设为 0 就是当场碎裂）
//
// 这里只做"改状态 + 返回一句人话"，把提示与 UI 刷新留在 GameScreen。

import type { GameState } from './types'
import { concentration, dirtCells, dirtEntropy, enemyDef, forceEnd, rebuildField, tideStatus } from './sim'

/** 本作统一：-1 表示无限 */
export const INFINITE = -1

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v))

export interface DebugResult {
  text: string
  error?: boolean
}

/** 血量显示：无限时给 ∞ */
/**
 * 时间倍率的取值范围。
 *
 * 上限 10 倍（用户要求）：想在短时间内看完一整局。
 * 下限 0.1（比"慢放 0.5"更慢，用来一帧一帧看）。
 */
export const SPEED_MIN = 0.1
export const SPEED_MAX = 10

/** 把命令里给的倍率夹到合法范围 */
export function clampSpeed(v: number): number {
  if (!Number.isFinite(v)) return 1
  return Math.max(SPEED_MIN, Math.min(SPEED_MAX, v))
}

export function hpText(state: GameState): string {
  if (state.maxIntegrity < 0) return '∞'
  return `${Math.round(state.integrity)} / ${Math.round(state.maxIntegrity)}`
}

/**
 * 设置序锚上限。n = -1 → 无限（血量同时拉满、永不失败）；n = 0 → 当场失败。
 */
export function setAnchorMax(state: GameState, n: number): DebugResult {
  if (state.godLevelIgnore) return { text: '神模式下序锚血量固定', error: true }
  if (!Number.isFinite(n)) return { text: '用法：/maxhp <数字>（-1 = 无限，0 = 立刻失败）', error: true }
  const v = Math.round(n)
  state.maxIntegrity = v
  if (v === 0) {
    state.integrity = 0
    forceEnd(state, false)
    return { text: '上限设为 0 · 序锚碎裂' }
  }
  if (v < 0) {
    state.integrity = Math.max(1, state.integrity)
    return { text: '上限 = ∞（序锚不再掉血，也不会失败）' }
  }
  state.integrity = Math.min(state.integrity, v)
  return { text: `上限 = ${v} · 当前 ${hpText(state)}` }
}

/**
 * 设置序锚当前血量。n = -1 → 切到无限；n = 0 → 当场失败。
 * 超过上限时自动夹到上限（上限不是无限的话）。
 */
export function setAnchorHp(state: GameState, n: number): DebugResult {
  if (state.godLevelIgnore) return { text: '神模式下序锚血量固定', error: true }
  if (!Number.isFinite(n)) return { text: '用法：/hp <数字>（-1 = 无限，0 = 立刻失败）', error: true }
  const v = Math.round(n)
  if (v === 0) {
    state.integrity = 0
    forceEnd(state, false)
    return { text: '血量设为 0 · 序锚碎裂' }
  }
  if (v < 0) {
    state.maxIntegrity = INFINITE
    state.integrity = Math.max(1, state.integrity)
    return { text: '血量 = ∞（不再扣血）' }
  }
  if (state.maxIntegrity < 0) state.maxIntegrity = Math.max(v, state.integrity)
  state.integrity = state.maxIntegrity > 0 ? Math.min(v, state.maxIntegrity) : v
  return { text: `血量 = ${hpText(state)}` }
}

/** 扣血（负数 = 回血） */
export function damageAnchor(state: GameState, n: number): DebugResult {
  if (state.godLevelIgnore) return { text: '神模式下序锚血量固定', error: true }
  if (!Number.isFinite(n)) return { text: '用法：/damage <数字>（负数是回血）', error: true }
  if (state.maxIntegrity < 0) return { text: '当前是无限血，扣不动（先 /maxhp 60）', error: true }
  state.integrity = clamp(state.integrity - Math.round(n), 0, Math.max(0, state.maxIntegrity))
  if (state.integrity <= 0) {
    forceEnd(state, false)
    return { text: '序锚碎裂' }
  }
  return { text: `血量 = ${hpText(state)}` }
}

/** 回满 */
export function healAnchor(state: GameState): DebugResult {
  if (state.maxIntegrity < 0) {
    state.integrity = Math.max(1, state.integrity)
    return { text: '无限血 · 已回到安全值' }
  }
  state.integrity = state.maxIntegrity
  return { text: `血量 = ${hpText(state)}` }
}

/** 全场污浊设成同一个值（0 = 全清） */
export function setDirtAll(state: GameState, v: number): DebugResult {
  if (!Number.isFinite(v)) return { text: '用法：/dirt <0~1>（0 = 全干净）', error: true }
  const val = clamp(v, 0, 1)
  for (let i = 0; i < state.dirt.length; i++) {
    if (state.tiles[i] === 0) continue
    state.dirt[i] = val
  }
  rebuildField(state)
  return { text: `全场污浊 = ${val.toFixed(2)} · 脏格 ${dirtCells(state)}` }
}

/** 直接把对局时间跳到第 t 秒（潮汐、波次都按它算） */
export function setTime(state: GameState, t: number): DebugResult {
  if (!Number.isFinite(t) || t < 0) return { text: '用法：/time <秒>', error: true }
  state.time = t
  const st = tideStatus(state)
  return {
    text: st
      ? `第 ${state.day}/${state.days} 天 · 时间 = ${t.toFixed(0)}s · 当前 ${st.phases[st.phaseIndex]?.name ?? '—'}`
      : `时间 = ${t.toFixed(0)}s`,
  }
}

/** 跳到潮汐某个相位的起点（rise / peak / ebb） */
export function jumpTide(state: GameState, phase: string): DebugResult {
  const st = tideStatus(state)
  if (!st) return { text: '本局没有潮汐表', error: true }
  const key = phase.toLowerCase()
  const idx = st.phases.findIndex((p) => p.name.includes(key) || key.startsWith(p.name.slice(0, 1)))
  const found = idx >= 0 ? idx : /^\d+$/.test(key) ? clamp(Number(key), 0, st.phases.length - 1) : -1
  if (found < 0) {
    return { text: `用法：/tide <${st.phases.map((p) => p.name).join('|')}>`, error: true }
  }
  state.time = st.phases[found].from + 0.01
  return { text: `跳到 ${st.phases[found].name}（第 ${state.time.toFixed(0)}s）` }
}

/** 冻结全场熵体若干秒（塔照常开火，方便观察弹道与伤害） */
export function freezeEnemies(state: GameState, sec: number): DebugResult {
  if (!Number.isFinite(sec) || sec < 0) return { text: '用法：/freeze <秒>（0 = 解冻）', error: true }
  state.freezeT = sec
  return { text: sec > 0 ? `入场熵体冻结 ${sec.toFixed(1)}s` : '解冻' }
}

/** 场上所有熵体的血量 / 速度整体缩放（用来观察破甲、射速是否够） */
export function scaleEnemies(state: GameState, hpMul: number, speedMul: number): DebugResult {
  if (state.enemies.length === 0) return { text: '场上没有熵体', error: true }
  for (const e of state.enemies) {
    if (Number.isFinite(hpMul) && hpMul > 0) {
      e.maxHp = Math.max(1, Math.round(e.maxHp * hpMul))
      e.hp = Math.min(e.maxHp, Math.max(1, Math.round(e.hp * hpMul)))
    }
    if (Number.isFinite(speedMul) && speedMul > 0) e.speed *= speedMul
  }
  return { text: `场上 ${state.enemies.length} 只：血×${hpMul} 速×${speedMul}` }
}

/**
 * 模拟序锚被啃 n 次（每次 1 点），用来快速把血打到濒死。
 * T5 起只有"序锚受击"这一套判定，这就是它的调试入口。
 */
export function simulateAnchorHits(state: GameState, n: number): DebugResult {
  if (state.godLevelIgnore) return { text: '神模式下序锚血量固定', error: true }
  if (!Number.isFinite(n) || n < 1) return { text: '用法：/hit <次数>', error: true }
  if (state.maxIntegrity < 0) return { text: '无限血，挨多少都不掉', error: true }
  const total = Math.round(n)
  state.stats.anchorHits += total
  state.stats.anchorDamage += total
  state.integrity = clamp(state.integrity - total, 0, Math.max(0, state.maxIntegrity))
  if (state.integrity <= 0) {
    forceEnd(state, false)
    return { text: `模拟序锚受击 ${total} 次 · 序锚碎裂` }
  }
  return { text: `模拟序锚受击 ${total} 次 · ${hpText(state)}` }
}

/** 单格信息：坐标 / 地块 / 污浊 / 有没有塔 / 是否可达 */
export function describeCell(state: GameState, x: number, y: number): DebugResult {
  if (x < 0 || y < 0 || x >= state.cols || y >= state.rows) return { text: `(${x}, ${y}) 在地图外`, error: true }
  const cell = y * state.cols + x
  const tile = state.tiles[cell]
  const names: Record<number, string> = { 0: '空置', 1: '普通', 2: '路面', 4: '刷怪点', 5: '序锚', 6: '墙' }
  const tower = state.towers.find((t) => t.cx === x && t.cy === y)
  const reach = state.baseField.dist[cell]
  return {
    text: [
      `(${x}, ${y}) ${names[tile] ?? `地块${tile}`}`,
      `污浊 ${state.dirt[cell].toFixed(2)}`,
      tower
        ? `塔 ${tower.parts.baseId}/${tower.parts.launcherId}/${tower.parts.projectileId}`
        : '无塔',
      reach < 0 ? '不可达序锚' : `到锚 ${reach} 格`,
    ].join(' · '),
  }
}

/** 一页状态摘要 */
export function stateSummary(state: GameState): string {
  const st = tideStatus(state)
  const rows = [
    `时间 ${state.time.toFixed(1)}s · 阶段 ${state.phase} · 第 ${state.day}/${state.days} 天${state.deployPending ? '（待部署）' : ''}`,
    `序锚 ${hpText(state)} · 受击 ${state.stats.anchorHits} 次（累计 ${Math.round(state.stats.anchorDamage)}） · 击杀 ${state.stats.kills}`,
    `序流 ${Math.floor(state.energy)} · 塔 ${state.towers.length}（损失 ${state.stats.towersLost}）`,
    `场上 ${state.enemies.length} · 待出 ${state.spawnQueue.length} · 第 ${state.wavesStarted + 1} 波`,
    `脏格 ${dirtCells(state)} · 井浓度 ${(concentration(state) * 100).toFixed(0)}% · 熵总量 ${dirtEntropy(state).toFixed(0)}`,
    st ? `潮汐 ${st.phases[st.phaseIndex]?.name ?? '—'} · 剩 ${st.remain.toFixed(0)}s` : '无潮汐',
    `冻结 ${state.freezeT > 0 ? state.freezeT.toFixed(1) + 's' : '关'} · 岔口 ${state.junctions.length}`,
  ]
  return rows.join('\n')
}

/** 熵体图鉴：类型 / 血 / 速 / 攻速 */
export function listEnemies(state: GameState): string {
  const map = new Map<string, { hp: number; speed: number; n: number }>()
  for (const e of state.enemies) {
    const cur = map.get(e.typeId) ?? { hp: e.maxHp, speed: e.speed, n: 0 }
    cur.n++
    map.set(e.typeId, cur)
  }
  const defined = state.cfg.enemies.map(({ id }) => {
    const def = enemyDef(state, id)
    return `${id}（血 ${def.hp} 速 ${def.speed} 攻速 ${def.attackInterval}s）`
  })
  const onField = [...map.entries()].map(([id, v]) => `${id}×${v.n}`)
  return [`可用：${defined.join(' · ')}`, `场上：${onField.length ? onField.join(' · ') : '空'}`].join('\n')
}

/** 塔的概况：每个职能几座、总战力 */
export function towersInfo(state: GameState): string {
  if (state.towers.length === 0) return '场上没有塔'
  const byLauncher = new Map<string, number>()
  let dps = 0
  for (const t of state.towers) {
    byLauncher.set(t.parts.launcherId, (byLauncher.get(t.parts.launcherId) ?? 0) + 1)
    dps += t.stats.interval > 0 ? t.stats.damage / t.stats.interval : 0
  }
  return [
    `共 ${state.towers.length} 座：${[...byLauncher.entries()].map(([k, v]) => `${k}×${v}`).join(' · ')}`,
    `总 DPS ≈ ${dps.toFixed(1)} · 结构合计 ${state.towers.reduce((a, t) => a + t.structure, 0).toFixed(0)}`,
  ].join('\n')
}

/** 岔口概况：每个岔口几组、每组几格、权重多少 */
export function junctionsInfo(state: GameState): string {
  if (state.junctions.length === 0) return '没有手调权重 · 可达岔口自动分流'
  return state.junctions
    .map((j, i) => {
      const groups = j.groups
        .map((g, gi) => `${String.fromCharCode(65 + gi)}（${g.cells.length}格 · 权重${g.weight}）`)
        .join(' · ')
      return `岔口${i + 1} #${j.id}：${groups}`
    })
    .join('\n')
}
