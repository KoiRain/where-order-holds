import { describe, expect, it } from 'vitest'
import { installLoadout } from './parts6-rig'
import { makeConfig } from '../src/data'
import {
  TICK,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import { cellCenterOf } from '../src/core/map'
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type PartTable } from '../src/core/part6'
import parts6 from '../src/data/parts6.json'
import type { Enemy, GameState, Projectile, Tower } from '../src/core/types'

/**
 * 58 号 M-77（Terry 原文）：
 * 「1.没有装载弹道追踪-持续的箭矢为什么会随着敌人的移动拐弯？？？就应该是塔在发射前
 *   就大致算好落点的（不用特别精确，不然弹道追踪-持续也就没用了）
 *  2.没有装载弹道追踪-单次的穿透类箭矢为什么新箭矢会自动重新瞄准？也是一样，
 *   没有装弹道追踪-单次就不能再瞄准。
 *  3.每个附槽只管宿主节点，比如"制式箭矢"附槽加了"弹道追踪-持续"，穿透节点没有装，
 *   那么穿透过一个敌人的箭就不会再持续瞄准敌人了。」
 *
 * 这三条是同一件事的三面：**追踪不是弹丸的默认属性，是"这一段装配"的属性**。
 *   none        发射前沿目标路径预判落点，方向定死 → 之后一发都不许拐
 *   once        锁死出手瞬间的目标位置 → 之后一发都不许拐
 *   continuous  只有它允许每帧修正（8°/帧）
 * 而"哪一段"由 stageIdx 决定，穿透一次进下一段，用那个节点自己的附槽重新判。
 */
const table = parts6 as unknown as PartTable
const cfg = makeConfig('0-1', 'balanced')
const byName = (n: string): string => {
  const p = table.parts.find((x) => x.name === n)
  if (!p) throw new Error(`parts6 里没有「${n}」`)
  return p.id
}

interface Rig {
  s: GameState
  t: Tower
  e: Enemy
}

/** 装一门箭塔：载体根固定是「制式箭矢」，可选挂追踪附槽 / 穿透子件 */
function rig(opts: { slot?: string; child?: string } = {}): Rig {
  const s = createGame(cfg)
  s.stock = { ore: 100, rare: 100 }
  s.energy = 999999
  s.spawnQueue = []
  s.towers.length = 0
  placeTower(s, 5, 2)
  rebuildField(s)
  expect(s.towers.length).toBeGreaterThan(0)
  const t = s.towers[s.towers.length - 1]

  let asm = defaultAssemble()
  asm = placePart(asm, table, 'c', byName('制式箭矢')).asm
  if (opts.slot) {
    const r = placePart(asm, table, 'c#0', byName(opts.slot))
    expect(r.errors).toHaveLength(0)
    asm = r.asm
  }
  if (opts.child) {
    const r = placePart(asm, table, 'c/0', byName(opts.child))
    expect(r.errors).toHaveLength(0)
    asm = r.asm
  }
  t.level = 4
  installLoadout(s, t, asm, table)

  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  s.enemies.length = 1
  const e = s.enemies[0]
  e.hp = 1e9
  e.maxHp = 1e9
  // 把熵体挪到它自己路线上「已经进了塔射程」的那一格，之后它会继续往前走
  const rangePx = t.stats.range * s.cell * 0.78
  let best = -1
  for (let k = 1; k < e.path.length - 8; k++) {
    const c = cellCenterOf(e.path[k], s.cols, s.cell)
    if (Math.hypot(c.x - (t.cx + 0.5) * s.cell, c.y - (t.cy + 0.5) * s.cell) <= rangePx) {
      best = k
      break
    }
  }
  expect(best).toBeGreaterThan(0)
  e.pathIndex = best
  const start = cellCenterOf(e.path[best], s.cols, s.cell)
  e.x = start.x
  e.y = start.y
  return { s, t, e }
}

