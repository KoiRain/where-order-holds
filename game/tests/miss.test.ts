// 58 号 M-74：Terry 报「等离子体没打到敌人会残留几秒钟」。
//
// 口径（两句就够）：
//   ① 丢目标的追踪弹快收；直飞弹按 M-77 的飞行距离收尾；
//   ② 飞出地图两格以外，谁也不在那里，当场删。
//
// 这两条都只删"已经不可能再命中"的弹丸，**不许误伤**穿透续飞与单次追踪。
import { describe, expect, it } from 'vitest'
import { makeConfig } from '../src/data'
import {
  TICK,
  createGame,
  placeTower,
  rebuildField,
  spawnEnemiesAt,
  stepGame,
} from '../src/core/sim'
import { placePart } from '../src/core/assemble6'
import { defaultAssemble, type PartTable } from '../src/core/part6'
import { cellCenterOf } from '../src/core/map'
import { PARTS6 } from '../src/data/parts6'
import { installLoadout } from './parts6-rig'
import type { Enemy, GameState, Projectile, Tower } from '../src/core/types'

const table = PARTS6 as PartTable
const cfg = makeConfig('0-1', 'balanced')

const byName = (n: string): string => {
  const p = table.parts.find((x) => x.name === n)
  if (!p) throw new Error('parts6 里没有「' + n + '」')
  return p.id
}

function boot(): GameState {
  const s = createGame(cfg)
  s.energy = 100000
  s.stock = {ore:100,rare:100}
  return s
}

function spawnTower(s: GameState): Tower {
  s.towers.length = 0
  expect(placeTower(s, 5, 2)).toBe(true)
  rebuildField(s)
  return s.towers[s.towers.length - 1]
}

function put(s: GameState, x: number, y: number, hp = 90000): Enemy {
  spawnEnemiesAt(s, 'mote', 1, s.spawns[0])
  const e = s.enemies[s.enemies.length - 1]
  e.x = x
  e.y = y
  e.hp = hp
  e.maxHp = hp
  return e
}

function build(chain: [string, string | null][]): ReturnType<typeof defaultAssemble> {
  let asm = defaultAssemble()
  for (const [path, name] of chain) {
    const r = placePart(asm, table, path, name === null ? null : byName(name))
    expect(r.errors, `${name} @ ${path} 接不上：${r.errors.join('；')}`).toHaveLength(0)
    asm = r.asm
  }
  return asm
}

/** 打一发，然后把目标打死 —— 返回「目标死后这一发还活了多久」 */
function lifeAfterTargetDies(chain: [string, string | null][], level = 4) {
  const s = boot()
  const t = spawnTower(s)
  t.level = level
  installLoadout(s, t, build(chain), table)
  t.stats.interval = 999 // 只打一枪
  s.freezeT = 1e9 // 目标别动，弹道可复现
  s.spawnQueue = []
  const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
  const e = put(s, c.x + 70, c.y)
  for (let i = 0; i < 200 && s.projectiles.length === 0; i++) stepGame(s, TICK)
  expect(s.projectiles.length).toBeGreaterThan(0)
  const shot = s.projectiles[0]
  const mx = shot.mx ?? shot.x
  const my = shot.my ?? shot.y
  const limit = t.stats.range * s.cell * 1.6
  const remaining = limit - Math.hypot(shot.x - mx, shot.y - my)
  expect(shot.maxDist).toBeCloseTo(limit)

  e.hp = 0 // 被别的塔打死了（Terry 看到的那种场景）
  let n = 0
  let dist = 0
  for (; n < 400 && s.projectiles.length > 0; n++) {
    stepGame(s, TICK)
    const q = s.projectiles[0]
    if (q) dist = Math.max(dist, Math.hypot(q.x - mx, q.y - my))
  }
  return { sec: n * TICK, dist, limit, expected: remaining / shot.speed }
}

const FREE_SHOT = (over: Partial<Projectile>): Projectile => ({
  id: 9999,
  x: 0,
  y: 0,
  px: 0,
  py: 0,
  vx: 1,
  vy: 0,
  targetId: -1,
  damage: 1,
  speed: 600,
  life: 2.2,
  towerId: -1,
  pierceLeft: 0,
  pierceFalloff: 0,
  pierceLastFalloff: 0,
  hitIds: [],
  free: true,
  splash: null,
  chain: null,
  slow: null,
  mark: null,
  knock: null,
  trial: true,
  visual: 'arrow',
  ...over,
})