/** 打一发，返回刚出手的那颗弹丸（同帧快照） */
function firstShot(r: Rig): Projectile {
  const { s, t } = r
  for (let i = 0; i < 900; i++) {
    stepGame(s, TICK)
    s.spawnQueue.length = 0
    if (s.projectiles.length > 0) {
      t.cooldown = 999
      return { ...s.projectiles[0] }
    }
  }
  throw new Error('塔压根没开火')
}

const angleOf = (p: Projectile): number => Math.atan2(p.vy, p.vx)

describe('M-77 三档弹道：谁准拐弯', () => {
  it('没装追踪：弹丸出手后方向一发都不许再变', () => {
    const r = rig()
    const p0 = firstShot(r)
    expect(p0.form?.homing).toBe('none')
    // 整条链都没装追踪 → 不存 homingStages（基线形态）
    expect(p0.form?.homingStages).toBeUndefined()

    const watch = r.s.projectiles.find((q) => q.id === p0.id)
    expect(watch).toBeTruthy()
    const a0 = angleOf(watch!)
    const enemyStart = { x: r.e.x, y: r.e.y }
    for (let i = 0; i < 5; i++) {
      stepGame(r.s, TICK)
      r.s.spawnQueue.length = 0
      const cur = r.s.projectiles.find((q) => q.id === p0.id)
      if (!cur) break
      expect(angleOf(cur)).toBeCloseTo(a0, 6)
    }
    // 这 5 帧里熵体确实在动（否则"方向没变"是废话）
    expect(Math.hypot(r.e.x - enemyStart.x, r.e.y - enemyStart.y)).toBeGreaterThan(0.5)
  })

  it('装了「弹道追踪-持续」：方向会跟着目标修正', () => {
    const r = rig({ slot: '弹道追踪-持续' })
    const p0 = firstShot(r)
    expect(p0.form?.homing).toBe('continuous')
    expect(p0.form?.homingStages).toEqual(['continuous'])
    expect(p0.targetId).toBe(r.e.id)
    expect(p0.free).toBe(false)

    const watch = r.s.projectiles.find((q) => q.id === p0.id)!
    const a0 = angleOf(watch)
    let moved = false
    for (let i = 0; i < 5; i++) {
      stepGame(r.s, TICK)
      r.s.spawnQueue.length = 0
      const cur = r.s.projectiles.find((q) => q.id === p0.id)
      if (!cur) break
      if (Math.abs(angleOf(cur) - a0) > 1e-4) moved = true
      // 每帧最多修正 8°：不许瞬移贴脸
      expect(Math.abs(angleOf(cur) - a0)).toBeLessThanOrEqual(((8 * Math.PI) / 180) * (i + 1) + 1e-6)
    }
    expect(moved).toBe(true)
  })

  it('装了「弹道追踪-单次」：出手即锁死，之后不许再瞄', () => {
    const r = rig({ slot: '弹道追踪-单次' })
    const p0 = firstShot(r)
    expect(p0.form?.homing).toBe('once')
    expect(p0.snap).toBe(true)
    // 单次追踪不留 targetId：它只需要出手那一瞬的目标位置
    expect(p0.targetId).toBe(-1)

    const watch = r.s.projectiles.find((q) => q.id === p0.id)!
    const a0 = angleOf(watch)
    for (let i = 0; i < 5; i++) {
      stepGame(r.s, TICK)
      r.s.spawnQueue.length = 0
      const cur = r.s.projectiles.find((q) => q.id === p0.id)
      if (!cur) break
      expect(angleOf(cur)).toBeCloseTo(a0, 6)
    }
  })
})