describe('58 M-74：打不中的弹丸不许残留在场上', () => {
  // M-77 之后口径细化：直飞弹不再是"丢目标就 0.08s 收"，而是"飞完射程就收"。
  // 上限 = 射程 × 1.6（箭 1 级 2.59 格 → 最远 4.15 格），所以时间随弹速变，但都远小于 2.2 秒。
  it('电流携带等离子体时，丢目标仍按装配射程收尾', () => {
    // 5★ 等离子体只在解锁该星级的测试塔上装；正式关卡仍以当前等级配置为准。
    const r = lifeAfterTargetDies([['c', null], ['w', '高压激光束'], ['c', '集束电流'], ['c/0', '等离子体']], 5)
    expect(r.sec).toBeLessThanOrEqual(r.expected + TICK)
    expect(r.dist).toBeLessThanOrEqual(r.limit)
  })

  it('激光丢目标同样很快收（同一个坑，所有弹丸都一样）', () => {
    expect(lifeAfterTargetDies([['c', null], ['w', '序流'], ['c', '高压激光束']]).sec).toBeLessThan(0.4)
  })

  it('高等级的制式箭矢可飞完射程，到头即收', () => {
    const r = lifeAfterTargetDies([['c', '制式箭矢']])
    expect(Math.abs(r.sec - r.expected)).toBeLessThanOrEqual(TICK)
    expect(r.dist).toBeLessThanOrEqual(r.limit)
  })

  it('飞出地图两格以外就删，不再按 life 硬飞', () => {
    const s = boot()
    s.spawnQueue = []
    s.enemies = []
    const step = 600 * TICK
    // 从图中间往右飞，确保它会出界
    s.projectiles.push(FREE_SHOT({ x: s.cols * s.cell * 0.5, y: s.rows * s.cell * 0.5, px: s.cols * s.cell * 0.5 }))
    let n = 0
    let lastX = 0
    while (n < 400 && s.projectiles.length > 0) {
      lastX = s.projectiles[0].x
      stepGame(s, TICK)
      n++
    }
    expect(n).toBeLessThan(400)
    // 删除位置必须还在地图 + 2 格以内一帧步长里（没让它跑到天边才删）
    expect(lastX).toBeLessThanOrEqual(s.cols * s.cell + s.cell * 2 + step)
  })

  it('穿透弹丢目标后照旧继续飞 —— 修复不许误伤穿透', () => {
    const s = boot()
    s.spawnQueue = []
    s.enemies = []
    const c = s.cols * s.cell * 0.3
    const e = put(s, c + 40, s.rows * s.cell * 0.5, 90000)
    s.projectiles.push(
      FREE_SHOT({ x: c, y: s.rows * s.cell * 0.5, px: c, speed: 600, pierceLeft: 2, pierceTotal: 2 }),
    )
    for (let i = 0; i < 60 && s.projectiles.length > 0 && s.projectiles[0].pierceLeft === 2; i++) stepGame(s, TICK)
    const p = s.projectiles[0]
    expect(p, '穿透弹命中后必须还在飞').toBeTruthy()
    expect(p.pierceLeft).toBe(1)
    expect(e.hp).toBeLessThan(90000)
  })

  it('真命中还是当场消失（没有因为收尾逻辑变拖沓）', () => {
    const s = boot()
    const t = spawnTower(s)
    t.level = 2
    installLoadout(s, t, build([['c', '制式箭矢']]), table)
    t.stats.interval = 999
    s.freezeT = 1e9
    s.spawnQueue = []
    const c = cellCenterOf(t.cy * s.cols + t.cx, s.cols, s.cell)
    const e = put(s, c.x + 40, c.y, 300)
    let hitFrame = -1
    for (let i = 0; i < 200; i++) {
      stepGame(s, TICK)
      if (hitFrame < 0 && e.hp < 300) hitFrame = i
      if (hitFrame >= 0) {
        expect(s.projectiles.length, '命中那一帧弹丸就该没了').toBe(0)
        break
      }
    }
    expect(hitFrame).toBeGreaterThanOrEqual(0)
  })
})