describe('M-77 附槽只管宿主节点（Terry 第三条）', () => {
  it('箭矢附槽装持续追踪、穿透节点没装 → 穿一个人之后就不许再追', () => {
    const r = rig({ slot: '弹道追踪-持续', child: '穿透' })
    const p0 = firstShot(r)
    // 链 = [制式箭矢(装了持续), 穿透(没装)] → 两段
    expect(p0.form?.homingStages).toEqual(['continuous', 'none'])
    expect(p0.stageIdx).toBe(0)
    if (p0.pierceLeft <= 0) throw new Error('这发没有穿透次数，测不了分段')

    // 再补一个靶：第一只被穿过之后，箭要接着往前飞、并且**直着**飞
    const e2 = { ...r.e, id: 999001 }
    void e2

    // 逐帧推进，抓到"穿透发生"的那一帧
    let pierced = false
    for (let i = 0; i < 60 && !pierced; i++) {
      stepGame(r.s, TICK)
      r.s.spawnQueue.length = 0
      const cur = r.s.projectiles.find((q) => q.id === p0.id)
      if (!cur) break
      if ((cur.stageIdx ?? 0) > 0) {
        pierced = true
        // 进第二段：这一段没装追踪 → 立刻变自由飞行、丢掉锁定的目标
        expect(cur.stageIdx).toBe(1)
        expect(cur.free).toBe(true)
        expect(cur.targetId).toBe(-1)
        // 而且方向当场就定死了：之后每一帧都不许再拐
        const a0 = angleOf(cur)
        for (let j = 0; j < 4; j++) {
          stepGame(r.s, TICK)
          r.s.spawnQueue.length = 0
          const nxt = r.s.projectiles.find((q) => q.id === p0.id)
          if (!nxt) break
          expect(angleOf(nxt)).toBeCloseTo(a0, 6)
        }
      }
    }
    expect(pierced).toBe(true)
  })

  it('穿透节点自己装了持续追踪 → 穿过去之后还在追', () => {
    const r = rig({ child: '穿透' })
    // 手动给穿透节点补一个附槽
    let asm = r.t.assemble!
    const put = placePart(asm, table, 'c/0#0', byName('弹道追踪-持续'))
    expect(put.errors).toHaveLength(0)
    asm = put.asm
    installLoadout(r.s, r.t, asm, table)

    const p0 = firstShot(r)
    expect(p0.form?.homingStages).toEqual(['none', 'continuous'])

    // 再放一个远处的靶：穿掉第一只之后，这一段要能锁定新目标（不是原地变自由飞行）
    spawnEnemiesAt(r.s, 'mote', 1, r.s.spawns[0])
    const e2 = r.s.enemies[r.s.enemies.length - 1]
    e2.hp = 1e9
    e2.maxHp = 1e9
    e2.x = r.e.x + r.s.cell * 2.5
    e2.y = r.e.y

    for (let i = 0; i < 60; i++) {
      stepGame(r.s, TICK)
      r.s.spawnQueue.length = 0
      const cur = r.s.projectiles.find((q) => q.id === p0.id)
      if (!cur) break
      if ((cur.stageIdx ?? 0) > 0) {
        expect(cur.stageIdx).toBe(1)
        // 这一段装了追踪 → 继续锁定（不是自由飞行）
        expect(cur.free).toBe(false)
        // targetId 在换段那一帧先清空，下一帧按"离弹丸最近"重新锁定
        stepGame(r.s, TICK)
        r.s.spawnQueue.length = 0
        const nxt = r.s.projectiles.find((q) => q.id === p0.id)
        expect(nxt).toBeTruthy()
        expect(nxt!.targetId).toBeGreaterThan(0)
        expect(nxt!.free).toBe(false)
        return
      }
    }
    throw new Error('这发箭没有发生穿透')
  })
})

describe('M-77 预判落点：方向指向"未来的位置"而不是"现在的位置"', () => {
  it('没装追踪的箭，出手方向比"直线瞄当前目标"更靠前', () => {
    const r = rig()
    const p0 = firstShot(r)
    const towerC = { x: (r.t.cx + 0.5) * r.s.cell, y: (r.t.cy + 0.5) * r.s.cell }
    const nowAng = Math.atan2(r.e.y - towerC.y, r.e.x - towerC.x)
    const delta = angleOf(p0) - nowAng
    const separation = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))
    // 用最短夹角比较：±π 两侧相邻的方向并没有转一整圈。
    expect(separation).toBeGreaterThan(1e-3)
    expect(separation).toBeLessThan(1.2)
  })
})
