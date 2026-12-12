import type { Enemy, GameState, Tower } from '../core/types'
import {
  ORE_ART_CELLS,
  ORE_ART_GRID,
  TILE_ANCHOR,
  TILE_EMPTY,
  TILE_ORE,
  TILE_PATH,
  TILE_SPAWN,
  TILE_VEIN,
  TILE_WALL,
} from '../core/types'
import { cellCenterOf, clamp, hashCell, mulberry32 } from '../core/map'
import { ROAD_JUNCTION, ROAD_NARROW, ROAD_PLAZA, ROAD_WIDE } from '../core/navigation'
import { levelColor } from '../core/upgrades'
import { DEFAULT_FORM, type Form } from '../core/vfx6'
import { NET_LOOK, OIL, netHalfWidth, netOpening } from '../core/shotGeometry6'
import { DAMAGE_FEEDBACK, damageFontSize, damagePulseDurationMs, damagePulseScale, type DamageKind } from '../core/damageFeedback'
import { PARTS6 } from '../data/parts6'
import { CrowdBatch, type CrowdSpriteAtlas } from './crowdBatch'

export interface Camera {
  x: number
  y: number
  scale: number
}

export interface HoverState {
  cell: { x: number; y: number } | null
  ok: boolean
  reason: string
}

export interface EditorView {
  active: boolean
  ghost: { x: number; y: number } | null
  valid: boolean
  surface: Uint8Array
  /** 手绘岔口分界（组 = 一组格子 + 权重） */
  junctions: { id: number; groups: { cells: number[]; weight: number }[] }[]
  /** 当前正在画的组：岔口 id 与组下标（-1 = 无） */
  selJunction: number
  selGroup: number
  errorSpawns: number[]
  /** Ctrl 选区的第一个角 */
  anchor: { x: number; y: number } | null
  /** 按住 Ctrl / Alt 时显示 5×5 区块与坐标 */
  blocks: boolean
  /** 显示坐标偏移（数组 0,0 对应的绝对坐标） */
  ox: number
  oy: number
  /** T11α-f：图编里正在编辑的手绘矿格纹样（键 = 格下标，值 = 12×12 小格下标） */
  oreArt?: Record<string, number[]>
}

export interface ViewState {
  camera: Camera
  hover: HoverState
  selected: { x: number; y: number } | null
  showGrid: boolean
  showRanges: boolean
  editor: EditorView | null
  /** T3 调试：画出每只熵体剩余的路径 */
  debugPath?: boolean
  /** T5：放置态（有值时悬停画 绿/红描边 + 半透明射程圈） */
  placing?: { range: number } | null
}

/**
 * 设计 token · N01（2026-11-11）
 *
 * 全屏只准 3 个色相：中性（底 / 灰）· 序青 #7fe6ff · 熵红 #c2415e。
 * 渲染层所有颜色、线宽、留痕尺寸只能从这里取；绘制函数里不许再写裸值。
 */
const PAL = {
  // ── 底：近黑中性（#0b0d10 系列） ─────────────────────────────
  bg: '#121a1d',
  ink: '#0d1416',
  black: '#000000',
  white: '#ffffff',

  // ── 灰：地块 / 墙体 / 描边 / 次级文字 ───────────────────────
  grid: '#263538',
  normal: '#2a383a',
  path: '#465b5d',
  pathDot: '#779294',
  wallFill: '#1b292b',
  wallLine: '#586f71',
  towerFill: '#172b30',
  /** 弹坑 / 泼洒斑 */
  crater: '#2a2f34',
  grayMid: '#8b939b',
  grayLight: '#b7c0c7',
  graySoft: '#c8d2d8',
  text: '#d6dade',

  // ── 序青：序 / 玩家 / 正向反馈 ───────────────────────────────
  order: '#7fe6ff',
  orderSoft: '#aef4ff',
  orderMid: '#4fb8c8',
  orderBright: '#6fd6ff',
  orderPale: '#d9f8ff',
  orderWhite: '#e8fbff',
  orderFlash: '#eafcff',
  /** N19：电弧内芯 —— 比 orderFlash 再白一档，抖动的电才不像"青色塑料条" */
  arcCore: '#eaffff',
  orderInk: '#46606c',
  /** 霜痕（V20） */
  frost: '#8fd6e0',

  // ── 熵红：熵 / 敌人 / 危险 ───────────────────────────────────
  entropy: '#c2415e',
  entropyDeep: '#9c3450',
  entropyFlash: '#d96a80',
  error: '#e0574f',
  /** 焦痕 */
  burn: '#4a2226',
  dirtBase: '#331c24',
  dirtSpeck: '#6b2f42',
} as const

/** 线宽梯度（px）：绘制函数只从这里取档位。 */
const STROKE = {
  hair: 0.3,
  thin: 0.5,
  fine: 0.6,
  light: 0.7,
  lightPlus: 0.8,
  line: 1,
  mid: 1.2,
  strong: 1.3,
  /** N24：Lv3 塔身线宽（1.5px） */
  midPlus: 1.5,
  bold: 2,
} as const

/**
 * 留痕与地面反馈尺寸表（N08）。
 *
 * 只放「形状 / 时长」这类表现参数；颜色取 PAL、线宽取 STROKE。
 * 留痕仍然只有贯穿孔 / 焦痕 / 霜痕三种，上限 64 由 sim 的 pushDecal 守着。
 */
const DECAL = {
  // ── 弹坑 / 泼洒斑（既有） ────────────────────────────────
  craterSquash: 0.55,
  splatLobes: 5,
  splatSpread: 0.55,
  splatMin: 0.28,
  splatVar: 0.18,
  splatSquash: 0.7,

  // ── N08 · 贯穿孔：目标身上沿弹道的细长裂口 ──────────────
  pierceLife: 0.25,
  pierceLenMin: 6,
  pierceLenMax: 9,
  pierceW: 1.5,
  pierceEndDot: 1,
  /** 孔开在身体偏向出口的一侧（0 = 入口，1 = 出口） */
  pierceBias: 0.62,
  /** 连穿时裂口相对弹道法线的错开量（px） */
  pierceDrift: 0.9,
  /** 连穿时裂口的角度略偏（rad） */
  pierceSkew: 0.12,

  // ── N08 · 焦痕：不规则焦斑 + 飞溅小点 ──────────────────
  /** 54 号旧口径是 6s；N08 要求 8s。留痕不参与模拟，寿命在渲染层补齐 */
  burnLife: 8,
  /** 最后 1.5s 用 globalAlpha 线性淡出 */
  burnFade: 1.5,
  burnVertsMin: 8,
  burnVertsMax: 10,
  burnRMin: 4,
  burnRMax: 8,
  /** 焦斑在竖直方向略压扁 */
  burnSquash: 0.92,
  /** 顶点角度的确定性抖动幅度（rad） */
  burnAngleJitter: 0.42,
  /** 中心更深的一层，半径 = 顶点半径 × 该比例 */
  burnCore: 0.52,
  burnSplatMin: 2,
  burnSplatMax: 3,
  burnSplatR: 0.9,
  burnSplatDist: 1.18,
  /** 飞溅点绕焦斑的展开幅度（rad） */
  burnSplatArc: 1.2,

  // ── N08 · 霜痕：3~4 条放射折线 ──────────────────────────
  frostCracksMin: 3,
  frostCracksMax: 4,
  frostSegMin: 2,
  frostSegMax: 3,
  frostFade: 2,
  frostSegLenMin: 2.2,
  frostSegLenMax: 4,
  /** 每条裂纹起始角度的抖动幅度（rad） */
  frostSpread: 0.8,
  /** 每一段折线的拐弯幅度（rad） */
  frostBend: 0.95,

  // ── N08 · 落点尘环：由外向内收缩 + 尘粒上飘 ────────────
  dustLife: 0.25,
  dustStart: 0.85,
  dustEnd: 0.15,
  dustSquash: 0.6,
  dustRingMin: 0.32,
  dustRingVar: 0.2,
  dustParticlesMin: 2,
  dustParticlesMax: 3,
  dustRiseMin: 3,
  dustRiseMax: 4,

  // ── N08 · 投射阴影：弹丸离地 ───────────────────────────
  shadowDropMin: 3,
  shadowDropMax: 5,
  shadowH: 1,
  shadowWidthMul: 1.2,
  shadowAlpha: 0.35,
} as const

/**
 * N05 · 命中反馈三档参数表
 *
 * **改这里就够，别去改调用处。** 所有命中路径（普通 / 穿透 / 分裂 / 爆炸 / 电链）
 * 都按 tier 0/1/2 从这张表取表现参数；每一行、每一项都可以单独调。
 *
 * 档位在 sim.ts 里按机制定（54 号 V11）：轻 = 普通弹，中 = 穿透/激光/电弧，
 * 重 = 重石/爆炸/等离子。这里只负责“这个档位长什么样”，不改伤害、不改机制。
 *
 * 单位约定：
 *   · hitStopFrames —— 60fps 下的帧数（1 / 2 / 4）
 *   · shakeAmp      —— 世界 px（与旧实现同一坐标系，缩放后按镜头倍率放大）
 *   · shakeDecayMs  —— 毫秒，线性衰减到 0
 *   · flashRadius   —— px，命中瞬间过曝白点的初始半径
 *   · flashMs       —— 毫秒，白点停留时间
 *   · debrisSpeed   —— px/帧 @60fps，碎屑的初速
 *   · ring          —— 0 无环 / 1 单层内环 / 2 内外双环
 */
export type HitRing = 0 | 1 | 2

export interface HitFeedbackSpec {
  hitStopFrames: number
  shakeAmp: number
  shakeDecayMs: number
  flashRadius: number
  flashMs: number
  debrisCount: number
  debrisSpeed: number
  ring: HitRing
}

export const HIT_FEEDBACK: readonly [HitFeedbackSpec, HitFeedbackSpec, HitFeedbackSpec] = [
  // 轻：打小怪 / 流弹
  {
    hitStopFrames: 1,
    shakeAmp: 0.6,
    shakeDecayMs: 60,
    flashRadius: 3,
    flashMs: 60,
    debrisCount: 3,
    debrisSpeed: 1.2,
    ring: 0,
  },
  // 中：普通命中 / 穿透 / 激光 / 电弧
  {
    hitStopFrames: 2,
    shakeAmp: 1.5,
    shakeDecayMs: 110,
    flashRadius: 6,
    flashMs: 90,
    debrisCount: 6,
    debrisSpeed: 2.2,
    ring: 1,
  },
  // 重：迸发 / 爆炸 / 贯穿末段
  {
    hitStopFrames: 4,
    shakeAmp: 3.5,
    shakeDecayMs: 180,
    flashRadius: 11,
    flashMs: 140,
    debrisCount: 12,
    debrisSpeed: 3.6,
    ring: 2,
  },
]

const MAX_TERRAIN_SHAKE = Math.max(...HIT_FEEDBACK.map(spec => spec.shakeAmp))

/** 表里的顿帧按 60fps 记；换算成秒交给 GameState.hitStopT */
export const HIT_FEEDBACK_FPS = 60

/** 命中档位 → 参数（越界一律按轻档兜底，不抛错） */
export function hitFeedbackOf(tier: number): HitFeedbackSpec {
  if (tier >= 2) return HIT_FEEDBACK[2]
  if (tier >= 1) return HIT_FEEDBACK[1]
  return HIT_FEEDBACK[0]
}

/**
 * 环状冲击波的几何。表里只决定「有没有 / 几道」，
 * 半径、线宽、透明度在这里单独调，不和过曝半径绑成一个数。
 *
 * N13：内外两环共用同一个基半径 —— 内环 ×0.72、外环 ×1.0，
 * 两环同步「0.55→1.15 扩张 + 淡出」，外环再横向压扁到 0.83。
 */
const HIT_RING = {
  midRadius: 16,
  heavyOuterRadius: 28,
  innerRatio: 0.72,
  outerRatio: 1,
  outerSquash: 0.83,
  innerWidth: 1.5,
  outerWidth: 1,
  innerAlpha: 0.9,
  outerAlpha: 0.45,
  /** 扩张：从 0.55 倍长到 1.15 倍 */
  startScale: 0.55,
  endScale: 1.15,
  /** 冲击环比过曝活得久一点：过曝时长 × 1.6 */
  lifeMul: 1.6,
} as const

/** 碎屑的寿命与线段长度。表里只定数量与初速，这些单独调。 */
const HIT_DEBRIS = {
  lifeMs: 220,
  /** N13：短线段，长度 2~5px（hash01 决定） */
  lenMin: 2,
  lenMax: 5,
  width: 1,
} as const

/** 顿帧冷却（秒）：与 sim.ts 的重档冷却同口径，连发/满屏命中不许把整局按成幻灯片 */
const HIT_STOP_COOLDOWN = 0.2

const BG = PAL.bg
const NORMAL = PAL.normal
const PATH = PAL.path
const PATH_DOT = PAL.pathDot
const GRID = PAL.grid
/** 墙：底比普通地块略沉，靠「叉」来认（不靠颜色，颜色一多就花了） */
/** 地块色板：测试会断言"路面必须比普通地块亮"，别随手调暗 */
export const TILE_COLORS = {
  normal: NORMAL,
  path: PATH,
  pathDot: PATH_DOT,
  /** T11α：矿产 / 矿脉的纹样色（主题序青） */
  ore: PAL.order,
} as const

/**
 * T11α-f：矿脉纹样 = 12×12 格块。
 *
 * 一格地块 36px → 每小格 3px。程序生成按手绘的样子来：
 *   3~4 条粗横线（宽 8~11 格，占 60%~95%），线粗 1~2 格；
 *   线之间留 2~3 格空白；横向每 2~4 格有机会上下错 1 格（台阶）；
 *   再散 1~2 条 2~4 格长的碎条。全部用格坐标做种子，同一格永远一样。
 * 底都是普通地块的灰（`NORMAL`），只靠纹样区分：
 *   · 矿产 = 点（和路面同款小方块，颜色换成序青）
 *   · 矿脉 = 粗横线格块
 */
export const ORE_PATTERN = {
  common: { kind: 'dots', color: PAL.order, alpha: 0.7 },
  vein: { kind: 'blocks', axis: 'horizontal', color: PAL.order, alpha: 0.75 },
} as const

/** 手绘与程序生成共用同一种块状纹理的透明度 */
export const ORE_ART_ALPHA = ORE_PATTERN.vein.alpha

/** 某格矿地块该画什么纹样；非矿地块返回 null */
export function orePatternOf(tile: number): 'dots' | 'blocks' | null {
  if (tile === TILE_ORE) return ORE_PATTERN.common.kind
  if (tile === TILE_VEIN) return ORE_PATTERN.vein.kind
  return null
}

/** 纹样按这个参考格边长标定（`region.cell` 是 36）；绘制时按 `cell / VEIN_REF_CELL` 等比缩放 */
export const VEIN_REF_CELL = 36

export interface OreLineSegment {
  /** 左端小格（含） */
  x0: number
  /** 右端小格（不含） */
  x1: number
  /** 这一段的顶行 */
  y: number
}

export interface OreLine {
  /** 线粗（小格）：1~2 */
  thickness: number
  /** 这条线由若干横段组成；y 变化处就是台阶 */
  segments: OreLineSegment[]
}

export interface OrePattern {
  lines: OreLine[]
  /** 主横线之外的碎条 */
  strips: OreLineSegment[]
  /** 去重、排序后的格块下标 */
  blocks: number[]
}

/**
 * 程序生成一格矿脉的格块纹样（纯函数、可测）。
 *
 * 纵向用「线粗 + 错台余量 + 空白」的槽位排布：主横线之间永远隔 2~3 格，
 * 台阶只在槽位内上下错 1 格，所以整组永不越界、也不会啃到相邻主横线。
 */
export function orePatternOfTile(cx: number, cy: number): OrePattern {
  // T11α-h：严格按 Terry 的规格 —— 16×16 格里 5~8 条横短线，每条 2~3 格长，
  // 一条线的四周（切比雪夫距离 1）不许有别的线，所以每条自带一圈空地。
  const rnd = mulberry32((Math.floor(hashCell(cx, cy, 8111) * 0x100000000) >>> 0))
  const g = ORE_ART_GRID
  const want = 5 + Math.floor(rnd() * 4) // 5~8 条
  const blocked = new Uint8Array(g * g)
  const occupied = new Set<number>()
  const lines: OreLine[] = []

  const canPlace = (x0: number, x1: number, y: number): boolean => {
    for (let yy = y - 1; yy <= y + 1; yy++) {
      if (yy < 0 || yy >= g) continue
      for (let xx = x0 - 1; xx <= x1; xx++) {
        if (xx < 0 || xx >= g) continue
        if (blocked[yy * g + xx]) return false
      }
    }
    return true
  }
  const place = (x0: number, x1: number, y: number): void => {
    for (let yy = y - 1; yy <= y + 1; yy++) {
      if (yy < 0 || yy >= g) continue
      for (let xx = x0 - 1; xx <= x1; xx++) {
        if (xx < 0 || xx >= g) continue
        blocked[yy * g + xx] = 1
      }
    }
    for (let xx = x0; xx < x1; xx++) occupied.add(y * g + xx)
    lines.push({ thickness: 1, segments: [{ x0, x1, y }] })
  }

  let guard = 0
  while (lines.length < want && guard++ < 600) {
    const len = 2 + Math.floor(rnd() * 2) // 2~3 格
    const x0 = Math.floor(rnd() * (g - len + 1))
    const y = Math.floor(rnd() * g)
    if (!canPlace(x0, x0 + len, y)) continue
    place(x0, x0 + len, y)
  }
  // 太挤放不满 5 条时，退回只要求"不重叠"，也得凑够 5 条
  guard = 0
  while (lines.length < 5 && guard++ < 600) {
    const len = 2 + Math.floor(rnd() * 2)
    const x0 = Math.floor(rnd() * (g - len + 1))
    const y = Math.floor(rnd() * g)
    let free = true
    for (let xx = x0; xx < x0 + len && free; xx++) if (blocked[y * g + xx]) free = false
    if (!free) continue
    place(x0, x0 + len, y)
  }

  const blocks = [...occupied].sort((a, b) => a - b)
  return { lines, strips: [], blocks }
}

export function oreBlocksOf(cx: number, cy: number): number[] {
  return orePatternOfTile(cx, cy).blocks
}

/**
 * 矿格在面板里预填什么：
 *   · 矿脉 = 程序生成的格块
 *   · 矿产 = 画布上那 5 个散点落到的格子（保持"预填 = 画布"）
 */
export function oreProgramBlocksOf(tile: number, cx: number, cy: number): number[] {
  if (tile === TILE_VEIN) return oreBlocksOf(cx, cy)
  if (tile !== TILE_ORE) return []
  const cell = VEIN_REF_CELL
  const dot = Math.max(2, cell / ORE_ART_GRID)
  const margin = cell * 0.08
  const room = cell - margin * 2 - dot
  const rnd = mulberry32(6151 + cx * 131 + cy * 977)
  const out = new Set<number>()
  for (let k = 0; k < 5; k++) {
    const px = margin + rnd() * room + dot / 2
    const py = margin + rnd() * room + dot / 2
    let gx = Math.max(0, Math.min(ORE_ART_GRID - 1, Math.floor(px / (cell / ORE_ART_GRID))))
    let gy = Math.max(0, Math.min(ORE_ART_GRID - 1, Math.floor(py / (cell / ORE_ART_GRID))))
    let idx = gy * ORE_ART_GRID + gx
    // 两个点挤进同一格时，顺移到最近的空格，保证预填数量 = 画布点数
    if (out.has(idx)) {
      outer: for (let d = 1; d < ORE_ART_GRID; d++) {
        for (let dy = -d; dy <= d; dy++) {
          for (let dx = -d; dx <= d; dx++) {
            const nx = gx + dx
            const ny = gy + dy
            if (nx < 0 || ny < 0 || nx >= ORE_ART_GRID || ny >= ORE_ART_GRID) continue
            const cand = ny * ORE_ART_GRID + nx
            if (!out.has(cand)) {
              gx = nx
              gy = ny
              idx = cand
              break outer
            }
          }
        }
      }
    }
    out.add(idx)
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * T11α-f：这一帧该读哪份手绘纹样。
 *
 * 图编**只看草稿**：草稿清空后必须立刻回到程序生成，不能回落到对局里
 * 创建世界时带进来的旧 `state.oreArt`（否则「清空」看起来没反应）。
 */
export function oreArtMapOf(
  editor: EditorView | null,
  state: GameState,
): Record<string, number[]> | undefined {
  return editor ? editor.oreArt : state.oreArt
}

/**
 * 画一格的格块纹样。
 *
 * 手绘和程序生成都走这里：同样的小格边长（格宽 / 12）、同样的透明度，
 * 绝不会出现"手绘圆角、程序直角"这种两套长相。
 */
export function drawOreBlocks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  blocks: readonly number[],
  color: string,
  alpha: number,
): void {
  const step = cell / ORE_ART_GRID
  const thick = Math.max(1, Math.round(step))
  ctx.fillStyle = rgba(color, alpha)
  // T11α-i：同一行里连续的格子合成一条整线再画。
  // 以前逐格 fillRect，2.25px 的小格四舍五入后会留下缝，看着像方块拼的。
  const rows = new Map<number, number[]>()
  for (const b of blocks) {
    if (!Number.isInteger(b) || b < 0 || b >= ORE_ART_CELLS) continue
    const gy = Math.floor(b / ORE_ART_GRID)
    const gx = b % ORE_ART_GRID
    const xs = rows.get(gy)
    if (xs) xs.push(gx)
    else rows.set(gy, [gx])
  }
  for (const [gy, xsRaw] of rows) {
    const xs = xsRaw.sort((a, b) => a - b)
    let runStart = xs[0]!
    let prev = runStart
    const flush = (endExclusive: number) => {
      const px = Math.round(x + runStart * step)
      const pw = Math.max(1, Math.round(x + endExclusive * step) - px)
      ctx.fillRect(px, Math.round(y + gy * step), pw, thick)
    }
    for (let i = 1; i < xs.length; i++) {
      const cur = xs[i]!
      if (cur === prev + 1) {
        prev = cur
        continue
      }
      flush(prev + 1)
      runStart = cur
      prev = cur
    }
    flush(prev + 1)
  }
}

const WALL_FILL = PAL.wallFill
const WALL_LINE = PAL.wallLine
const DIRT_BASE = PAL.dirtBase
const DIRT_SPECK = PAL.dirtSpeck
const ORDER = PAL.order
const ENTROPY = PAL.entropy
const ERROR = PAL.error
/** 原绿色并入序青：正向反馈统一走「序」这一色相。 */
const GREEN = PAL.orderMid
const TOWER_FILL = PAL.towerFill

/** N10「守夜灯」：软控档位（35% / 2s）。渲染层只认这一档 —— 捕网 85% 更强时让位给网 */
const LAMP_SLOW_PCT = 0.35
/** N10「哨戒」：件 id。射程圈只在这件真的装在附槽里时出现 */
const WATCH_PART_ID = 'pv2-23'

/** 某件是否贴在塔上（只看附槽；附槽件不改结构，只加效果） */
function hasAttached(t: Tower, partId: string): boolean {
  const slots = t.assemble?.slots
  if (!slots) return false
  for (const list of Object.values(slots)) if (list.includes(partId)) return true
  return false
}

/**
 * T8.1 弹丸外观三态（重 / 裂 / 追）+ 普通。
 *
 * **只由弹射物路线根的 `visual.projectile` 决定**，不做零件级美术。
 * `width` / `trail` 的差异就是"路线根件的代价要看得见"：
 * 重箭弹速 −10%，画成明显更粗、拖尾更长 —— 玩家不用看数字也能感到"沉"。
 * 面板不读这张表；面板里一个百分比都不出现。
 */
export interface ProjectileStyle {
  /** 线宽（px） */
  width: number
  /** 拖尾长度（格） */
  trail: number
  /** 追箭：头后面再拖一个残影 */
  ghost: boolean
  /** 裂箭：头上一个斜叉 */
  fork: boolean
}

export const PROJECTILE_STYLES: Record<string, ProjectileStyle> = {
  arrow: { width: 1, trail: 0.25, ghost: false, fork: false },
  heavy: { width: 3, trail: 0.7, ghost: false, fork: false },
  crack: { width: 2, trail: 0.35, ghost: false, fork: true },
  echo: { width: 1, trail: 0.5, ghost: true, fork: false },
}

export function projectileStyle(visual: string): ProjectileStyle {
  return PROJECTILE_STYLES[visual] ?? PROJECTILE_STYLES.arrow
}

interface FxMark {
  kind:
    | 'kill'
    | 'anchorHit'
    | 'sell'
    | 'sellAll'
    | 'build'
    | 'towerDown'
    | 'towerHit'
    | 'surge'
    | 'dissolve'
    | 'repair'
    /** T8 */
    | 'splash'
    | 'chain'
    | 'reflect'
    | 'levelUp'
    | 'slow'
    /** 54 号 V4：激光整条线淡出 */
    | 'beam'
    /** 54 号 V4：命中过曝白点 */
    | 'flash'
    /** 54 号 V4：命中细烟 */
    | 'smoke'
    /** 54 号 V5：命中点小电弧 */
    | 'zap'
    /** 54 号 V5c：分裂细弧 */
    | 'splitLine'
    /** 58 号 M-77：分裂炸开那一瞬间的白点 + 方向线（渲染层自产，不走 sim fx） */
    | 'splitBurst'
    /** N19：分裂瞬间原点的电花（电流弹才画） */
    | 'arcSpark'
    /** 54 号 V3：抛物线落地尘环 */
    | 'dust'
    /** 54 号 V6：等离子烧穿孔 */
    | 'burn'
    /** 54 号 V6/V10：爆炸环 */
    | 'boom'
    /** 54 号 V7：贯穿线 */
    | 'pierceLine'
    /** N19：电流贯穿 → 出口的横向锯齿电弧残段（不是圆孔） */
    | 'arcPierce'
    // 58 号 M-76：命中锥形（cone）已撤，见 types.ts 的 FxEvent 注释
    /** 54 号 V10：钢珠散开 */
    | 'pelletBurst'
    /** 56 V16：磁轨轨道余辉 */
    | 'rail'
    /** 56 V17：标枪枪尖 */
    | 'spearTip'
    /** 56 V18：棱镜折光斑 */
    | 'prism'
    /** 56 V19：燃油罐火星 */
    | 'embers'
    /** 56 V20：霜裂 */
    | 'frostCrack'
    /** 56 V24：聚焦辅助线 */
    | 'focusLines'
    /** 56 V22：弹跳 V 形折线 */
    | 'bounce'
    /** 56 V22：制动索虚线 */
    | 'brake'
    /** 56 V22：破甲裂纹 */
    | 'armorCrack'
    /** N05：命中碎屑（数量/初速来自 HIT_FEEDBACK 表） */
    | 'debris'
    /** N05：命中环状冲击波（细环 / 双环来自 HIT_FEEDBACK 表） */
    | 'hitRing'
    /** N10「回响」：第二段补刀 —— 命中点向上飘的 1.5px 小方框 */
    | 'echo'
  x: number
  y: number
  life: number
  maxLife: number
  size: number
  /** T8：chain 的终点 */
  x2?: number
  y2?: number
  /** 54 号 V11：延迟多少秒才出现（刻拍 60ms） */
  delay?: number
  /** 宽度 / 数量 / 生死线等数值 */
  value?: number
  /** 54 号 V11：命中档位 0 轻 / 1 中 / 2 重 */
  tier?: number
  /** N13：冲击环档位 0 无 / 1 内环 / 2 双环（取自 HIT_FEEDBACK.ring） */
  ring?: number
  /** N05：碎屑数量（debris 用） */
  count?: number
  /** N05：碎屑初速 px/帧 @60fps（debris 用） */
  speed?: number
}

interface DamageLabel {
  x: number
  y: number
  bornMs: number
  text: string
  kind: DamageKind
  size: number
  slot: number
  pulseMs: number
}

// 常用落点在命中上方；挤在一起时先竖向错开，再向左右分列。
const DAMAGE_LABEL_SLOTS = [
  [0, 0], [0, -16], [0, -32], [-38, -8], [38, -8],
  [-38, -25], [38, -25], [0, -48], [-38, -42], [38, -42],
] as const

/** 54 号 V5：稳定伪随机 —— 同一 24ms 窗口内每帧一致，下一窗口换一组抖动 */
function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const rgba = (hex: string, a: number): string => {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${a})`
}

/**
 * 58 号 M-74：弹丸「丢目标后只剩 0.08s」这个收尾窗口（与 sim 的 MISS_FADE 同值）。
 * 寿命落进这个窗口时光束整体淡出 —— 不然白线会在半空"啪"地断掉。
 */
const MISS_FADE_PAD = 0.08

/**
 * 54 号 V4 的光束剖面：白芯 = widthMul，外晕 = widthMul × 3。
 *
 * 2026-11-11 17:0x（Terry 报「激光线太粗」）：原来是 2.5 倍，现在把**芯**降到 1.2、
 * 把**晕**提到 3 倍。粗的是芯，亮的是晕 —— 想让它显得细，削芯；想让它看得见，加晕。
 */
const PULSE_HALO = 3

/**
 * 54 号 V4：激光抵达后那条线的驻留时长。
 *
 * 原来是 0.06s（3.6 帧）—— Terry 报「打近处目标线会看不见」，实测根因就在这里：
 * 激光 speedMul 3.2，1 格目标只需 **0~1 帧**就命中，整条线活不过两帧，
 * 玩家看到的全是这 0.06s 的残影。0.16s 里前 40% 保持全亮、之后收掉，仍然是"瞬时光束"，
 * 但一眼能看清"从炮口到哪儿"。
 */
const BEAM_LIFE = 0.16
const BEAM_HOLD = 0.4

/**
 * 箭形弹体的基准尺寸（屏幕 px，不随格子缩放）。
 *
 * Terry 口径：「箭矢不要这样画，就一个比较细的条形物就行了」，但杆 + 箭头 + 尾羽
 * 必须能被一眼认出是箭。长度只由这套常量 + 档位/穿透/分裂倍率决定，**不跟速度走**。
 */
const ARROW_SHAFT = 12
const ARROW_HEAD_LEN = 5
const ARROW_HEAD_W = 5
const ARROW_FEATHER = 4
const ARROW_FEATHER_ANG = (28 * Math.PI) / 180
const ARROW_TRAIL_MAX = 8

/**
 * N06 · 五类弹体的轮廓参数
 *
 * 形状只由 `Projectile.form` 决定，不按零件名判断：
 *   body = 'arrow'   → 箭（杆 + 箭头 + 尾羽，见 drawArrow）
 *   body = 'stone'   → 石（6~7 边不规则多边形，缓慢自转）
 *   glow = 'pulse'   → 光（1px 直线 + 2px 亮头，无拖尾）
 *   glow = 'arc'     → 电（每段 4~7px 的锯齿折线）
 *   glow = 'plasma'  → 浆（4px 团块 + 2~3 个伴随点，边缘呼吸）
 *
 * 线宽一律取 STROKE 档位；颜色一律取 PAL。这里只放「形状尺寸」，
 * 不再在绘制函数里写裸数字（N06 硬要求 4）。
 */
const FORM_LOOK = {
  /** 石：边数 6 或 7，边长 3~6px，1px 暗描边，缓慢自转 */
  stoneSides: 6,
  stoneEdgeMin: 3,
  stoneEdgeMax: 6,
  stoneSpin: 1.1, // rad/s
  stoneTrailLen: 8, // px，短
  stoneTrailW: STROKE.bold * 1.5, // 厚（3px）
  /** 光：极细白芯 + 亮点头部 */
  beamCore: STROKE.line, // 1px
  beamHalo: STROKE.bold * 1.5, // 3px，只做很淡的外晕
  beamHead: STROKE.bold, // 2px
  /** 电：折线每段 4~7px，整条偶尔重抖一次 */
  zapBucketMs: 24,
  zapSegMin: 4,
  zapSegMax: 7,
  /** 切段目标长度：落在 4~7 的正中间，锯齿才数得清 */
  zapSegTarget: 5.5,
  /** N19：每段相对上一段的最大偏转（±35°）—— 方向式抖动，不是横向摆幅 */
  zapAngleDev: (35 * Math.PI) / 180,
  /** N19：分层 —— 外圈柔光 = 内芯宽 × 1.6；有 plasmaCore 时外圈更亮 */
  zapHaloMul: 1.6,
  zapHaloAlpha: 0.22,
  zapHaloAlphaCore: 0.32,
  /** N19：内芯 1px；有 plasmaCore 时 2px 亮白 */
  zapCoreW: STROKE.line,
  zapCoreWPlasma: STROKE.bold,
  /** N19：分裂小弹的短电弧段数（3~4 段） */
  zapSplitSegMin: 3,
  zapSplitSegMax: 4,
  /** N19：分裂瞬间原点的电花 / 弹跳跳点的电花（px） */
  zapSparkSplit: 2,
  zapSparkBounce: 4,
  /** 整条每 192ms 相位跳变一次（和 24ms 重采样叠加） */
  zapGustEveryMs: 192,
  /** 浆：4px 团块 + 2~3 个更小的伴随点，边缘呼吸 */
  plasmaRadius: 4,
  plasmaCompanions: 2,
  plasmaCompanionR: 1.4,
  plasmaOrbit: 1.55,
  plasmaBreath: 0.09,
  plasmaTrailPuffs: 3,
} as const

/**
 * N24 · 塔身等级外观（T9.9.0-B）
 *
 * 结构（不是单纯换色）：
 *   1 单层菱形基座 · 2 基座 + 外圈细环 · 3 基座 + 双环反向慢转 · 4 再加四角短刻线 + 3s 走点
 * 5/6 没有新结构，沿用 4 的结构；颜色仍由 `levelColor` 给（有 5/6 就照画）。
 * 所有尺寸相对塔身半宽 s；颜色一律不写死，只取 `levelColor`。
 */
const LEVEL_LOOK = {
  /**
   * 4.4s 一次呼吸。T9.9.6（Terry：「塔周遭特效变淡，有点抢视线」）：
   * 呼吸幅度 ±0.12 → ±0.06，周期不变 —— 平时是"安静的标识"。
   */
  breathePeriod: 4.4,
  breatheAmp: 0.06,
  /** 双环反向慢转：外 12s、内 18s */
  outerSpinPeriod: 12,
  innerSpinPeriod: 18,
  /** T9.9.6：等级环整体不透明度 ×0.6（升级瞬间的 brighten 不乘） */
  ringAlphaMul: 0.6,
  /**
   * T9.9.6：Lv4 的"沿环游走的亮点"平时不再画。
   * 只在升级后 2s 内出现 3 次，每次约 0.22s。
   */
  dotQuietAfter: 2,
  dotFlashCount: 3,
  dotFlashGap: 0.6,
  dotFlashDur: 0.22,
  /** 升级换结构：旧结构 160ms 淡出、新结构 220ms 从 0.86 放大到 1 */
  growOut: 0.16,
  growIn: 0.22,
  growFrom: 0.86,
  /** Lv1 的白压到 0.75 亮度 */
  dim1: 0.75,
  /** 双环每圈切 3 段，留 0.55rad 缺口，转动才看得见 */
  ringSegments: 3,
  ringGap: 0.55,
  /** 环半径（× s） */
  l2Ring: 1.42,
  l3Outer: 1.52,
  l3Inner: 1.22,
  /** Lv4 四角短刻线：从菱形顶点往外一小截 */
  tickInner: 1.02,
  tickOuter: 1.2,
  /** 换结构那一瞬描边亮一档 */
  brighten: 0.18,
} as const

/** 1–4 级线宽（px）；5/6 沿用 4 */
const LEVEL_LINE = [STROKE.line, STROKE.mid, STROKE.midPlus, STROKE.bold] as const

/**
 * T9.9.5 · 序锚等级外观
 *
 * 等级越高，锚本体越"大"：1.00 / 1.08 / 1.16 / 1.24。
 * 结构逐级叠加（不是只换颜色）：
 *   Lv1 双菱形 + 中心点
 *   Lv2 + 四顶点短刻线 + 中心细方框
 *   Lv3 + 外圈方框（1.6 格，顺转 20s）+ 贯穿十字线
 *   Lv4 + 第二层方框（1.9 格，反转 26s）+ 四向延伸臂 + 中心核呼吸发光
 * 5/6 沿用 Lv4 结构（颜色照 `levelColor` 给）。
 * 所有框 / 环一律方形或菱形，绝不画圆。
 */
const ANCHOR_LOOK = {
  breathePeriod: 1.6,
  sizeMul: [1, 1.08, 1.16, 1.24] as const,
  /** 外圈方框：边长（格）与顺转周期（秒） */
  outerFrame: 1.6,
  outerSpin: 20,
  /** 第二层方框：边长（格）与反转周期（秒） */
  innerFrame: 1.9,
  innerSpin: 26,
  /**
   * T9.9.6（Terry：「序锚周遭特效变淡」）：两层方框不透明度 ×0.55、
   * 线宽 1px → 0.75px；旋转保留（那是"活着"的提示）。
   */
  frameAlphaMul: 0.55,
  frameLine: 0.75,
  /** T9.9.6：延伸臂不透明度 ×0.6；末端方点常亮（原来也没有呼吸） */
  armAlphaMul: 0.6,
  /** T9.9.6：中心核保留呼吸，幅度 ×0.7 */
  coreBreathMul: 0.7,
  /** Lv2 四顶点短刻线长度（px） */
  tickLen: 6,
  /** Lv4 每边中点伸出的延伸臂长度 / 末端方点（px） */
  armLen: 10,
  armDot: 1.5,
  /** Lv4 中心核呼吸发光周期（秒） */
  corePeriod: 1.3,
  /** 升级换结构：旧外观 180ms 淡出，新外观 320ms 从 0.94 放大到 1 */
  growOut: 0.18,
  growIn: 0.32,
} as const

/**
 * T9.9.5 · 升级演出时间轴（秒），按**新等级**分三档递进。
 *
 * 序锚：Lv2 700ms / Lv3 900ms / Lv4 1200ms；顿帧 90 / 120 / 150ms。
 * 塔：  420 / 560 / 700ms；顿帧 50 / 70 / 90ms（局部版，不闪全屏）。
 *
 * T9.9.6（Terry：「塔的特效和序锚不要除了规模完全一样，种类多样些」）：
 * 序锚保留"锚定世界"的仪式（光柱 / 全屏色洗 / 慢镜 / 电弧 / 余波）；
 * 塔改走"机械装配"语法（装甲扣合 / 环向内收 / 螺栓跳点 / 塔心过曝），
 * 见 `TOWER_UP` 与 `drawTowerUpFx`。
 *
 * 震屏幅度仍取 HIT_FEEDBACK 重/中档（3.5 / 1.5），衰减沿用现有 shakeT 的线性曲线。
 */
const UPGRADE_LOOK = {
  /** 索引 = tier - 1（tier 由新等级裁到 1..4） */
  anchorDur: [0.7, 0.9, 1.2, 1.2] as const,
  anchorStop: [0.09, 0.12, 0.15, 0.15] as const,
  towerDur: [0.42, 0.56, 0.7, 0.7] as const,
  towerStop: [0.05, 0.07, 0.09, 0.09] as const,
  /** 序锚冲击框起点边长（格） */
  frameStartCells: 0.8,
  /** 序锚冲击框最大边长 = 视口世界对角线 × 该比例（按档递进） */
  anchorFrameView: [0.7, 0.7, 0.82, 0.9] as const,
  /** 光柱：序锚宽 1.2 格直到屏幕顶（塔不再用光柱） */
  anchorPillarWidth: 1.2,
  pillarAlpha: 0.55,
  /** Lv2 / Lv3 / Lv4 的本体爆闪时长 */
  burst: [0.1, 0.12, 0.14, 0.14] as const,
  /** 序锚升级的震屏窗口 */
  shakeFrom: 0.04,
  shakeTo: 0.42,
  screenPulse: 0.56,
  /** Lv4：慢镜 0.35s 内 0.35 → 1（只缩表现层时钟，不碰 state.time） */
  slowDur: 0.35,
  slowFrom: 0.35,
  /** Lv4：余波细方框 600ms 缓慢外扩 */
  afterFrom: 0.6,
  afterDur: 0.6,
  afterFromCells: 1.2,
  afterToCells: 3.2,
  /** 三档粒子数（序锚：20 / 26 / 32；塔改装配语法，不再上飘粒子） */
  anchorParticles: [20, 26, 32, 32] as const,
  /** 同帧多座塔升级（/god）时最多保留几条演出 */
  maxActive: 24,
} as const

/**
 * T9.9.6 · 塔升级的「机械 / 装配」语法（和序锚的宏大仪式彻底分家）。
 *
 * 时间轴（以 Lv4 = 700ms 为例）：
 *   0–640ms   装甲片 8 块从上下左右向内扣合，每块 60ms 错开；
 *             落位瞬间 1px 白边闪一下（100ms）
 *   40–660ms  1/2/3 道方框从 2.2 格外向内收到塔身边长，越收越亮后消失
 *   100–380ms 3/5/7 个 1.5px 小方点沿塔身边框顺时针跳（每跳 40ms），
 *             跳完四角亮起并保持 160ms
 *   580–700ms 塔心一颗白点过曝（半径 4 屏幕 px）
 *
 * 全部方形、颜色只取 `levelColor`；不用光柱、不铺全屏色、不上飘粒子。
 */
const TOWER_UP = {
  /** 索引 = tier - 1 */
  plateCount: [4, 6, 8] as const,
  plateStagger: 0.06,
  plateStartCells: 1.55,
  plateSizeCells: 0.15,
  plateFlash: 0.1,
  /** 内收方框 */
  ringCount: [1, 2, 3] as const,
  ringFromCells: 2.2,
  ringLife: 0.34,
  ringStart: 0.04,
  ringStagger: 0.1,
  /** 螺栓跳点 */
  boltCount: [3, 5, 7] as const,
  boltStart: 0.1,
  boltStep: 0.04,
  boltHold: 0.16,
  boltSize: 1.5,
  /** 塔心过曝：最后 120ms */
  heartDur: 0.12,
  heartPx: 4,
} as const

/** N24/T9.9.5：一次升级演出的运行时状态（由 `levelUp` 事件创建，不轮询等级） */
interface LevelUpFx {
  x: number
  y: number
  /** 新等级 */
  level: number
  fromLevel: number
  /** 演出档位 = 新等级裁到 1..4 */
  tier: number
  color: string
  anchor: boolean
  /** 已经过的秒数 */
  t: number
  dur: number
  /** 震屏只触发一次 */
  shook: boolean
  /** 粒子 / 电弧的确定性种子（不用 Math.random，画面可复现） */
  seed: number
}

/** N24：塔身换结构动画（旧结构淡出 / 新结构放大） */
interface TowerGrow {
  t: number
  fromLevel: number
  level: number
}

/** T9.9.5：序锚换结构动画（与塔同语法） */
interface AnchorGrow {
  t: number
  fromLevel: number
  level: number
}

/**
 * N07 · 装填节奏可视化
 *
 * 玩家要能**看着塔就知道还要等多久**，且**不出任何数字条 / 进度条 / 百分比**
 * （铁律：状态画在世界里，不画抽象条）。全部只读 `tower.cooldown` 与
 * `tower.stats.interval`（连发时再乘 `n × (1 + reload)`，与 sim 的写入口径一致），
 * 不写回任何模拟字段。
 *
 * 手法按**动力根件**（`tower.assemble.roots.power`）分五类：
 *   · 弦类     —— 弦从松弛逐渐拉成弓形，满弦绷一线高光
 *   · 风箱     —— 侧面 3 道气纹从散乱收拢成一条，口部点亮
 *   · 磁轨/能量 —— 两轨之间的充能段从炮口向尾部点亮，满轨末端过曝
 *   · 绞盘/配重 —— 摇臂随冷却转动，到位前 1px 回弹（"咯"一下）
 *   · 塔心     —— 一个小点按冷却周期呼吸，冷却结束最亮
 *
 * 下面所有尺寸都相对塔身半宽 `s`，线宽只取 STROKE，颜色只取 PAL；
 * 循环里不 `new` 对象、不 `Math.random()`（"咯"的回弹用 k 的解析曲线）。
 */
type ReloadTell = 'string' | 'bellows' | 'rail' | 'winch' | 'heart'

/** 动力根件名 → 手法。表里没有的根件（含未装配）一律走塔心呼吸。 */
const RELOAD_TELL_BY_POWER: Record<string, ReloadTell> = {
  制式长弦: 'string',
  训练皮筋: 'string',
  反曲: 'string',
  拉弦器: 'string',
  气压风箱: 'bellows',
  磁轨加速器: 'rail',
  高压激光束: 'rail',
  扭力绞盘: 'winch',
  配重抛臂: 'winch',
  投石机: 'winch',
}

/** 件 id → 件名。模块加载时建一次，绘制循环里只查表（不分配）。 */
const POWER_NAME_BY_ID = new Map(PARTS6.parts.map((p) => [p.id, p.name]))

/** 风向/磁轨/摇臂各自的几何参数（相对塔身半宽 s） */
const RELOAD_LOOK = {
  /** 弦：两侧弓梢，弦背中点最远拉到 -1.2s */
  stringTipX: 0.28,
  stringTipY: 0.92,
  stringSlack: 0.18,
  stringDraw: 1.2,
  /** 弦绷紧后高光从 k=0.62 开始出现 */
  stringGlowFrom: 0.62,
  /** 风箱：3 道气纹的起始侧偏（× 收拢前最大间距） */
  bellowsSpread: 0.46,
  bellowsOffsets: [1, -0.72, 0.34] as const,
  bellowsWobble: [0.55, -0.4, 0.22] as const,
  bellowsFrom: -0.5,
  bellowsTo: 1.06,
  /** 磁轨：四条充能段从口部往尾部逐条点亮 */
  railY: 0.34,
  railFrom: -0.72,
  railSegments: 4,
  railSegGap: 0.08,
  /** 绞盘：摇臂从后上转到前上，到位前 1px 回弹 */
  winchPivotX: -0.34,
  winchLen: 0.78,
  winchFrom: -2.35,
  winchTo: -0.62,
  winchClickFrom: 0.9,
  winchClickPx: 1,
  /** 塔心：亮度幅度 0.4，呼吸一个完整周期 = 一次冷却 */
  heartAlphaBase: 0.5,
  heartAlphaAmp: 0.4,
  heartRadius: 0.1,
  heartRadiusAmp: 0.07,
} as const

/** 当前塔的装填进度：0 = 刚开火，1 = 冷却结束 / 可开火。只读。 */
function reloadProgressOf(t: Tower): number {
  if (!(t.cooldown > 0)) return 1
  const interval = t.stats.interval
  if (!(interval > 0)) return 1
  // 与 sim.updateTowers 的写入口径一致：连发整轮装填 = interval × n × (1 + reload)
  const burst = t.mech.burst
  const n = burst ? Math.max(2, Math.floor(burst.n ?? 2)) : 1
  const cdMax = interval * n * (1 + (burst?.reload ?? 0))
  return Math.max(0, Math.min(1, 1 - t.cooldown / Math.max(cdMax, 1e-6)))
}

/** 动力根件 → 手法（只查 id / 表，不分配） */
function reloadTellOf(t: Tower): ReloadTell {
  const id = t.assemble?.roots.power
  if (!id) return 'heart'
  const name = POWER_NAME_BY_ID.get(id)
  return (name && RELOAD_TELL_BY_POWER[name]) || 'heart'
}

interface ArrowLook {
  /** 整体长度倍率（穿透 ×0.85 / 分裂 ×0.72） */
  lenScale: number
  /** 杆宽倍率（件自身的 widthMul + 重/裂/追档位） */
  wScale: number
  /** 整体亮度倍率（穿透 ×0.85） */
  alpha: number
  style: ProjectileStyle
  /** 拖尾长度（px），封顶 8 */
  trail: number
  /** 追箭：头后短残影 */
  ghost: boolean
  /** 裂箭：箭头斜叉 */
  fork: boolean
}

type EnemyOutline = { radius: number; wobble: number; core: string; crop: number; points: readonly [number, number][] }
type BodyAtlasPage = {
  layer: CanvasRenderingContext2D
  owners: (EnemyOutline | undefined)[]
  dirty: boolean
  pending: boolean
  publishAt: number
  snapshot?: { bitmap: ImageBitmap; owners: (EnemyOutline | undefined)[] }
}

// Two atlas pages, each 16 × 32 slots. Cache the flat body and core together; stateful effects stay live.
const BODY_ATLAS_CELL = 64
const BODY_ATLAS_COLS = 16
const BODY_ATLAS_ROWS = 32
const BODY_ATLAS_PAGE = BODY_ATLAS_COLS * BODY_ATLAS_ROWS
const BODY_ATLAS_CAPACITY = BODY_ATLAS_PAGE * 2
const BODY_ATLAS_SCALE = 2
const BODY_ATLAS_HALF = BODY_ATLAS_CELL / (2 * BODY_ATLAS_SCALE)
const BODY_ATLAS_MAX_NEW = 32
const BODY_ATLAS_MIN_ENEMIES = 320
const CROWD_ATLAS_VARIANTS = 64
const CROWD_ATLAS_SIDE = 8
const CROWD_ATLAS_MAX_STYLES = 16

type EnemyViewport = { left: number; top: number; right: number; bottom: number }

function enemyOutlinePoints(radius: number, wobble: number): [number, number][] {
  const points: [number, number][] = []
  const spin = wobble * 0.12
  for (let k = 0; k < 5; k++) {
    const angle = (k / 5) * Math.PI * 2 + spin
    const r = radius * (0.84 + 0.16 * Math.sin(angle * 2.7 + wobble))
    points.push([Math.cos(angle) * r, Math.sin(angle) * r])
  }
  return points
}

function enemyBodyCanUseAtlas(e: Enemy): boolean {
  return e.behavior !== 'runner' && e.behavior !== 'bloodthirsty' && e.defense <= 0 &&
    e.slowT <= 0 && e.hitFlash <= 0 && e.squashT <= 0 && e.radius < BODY_ATLAS_HALF - 1
}

/** Read current positions, not the last reached path node or a scheduled spawn. */
export function collectOccupiedEntries(state: GameState, occupied: Set<number>): void {
  occupied.clear()
  if (!state.spawns.length) return
  for (const e of state.enemies) {
    const x = Math.floor(e.x / state.cell), y = Math.floor(e.y / state.cell)
    if (e.hp <= 0 || x < 0 || x >= state.cols || y < 0 || y >= state.rows) continue
    const i = y * state.cols + x
    if (state.tiles[i] === TILE_SPAWN) {
      occupied.add(i)
      // Several enemies may occupy the same tile.
    }
  }
}

export class Renderer {
  private readonly occupiedEntries = new Set<number>()
  /**
   * T11α-e：上一帧真正按 `oreArt` 画过的格子。
   * 只给验收脚本读（证明"画布确实按手绘图在画"），不参与绘制决策。
   */
  lastOreArtCells: number[] = []
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private cssW = 0
  private cssH = 0
  private dpr = 1
  private terrain: {
    canvas: HTMLCanvasElement
    state: GameState
    ground: GameState['baseField']
    tiles: GameState['tiles']
    dirt: GameState['dirt']
    art: GameState['oreArt']
    x: number
    y: number
    scale: number
    dpr: number
    pad: number
    grid: boolean
    oreCells: number[]
  } | null = null
  private marks: FxMark[] = []
  private damageLabels: DamageLabel[] = []
  private enemyOutlines = new WeakMap<Enemy, EnemyOutline>()
  private bodyAtlas: (BodyAtlasPage | undefined)[] = []
  private atlasPrepareAt = 0
  private crowdAtlases = new Map<string, CrowdSpriteAtlas>()
  private crowdBatch: CrowdBatch | null | undefined
  private last: number | null = null
  /** 54 号 V2：命中震屏剩余秒数（N05 起三档都走表） */
  private shakeT = 0
  /** N05：当前这次震屏的总时长与幅度 —— 由 HIT_FEEDBACK 表写入 */
  private shakeDur = 0.18
  private shakeAmp = 0
  private readonly reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  /** N05：渲染侧顿帧冷却（秒），避免满屏命中把模拟按停 */
  private hitStopCd = 0
  /** 58 号 M-77：已经画过的最大弹丸 id —— 用来发现"这一帧刚裂出来的小箭" */
  private seenProjMax = -1
  /**
   * N19：最近 250ms 见过的电弧弹位置。
   * 穿透 / 弹跳的 fx 由 sim 推，弹丸可能在命中同一帧就被删掉 ——
   * 靠这个窗口认「这一下是不是电流打的」，从而决定画电弧残段还是普通贯穿孔。
   */
  private arcSeen: { x: number; y: number; t: number }[] = []
  /** N24：升级演出（序锚全屏 / 塔局部），只由 levelUp 事件创建 */
  private upFx: LevelUpFx[] = []
  /** T9.9.5：演出种子序号 */
  private upFxSeq = 0
  /** N24：塔身换结构动画，键 = tower.id */
  private towerGrow = new Map<number, TowerGrow>()
  /** T9.9.5：序锚换结构动画 */
  private anchorGrow: AnchorGrow | null = null
  /** T9.9.5：Lv4 慢镜剩余真实秒数（只缩表现层，不改 state.time） */
  private slowMoT = 0
  /** N24：等级色缓存（levelColor 会分配对象，不能每帧每塔调） */
  private levelColorCache = new Map<number, string>()

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D 不可用')
    this.ctx = ctx
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW
    this.cssH = cssH
    this.dpr = Math.min(dpr, 2)
    this.canvas.width = Math.max(1, Math.round(cssW * this.dpr))
    this.canvas.height = Math.max(1, Math.round(cssH * this.dpr))
  }

  reset(): void {
    this.terrain = null
    this.releaseBodyAtlas()
    this.marks = []
    this.damageLabels.length = 0
    this.last = null
    this.shakeT = 0
    this.shakeDur = 0.18
    this.shakeAmp = 0
    this.hitStopCd = 0
    this.seenProjMax = -1
    this.arcSeen = []
    this.upFx = []
    this.upFxSeq = 0
    this.towerGrow.clear()
    this.anchorGrow = null
    this.slowMoT = 0
    this.levelColorCache.clear()
  }

  releaseBodyAtlas(): void {
    for (const page of this.bodyAtlas) page?.snapshot?.bitmap.close()
    this.bodyAtlas = []
    this.atlasPrepareAt = 0
    for (const atlas of this.crowdAtlases.values()) atlas.bitmap?.close()
    this.crowdAtlases.clear()
    this.crowdBatch?.clearTextures()
  }

  get viewport(): { w: number; h: number } {
    return { w: this.cssW, h: this.cssH }
  }

  draw(state: GameState, view: ViewState, nowMs: number): void {
    const ctx = this.ctx
    const now = nowMs / 1000
    const dt = this.last === null ? 1 / 60 : Math.min(0.05, Math.max(0, now - this.last))
    this.last = now
    const cam = view.camera

    // N05：顿帧冷却按真实时间走（和屏震/粒子同一条时钟）
    this.hitStopCd = Math.max(0, this.hitStopCd - dt)
    // N19：先记下电弧弹的位置，再消费 fx（fx 里要判断「这次命中是不是电流打的」）
    this.trackArcProjectiles(state, nowMs)
    this.consumeDamageNumbers(state, cam.scale, nowMs)
    this.consumeFx(state)
    // T9.9.5：Lv4 慢镜 —— 只缩**表现层**时钟（特效推进），模拟照常走。
    // 缩放从 0.35 在 0.35s 内回到 1；state.time 一个字都不碰。
    const slowK =
      this.slowMoT > 0
        ? UPGRADE_LOOK.slowFrom +
          (1 - UPGRADE_LOOK.slowFrom) * (1 - this.slowMoT / UPGRADE_LOOK.slowDur)
        : 1
    this.slowMoT = Math.max(0, this.slowMoT - dt)
    this.stepLevelFx(dt * slowK)
    this.stepMarks(dt)

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // 54 号 V2：震屏 —— N05 起幅度/衰减都从 HIT_FEEDBACK 表取（轻/中/重三档）
    this.shakeT = Math.max(0, this.shakeT - dt)
    ctx.save()
    ctx.translate(cam.x, cam.y)
    ctx.scale(cam.scale, cam.scale)
    let shakeX = 0
    let shakeY = 0
    if (this.shakeT > 0 && !this.reducedMotion?.matches) {
      const k = this.shakeDur > 0 ? Math.min(1, this.shakeT / this.shakeDur) : 1
      const amp = this.shakeAmp * k
      shakeX = Math.sin(now * 97) * amp
      shakeY = Math.cos(now * 83) * amp
      ctx.translate(shakeX, shakeY)
    }

    this.drawTerrain(ctx, state, view, shakeX, shakeY)
    this.drawDecals(ctx, state, dt)
    this.drawOil(ctx,state)
    // T10.1：移动线必须压在所有地块图层之上（污浊 / 路面 / 墙都盖不住它）。
    // 以前它排在 drawDirt 前面，铺一层污浊就整条看不见、也点不中。
    this.drawEditorPaths(ctx, state, view)
    this.drawAnchor(ctx, state, now)
    this.drawSpawns(ctx, state)
    this.drawHover(ctx, state, view)
    this.drawTowers(ctx, state, view, now)
    const left = -cam.x / cam.scale - shakeX
    const top = -cam.y / cam.scale - shakeY
    this.drawEnemies(ctx, state, now, cam.scale * this.dpr, {
      left, top, right: left + this.cssW / cam.scale, bottom: top + this.cssH / cam.scale,
    })
    this.drawDebugPaths(ctx, state, view)
    this.drawProjectiles(ctx, state, now)
    this.drawFuses(ctx, state)
    this.drawMarks(ctx)
    this.drawLevelUpWorld(ctx, state, view)
    this.drawBreath(ctx, state)
    this.drawEditorGhost(ctx, state, view)
    this.drawBlocks(ctx, state, view)
    this.drawCellLabel(ctx, state, view)
    this.drawDamageNumbers(ctx, cam.scale, nowMs)

    ctx.restore()
    this.drawScreenFx(ctx, state, now, cam)
  }

  /** 震屏时平移带边距的地形位图，动态元素仍用同一个世界变换绘制。 */
  private drawTerrain(
    ctx: CanvasRenderingContext2D, state: GameState, view: ViewState, shakeX: number, shakeY: number,
  ): void {
    // 草稿可原地编辑。正式地图用地形引用失效，放塔不会让位图失效。
    const cached = view.editor ? null : this.getTerrain(state, view)
    ctx.save()
    ctx.resetTransform()
    if (cached) {
      this.lastOreArtCells = cached.oreCells
      const worldToDevice = view.camera.scale * this.dpr
      ctx.drawImage(cached.canvas, shakeX * worldToDevice - cached.pad, shakeY * worldToDevice - cached.pad)
    } else {
      ctx.fillStyle = BG
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    }
    ctx.restore()
    if (!cached) this.paintTerrain(ctx, state, view)
  }

  private getTerrain(state: GameState, view: ViewState) {
    const { x, y, scale } = view.camera
    // 多一像素留给亚像素采样，视口边缘不会露出缓存裁切线。
    const pad = Math.ceil(MAX_TERRAIN_SHAKE * scale * this.dpr) + 1
    const width = this.canvas.width + 2 * pad
    const height = this.canvas.height + 2 * pad
    const cached = this.terrain
    if (cached && cached.state === state && cached.ground === state.baseField && cached.tiles === state.tiles &&
        cached.dirt === state.dirt && cached.art === state.oreArt && cached.x === x && cached.y === y &&
        cached.scale === scale && cached.dpr === this.dpr && cached.grid === view.showGrid &&
        cached.canvas.width === width && cached.canvas.height === height) return cached

    // 只缓存视口像素；地图变大时不会分配一张全图尺寸的位图。
    const canvas = cached?.canvas ?? document.createElement('canvas')
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const layer = canvas.getContext('2d', { alpha: false })
    if (!layer) return null
    layer.resetTransform()
    layer.fillStyle = BG
    layer.fillRect(0, 0, width, height)
    layer.setTransform(this.dpr, 0, 0, this.dpr, pad, pad)
    layer.translate(x, y)
    layer.scale(scale, scale)
    this.paintTerrain(layer, state, view)
    return this.terrain = {
      canvas, state, ground: state.baseField, tiles: state.tiles, dirt: state.dirt, art: state.oreArt,
      x, y, scale, dpr: this.dpr, pad, grid: view.showGrid, oreCells: this.lastOreArtCells,
    }
  }

  private paintTerrain(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    this.drawTiles(ctx, state, view)
    this.drawGrid(ctx, state, view, view.camera.scale >= 0.7)
    this.drawDirt(ctx, state)
  }

  // ------------------------------------------------------------ 5×5 区块

  /** 按住 Ctrl / Alt：沿视口铺 5×5 区块（含地图外），标区块坐标/范围与鼠标格坐标 */
  private drawBlocks(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    if (!view.editor || !view.editor.blocks) return
    const cell = state.cell
    const B = 5
    const cam = view.camera
    const ox = view.editor.ox
    const oy = view.editor.oy
    const vw = this.cssW / cam.scale
    const vh = this.cssH / cam.scale
    const wx0 = -cam.x / cam.scale
    const wy0 = -cam.y / cam.scale
    const g = view.editor.ghost
    const gbx = g ? Math.floor((g.x + ox) / B) : null
    const gby = g ? Math.floor((g.y + oy) / B) : null

    const sbx0 = Math.floor((wx0 / cell + ox) / B)
    const sby0 = Math.floor((wy0 / cell + oy) / B)
    const sbx1 = Math.ceil(((wx0 + vw) / cell + ox) / B)
    const sby1 = Math.ceil(((wy0 + vh) / cell + oy) / B)

    const bw = B * cell
    const size = Math.max(6, Math.min(10, Math.round(cell * 0.24)))
    ctx.font = `${size}px ui-monospace, Consolas, monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (let sby = sby0; sby <= sby1; sby++) {
      for (let sbx = sbx0; sbx <= sbx1; sbx++) {
        const bx = sbx * B
        const by = sby * B
        const wx = (bx - ox) * cell
        const wy = (by - oy) * cell
        const hot = gbx === sbx && gby === sby
        ctx.strokeStyle = hot ? rgba(ORDER, 0.85) : rgba(ORDER, 0.2)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(wx + 0.5, wy + 0.5, bw - 1, bw - 1)
        ctx.fillStyle = hot ? ORDER : rgba(ORDER, 0.55)
        ctx.fillText(`${bx},${by}`, wx + 3, wy + 2)
        ctx.fillStyle = hot ? rgba(ORDER, 0.75) : rgba(PAL.text, 0.32)
        ctx.fillText(`${bx}-${bx + B - 1} / ${by}-${by + B - 1}`, wx + 3, wy + 2 + size + 1)
      }
    }

    // 整条坐标轴：显示坐标 0 在 (0 - ox) 格
    const ax = (0 - ox) * cell
    const ay = (0 - oy) * cell
    ctx.strokeStyle = rgba(ORDER, 0.5)
    ctx.lineWidth = STROKE.line
    if (ax >= wx0 && ax <= wx0 + vw) {
      ctx.beginPath()
      ctx.moveTo(ax + 0.5, wy0)
      ctx.lineTo(ax + 0.5, wy0 + vh)
      ctx.stroke()
    }
    if (ay >= wy0 && ay <= wy0 + vh) {
      ctx.beginPath()
      ctx.moveTo(wx0, ay + 0.5)
      ctx.lineTo(wx0 + vw, ay + 0.5)
      ctx.stroke()
    }
    // 四个象限（按符号标，避免 y 轴朝下的歧义）
    if (ax >= wx0 - 4 * cell && ax <= wx0 + vw + 4 * cell && ay >= wy0 - 4 * cell && ay <= wy0 + vh + 4 * cell) {
      const qs = Math.max(9, Math.min(13, Math.round(cell * 0.32)))
      ctx.font = `${qs}px ui-monospace, Consolas, monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = rgba(ORDER, 0.4)
      const d = cell * 3
      ctx.fillText('+x -y', ax + d, ay - d)
      ctx.fillText('-x -y', ax - d, ay - d)
      ctx.fillText('-x +y', ax - d, ay + d)
      ctx.fillText('+x +y', ax + d, ay + d)
      ctx.fillStyle = rgba(ORDER, 0.7)
      ctx.fillText('0', ax + 6, ay - 6)
    }
  }

  // ------------------------------------------------------------ 地块

  /**
   * 地块底色与纹理。
   *
   * **纹理是画在格子里的图案，跟格子一起等比例缩放** —— 就像格子上的花纹，
   * 格子变小，花纹同比变小，不多不少。
   *
   * 所以这里的所有纹理尺寸都写成**格子尺寸的比例**（而不是屏幕像素）：
   *   · 碎石点：直径 = 格宽的 1/12，位置也在格内按比例分布
   *   · 墙的叉：两条完整对角线，线宽 = 格宽的 1/24
   *   · 点数恒定 4 个 —— 不因为缩小就少画（少画会看着像"纹理被删了"）
   *
   * 之前试过两种"自作聪明"的做法，都不对：
   *   1. 缩小就整段不画 → 纹理直接消失
   *   2. 按 1/scale 把点放大补偿 → 点不跟着格子缩，看起来比格子还粗
   * 现在是纯等比：画布在 ctx.scale 下缩放，纹理自然同比缩小。
   */
  private drawTiles(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    void view
    const cell = state.cell
    // 纹理尺寸全部按格子比例算（世界坐标）→ 跟着格子等比缩放
    const dot = Math.max(2, cell / 12)
    const dotMargin = cell * 0.08
    const dotRoom = cell - dotMargin * 2 - dot
    const wallLine = Math.max(STROKE.line, cell / 24)
    const artMap = oreArtMapOf(view.editor, state)
    this.lastOreArtCells = []
    for (let i = 0; i < state.tiles.length; i++) {
      const tile = state.tiles[i]
      if (tile === TILE_EMPTY) continue
      const x = (i % state.cols) * cell
      const y = Math.floor(i / state.cols) * cell
      if (tile === TILE_PATH || tile === TILE_SPAWN || tile === TILE_ANCHOR) {
        ctx.fillStyle = PATH
        ctx.fillRect(x, y, cell, cell)
        // A stamped plate with two joint marks; keep the lane centre clear for units.
        ctx.fillStyle = PATH_DOT
        // Two offset registration marks leave the centre legible under a crowd.
        const hair = Math.max(0.6, cell / 42)
        ctx.fillRect(x + cell * .10, y + cell * .13, cell * .29, hair)
        ctx.fillRect(x + cell * .10, y + cell * .13, hair, cell * .14)
        ctx.fillRect(x + cell * .65, y + cell * .82, cell * .23, hair)
        ctx.fillRect(x + cell * .84, y + cell * .75, hair, cell * .08)
      } else if (tile === TILE_ORE || tile === TILE_VEIN) {
        // T11α：灰底（沿用普通地块）→ 序青纹样。矿产 = 点，矿脉 = 横向层理。
        // T11α-f：这一格如果手绘过，就只按手绘格块画；没画过才走程序生成。
        // 两条路都走 drawOreBlocks：同样 3px 小格、同样透明度，长相完全一致。
        // 纹样只画在格子里，且 drawTiles 在 drawTowers 之前 → 塔永远压在上面。
        ctx.fillStyle = NORMAL
        ctx.fillRect(x, y, cell, cell)
        const cx = i % state.cols
        const cy = Math.floor(i / state.cols)
        const art = artMap?.[String(i)]
        if (art && art.length > 0) {
          const style = tile === TILE_ORE ? ORE_PATTERN.common : ORE_PATTERN.vein
          this.lastOreArtCells.push(i)
          drawOreBlocks(ctx, x, y, cell, art, style.color, ORE_ART_ALPHA)
        } else if (tile === TILE_ORE) {
          // 和路面同款撒点，位置用格坐标做种子（同一格每帧一样，不闪）
          const style = ORE_PATTERN.common
          const rnd = mulberry32(6151 + cx * 131 + cy * 977)
          ctx.fillStyle = rgba(style.color, style.alpha)
          for (let k = 0; k < 5; k++) {
            const px = x + dotMargin + rnd() * dotRoom
            const py = y + dotMargin + rnd() * dotRoom
            ctx.fillRect(Math.round(px), Math.round(py), dot, dot)
          }
        } else {
          // 矿脉：粗横线格块，结构由 orePatternOfTile 决定（纯函数、可测）。
          const style = ORE_PATTERN.vein
          drawOreBlocks(ctx, x, y, cell, oreBlocksOf(cx, cy), style.color, ORE_ART_ALPHA)
        }
      } else if (tile === TILE_WALL) {
        ctx.fillStyle = WALL_FILL
        ctx.fillRect(x, y, cell, cell)
        // 纹理：一个叉（始终两条完整对角线）
        if (cell >= 12) {
          const pad = Math.max(3, cell * 0.24)
          ctx.strokeStyle = WALL_LINE
          ctx.lineWidth = wallLine
          ctx.beginPath()
          ctx.moveTo(x + pad, y + pad)
          ctx.lineTo(x + cell - pad, y + cell - pad)
          ctx.moveTo(x + cell - pad, y + pad)
          ctx.lineTo(x + pad, y + cell - pad)
          ctx.stroke()
        }
      } else {
        ctx.fillStyle = NORMAL
        ctx.fillRect(x, y, cell, cell)
      }
    }
  }

  /**
   * 格子边框。
   *
   * 以前 `scale < 0.7` 就整段不画 —— 缩小后连**地块的边界**都没了，
   * 路面和普通地块糊成一片（用户报"缩小后图块纹理消失"）。
   * 现在始终画：最小的 0.5 倍缩放下格子仍有 18px，边框不会糊。
   */
  private drawGrid(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState, detail: boolean): void {
    void detail
    if (!view.showGrid) return
    const cell = state.cell
    ctx.strokeStyle = GRID
    // 线宽是**世界坐标**的固定值 → 跟格子一起等比例缩放。
    // （不按 1/scale 补偿：那样边框会比格子更粗，不成比例。）
    ctx.lineWidth = STROKE.line
    ctx.beginPath()
    // 只给非空地块描边：空置 = 地图之外，不能铺出一整片「网格地板」
    for (let i = 0; i < state.tiles.length; i++) {
      if (state.tiles[i] === TILE_EMPTY) continue
      const x = (i % state.cols) * cell + 0.5
      const y = Math.floor(i / state.cols) * cell + 0.5
      ctx.rect(x, y, cell - 1, cell - 1)
    }
    ctx.stroke()
  }

  private drawDirt(ctx: CanvasRenderingContext2D, state: GameState): void {
    const cell = state.cell
    for (let i = 0; i < state.dirt.length; i++) {
      const e = state.dirt[i]
      if (e <= 0.002) continue
      const cx = i % state.cols
      const cy = Math.floor(i / state.cols)
      const x = cx * cell
      const y = cy * cell
      ctx.fillStyle = DIRT_BASE
      ctx.fillRect(x, y, cell, cell)

      const rnd = mulberry32(1000 + i * 37)
      const count = 3 + Math.floor(e * 4)
      ctx.fillStyle = DIRT_SPECK
      for (let k = 0; k < count; k++) {
        const sx = x + 2 + rnd() * (cell - 4)
        const sy = y + 2 + rnd() * (cell - 4)
        const s = 1 + rnd() * 1.5
        ctx.fillRect(Math.round(sx), Math.round(sy), s, s)
      }
      // 浓的地方补两个更暗的块，压住灰底
      if (e > 0.55) {
        ctx.fillStyle = rgba(PAL.bg, 0.35)
        for (let k = 0; k < 2; k++) {
          ctx.fillRect(
            Math.round(x + 2 + hashCell(cx, cy, 40 + k) * (cell - 8)),
            Math.round(y + 2 + hashCell(cx, cy, 60 + k) * (cell - 8)),
            3,
            3,
          )
        }
      }
    }
  }

  /**
   * 54 号 V11 / N08：地面留痕。只画和褪色，不参与碰撞/存档/判定。
   *
   * 三种留痕：
   *   · 焦痕 —— 8~10 顶点的不规则焦斑 + 深色中心 + 2~3 个飞溅点，最后 1.5s 线性淡出
   *   · 霜痕 —— 3~4 条从中心放射的折线（每条 2~3 段），最后 2s 线性淡出
   *   · 弹坑 / 泼洒斑 —— 维持既有形状
   * 贯穿孔不长在地面（它开在目标身上），走 marks 的 pierceLine。
   *
   * 所有抖动都由 `hash01(x, y, i)` 定死，同一枚留痕每帧形状一致；
   * 循环里不 `new` 对象、不 `Math.random()`。
   */
  private drawDecals(ctx: CanvasRenderingContext2D, state: GameState, dt: number): void {
    if (state.decals.length === 0) return
    for (const d of state.decals) {
      // sim 的 pushDecal 仍按 V11 旧口径给焦痕 6s；N08 要求 8s。
      // 留痕不参与碰撞/存档/判定，寿命只服务画面，这里一次性补齐，不改 sim。
      if (d.kind === 'burn' && d.maxLife < DECAL.burnLife) {
        d.life += DECAL.burnLife - d.maxLife
        d.maxLife = DECAL.burnLife
      }
      const linear = Math.max(0, Math.min(1, d.life / d.maxLife))
      if (d.kind === 'crater') {
        ctx.fillStyle = rgba(PAL.crater, 0.55 * linear)
        ctx.beginPath()
        ctx.ellipse(d.x, d.y, d.r, d.r * DECAL.craterSquash, 0, 0, Math.PI * 2)
        ctx.fill()
      } else if (d.kind === 'burn') {
        this.drawBurnDecal(ctx, d)
      } else if (d.kind === 'splat') {
        // 56 V19：5 个椭圆拼成的不规则泼洒斑（不是正圆弹坑）
        ctx.fillStyle = rgba(PAL.crater, 0.6 * linear)
        for (let i = 0; i < DECAL.splatLobes; i++) {
          const ang = hash01(d.x + d.y + i * 13) * Math.PI * 2
          const dist = d.r * DECAL.splatSpread * hash01(d.x * 3 + i)
          const rr = d.r * (DECAL.splatMin + DECAL.splatVar * hash01(d.y + i * 7))
          ctx.beginPath()
          ctx.ellipse(d.x + Math.cos(ang) * dist, d.y + Math.sin(ang) * dist, rr, rr * DECAL.splatSquash, ang, 0, Math.PI * 2)
          ctx.fill()
        }
      } else {
        this.drawFrostDecal(ctx, d)
      }
    }
    for (const d of state.decals) d.life -= dt
    state.decals = state.decals.filter((d) => d.life > 0)
  }

  /** N08 焦痕：不规则焦斑（8~10 顶点）+ 更深的中心 + 边缘飞溅点。 */
  private drawBurnDecal(ctx: CanvasRenderingContext2D, d: GameState['decals'][number]): void {
    // 最后 1.5s 线性淡出；之前保持满不透明（旧实现是 life/maxLife 一路变淡）
    const a = Math.max(0, Math.min(1, d.life / DECAL.burnFade))
    const seed = d.x * 0.37 + d.y * 0.61
    const verts =
      DECAL.burnVertsMin + Math.floor(hash01(seed) * (DECAL.burnVertsMax - DECAL.burnVertsMin + 1))
    ctx.save()
    ctx.globalAlpha = a

    // 外缘：半径 4~8px 逐顶点抖动，形状每枚留痕固定
    ctx.fillStyle = rgba(PAL.burn, 0.62)
    ctx.beginPath()
    for (let i = 0; i < verts; i++) {
      const ang = (i / verts) * Math.PI * 2 + (hash01(seed + i * 2.7) - 0.5) * DECAL.burnAngleJitter
      const rr =
        DECAL.burnRMin +
        (DECAL.burnRMax - DECAL.burnRMin) * hash01(seed * 1.7 + i * 7.1)
      const x = d.x + Math.cos(ang) * rr
      const y = d.y + Math.sin(ang) * rr * DECAL.burnSquash
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fill()

    // 中心：更小、更暗的一层（同一组顶点按比例收）
    ctx.fillStyle = rgba(PAL.ink, 0.55)
    ctx.beginPath()
    for (let i = 0; i < verts; i++) {
      const ang = (i / verts) * Math.PI * 2 + (hash01(seed + i * 2.7) - 0.5) * DECAL.burnAngleJitter
      const rr =
        (DECAL.burnRMin +
          (DECAL.burnRMax - DECAL.burnRMin) * hash01(seed * 1.7 + i * 7.1)) *
        DECAL.burnCore
      const x = d.x + Math.cos(ang) * rr
      const y = d.y + Math.sin(ang) * rr * DECAL.burnSquash
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.fill()

    // 飞溅：2~3 个更小的点，落在焦斑外缘
    const splats =
      DECAL.burnSplatMin +
      Math.floor(hash01(seed * 2.3) * (DECAL.burnSplatMax - DECAL.burnSplatMin + 1))
    ctx.fillStyle = rgba(PAL.burn, 0.55)
    for (let i = 0; i < splats; i++) {
      const ang = (i / splats) * Math.PI * 2 + hash01(seed + i * 11.3) * DECAL.burnSplatArc
      // 以最大顶点半径为准，保证飞溅点落在焦斑外侧，不被斑体吞掉
      const dist =
        DECAL.burnRMax * DECAL.burnSplatDist * (0.85 + 0.3 * hash01(seed + i * 5.9))
      const rr = DECAL.burnSplatR * (0.62 + 0.68 * hash01(seed + i * 3.1))
      ctx.beginPath()
      ctx.arc(d.x + Math.cos(ang) * dist, d.y + Math.sin(ang) * dist, rr, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }

  /** N08 霜痕：3~4 条从中心放射的折线，每条 2~3 段，淡青白。 */
  private drawFrostDecal(ctx: CanvasRenderingContext2D, d: GameState['decals'][number]): void {
    // 最后 2s 线性淡出
    const a = Math.max(0, Math.min(1, d.life / DECAL.frostFade))
    const seed = d.x * 0.53 + d.y * 0.29
    const cracks =
      DECAL.frostCracksMin +
      Math.floor(hash01(seed) * (DECAL.frostCracksMax - DECAL.frostCracksMin + 1))

    ctx.save()
    ctx.globalAlpha = a
    ctx.strokeStyle = rgba(PAL.frost, 0.7)
    ctx.lineWidth = STROKE.light
    for (let i = 0; i < cracks; i++) {
      let ang = (i / cracks) * Math.PI * 2 + (hash01(seed + i * 3.3) - 0.5) * DECAL.frostSpread
      let px = d.x
      let py = d.y
      const segs =
        DECAL.frostSegMin +
        Math.floor(hash01(seed * 1.3 + i * 9.1) * (DECAL.frostSegMax - DECAL.frostSegMin + 1))
      ctx.beginPath()
      ctx.moveTo(px, py)
      for (let s = 0; s < segs; s++) {
        const len =
          DECAL.frostSegLenMin +
          (DECAL.frostSegLenMax - DECAL.frostSegLenMin) * hash01(seed + i * 13.7 + s * 4.3)
        ang += (hash01(seed * 2.1 + i * 6.7 + s * 8.9) - 0.5) * DECAL.frostBend
        px += Math.cos(ang) * len
        py += Math.sin(ang) * len
        ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
    // 中心一点更亮的冰晶
    ctx.fillStyle = rgba(PAL.orderPale, 0.85)
    ctx.fillRect(d.x - 0.5, d.y - 0.5, 1, 1)
    ctx.restore()
  }

  private drawSpawns(ctx: CanvasRenderingContext2D, state: GameState): void {
    const cell = state.cell
    collectOccupiedEntries(state, this.occupiedEntries)
    for (const s of state.spawns) {
      if (state.tiles[s] !== TILE_SPAWN) continue
      const x = (s % state.cols) * cell
      const y = Math.floor(s / state.cols) * cell
      const cx = x + cell / 2, cy = y + cell / 2
      const active = this.occupiedEntries.has(s)
      ctx.fillStyle = active ? DIRT_BASE : PAL.normal
      ctx.fillRect(x, y, cell, cell)
      ctx.strokeStyle = active ? PAL.entropyFlash : PAL.grayMid
      ctx.lineWidth = active ? STROKE.bold : STROKE.line
      ctx.strokeRect(x + 1, y + 1, cell - 2, cell - 2)
      // Same diamond as the operation map. An empty entrance is terrain, not a warning.
      const r = cell * .25
      ctx.beginPath()
      ctx.moveTo(cx, cy - r)
      ctx.lineTo(cx + r, cy)
      ctx.lineTo(cx, cy + r)
      ctx.lineTo(cx - r, cy)
      ctx.closePath()
      if (active) { ctx.fillStyle = PAL.entropy; ctx.fill() }
      ctx.stroke()
    }
  }

  /**
   * 序锚：全局唯一地标，必须一眼压过塔。
   *
   * T9.9.5（Terry：「序锚升级了怎么没有任何视效变化？这个变化应该是最大的」）：
   * 外观**按 `state.anchorLevel` 逐级长结构**，不再是一个画死的双菱形。
   * 尺寸 1.00 / 1.08 / 1.16 / 1.24；颜色一律 `levelColor`（不许写死青色）。
   * 升级瞬间由 `levelUp` 事件写 `anchorGrow`：旧外观淡出、新外观放大，再画演出。
   *
   * 底色：**就是当前路面的亮灰底**，不压暗 —— 地标感全交给图标。
   */
  private drawAnchor(ctx: CanvasRenderingContext2D, state: GameState, now: number): void {
    if (state.tiles[state.anchorCell] !== TILE_ANCHOR) return
    const cell = state.cell
    const c = cellCenterOf(state.anchorCell, state.cols, cell)
    const grow = this.anchorGrow
    // Open registration corners identify the anchor without covering its level glyph.
    const r = cell * .48, arm = cell * .13
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.strokeStyle = rgba(state.integrity <= state.maxIntegrity * .35 ? ENTROPY : ORDER, .74)
    ctx.lineWidth = STROKE.line
    ctx.beginPath()
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      ctx.moveTo(sx * (r - arm), sy * r)
      ctx.lineTo(sx * r, sy * r)
      ctx.lineTo(sx * r, sy * (r - arm))
    }
    ctx.stroke()
    ctx.restore()

    if (grow) {
      // 旧结构 180ms 淡出
      const outK = 1 - Math.min(1, grow.t / ANCHOR_LOOK.growOut)
      if (outK > 0) {
        this.drawAnchorShell(ctx, state, c, grow.fromLevel, now, outK, 1, 0, 1)
      }
      // 新结构 320ms 从 0.94 放大到 1；延伸臂同拍"长出来"
      const p = Math.min(1, grow.t / ANCHOR_LOOK.growIn)
      const ease = 1 - Math.pow(1 - p, 3)
      this.drawAnchorShell(ctx, state, c, grow.level, now, 1, 0.94 + 0.06 * ease, 1 - p, ease)
    } else {
      this.drawAnchorShell(ctx, state, c, state.anchorLevel, now, 1, 1, 0, 1)
    }

    // 血量低落时补一圈红：让"要碎了"看得见（始终是方框）
    const ratio = state.maxIntegrity > 0 ? state.integrity / state.maxIntegrity : 1
    if (ratio <= 0.35) {
      const a = (0.35 - ratio) / 0.35
      ctx.strokeStyle = rgba(ENTROPY, 0.25 + 0.45 * a)
      ctx.lineWidth = STROKE.line
      ctx.strokeRect(c.x - cell / 2 + 0.5, c.y - cell / 2 + 0.5, cell - 1, cell - 1)
    }
  }

  /**
   * T9.9.5：按等级画一次序锚外观。
   *
   * @param alpha   整体透明度（旧结构淡出用）
   * @param scale   整体缩放（换结构放大用）
   * @param brighten 升级那一瞬描边亮一档（0..1）
   * @param armGrow Lv4 四向延伸臂的生长进度（0..1）
   */
  private drawAnchorShell(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    c: { x: number; y: number },
    level: number,
    now: number,
    alpha: number,
    scale: number,
    brighten: number,
    armGrow: number,
  ): void {
    const cell = state.cell
    const tier = Math.max(1, Math.min(4, Math.floor(level)))
    const color = this.levelColorOf(state, level)
    const sizeMul = ANCHOR_LOOK.sizeMul[tier - 1]
    const breathe = 0.5 + 0.45 * (0.5 + 0.5 * Math.sin((now / ANCHOR_LOOK.breathePeriod) * Math.PI * 2))
    const glow = Math.min(1, breathe + brighten)
    const line = tier === 1 ? STROKE.strong : LEVEL_LINE[tier - 1]

    const sOuter = cell / 2 - cell * 0.083
    const sInner = cell * 0.183

    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.translate(c.x, c.y)
    ctx.scale(scale * sizeMul, scale * sizeMul)
    ctx.lineJoin = 'miter'

    // ── 外菱形：呼吸描边 + 极淡填充 ─────────────────────────────
    ctx.strokeStyle = rgba(color, glow)
    ctx.lineWidth = line
    ctx.beginPath()
    ctx.moveTo(0, -sOuter)
    ctx.lineTo(sOuter, 0)
    ctx.lineTo(0, sOuter)
    ctx.lineTo(-sOuter, 0)
    ctx.closePath()
    ctx.stroke()
    ctx.fillStyle = rgba(color, 0.08)
    ctx.fill()

    // ── 内菱形 ───────────────────────────────────────────────────
    ctx.strokeStyle = rgba(color, 0.45 + brighten * 0.4)
    ctx.lineWidth = STROKE.line
    ctx.beginPath()
    ctx.moveTo(0, -sInner)
    ctx.lineTo(sInner, 0)
    ctx.lineTo(0, sInner)
    ctx.lineTo(-sInner, 0)
    ctx.closePath()
    ctx.stroke()

    // ── Lv4：中心核呼吸发光（方层叠加，不用圆） ──────────────────
    if (tier >= 4) {
      const beat = 0.5 + 0.5 * Math.sin((now / ANCHOR_LOOK.corePeriod) * Math.PI * 2)
      // T9.9.6：保留呼吸，只把幅度压到 ×0.7（基准亮度不动）
      const amp = ANCHOR_LOOK.coreBreathMul
      const layers = [
        { half: cell * 0.24, a: 0.05 + 0.05 * amp * beat },
        { half: cell * 0.15, a: 0.07 + 0.06 * amp * beat },
        { half: cell * 0.08, a: 0.1 + 0.08 * amp * beat },
      ]
      for (const L of layers) {
        ctx.fillStyle = rgba(color, L.a * glow)
        ctx.fillRect(-L.half, -L.half, L.half * 2, L.half * 2)
      }
    }

    // ── 中心点（Lv2 起变大 + 一圈细方框） ────────────────────────
    const dot = tier === 1 ? 3 : tier >= 3 ? 5 : 4
    if (tier >= 2) {
      const box = tier >= 3 ? 12 : 10
      ctx.strokeStyle = rgba(color, 0.5 + brighten * 0.4)
      ctx.lineWidth = STROKE.fine
      ctx.strokeRect(-box / 2, -box / 2, box, box)
    }
    // ◎ matches the operation map; keep the outer level silhouette and its colour.
    const coreR = dot * 1.15
    ctx.strokeStyle = PAL.order
    ctx.lineWidth = STROKE.line
    ctx.beginPath()
    ctx.arc(0, 0, coreR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = PAL.order
    ctx.beginPath()
    ctx.arc(0, 0, coreR * .46, 0, Math.PI * 2)
    ctx.fill()

    // ── Lv2：菱形四顶点各一截朝外短刻线 ─────────────────────────
    if (tier >= 2) {
      const tick = ANCHOR_LOOK.tickLen
      ctx.strokeStyle = rgba(color, 0.7 + brighten * 0.3)
      ctx.lineWidth = STROKE.line
      ctx.beginPath()
      ctx.moveTo(0, -sOuter)
      ctx.lineTo(0, -sOuter - tick)
      ctx.moveTo(sOuter, 0)
      ctx.lineTo(sOuter + tick, 0)
      ctx.moveTo(0, sOuter)
      ctx.lineTo(0, sOuter + tick)
      ctx.moveTo(-sOuter, 0)
      ctx.lineTo(-sOuter - tick, 0)
      ctx.stroke()
    }

    // ── Lv3：外圈方框（1.6 格，顺转 20s）+ 贯穿十字线 ───────────
    if (tier >= 3) {
      const half = (cell * ANCHOR_LOOK.outerFrame) / 2
      ctx.save()
      ctx.rotate((now / ANCHOR_LOOK.outerSpin) * Math.PI * 2)
      ctx.strokeStyle = rgba(color, 0.55 * ANCHOR_LOOK.frameAlphaMul + brighten * 0.4)
      ctx.lineWidth = ANCHOR_LOOK.frameLine
      ctx.strokeRect(-half, -half, half * 2, half * 2)
      ctx.restore()

      // 十字线固定轴对齐：贯穿菱形到方框
      ctx.strokeStyle = rgba(color, 0.32 + brighten * 0.3)
      ctx.lineWidth = STROKE.fine
      ctx.beginPath()
      ctx.moveTo(-half, 0)
      ctx.lineTo(half, 0)
      ctx.moveTo(0, -half)
      ctx.lineTo(0, half)
      ctx.stroke()
    }

    // ── Lv4：第二层方框（1.9 格，反转 26s）+ 四向延伸臂 ─────────
    if (tier >= 4) {
      const half = (cell * ANCHOR_LOOK.innerFrame) / 2
      ctx.save()
      ctx.rotate(-(now / ANCHOR_LOOK.innerSpin) * Math.PI * 2)
      ctx.strokeStyle = rgba(color, 0.4 * ANCHOR_LOOK.frameAlphaMul + brighten * 0.35)
      ctx.lineWidth = ANCHOR_LOOK.frameLine
      ctx.strokeRect(-half, -half, half * 2, half * 2)

      const arm = ANCHOR_LOOK.armLen * Math.max(0, Math.min(1, armGrow))
      if (arm > 0.2) {
        ctx.strokeStyle = rgba(color, 0.85 * ANCHOR_LOOK.armAlphaMul)
        ctx.lineWidth = STROKE.line
        ctx.beginPath()
        ctx.moveTo(0, -half)
        ctx.lineTo(0, -half - arm)
        ctx.moveTo(half, 0)
        ctx.lineTo(half + arm, 0)
        ctx.moveTo(0, half)
        ctx.lineTo(0, half + arm)
        ctx.moveTo(-half, 0)
        ctx.lineTo(-half - arm, 0)
        ctx.stroke()
        // 末端 1.5px 方点：T9.9.6 起常亮（不呼吸），整体透明度 ×0.6
        const d = ANCHOR_LOOK.armDot / 2
        ctx.fillStyle = rgba(color, 0.95 * ANCHOR_LOOK.armAlphaMul)
        ctx.fillRect(-d, -half - arm - d, d * 2, d * 2)
        ctx.fillRect(half + arm - d, -d, d * 2, d * 2)
        ctx.fillRect(-d, half + arm - d, d * 2, d * 2)
        ctx.fillRect(-half - arm - d, -d, d * 2, d * 2)
      }
      ctx.restore()
    }

    ctx.restore()
  }

  // ------------------------------------------------------------ 交互层

  private drawHover(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    const cell = state.cell

    if (view.selected) {
      const x = view.selected.x * cell
      const y = view.selected.y * cell
      ctx.strokeStyle = rgba(ORDER, 0.9)
      ctx.lineWidth = STROKE.line
      ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1)
    }

    // 选中塔：自动画射程（实线）
    if (!view.editor && view.selected) {
      const tower = state.towers.find((t) => t.cx === view.selected!.x && t.cy === view.selected!.y)
      if (tower) {
        const c = cellCenterOf(tower.cy * state.cols + tower.cx, state.cols, cell)
        // T11α-b：资源塔没有攻击射程，不画空圈。
        if (view.showRanges && tower.type !== 'ore' && tower.stats.range > 0) {
          ctx.strokeStyle = rgba(ORDER, 0.4)
          ctx.lineWidth = STROKE.line
          ctx.beginPath()
          ctx.arc(c.x, c.y, tower.stats.range * cell, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
    }

    if (!view.editor && view.hover.cell) {
      const { x: cx, y: cy } = view.hover.cell
      if (cx >= 0 && cy >= 0 && cx < state.cols && cy < state.rows) {
        const x = cx * cell
        const y = cy * cell
        const ok = view.hover.ok
        // T5 B2：放置态用绿/红（可建 / 不可建），并画出半透明射程圈
        const placing = view.placing ?? null
        const hue = placing ? (ok ? GREEN : ERROR) : ok ? ORDER : ERROR
        ctx.fillStyle = rgba(hue, placing ? 0.09 : 0.06)
        ctx.fillRect(x, y, cell, cell)
        ctx.strokeStyle = rgba(hue, 0.85)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1)
        if (placing && placing.range > 0) {
          ctx.strokeStyle = rgba(hue, ok ? 0.32 : 0.2)
          ctx.fillStyle = rgba(hue, 0.04)
          ctx.beginPath()
          ctx.arc(x + cell / 2, y + cell / 2, placing.range * cell, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
        }
      }
    }
  }

  // ------------------------------------------------------------ 单位

  private drawTowers(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState, now: number): void {
    const cell = state.cell
    for (const t of state.towers) {
      const c = cellCenterOf(t.cy * state.cols + t.cx, state.cols, cell)
      const s = cell * 0.34
      const damage = 1 - Math.max(0, t.structure) / Math.max(1, t.maxStructure)

      ctx.save()
      ctx.translate(c.x, c.y)

      // N10「哨戒」：射程换节奏 —— 塔外一圈极淡的射程圈（α 0.08），
      // 只在这件装着时出现。半径取塔的实际射程（+1.2 格已经算进 stats.range），
      // 否则画一个 1.2 格的小圈读不出"打得到哪里"。
      if (hasAttached(t, WATCH_PART_ID)) {
        ctx.strokeStyle = rgba(ORDER, 0.08)
        ctx.lineWidth = STROKE.hair
        ctx.beginPath()
        ctx.arc(0, 0, t.stats.range * cell, 0, Math.PI * 2)
        ctx.stroke()
      }

      // N24：升级瞬间换结构 —— 旧结构 160ms 淡出，新结构 220ms 从 0.86 放大到 1。
      // 动画只由 levelUp 事件写进 towerGrow，这里只读，不轮询等级。
      const grow = this.towerGrow.get(t.id)
      if (grow) {
        const outK = 1 - Math.min(1, grow.t / LEVEL_LOOK.growOut)
        if (outK > 0) {
          // 旧结构不参与"升级后 2s 的亮点回执"，避免两套结构同时画点
          this.drawTowerShell(ctx, state, t, s, grow.fromLevel, now, damage, outK, 1, 0, Infinity)
        }
        const p = Math.min(1, grow.t / LEVEL_LOOK.growIn)
        const ease = 1 - Math.pow(1 - p, 3)
        const scale = LEVEL_LOOK.growFrom + (1 - LEVEL_LOOK.growFrom) * ease
        this.drawTowerShell(
          ctx,
          state,
          t,
          s,
          grow.level,
          now,
          damage,
          1,
          scale,
          LEVEL_LOOK.brighten * (1 - p),
          grow.t,
        )
      } else {
        this.drawTowerShell(ctx, state, t, s, t.level, now, damage, 1, 1, 0, Infinity)
      }

      // 炮口长度仍按未缩放的 s 取，蓄力环 / 装填节奏都挂在同一个口上
      const barrel = s * 1.5
      const isOre = t.type === 'ore'

      if (!isOre) {
        // 56 V24 谐振腔：蓄力期塔口一圈呼吸环（0.15→0.30 格，α0.6→0.9）
        const chargeDelay = t.mech.charge?.delay ?? 0
        if (chargeDelay > 0 && t.windup > 0) {
          const k = Math.max(0, Math.min(1, t.windup / chargeDelay))
          ctx.strokeStyle = rgba(PAL.orderSoft, 0.6 + 0.3 * k)
          ctx.lineWidth = STROKE.line
          ctx.beginPath()
          ctx.arc(
            Math.cos(t.aim) * barrel,
            Math.sin(t.aim) * barrel,
            (0.15 + 0.15 * k) * cell,
            0,
            Math.PI * 2,
          )
          ctx.stroke()
        }

        // N07：装填节奏 —— 只读 cooldown，把「还差多久」画在塔身上（无数字条）
        this.drawReloadTell(ctx, t, s, now)
      } else {
        // T11α-b：采集小动作 —— 塔顶方块往上跳一下，序青；
        // 出高阶时变两块、错开落点。0.55s 内完成，不做粒子雨。
        const k = Math.max(0, Math.min(1, t.minePulse / 0.55))
        if (k > 0) {
          const rise = (1 - k) * cell * 0.42
          const a = 0.25 + 0.75 * k
          const size = Math.max(2, s * 0.28)
          ctx.fillStyle = rgba(ORDER, a)
          ctx.fillRect(-size / 2, -s - rise - size, size, size)
          if (t.minePulseRare) {
            ctx.globalAlpha = a * 0.8
            ctx.fillRect(size * 0.7, -s - rise * 0.72 - size, size * 0.8, size * 0.8)
            ctx.globalAlpha = 1
          }
        }
      }

      // 损伤：从边缘啃掉几块
      if (damage > 0.03) {
        const rnd = mulberry32(t.id * 977 + 13)
        ctx.fillStyle = BG
        const n = 2 + Math.floor(damage * 6)
        for (let k = 0; k < n; k++) {
          const a = rnd() * Math.PI * 2
          const d = s * (0.55 + rnd() * 0.5)
          const w = 2 + rnd() * 3
          ctx.fillRect(Math.cos(a) * d - w / 2, Math.sin(a) * d - w / 2, w, w)
        }
      }

      // 被围攻：1px 外框
      if (t.attackingCount > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(now * 8)
        ctx.strokeStyle = rgba(ENTROPY, 0.35 + 0.35 * pulse)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(-cell / 2 + 0.5, -cell / 2 + 0.5, cell - 1, cell - 1)
      }

      if (view.selected && view.selected.x === t.cx && view.selected.y === t.cy) {
        ctx.strokeStyle = rgba(ORDER, 0.95)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(-cell / 2 + 0.5, -cell / 2 + 0.5, cell - 1, cell - 1)
      }

      ctx.restore()
    }
  }

  /**
   * N24：一座塔的「壳」—— 菱形基座 + 炮口 + 等级结构。
   *
   * 等级不只换色：
   *   1 单层菱形 · 2 外圈细环（4.4s 呼吸）· 3 双环反向慢转（12s/18s）· 4 再加四角短刻线 + 3s 走点。
   * 颜色只从 `levelColor` 取；Lv1 压到 0.75 亮度。`alpha` 用于旧结构淡出，
   * `scale` 用于新结构放大，`brighten` 用于升级那一瞬描边亮一档。
   *
   * T9.9.6（Terry：「平时别抢视线」）：等级环不透明度 ×0.6、呼吸幅度 ×0.5；
   * Lv4 走点平时不画，只在升级后 2s 内出现 3 次（`sinceUp` = 升级后秒数）。
   */
  private drawTowerShell(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    t: Tower,
    s: number,
    level: number,
    now: number,
    damage: number,
    alpha: number,
    scale: number,
    brighten: number,
    sinceUp: number,
  ): void {
    const tier = Math.max(1, Math.min(4, Math.floor(level)))
    const color = this.levelColorOf(state, level)
    const dim = tier === 1 ? LEVEL_LOOK.dim1 : 1
    const width = LEVEL_LINE[tier - 1]
    const strokeA = Math.max(0.1, Math.min(1, (0.85 - damage * 0.5) * dim + brighten))
    const breathe =
      tier >= 2
        ? LEVEL_LOOK.breatheAmp * Math.sin((now / LEVEL_LOOK.breathePeriod) * Math.PI * 2)
        : 0
    const wear = 1 - damage * 0.4

    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    if (scale !== 1) ctx.scale(scale, scale)

    // 基座：**正方形**（直角 = 序；2026-11-12 Terry：塔外必须是方框，不许圆形/菱形）
    ctx.beginPath()
    ctx.rect(-s, -s, s * 2, s * 2)
    ctx.fillStyle = TOWER_FILL
    ctx.fill()
    ctx.strokeStyle = rgba(color, strokeA)
    ctx.lineWidth = width
    ctx.stroke()

    if (t.type === 'ore') {
      // T11α-b：资源塔 = 方井口 + 中间下钻的短杆；没有炮口，也不朝向熵体。
      ctx.strokeStyle = rgba(color, strokeA)
      ctx.lineWidth = width
      ctx.strokeRect(-s * 0.42, -s * 0.42, s * 0.84, s * 0.84)
      ctx.beginPath()
      ctx.moveTo(0, -s * 0.55)
      ctx.lineTo(0, s * 0.5)
      ctx.moveTo(-s * 0.28, s * 0.5)
      ctx.lineTo(s * 0.28, s * 0.5)
      ctx.stroke()
      ctx.fillStyle = rgba(color, Math.min(1, strokeA + 0.15))
      ctx.fillRect(-s * 0.08, -s * 0.06, s * 0.16, s * 0.16)
    } else {
      // 炮口：一条线 + 方头
      const barrel = s * 1.5
      ctx.strokeStyle = rgba(color, strokeA)
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(t.aim) * barrel, Math.sin(t.aim) * barrel)
      ctx.stroke()
      ctx.fillStyle = rgba(color, Math.min(1, strokeA + 0.15))
      ctx.fillRect(Math.cos(t.aim) * barrel - 1, Math.sin(t.aim) * barrel - 1, 2, 2)
    }

    if (tier >= 2) {
      if (tier === 2) {
        // Lv2：外圈**正方形**细框，4.4s 呼吸（T9.9.6 起 ±0.06）
        const half = s * LEVEL_LOOK.l2Ring
        const a = 0.55 * LEVEL_LOOK.ringAlphaMul * wear + breathe + brighten
        ctx.strokeStyle = rgba(color, Math.max(0.05, Math.min(1, a)))
        ctx.lineWidth = width * 0.7
        ctx.beginPath()
        ctx.rect(-half, -half, half * 2, half * 2)
        ctx.stroke()
      } else {
        // Lv3/4：外环 12s、内环 18s，反向慢转
        const outerRot = -now * ((Math.PI * 2) / LEVEL_LOOK.outerSpinPeriod)
        const innerRot = now * ((Math.PI * 2) / LEVEL_LOOK.innerSpinPeriod)
        this.drawLevelRing(
          ctx,
          s * LEVEL_LOOK.l3Outer,
          outerRot,
          width,
          color,
          0.62 * LEVEL_LOOK.ringAlphaMul * wear + breathe + brighten,
        )
        this.drawLevelRing(
          ctx,
          s * LEVEL_LOOK.l3Inner,
          innerRot,
          width * 0.8,
          color,
          0.48 * LEVEL_LOOK.ringAlphaMul * wear + breathe + brighten,
        )
      }
    }

    if (tier >= 4) {
      // Lv4：四角短刻线（菱形四个顶点往外一小截）
      const tickA = Math.max(0.1, Math.min(1, 0.7 * wear + breathe + brighten))
      ctx.strokeStyle = rgba(color, tickA)
      ctx.lineWidth = width
      ctx.beginPath()
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2
        const c = Math.cos(ang)
        const si = Math.sin(ang)
        ctx.moveTo(c * s * LEVEL_LOOK.tickInner, si * s * LEVEL_LOOK.tickInner)
        ctx.lineTo(c * s * LEVEL_LOOK.tickOuter, si * s * LEVEL_LOOK.tickOuter)
      }
      ctx.stroke()

      // T9.9.6：平时不再有一颗亮点常驻绕环。
      // 只在升级后 2s 内出现 3 次（每次 ~0.22s），当"刚装好"的回执。
      if (sinceUp < LEVEL_LOOK.dotQuietAfter) {
        for (let i = 0; i < LEVEL_LOOK.dotFlashCount; i++) {
          const start = 0.12 + i * LEVEL_LOOK.dotFlashGap
          const p = (sinceUp - start) / LEVEL_LOOK.dotFlashDur
          if (p <= 0 || p >= 1) continue
          const env = Math.sin(p * Math.PI)
          const dotAng = (i / LEVEL_LOOK.dotFlashCount) * Math.PI * 2 + p * 1.4
          const dx = Math.cos(dotAng) * s * LEVEL_LOOK.l3Outer
          const dy = Math.sin(dotAng) * s * LEVEL_LOOK.l3Outer
          ctx.fillStyle = rgba(color, Math.min(1, 0.85 * env))
          ctx.fillRect(dx - 1.5, dy - 1.5, 3, 3)
          ctx.fillStyle = rgba(PAL.white, 0.9 * env)
          ctx.fillRect(dx - 0.5, dy - 0.5, 1, 1)
        }
      }
    }

    ctx.restore()
  }

  /**
   * N24：一段带缺口的等级框。
   *
   * 2026-11-12 Terry：**塔外必须是方框，不许圆形**。所以这里画的是轴对齐的
   * 正方形，转动不再靠 `arc` 弧线旋转（那会变成圆），而是用 `lineDashOffset`
   * 让缺口沿方框周边滑动 —— 看上去框本身是方的、缺口在跑。
   */
  private drawLevelRing(
    ctx: CanvasRenderingContext2D,
    half: number,
    rot: number,
    width: number,
    color: string,
    alpha: number,
  ): void {
    const side = half * 2
    const dash = Math.max(6, side * 0.42)
    const gap = Math.max(4, side * 0.26)
    ctx.save()
    ctx.strokeStyle = rgba(color, Math.max(0.05, Math.min(1, alpha)))
    ctx.lineWidth = width
    ctx.setLineDash([dash, gap])
    // rot 是弧度；换成沿周边的位移（走一圈 = 4 条边的周长）
    ctx.lineDashOffset = -(rot / (Math.PI * 2)) * (side * 4)
    ctx.beginPath()
    ctx.rect(-half, -half, side, side)
    ctx.stroke()
    ctx.restore()
  }

  /**
   * T9.9.5：升级演出的**世界坐标**部分。
   *
   * 序锚（逐档叠加，越升越大）：
   *   Lv2 光柱 + 1 层方框 + 20 粒子上飘
   *   Lv3 光柱 + 2 层方框（错开 120ms）+ 四向电弧 + 26 粒子
   *   Lv4 光柱 + 3 层方框（错开 100ms）+ 电弧 + 32 粒子 + 四向延伸臂 + 600ms 余波框
   *
   * T9.9.6：塔不再用这套"放大版"语法，改走 `drawTowerUpFx` 的机械装配
   * （装甲扣合 / 环向内收 / 螺栓跳点 / 塔心过曝）—— 两种升级要说得出来路不同。
   *
   * 所有冲击波一律**方形** —— Terry 明确骂过圆环。
   */
  private drawLevelUpWorld(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    view: ViewState,
  ): void {
    const cell = state.cell
    const cam = view.camera
    for (const f of this.upFx) {
      if (f.anchor) this.drawAnchorUpFx(ctx, f, cell, cam)
      else this.drawTowerUpFx(ctx, f, cell, cam)
    }
  }

  /** T9.9.5：序锚升级的世界层演出（光柱 / 方框 / 电弧 / 粒子 / 余波）。 */
  private drawAnchorUpFx(
    ctx: CanvasRenderingContext2D,
    f: LevelUpFx,
    cell: number,
    cam: Camera,
  ): void {
    const tier = f.tier
    const vw = this.cssW / Math.max(0.0001, cam.scale)
    const vh = this.cssH / Math.max(0.0001, cam.scale)
    const diag = Math.hypot(vw, vh)

    // 1) 光柱：宽 1.2 格，一直升到屏幕顶，向上淡出
    this.drawPillar(ctx, f, cell, cam, UPGRADE_LOOK.anchorPillarWidth, -cam.y / Math.max(0.0001, cam.scale))

    // 2) 本体爆闪（白芯 + 等级色方层，Lv4 140ms）
    this.drawUpgradeBurst(ctx, f.x, f.y, cell, f.t, f.color, tier, true)

    // 3) 方形冲击框：1 / 2 / 3 层，依次弹出
    const count = Math.max(0, tier - 1)
    const gap = tier >= 4 ? 0.1 : tier >= 3 ? 0.12 : 0
    const maxView = UPGRADE_LOOK.anchorFrameView[tier - 1]
    for (let i = 0; i < count; i++) {
      const delay = i * gap
      if (f.t < delay) continue
      const span = Math.max(0.22, f.dur - delay - 0.04)
      const p = Math.max(0, Math.min(1, (f.t - delay) / span))
      const grow = 1 - (1 - p) * (1 - p)
      const start = cell * UPGRADE_LOOK.frameStartCells
      // Lv4 三层错开尺寸（0.55 / 0.72 / 0.90 对角线），前两层不遮住最后一层
      const ratio = tier >= 4 ? [0.55, 0.72, 0.9][i] ?? maxView : maxView
      const side = start + (diag * ratio - start) * grow
      this.drawSquareFrame(ctx, f.x, f.y, side / 2, STROKE.midPlus, f.color, (1 - p) * 0.85)
    }

    // 4) Lv3 起：从锚四角向四个方向射出的锯齿电弧（200ms）
    if (tier >= 3) this.drawUpArcs(ctx, f, cell)

    // 5) Lv4 余波：一圈细方框缓慢外扩 600ms
    if (tier >= 4 && f.t >= UPGRADE_LOOK.afterFrom) {
      const p = Math.min(1, (f.t - UPGRADE_LOOK.afterFrom) / UPGRADE_LOOK.afterDur)
      const side =
        cell * UPGRADE_LOOK.afterFromCells +
        (cell * UPGRADE_LOOK.afterToCells - cell * UPGRADE_LOOK.afterFromCells) * p
      this.drawSquareFrame(ctx, f.x, f.y, side / 2, STROKE.hair, f.color, (1 - p) * 0.4)
    }

    // 6) 粒子：20 / 26 / 32 颗从锚心向上飘 40–70px
    this.drawUpParticles(ctx, f, cell, UPGRADE_LOOK.anchorParticles[tier - 1], true, cam.scale)
  }

  /**
   * T9.9.6：塔升级的「机械 / 装配」演出。
   *
   * 和序锚的"宏大仪式"彻底分家：没有光柱、没有全屏色洗、没有上飘粒子；
   * 全部是由外向内、方形、带装甲片的装配动作。四步见 `TOWER_UP`。
   */
  private drawTowerUpFx(
    ctx: CanvasRenderingContext2D,
    f: LevelUpFx,
    cell: number,
    cam: Camera,
  ): void {
    const tier = f.tier
    const s = cell * 0.34
    // TOWER_UP 的三张表只覆盖 Lv2/3/4，索引 = tier - 2（Lv1 不可能有升级事件）
    const idx = Math.max(0, Math.min(2, tier - 2))

    // 1) 装甲扣合：4 / 6 / 8 块方片从上下左右向内扣，60ms 错开
    this.drawArmorPlates(ctx, f, cell)

    // 2) 环向内收束：1 / 2 / 3 道方框从 2.2 格收到塔身边长
    const rings = TOWER_UP.ringCount[idx]
    const fromHalf = (cell * TOWER_UP.ringFromCells) / 2
    const toHalf = s * 1.02
    for (let i = 0; i < rings; i++) {
      const p = (f.t - TOWER_UP.ringStart - i * TOWER_UP.ringStagger) / TOWER_UP.ringLife
      if (p <= 0 || p >= 1) continue
      // 先快后慢地收；亮度随进度爬升，贴到塔身后迅速消失
      const ease = 1 - (1 - p) * (1 - p)
      const half = fromHalf + (toHalf - fromHalf) * ease
      const a = p < 0.85 ? 0.12 + 0.8 * p : ((1 - p) / 0.15) * 0.92
      this.drawSquareFrame(ctx, f.x, f.y, half, STROKE.line, f.color, a)
    }

    // 3) 螺栓跳点：3 / 5 / 7 个 1.5px 小方点顺时针跳一圈，跳完落在四角
    this.drawBoltRun(ctx, f, s)

    // 4) 塔心过曝：最后 120ms 一颗白点闪一下（半径 4 屏幕 px）
    const heart = (f.t - (f.dur - TOWER_UP.heartDur)) / TOWER_UP.heartDur
    if (heart > 0 && heart < 1) {
      const env = Math.sin(heart * Math.PI)
      const r = (TOWER_UP.heartPx / Math.max(0.35, cam.scale)) * env
      ctx.fillStyle = rgba(f.color, 0.3 * env)
      ctx.fillRect(f.x - r * 2.1, f.y - r * 2.1, r * 4.2, r * 4.2)
      ctx.fillStyle = rgba(PAL.white, 0.95 * env)
      ctx.fillRect(f.x - r, f.y - r, r * 2, r * 2)
    }
  }

  /**
   * T9.9.6：装甲片。
   *
   * N 块方形装甲片按 4 条边分配（4 块 = 每边 1 块；6 块 = 上下各 2、左右各 1；
   * 8 块 = 每边 2），从 1.55 格外沿边的法线向内扣到塔身边；落位瞬间描边转白闪 100ms。
   * 每帧不 new 数组、不用随机数。
   */
  private drawArmorPlates(ctx: CanvasRenderingContext2D, f: LevelUpFx, cell: number): void {
    const n = TOWER_UP.plateCount[Math.max(0, Math.min(2, f.tier - 2))]
    const size = cell * TOWER_UP.plateSizeCells
    const start = cell * TOWER_UP.plateStartCells
    // 落位停在等级环外侧一点，形成一圈"装甲包边"：
    // 正好卡在塔身与等级环的夹缝里会糊成一条粗框，看上去像"没扣上"。
    const end = cell * 0.34 * 1.62
    const stagger = TOWER_UP.plateStagger
    const life = Math.max(0.12, f.dur - (n - 1) * stagger - TOWER_UP.plateFlash)

    for (let i = 0; i < n; i++) {
      const t0 = i * stagger
      const p = (f.t - t0) / life
      if (p <= 0) continue
      const q = Math.min(1, p)
      const ease = 1 - Math.pow(1 - q, 3)
      const dist = start + (end - start) * ease

      // 面：0 上 · 1 右 · 2 下 · 3 左；同一面有多块时沿切线错开
      const side = i & 3
      const slot = Math.floor(i / 4)
      const slots = Math.ceil((n - side) / 4)
      const along = slots <= 1 ? 0 : (slot === 0 ? -1 : 1) * cell * 0.16
      let px = 0
      let py = 0
      if (side === 0) {
        px = along
        py = -dist
      } else if (side === 1) {
        px = dist
        py = along
      } else if (side === 2) {
        px = -along
        py = dist
      } else {
        px = -dist
        py = -along
      }

      // 收尾整体淡出，别让装甲片在最后一帧硬切
      const endFade = Math.min(1, Math.max(0, (f.dur - f.t) / 0.08))
      const bodyA = Math.min(1, p / 0.25) * endFade
      if (bodyA <= 0.01) continue
      ctx.fillStyle = rgba(f.color, 0.38 * bodyA)
      ctx.fillRect(px - size / 2, py - size / 2, size, size)
      ctx.strokeStyle = rgba(f.color, 0.95 * bodyA)
      ctx.lineWidth = STROKE.line
      ctx.strokeRect(px - size / 2, py - size / 2, size, size)

      // 落位：1px 白边闪一下
      const land = (f.t - (t0 + life)) / TOWER_UP.plateFlash
      if (land >= 0 && land < 1) {
        ctx.strokeStyle = rgba(PAL.white, 0.85 * (1 - land) * endFade)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(px - size / 2 - 0.5, py - size / 2 - 0.5, size + 1, size + 1)
      }
    }
  }

  /**
   * T9.9.6：螺栓跳点。
   *
   * 一颗 1.5px 方点从塔身左上角出发，顺时针沿边框跳 3 / 5 / 7 步（每步 40ms）；
   * 跳完四角各亮一个方点并保持 160ms。位置用周长参数解析算，不存路径数组。
   */
  private drawBoltRun(ctx: CanvasRenderingContext2D, f: LevelUpFx, s: number): void {
    const n = TOWER_UP.boltCount[Math.max(0, Math.min(2, f.tier - 2))]
    // 跑在装甲包边外侧，别和塔身边线/等级环叠成同一条
    const half = s * 1.82
    const per = half * 8
    const elapsed = f.t - TOWER_UP.boltStart
    if (elapsed < 0) return
    const endFade = Math.min(1, Math.max(0, (f.dur - f.t) / 0.06))

    const idx = Math.floor(elapsed / TOWER_UP.boltStep)
    if (idx < n) {
      // 跳点沿周长顺时针走；idx 从 0 到 n-1 均匀分布一圈
      let u = (idx / n) * per
      let bx = 0
      let by = 0
      if (u < half * 2) {
        bx = -half + u
        by = -half
      } else if ((u -= half * 2) < half * 2) {
        bx = half
        by = -half + u
      } else if ((u -= half * 2) < half * 2) {
        bx = half - u
        by = half
      } else {
        u -= half * 2
        bx = -half
        by = half - u
      }
      const sz = TOWER_UP.boltSize
      ctx.fillStyle = rgba(f.color, 0.95 * endFade)
      ctx.fillRect(bx - sz / 2, by - sz / 2, sz, sz)
      // 1px 白芯：绿点压在绿框上时还能看见"在跳"
      ctx.fillStyle = rgba(PAL.white, 0.9 * endFade)
      ctx.fillRect(bx - 0.5, by - 0.5, 1, 1)
      // 前一步留一颗更淡的余点，读得出"跳"
      const prev = idx - 1
      if (prev >= 0) {
        let v = (prev / n) * per
        let qx = 0
        let qy = 0
        if (v < half * 2) {
          qx = -half + v
          qy = -half
        } else if ((v -= half * 2) < half * 2) {
          qx = half
          qy = -half + v
        } else if ((v -= half * 2) < half * 2) {
          qx = half - v
          qy = half
        } else {
          v -= half * 2
          qx = -half
          qy = half - v
        }
        ctx.fillStyle = rgba(f.color, 0.3 * endFade)
        ctx.fillRect(qx - sz / 2, qy - sz / 2, sz, sz)
      }
      return
    }

    // 跳完：四角落点
    const rest = elapsed - n * TOWER_UP.boltStep
    if (rest < 0 || rest > TOWER_UP.boltHold) return
    const a = (1 - rest / TOWER_UP.boltHold) * 0.95 * endFade
    const sz = TOWER_UP.boltSize
    ctx.fillStyle = rgba(f.color, a)
    ctx.fillRect(-half - sz / 2, -half - sz / 2, sz, sz)
    ctx.fillRect(half - sz / 2, -half - sz / 2, sz, sz)
    ctx.fillRect(-half - sz / 2, half - sz / 2, sz, sz)
    ctx.fillRect(half - sz / 2, half - sz / 2, sz, sz)
  }

  /**
   * T9.9.5：升级光柱。`top` 是光柱在**世界坐标**里的顶端（序锚 = 屏幕顶，塔 = 塔上方 2 格）。
   * 颜色只取等级色；透明度 0.55 在底部、向上淡出。
   */
  private drawPillar(
    ctx: CanvasRenderingContext2D,
    f: LevelUpFx,
    cell: number,
    _cam: Camera,
    widthCells: number,
    top: number,
  ): void {
    if (f.t >= f.dur) return
    const h = f.y - top
    if (h <= 0) return
    const fade = Math.min(1, f.t / 0.06) * (1 - f.t / f.dur)
    if (fade <= 0.01) return
    const w = cell * widthCells
    const g = ctx.createLinearGradient(0, f.y, 0, top)
    g.addColorStop(0, rgba(f.color, UPGRADE_LOOK.pillarAlpha * fade))
    g.addColorStop(0.55, rgba(f.color, UPGRADE_LOOK.pillarAlpha * fade * 0.45))
    g.addColorStop(1, rgba(f.color, 0))
    ctx.fillStyle = g
    ctx.fillRect(f.x - w / 2, top, w, h)
    // 中心一条更亮的窄芯，让光柱不是一块平板
    ctx.fillStyle = rgba(PAL.white, 0.18 * fade)
    ctx.fillRect(f.x - Math.max(0.5, w * 0.06), top, Math.max(1, w * 0.12), h)
  }

  /**
   * T9.9.5：一圈方形冲击框（直角 = 序）。
   * `half` 是半边长；`alpha` 由调用方按进度淡出。
   */
  private drawSquareFrame(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    half: number,
    width: number,
    color: string,
    alpha: number,
  ): void {
    if (half < 0.5 || alpha <= 0.01) return
    ctx.strokeStyle = rgba(color, Math.max(0, Math.min(1, alpha)))
    ctx.lineWidth = width
    ctx.strokeRect(x - half, y - half, half * 2, half * 2)
  }

  /**
   * T9.9.5：Lv3+ 从锚四角向四个方向射出的锯齿电弧（200ms）。
   * 锯齿偏移由 `hash01` + `f.seed` 决定，同一次演出每帧也会抖，但可复现。
   */
  private drawUpArcs(ctx: CanvasRenderingContext2D, f: LevelUpFx, cell: number): void {
    const from = 0.06
    const dur = 0.2
    if (f.t < from || f.t > from + dur) return
    const k = (f.t - from) / dur
    const env = Math.sin(k * Math.PI)
    if (env <= 0.02) return
    const base = (cell / 2 - cell * 0.083) * ANCHOR_LOOK.sizeMul[Math.min(3, f.tier - 1)]
    const len = cell * 2.6 * (1 - (1 - k) * (1 - k))
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const
    const frame = Math.floor(f.t * 60)
    ctx.strokeStyle = rgba(f.color, 0.85 * env)
    ctx.lineWidth = STROKE.mid
    ctx.beginPath()
    for (let d = 0; d < 4; d++) {
      const dx = dirs[d][0]
      const dy = dirs[d][1]
      const px = -dy
      const py = dx
      const segs = 5
      for (let s = 0; s <= segs; s++) {
        const along = (s / segs) * len
        const edge = s === 0 || s === segs ? 0 : 1
        const off =
          (hash01(d * 101 + s * 37 + f.seed * 997 + frame * 13) - 0.5) * 2 * cell * 0.16 * edge
        const x = f.x + dx * (base + along) + px * off
        const y = f.y + dy * (base + along) + py * off
        if (s === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
    }
    ctx.stroke()
  }

  /**
   * T9.9.5：升级粒子。
   *
   * 全部用确定性哈希（`hash01`），不 `Math.random()`；
   * 序锚 40–70px、塔 18–40px 的上升距离，按相机缩放折回世界坐标。
   */
  private drawUpParticles(
    ctx: CanvasRenderingContext2D,
    f: LevelUpFx,
    cell: number,
    count: number,
    anchor: boolean,
    camScale: number,
  ): void {
    const scale = Math.max(0.35, camScale)
    for (let i = 0; i < count; i++) {
      const a = hash01(i * 31 + f.seed * 7919)
      const b = hash01(i * 57 + f.seed * 313 + 7)
      const c = hash01(i * 13 + f.seed * 101 + 19)
      const delay = c * 0.12
      const life = f.dur * (anchor ? 0.72 : 0.65)
      const p = (f.t - delay) / life
      if (p <= 0 || p >= 1) continue
      const x = f.x + (a - 0.5) * cell * (anchor ? 0.8 : 0.55)
      const rise = ((anchor ? 40 + b * 30 : 18 + b * 22) / scale) * p
      const y = f.y - 2 - rise
      const size = (anchor ? 2 : 1.6) * (0.7 + 0.6 * a)
      const alpha = (1 - p) * (anchor ? 0.85 : 0.7)
      ctx.fillStyle = rgba(f.color, alpha)
      ctx.fillRect(x - size / 2, y - size / 2, size, size)
      // 一小截向上拖尾
      ctx.fillStyle = rgba(f.color, alpha * 0.22)
      ctx.fillRect(x - size / 4, y + size / 2, size / 2, 3 + 5 * p * (anchor ? 1 : 0.6))
    }
  }

  /**
   * T9.9.5：本体爆闪 —— 白芯 + 等级色方层（不是圆光晕，Terry 骂过圆环）。
   * 序锚最多 0.85 格、塔 0.7 格；Lv4 白芯 140ms。
   */
  private drawUpgradeBurst(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    cell: number,
    t: number,
    color: string,
    tier: number,
    anchor: boolean,
  ): void {
    const dur = UPGRADE_LOOK.burst[Math.max(1, Math.min(4, tier)) - 1]
    if (t > dur) return
    const k = 1 - t / dur
    const u = cell * (anchor ? 1 : 0.82)
    const layers = [
      { half: u * 0.42, a: rgba(color, 0.16 * k) },
      { half: u * 0.22, a: rgba(color, 0.42 * k) },
      { half: u * 0.09, a: rgba(PAL.white, 0.92 * k) },
    ]
    for (const L of layers) {
      ctx.fillStyle = L.a
      ctx.fillRect(x - L.half, y - L.half, L.half * 2, L.half * 2)
    }
  }

  /**
   * N07 · 把装填进度画进塔身几何。
   *
   * 调用点在塔身 + 炮口之后、损伤之前；此时坐标系已经 translate 到塔心。
   * 内部再 rotate(t.aim)，让所有手法都以「塔口朝 +x」为基准。
   * 全程只用模块级常量与解析式，不分配对象、不用随机数。
   */
  private drawReloadTell(ctx: CanvasRenderingContext2D, t: Tower, s: number, now: number): void {
    // 三根缺一 = 塔不成立（sim 里连 cooldown 都不扣），别画一个假的装填节奏
    const asm = t.assemble
    if (asm && (!asm.roots.platform || !asm.roots.power || !asm.roots.carrier)) return

    const k = reloadProgressOf(t)
    const tell = reloadTellOf(t)
    const L = RELOAD_LOOK

    ctx.save()
    ctx.rotate(t.aim)
    ctx.lineCap = 'butt'

    if (tell === 'string') {
      // 弦：两端挂在弓梢，弦背中点随装填向后拉；松弛→弓形→满弦一线高光
      const tipX = s * L.stringTipX
      const tipY = s * L.stringTipY
      const nock = -s * (L.stringSlack + L.stringDraw * k)
      ctx.strokeStyle = PAL.order
      ctx.lineWidth = STROKE.light
      ctx.globalAlpha = 0.35 + 0.5 * k
      ctx.beginPath()
      ctx.moveTo(tipX, -tipY)
      ctx.quadraticCurveTo(nock, 0, tipX, tipY)
      ctx.stroke()

      // 满弦：同一条弦压一道更亮的高光（"绷一线"）
      if (k > L.stringGlowFrom) {
        const g = (k - L.stringGlowFrom) / (1 - L.stringGlowFrom)
        ctx.strokeStyle = PAL.orderWhite
        ctx.lineWidth = STROKE.thin
        ctx.globalAlpha = 0.55 * g
        ctx.beginPath()
        ctx.moveTo(tipX, -tipY)
        ctx.quadraticCurveTo(nock, 0, tipX, tipY)
        ctx.stroke()
      }
    } else if (tell === 'bellows') {
      // 风箱：3 道气纹从散乱收拢成一条；收拢后自然重叠成硬直线
      const spread = (1 - k) * s * L.bellowsSpread
      const x0 = s * L.bellowsFrom
      const x1 = s * L.bellowsTo
      const xm = (x0 + x1) * 0.5
      ctx.strokeStyle = PAL.orderSoft
      ctx.lineWidth = STROKE.light
      ctx.globalAlpha = 0.3 + 0.2 * k
      for (let i = 0; i < L.bellowsOffsets.length; i++) {
        const o = L.bellowsOffsets[i] * spread
        ctx.beginPath()
        ctx.moveTo(x0, o)
        // 中段再偏一点：k=0 时三道互相错开，k=1 时三道完全重合
        ctx.quadraticCurveTo(xm, o + L.bellowsWobble[i] * spread, x1, o * 0.2)
        ctx.stroke()
      }
      // 口部一点亮：只在快蓄满时出现
      if (k > 0.82) {
        const g = (k - 0.82) / 0.18
        ctx.globalAlpha = 0.5 + 0.5 * g
        ctx.fillStyle = PAL.orderWhite
        ctx.fillRect(x1 - 1, -1, 2, 2)
      }
    } else if (tell === 'rail') {
      // 磁轨/能量：两条导轨 + 中间四段充能，从炮口往尾部逐段点亮
      const railY = s * L.railY
      const x0 = s * L.railFrom
      const x1 = s * 1.5
      const segs = L.railSegments
      const segLen = (x1 - x0) / segs

      // 导轨本体：装填越满越亮
      ctx.strokeStyle = PAL.orderMid
      ctx.lineWidth = STROKE.fine
      ctx.globalAlpha = 0.28 + 0.4 * k
      ctx.beginPath()
      ctx.moveTo(x0, -railY)
      ctx.lineTo(x1, -railY)
      ctx.moveTo(x0, railY)
      ctx.lineTo(x1, railY)
      ctx.stroke()

      // 充能段：i=0 在炮口，往尾部排
      ctx.strokeStyle = PAL.order
      ctx.lineWidth = STROKE.lightPlus
      for (let i = 0; i < segs; i++) {
        const lit = Math.max(0, Math.min(1, k * segs - i))
        if (lit <= 0) continue
        const cx = x1 - (i + 0.5) * segLen
        const half = railY - s * L.railSegGap
        ctx.globalAlpha = 0.25 + 0.7 * lit
        ctx.beginPath()
        ctx.moveTo(cx, -half)
        ctx.lineTo(cx, half)
        ctx.stroke()
      }

      // 全轨贯通：末端过曝一下（呼吸，不随机）
      if (k > 0.97) {
        const pulse = 0.85 + 0.15 * Math.sin(now * 0.02)
        ctx.globalAlpha = ((k - 0.97) / 0.03) * pulse
        ctx.fillStyle = PAL.orderWhite
        ctx.beginPath()
        ctx.arc(x1, 0, s * 0.15, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (tell === 'winch') {
      // 绞盘/配重：摇臂随冷却转动；到位前 1px 回弹（"咯"一下）
      const pivotX = s * L.winchPivotX
      const clickK = k > L.winchClickFrom ? (k - L.winchClickFrom) / (1 - L.winchClickFrom) : 0
      // 半周期正弦：0 → 最大 → 0，末段自然收回到 0
      const click = Math.sin(clickK * Math.PI) * L.winchClickPx
      const ang = L.winchFrom + (L.winchTo - L.winchFrom) * k
      const len = s * L.winchLen + click
      const ex = pivotX + Math.cos(ang) * len
      const ey = Math.sin(ang) * len

      ctx.strokeStyle = PAL.order
      ctx.lineWidth = STROKE.light
      ctx.globalAlpha = 0.45 + 0.45 * k
      ctx.beginPath()
      ctx.moveTo(pivotX, 0)
      ctx.lineTo(ex, ey)
      ctx.stroke()

      // 配重块：2×2 的直角方块（序的直角感）
      ctx.fillStyle = PAL.orderSoft
      ctx.globalAlpha = 0.55 + 0.4 * k
      ctx.fillRect(ex - 1, ey - 1, 2, 2)

      // 转轴：一个 1px 点的轴心
      ctx.fillStyle = PAL.orderWhite
      ctx.globalAlpha = 0.55
      ctx.fillRect(pivotX - 0.5, -0.5, 1, 1)

      // 棘轮刻度：3 个小刻度，随进度一格格亮
      ctx.globalAlpha = 0.3
      ctx.strokeStyle = PAL.orderMid
      ctx.lineWidth = STROKE.thin
      for (let i = 0; i < 3; i++) {
        const a = L.winchFrom + ((L.winchTo - L.winchFrom) * (i + 1)) / 3
        const r0 = s * 0.2
        const r1 = s * 0.3
        ctx.beginPath()
        ctx.moveTo(pivotX + Math.cos(a) * r0, Math.sin(a) * r0)
        ctx.lineTo(pivotX + Math.cos(a) * r1, Math.sin(a) * r1)
        ctx.stroke()
      }
    } else {
      // 塔心：一个小点按冷却周期呼吸；cooldown=0 时正好最亮
      const remaining = 1 - k
      const breath = 0.5 + 0.5 * Math.cos(Math.PI * 2 * remaining)
      const r = s * (L.heartRadius + L.heartRadiusAmp * breath)
      ctx.fillStyle = PAL.orderSoft
      ctx.globalAlpha = L.heartAlphaBase + L.heartAlphaAmp * breath
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }

  /** T3 调试：每只熵体的剩余路径（折线 + 下一目标点） */
  private drawDebugPaths(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    if (!view.debugPath || view.editor) return
    const cell = state.cell
    ctx.lineWidth = STROKE.line
    for (const e of state.enemies) {
      if (e.path.length < 2) continue
      ctx.strokeStyle = rgba(ORDER, 0.4)
      ctx.beginPath()
      ctx.moveTo(e.x, e.y)
      for (let k = e.pathIndex; k < e.path.length; k++) {
        const c = cellCenterOf(e.path[k], state.cols, cell)
        ctx.lineTo(c.x, c.y)
      }
      ctx.stroke()
      const n = cellCenterOf(e.path[Math.min(e.pathIndex, e.path.length - 1)], state.cols, cell)
      ctx.fillStyle = rgba(ORDER, 0.85)
      ctx.fillRect(n.x - 1.5, n.y - 1.5, 3, 3)
    }
  }

  private enemyOutline(e: Enemy, radius: number, wobble: number): EnemyOutline {
    const cached = this.enemyOutlines.get(e)
    if (cached && cached.radius === radius && cached.wobble === wobble && cached.core === e.core) return cached
    const points = enemyOutlinePoints(radius, wobble)
    const outline = { radius, wobble, core: e.core, points, crop: Math.ceil(Math.max(radius, 2) * BODY_ATLAS_SCALE) + 1 }
    this.enemyOutlines.set(e, outline)
    return outline
  }

  private prepareBodyAtlas(enemies: readonly Enemy[], now: number): void {
    if (now < this.atlasPrepareAt) return
    this.atlasPrepareAt = now + 0.025
    let remaining = BODY_ATLAS_MAX_NEW
    // Record sprites by slot before publishing an immutable page. The visible canvas never samples a page being updated.
    for (const e of enemies) {
      if (!enemyBodyCanUseAtlas(e)) continue
      const slot = e.id % BODY_ATLAS_CAPACITY
      const pageIndex = Math.floor(slot / BODY_ATLAS_PAGE)
      const localSlot = slot % BODY_ATLAS_PAGE
      let page = this.bodyAtlas[pageIndex]
      if (!page) {
        const canvas = document.createElement('canvas')
        canvas.width = BODY_ATLAS_CELL * BODY_ATLAS_COLS
        canvas.height = BODY_ATLAS_CELL * BODY_ATLAS_ROWS
        const layer = canvas.getContext('2d')
        if (!layer) return
        page = { layer, owners: [], dirty: false, pending: false, publishAt: now + 0.15 }
        this.bodyAtlas[pageIndex] = page
      }
      if (page.pending) continue
      const outline = this.enemyOutline(e, e.radius, e.wobble + e.id * 0.7)
      if (page.owners[localSlot] === outline) continue
      const x = (localSlot % BODY_ATLAS_COLS) * BODY_ATLAS_CELL
      const y = Math.floor(localSlot / BODY_ATLAS_COLS) * BODY_ATLAS_CELL
      const layer = page.layer
      layer.clearRect(x, y, BODY_ATLAS_CELL, BODY_ATLAS_CELL)
      layer.fillStyle = ENTROPY
      layer.beginPath()
      for (const [i, [dx, dy]] of outline.points.entries()) {
        const px = x + BODY_ATLAS_CELL * 0.5 + dx * BODY_ATLAS_SCALE
        const py = y + BODY_ATLAS_CELL * 0.5 + dy * BODY_ATLAS_SCALE
        if (i === 0) layer.moveTo(px, py)
        else layer.lineTo(px, py)
      }
      layer.closePath()
      layer.fill()
      layer.fillStyle = outline.core
      const coreInset = BODY_ATLAS_CELL / 2 - 2 * BODY_ATLAS_SCALE
      layer.fillRect(x + coreInset, y + coreInset, 4 * BODY_ATLAS_SCALE, 4 * BODY_ATLAS_SCALE)
      page.owners[localSlot] = outline
      page.dirty = true
      if (--remaining === 0) break
    }
    for (const [i, page] of this.bodyAtlas.entries()) {
      if (page && page.dirty && !page.pending && now >= page.publishAt) this.publishBodyAtlas(i, page, now)
    }
  }

  private publishBodyAtlas(index: number, page: BodyAtlasPage, now: number): void {
    page.pending = true
    page.dirty = false
    page.publishAt = now + 0.4
    const owners = page.owners.slice()
    void createImageBitmap(page.layer.canvas).then(bitmap => {
      if (this.bodyAtlas[index] !== page) {
        bitmap.close()
        return
      }
      page.snapshot?.bitmap.close()
      page.snapshot = { bitmap, owners }
      page.pending = false
    }, () => {
      // Drawing falls back to vectors if the browser cannot publish the page.
      page.pending = false
    })
  }

  /** A large crowd must not replace another live body's slot every frame. */
  private crowdAtlas(radius: number, core: string, scale: number): CrowdSpriteAtlas | undefined {
    const key = `${radius}:${core}:${scale}`
    const cached = this.crowdAtlases.get(key)
    if (cached || this.crowdAtlases.size >= CROWD_ATLAS_MAX_STYLES) return cached
    const half = Math.ceil(Math.max(radius, 2) * scale) + 1
    const stride = half * 2
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = stride * CROWD_ATLAS_SIDE
    const layer = canvas.getContext('2d')
    if (!layer) return undefined
    for (let variant = 0; variant < CROWD_ATLAS_VARIANTS; variant++) {
      const x = (variant % CROWD_ATLAS_SIDE) * stride + half
      const y = Math.floor(variant / CROWD_ATLAS_SIDE) * stride + half
      const points = enemyOutlinePoints(radius * scale, variant * 1.61803398875)
      layer.fillStyle = ENTROPY
      layer.beginPath()
      for (let point = 0; point < points.length; point++) {
        const [dx, dy] = points[point]!
        if (point === 0) layer.moveTo(x + dx, y + dy)
        else layer.lineTo(x + dx, y + dy)
      }
      layer.closePath()
      layer.fill()
      layer.fillStyle = core
      layer.fillRect(x - 2 * scale, y - 2 * scale, 4 * scale, 4 * scale)
    }
    const atlas: CrowdSpriteAtlas = { canvas, stride, worldSide: stride / scale }
    this.crowdAtlases.set(key, atlas)
    // This page never changes. Publishing it once avoids continuous snapshots
    // competing with the visible canvas when thousands of sprites overlap.
    void createImageBitmap(canvas).then(bitmap => {
      if (this.crowdAtlases.get(key) === atlas) atlas.bitmap = bitmap
      else bitmap.close()
    }, () => {})
    return atlas
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, state: GameState, now: number,
    pixelsPerWorld: number, bounds: EnemyViewport): void {
    // Use vector rendering for small crowds and close-ups where the atlas would be upsampled.
    const useAtlas = typeof createImageBitmap === 'function' && state.enemies.length >= BODY_ATLAS_MIN_ENEMIES &&
      pixelsPerWorld <= BODY_ATLAS_SCALE / 1.035
    const crowd = useAtlas && state.enemies.length > BODY_ATLAS_CAPACITY
    // Use a bounded set of raster sizes. The bitmap occupies a similar number of
    // pixels at the fit-to-map zoom, preserving edges without minifying a 2× texture.
    const crowdScale = pixelsPerWorld <= 0.5 ? 0.5 : pixelsPerWorld <= 1 ? 1 : BODY_ATLAS_SCALE
    if (useAtlas && !crowd) this.prepareBodyAtlas(state.enemies, now)
    let lastRadius = NaN
    let lastCore = ''
    let shared: CrowdSpriteAtlas | undefined
    if (crowd && this.crowdBatch === undefined) this.crowdBatch = CrowdBatch.create()
    const batch = crowd ? this.crowdBatch : null
    for (const e of state.enemies) {
      const r = e.radius
      // Include the largest body/tail/net effects when testing the viewport.
      const margin = Math.max(r * 8 + 12, state.cell * Math.max(1, e.netT > 0 ? e.netRadius ?? 0.8 : 0))
      if (e.x < bounds.left - margin || e.x > bounds.right + margin ||
          e.y < bounds.top - margin || e.y > bounds.bottom + margin) continue
      const wobble = e.wobble + e.id * 0.7
      // 啃咬形变：熵体啃塔时**位置不能动**（动了会破坏判定、还会推挤邻居），
      // 但形状可以动 —— 否则高倍速下就是整体轮廓定住 = 肉眼可见的卡顿。
      //
      // 所以这里做两件事（都只在"正在啃"时生效，`bumpK > 0`）：
      //   · 沿撞击方向的挤压拉伸（咬紧-松开），像在啃
      //   · 一个高频的微抖，幅度很小但每帧都在变
      const gnaw = e.bumpK
      const gx = gnaw ? gnaw * Math.sin(now * 13 + wobble * 2.1) * 0.1 : 0
      // T10.6 噬塔游絮：走路一顿一顿（把连续的抖动量化成台阶），
      // 贴塔蓄力时改用高频微抖，不再上下跳。
      const raider = e.behavior === 'bloodthirsty'
      const jerk = raider && e.attacking === null ? Math.round(Math.sin(now * 7 + wobble) * 1.6) : 0
      const gy = (gnaw ? gnaw * Math.cos(now * 11.3 + wobble * 1.7) * 0.1 : 0) + jerk
      const breathe = 1 + Math.sin(now * 3.1 + wobble) * 0.035 + (gnaw ? gnaw * 0.05 * Math.sin(now * 17 + wobble) : 0)
      if (useAtlas && !gnaw && e.markT <= 0 && e.netT <= 0 && e.attackFlash <= 0 && enemyBodyCanUseAtlas(e)) {
        if (crowd) {
          if (r !== lastRadius || e.core !== lastCore) {
            lastRadius = r
            lastCore = e.core
            shared = this.crowdAtlas(r, e.core, crowdScale)
          }
          if (shared) {
            const variant = (Math.imul(e.id, 0x9e3779b9) >>> 26) % CROWD_ATLAS_VARIANTS
            const { stride } = shared
            const side = shared.worldSide * breathe
            if (batch) batch.add(ctx, shared, variant, e.x, e.y, side)
            else ctx.drawImage(shared.bitmap ?? shared.canvas, (variant % CROWD_ATLAS_SIDE) * stride,
              Math.floor(variant / CROWD_ATLAS_SIDE) * stride, stride, stride,
              e.x - side * 0.5, e.y - side * 0.5, side, side)
            continue
          }
        }
        const slot = e.id % BODY_ATLAS_CAPACITY
        const snapshot = this.bodyAtlas[Math.floor(slot / BODY_ATLAS_PAGE)]?.snapshot
        const outline = this.enemyOutlines.get(e)
        const localSlot = slot % BODY_ATLAS_PAGE
        if (snapshot && outline && snapshot.owners[localSlot] === outline && outline.radius === r && outline.wobble === wobble && outline.core === e.core) {
          batch?.flush(ctx)
          const centerX = (localSlot % BODY_ATLAS_COLS + 0.5) * BODY_ATLAS_CELL
          const centerY = (Math.floor(localSlot / BODY_ATLAS_COLS) + 0.5) * BODY_ATLAS_CELL
          const { crop } = outline
          const half = crop * breathe / BODY_ATLAS_SCALE
          ctx.drawImage(snapshot.bitmap, centerX - crop, centerY - crop, 2 * crop, 2 * crop,
            e.x - half, e.y - half, 2 * half, 2 * half)
          continue
        }
      }
      batch?.flush(ctx)
      // 54 号 V11：命中挤压 —— 沿弹道方向压到 0.86，垂直方向微微鼓起，60ms 回弹
      const sq = e.squashT > 0 ? Math.min(1, e.squashT / 0.06) : 0
      const su = sq > 0 ? Math.cos(e.squashAng) : 1
      const sv = sq > 0 ? Math.sin(e.squashAng) : 0
      const sAlong = 1 - 0.14 * sq
      const sPerp = 1 + 0.06 * sq
      // T10.6 疾行细流：细长菱形，沿速度方向拉长（不是圆、也不是五边形）
      const runner = e.behavior === 'runner'
      const slowed = e.slowT > 0
      const spd = runner || slowed ? Math.hypot(e.vx, e.vy) || 1 : 1
      const ux = runner || slowed ? e.vx / spd : 0
      const uy = runner || slowed ? e.vy / spd : 0
      ctx.beginPath()
      if (runner) {
        const nose = r * 2.0 * breathe
        const tail = r * 1.1
        const side = r * 0.62
        ctx.moveTo(e.x + ux * nose + gx, e.y + uy * nose + gy)
        ctx.lineTo(e.x - uy * side + gx, e.y + ux * side + gy)
        ctx.lineTo(e.x - ux * tail + gx, e.y - uy * tail + gy)
        ctx.lineTo(e.x + uy * side + gx, e.y - ux * side + gy)
      } else {
        const outline = this.enemyOutline(e, r, wobble)
        for (let k = 0; k < outline.points.length; k++) {
          const [ox0, oy0] = outline.points[k]!
          let ox = ox0 * breathe + gx
          let oy = oy0 * breathe + gy
          if (sq > 0) {
            const along = ox * su + oy * sv
            const perp = -ox * sv + oy * su
            ox = su * along * sAlong - sv * perp * sPerp
            oy = sv * along * sAlong + su * perp * sPerp
          }
          const px = e.x + ox
          const py = e.y + oy
          if (k === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
      }
      ctx.closePath()
      // 先填身体，再画拖尾。
      // 顺序不能反：尾线会 `beginPath()`，反了就会把身体多边形冲掉 ——
      // 那样被减速的熵体只剩一个核（守夜灯的雾也因此没有身体可盖）。
      const tinted = runner || raider || e.defense > 0
      ctx.fillStyle =
        e.hitFlash > 0
          ? PAL.entropyFlash
          : slowed
            ? PAL.entropyDeep
            : tinted
              ? e.color
              : ENTROPY
      ctx.fill()

      // T10.6 疾行细流：身后三道渐淡的冷色尾迹，越跑越长
      if (runner) {
        const tailLen = r * (2.6 + Math.min(2.4, spd * 0.7))
        for (let i = 0; i < 3; i++) {
          const a = 0.42 - i * 0.12
          const from = r * 1.2 + tailLen * i * 0.2
          const to = from + tailLen * 0.25
          ctx.strokeStyle = rgba(e.color, a)
          ctx.lineWidth = Math.max(0.5, STROKE.thin - i * 0.1)
          ctx.beginPath()
          ctx.moveTo(e.x - ux * from, e.y - uy * from)
          ctx.lineTo(e.x - ux * to, e.y - uy * to)
          ctx.stroke()
        }
      }

      // N10「守夜灯」：软控（35% / 2s）在身上盖一层极薄的青雾，跟着减速一起走完。
      // 只认 35% 这一档：捕网的 85% 有自己的网格，不需要再糊一层；
      // 两件同时生效时 pct 取 0.85，雾自然让位。
      if (e.slowT > 0 && Math.abs(e.slowPct - LAMP_SLOW_PCT) < 1e-6) {
        const fade = Math.min(1, e.slowT / 0.4)
        ctx.fillStyle = rgba(PAL.orderSoft, 0.3 * fade)
        ctx.fill()
      }

      // T8 拖拽：被减速的熵体颜色压深一档，并在身后拖一小截尾巴
      if (slowed) {
        ctx.strokeStyle = rgba(PAL.entropyDeep, 0.7)
        ctx.lineWidth = STROKE.bold
        ctx.beginPath()
        ctx.moveTo(e.x - ux * r * 0.6, e.y - uy * r * 0.6)
        ctx.lineTo(e.x - ux * (r * 1.5 + 4), e.y - uy * (r * 1.5 + 4))
        ctx.stroke()
      }

      // 核：一个更暗的小方块（跟着一起抖）
      ctx.fillStyle = e.core
      ctx.fillRect(e.x - 2 + gx, e.y - 2 + gy, 4, 4)

      // T10.6 结壳残块：外层方壳（直角 = 序，不画圆）。
      // 两段式：壳在 → 完整方框；壳碎（hp ≤ 50%）→ 只剩四角断片 + 一道裂痕。
      if (e.defense > 0) {
        const shell = r + 3
        const broken = e.hp <= e.maxHp * 0.5
        const stress = 1 - Math.max(0, e.hp) / Math.max(1, e.maxHp)
        if (!broken) {
          ctx.strokeStyle = rgba(PAL.grayLight, 0.9)
          ctx.lineWidth = STROKE.bold
          ctx.strokeRect(e.x - shell, e.y - shell, shell * 2, shell * 2)
          // 壳内四角的小直角，让"壳"和"身体"分层
          ctx.strokeStyle = rgba(PAL.graySoft, 0.35)
          ctx.lineWidth = STROKE.thin
          const c = shell * 0.55
          for (let k = 0; k < 4; k++) {
            const sx = k % 2 === 0 ? -1 : 1
            const sy = k < 2 ? -1 : 1
            ctx.beginPath()
            ctx.moveTo(e.x + sx * c, e.y + sy * shell)
            ctx.lineTo(e.x + sx * c, e.y + sy * c)
            ctx.lineTo(e.x + sx * shell, e.y + sy * c)
            ctx.stroke()
          }
          // 挨打后先出现细裂纹（壳还没碎）
          if (stress > 0.18 || e.hitFlash > 0) {
            ctx.strokeStyle = rgba(PAL.black, 0.55)
            ctx.lineWidth = STROKE.thin
            ctx.beginPath()
            ctx.moveTo(e.x - shell * 0.15, e.y - shell)
            ctx.lineTo(e.x + shell * 0.05, e.y - shell * 0.25)
            ctx.lineTo(e.x - shell * 0.2, e.y + shell * 0.1)
            if (stress > 0.32 || e.hitFlash > 0) {
              ctx.moveTo(e.x + shell, e.y + shell * 0.2)
              ctx.lineTo(e.x + shell * 0.25, e.y + shell * 0.05)
            }
            ctx.stroke()
          }
        } else {
          // 壳碎：四个角留下断片；裂痕固定朝向，不随帧跳动
          ctx.strokeStyle = rgba(PAL.grayMid, 0.75)
          ctx.lineWidth = STROKE.bold
          const arm = shell * 0.45
          for (let k = 0; k < 4; k++) {
            const sx = k % 2 === 0 ? -1 : 1
            const sy = k < 2 ? -1 : 1
            ctx.beginPath()
            ctx.moveTo(e.x + sx * shell, e.y + sy * (shell - arm))
            ctx.lineTo(e.x + sx * shell, e.y + sy * shell)
            ctx.lineTo(e.x + sx * (shell - arm), e.y + sy * shell)
            ctx.stroke()
          }
          ctx.strokeStyle = rgba(PAL.black, 0.65)
          ctx.lineWidth = STROKE.thin
          ctx.beginPath()
          ctx.moveTo(e.x - shell * 0.75, e.y - shell * 0.2)
          ctx.lineTo(e.x - shell * 0.2, e.y + shell * 0.15)
          ctx.lineTo(e.x + shell * 0.1, e.y - shell * 0.3)
          ctx.lineTo(e.x + shell * 0.65, e.y + shell * 0.25)
          ctx.stroke()
        }
      }

      // T10.6 噬塔游絮：贴塔时蓄力 0.3 秒 —— 方框从里向外压紧，咬下去那一下消失
      if (raider && e.attacking !== null && e.attacking >= 0) {
        const until = e.attackInterval - (state.time - e.hitAt)
        if (until > 0 && until <= 0.3) {
          const k = 1 - until / 0.3
          const cr = r + 2 + 7 * (1 - k)
          ctx.strokeStyle = rgba(ENTROPY, 0.25 + 0.55 * k)
          ctx.lineWidth = STROKE.line
          ctx.strokeRect(e.x - cr, e.y - cr, cr * 2, cr * 2)
        }
      }

      if (e.netT > 0) {
        const t = Math.min(1,(e.netMax-e.netT)/NET_LOOK.gather)
        const r = e.netRadius ?? 0.8
        const w = state.cell * (r + (Math.min(r,NET_LOOK.caught)-r)*t)
        this.drawMesh(ctx,e.x,e.y,w,Math.min(1,e.netT/NET_LOOK.fade)*0.55)
      }

      // 56 V22 破甲弹芯：标记期间描边 alpha 提高 0.15
      if (e.markT > 0) {
        ctx.strokeStyle = rgba(PAL.orderSoft, 0.45)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(e.x - r, e.y - r, r * 2, r * 2)
      }

      // T9.3.1：命中直角十字火花（1px，不随缩放变粗）
      if (e.hitFlash > 0) {
        const a = Math.min(1, e.hitFlash / 0.12)
        ctx.save()
        ctx.strokeStyle = rgba(ORDER, a * 0.9)
        ctx.lineWidth = STROKE.line
        const arm = 5 + r * 0.35
        ctx.beginPath()
        ctx.moveTo(e.x - arm, e.y)
        ctx.lineTo(e.x + arm, e.y)
        ctx.moveTo(e.x, e.y - arm)
        ctx.lineTo(e.x, e.y + arm)
        ctx.stroke()
        // 命中环 + 四道斜火花：让"打中了"比"擦过去"更响
        ctx.globalAlpha = a * 0.45
        ctx.beginPath()
        ctx.arc(e.x, e.y, 3 + (1 - a) * (r + 7), 0, Math.PI * 2)
        ctx.stroke()
        ctx.globalAlpha = a
        for (let k = 0; k < 4; k++) {
          const ang = Math.PI / 4 + (k * Math.PI) / 2
          ctx.beginPath()
          ctx.moveTo(e.x + Math.cos(ang) * (r + 1), e.y + Math.sin(ang) * (r + 1))
          ctx.lineTo(e.x + Math.cos(ang) * (r + 6), e.y + Math.sin(ang) * (r + 6))
          ctx.stroke()
        }
        ctx.globalAlpha = 1
        ctx.restore()
      }

      // 撞击瞬间：1px 方框只闪一下，不是一直挂着
      if (e.attackFlash > 0) {
        const a = Math.min(1, e.attackFlash / 0.24)
        ctx.strokeStyle = rgba(ENTROPY, 0.25 + 0.55 * a)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(e.x - r - 1.5, e.y - r - 1.5, r * 2 + 3, r * 2 + 3)
      }
    }
    batch?.flush(ctx)
  }

  /**
   * 54 号 P1a：弹丸按 form 分派，不再读 p.visual。
   * 五种形态：箭（细线）/ 石（粗慢）/ 抛物线 / 激光（白脉冲）/ 电弧（折线闪电）。
   * PROJECTILE_STYLES 降级为旧外观的基线参数，不在这里决定外观。
   */
  private drawProjectiles(ctx: CanvasRenderingContext2D, state: GameState, now: number): void {
    const nowMs = now * 1000
    // 58 号 M-77：新裂出来的小箭 → 原地一个 0.1s 白点 + N 条 4px 方向线
    this.noticeSplitBursts(state)
    for (const p of state.projectiles) {
      if (p.launchDelay && p.launchDelay > 0) continue
      const form = p.form ?? DEFAULT_FORM
      // N08：先落一层 1px 高的投射阴影（下移 3~5px），弹体才像"离地飞"而不是贴在格子上
      if (form.net) { this.drawFlyingNet(ctx,state,p); continue }
      this.drawProjectileShadow(ctx, p, form)
      // N06 光：一条极细直线 + 亮点头部，无拖尾、不弯
      if (form.glow === 'pulse') {
        this.drawBeam(ctx, p, form)
        continue
      }
      // N06 浆：团块 + 伴随点，边缘呼吸
      if (form.glow === 'plasma') {
        this.drawPlasmaBlob(ctx, state, p, form, now)
        continue
      }
      // N06 电：锯齿折线闪电，每 24ms 重采样一次
      if (form.glow === 'arc') {
        this.drawCurrent(ctx, state, p, form, nowMs)
        continue
      }
      // 56 V16/V17/V19：这三件有自己的弹体画法，别掉进"穿透亮线"通用分支
      if (form.rail || form.spear || form.jar) {
        this.drawStraightShot(ctx, state, p, form, now)
        continue
      }
      // 58 号 M-77（Terry 截图：「装载了穿透的制式箭矢，一直都有这种长条形残影」）：
      //   原来穿透弹走一条专属画法 —— 从「上一帧位置再退 0.5+trail 格」画到弹头，
      //   0.75 格 ≈ 27px 的 `#aef4ff` 亮线，还带一个方点。速度越快这条线越长，
      //   看着就是一条甩不掉的长条。现在取消这条专属分支，穿透弹和普通箭同一套画法：
      //   **一根固定长度的短条形**，长度只跟件的 trail 有关，跟速度无关。
      //   穿透的辨识交给 V7 的入口→出口贯穿线（那是命中留下的，不是弹体本身）。
      // V3：动力件是投石机 → 走弧线（判定仍是直线，弧只是表现）
      if (form.track === 'arc') {
        this.drawArcShot(ctx, state, p, form, now)
        continue
      }
      this.drawStraightShot(ctx, state, p, form, now)
    }
  }

  /** 从折好的束网拉成带经纬线的菱形；不经过子弹、光束或拖尾画法。 */
  private drawFlyingNet(ctx: CanvasRenderingContext2D, state: GameState, p: GameState['projectiles'][number]): void {
    const age = p.flightAge ?? 0
    const t = netOpening(age)
    const w = netHalfWidth(age) * state.cell
    const h = state.cell * (0.08 + t * 0.16)
    ctx.save()
    ctx.translate(p.x,p.y)
    ctx.rotate(Math.atan2(p.vy,p.vx) + Math.PI / 4)
    ctx.scale(h / w,1)
    ctx.fillStyle = rgba(PAL.graySoft,0.10)
    ctx.fillRect(-w,-w,w*2,w*2)
    this.drawMesh(ctx,0,0,w,0.75)
    ctx.strokeStyle = rgba(PAL.graySoft,0.95)
    ctx.lineWidth = STROKE.line
    ctx.strokeRect(-w,-w,w*2,w*2)
    ctx.restore()
  }

  private drawMesh(ctx: CanvasRenderingContext2D, x:number, y:number, w:number, alpha:number): void {
    ctx.strokeStyle = rgba(PAL.graySoft,alpha)
    ctx.lineWidth = STROKE.thin
    ctx.beginPath()
    for (let i=0; i<=4; i++) {
      const d = w * (i/2-1)
      ctx.moveTo(x+d,y-w); ctx.lineTo(x+d,y+w)
      ctx.moveTo(x-w,y+d); ctx.lineTo(x+w,y+d)
    }
    ctx.stroke()
  }

  private drawOil(ctx: CanvasRenderingContext2D,state:GameState):void {
    for (const p of state.oil ?? []) {
      const r = OIL.radius * state.cell
      const fade = Math.min(1,p.life / 0.4)
      ctx.fillStyle = rgba(p.lit ? ENTROPY : PAL.black, fade * (p.lit ? 0.23 : 0.42))
      ctx.strokeStyle = rgba(p.lit ? ENTROPY : PAL.grayMid,fade * 0.45)
      ctx.lineWidth = STROKE.thin
      ctx.beginPath()
      for (let i=0; i<13; i++) {
        const a = i*Math.PI*2/13
        const d = r*(0.7 + hash01(p.x*0.59+p.y*0.83+i*9.19)*0.30)
        if (i===0) ctx.moveTo(p.x+Math.cos(a)*d,p.y+Math.sin(a)*d)
        else ctx.lineTo(p.x+Math.cos(a)*d,p.y+Math.sin(a)*d)
      }
      ctx.closePath(); ctx.fill(); ctx.stroke()
    }
  }

  /**
   * N08 · 投射阴影：所有弹体在下方 3~5px 处投一个 1px 高的暗影，
   * 宽度 = 弹体宽度 × 1.2。下落距离由弹丸 id 定死（不闪、不随机）。
   */
  private drawProjectileShadow(
    ctx: CanvasRenderingContext2D,
    p: GameState['projectiles'][number],
    form: Form,
  ): void {
    const w = this.projectileBodyWidth(form) * DECAL.shadowWidthMul
    const drop =
      DECAL.shadowDropMin +
      (DECAL.shadowDropMax - DECAL.shadowDropMin) * hash01(p.id * 17.3)
    ctx.fillStyle = rgba(PAL.black, DECAL.shadowAlpha)
    ctx.fillRect(p.x - w / 2, p.y + drop, w, DECAL.shadowH)
  }

  /** 弹体在画面上的近似宽度（px），只喂给投射阴影。 */
  private projectileBodyWidth(form: Form): number {
    if (form.glow === 'pulse') {
      return Math.max(STROKE.thin, Math.min(FORM_LOOK.beamHead, FORM_LOOK.beamCore * form.widthMul))
    }
    if (form.glow === 'plasma') {
      const grow = Math.max(0.85, Math.min(1.15, Math.sqrt(Math.max(0.1, form.widthMul))))
      return FORM_LOOK.plasmaRadius * 2 * grow
    }
    if (form.glow === 'arc') return STROKE.bold
    if (form.rail) return STROKE.bold
    if (form.jar) return 4
    if (form.body === 'stone') return FORM_LOOK.stoneEdgeMax
    if (form.body === 'pellet') return Math.max(0.6, form.widthMul)
    if (form.body === 'arrow') return Math.max(1, 1.6 * Math.max(0.55, form.widthMul))
    return 1 + Math.max(0.6, form.widthMul)
  }

  /** 平地普通弹：箭是细线 + 小方点，石是粗线 + 5×5 实心方块（不发光） */
  private drawStraightShot(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    p: GameState['projectiles'][number],
    form: Form,
    now: number,
  ): void {
    // 56 V16：磁轨弹丸只有一个 2×2 白点，不画拖尾（拖尾会和激光撞）
    if (form.rail) {
      ctx.fillStyle = PAL.white
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2)
      return
    }
    // 56 V19：燃油罐飞行时旋转（4×3 方块 + 一条高光）
    if (form.jar) {
      const ang = now * 6
      ctx.save()
      const t = p.arcT ?? 0
      const lift = Math.sin(Math.PI * t) * (p.arcTotal ?? 0) * form.arcHeight * 0.5
      ctx.translate(p.x, p.y - lift)
      ctx.rotate(ang)
      ctx.fillStyle = PAL.grayMid
      ctx.fillRect(-2, -1.5, 4, 3)
      ctx.fillStyle = PAL.error
      ctx.fillRect(-1.5, -1.2, 1, 2.4)
      ctx.restore()
      return
    }
    // 56 V17 标枪不再单独画两段杆身：54 号 V7 要求箭 / 标枪共用同一套箭形，
    // 差异只由 form.widthMul / trail 与重/裂/追档位缩放表达（枪尖命中标记仍走 spearTip）。
    // 2026-11-11 量感打通：下限 0.6px（气压风箱 0.75 / 冰锥 0.8 / 棱镜 0.9 才有意义）
    const w = Math.max(0.6, form.widthMul)
    const trail = form.trail * state.cell
    if (form.body === 'stone') {
      // N06 石：短、厚、偏暗的拖尾（石头不发光，整颗只用灰）
      const tail = Math.min(FORM_LOOK.stoneTrailLen, trail)
      ctx.strokeStyle = rgba(PAL.grayMid, 0.32)
      ctx.lineWidth = FORM_LOOK.stoneTrailW
      ctx.beginPath()
      ctx.moveTo(p.x - p.vx * tail, p.y - p.vy * tail)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
      this.drawStoneBody(ctx, p.x, p.y, Math.atan2(p.vy, p.vx), now, p)
      return
    }
    if (form.body === 'pellet') {
      ctx.strokeStyle = rgba(PAL.orderPale, 0.8)
      ctx.lineWidth = w
      ctx.beginPath()
      ctx.moveTo(p.x - p.vx * trail, p.y - p.vy * trail)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
      ctx.fillStyle = PAL.orderFlash
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2)
      return
    }
    // 箭 / 标枪：一套箭形（杆 + 箭头 + 尾羽），按飞行方向旋转。
    // 不再画一条从上一帧位置拖过来的直线 —— 线有方向、会随速度变长，就是"残影"。
    if (form.body === 'arrow') {
      this.drawArrow(ctx, p.x, p.y, Math.atan2(p.vy, p.vx), this.arrowLook(p, form, state.cell))
      return
    }
    // spark / 其他弹体：保持原来的一小截亮线 + 方点，不套箭形
    const len = Math.max(4, Math.min(ARROW_TRAIL_MAX, trail))
    ctx.strokeStyle = rgba(ORDER, 0.85)
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(p.x - p.vx * len, p.y - p.vy * len)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ctx.fillStyle = ORDER
    const s = 1 + w
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s)
  }

  /**
   * N06 石：厚重的不规则多边形。
   *
   * · 6~7 边，边长 3~6px（每颗、每个顶点都由 `hash01` 定死，不用 Math.random）
   * · 填充灰、1px 暗描边；不发光 —— 和序青的箭 / 光 / 电 / 浆一眼分开
   * · 自转 = 弹道方向 + `now × 转速`（慢），所以在直线和抛物线上都能看出"沉"
   */
  private drawStoneBody(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    dirAng: number,
    now: number,
    p: GameState['projectiles'][number],
  ): void {
    const sides = FORM_LOOK.stoneSides + (hash01(p.id * 3.1) > 0.5 ? 1 : 0)
    const spin = dirAng + now * FORM_LOOK.stoneSpin + hash01(p.id * 7.7) * Math.PI * 2
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(spin)
    ctx.beginPath()
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2
      // 先定边长，再换算外接半径（正多边形：边长 = 2R·sin(π/n)）
      const edge =
        FORM_LOOK.stoneEdgeMin +
        (FORM_LOOK.stoneEdgeMax - FORM_LOOK.stoneEdgeMin) * hash01(p.id * 13.7 + i * 2.9)
      const r = edge / (2 * Math.sin(Math.PI / sides))
      const vx = Math.cos(a) * r
      const vy = Math.sin(a) * r
      if (i === 0) ctx.moveTo(vx, vy)
      else ctx.lineTo(vx, vy)
    }
    ctx.closePath()
    ctx.fillStyle = rgba(PAL.grayLight, 0.95)
    ctx.fill()
    ctx.strokeStyle = rgba(PAL.ink, 0.95)
    ctx.lineWidth = STROKE.line
    ctx.stroke()
    ctx.restore()
  }

  /**
   * 58 号 M-77：箭 = 细杆 + 等腰三角箭头 + 两片尾羽，整体按弹道旋转。
   * 长度 / 亮度随穿透次数衰减；分裂出的小箭整体 ×0.72。拖尾封顶 8px、极细。
   */
  private drawArrow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    ang: number,
    look: ArrowLook,
  ): void {
    const total = (ARROW_SHAFT + ARROW_HEAD_LEN) * look.lenScale
    const headLen = ARROW_HEAD_LEN * look.lenScale
    const shaftLen = Math.max(1, total - headLen)
    const shaftW = Math.max(0.55, 1.6 * look.wScale)
    const headW = Math.max(shaftW + 0.9, ARROW_HEAD_W * look.lenScale * Math.max(0.75, look.wScale))
    const alpha = Math.max(0, Math.min(1, look.alpha))

    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(ang)

    // 拖尾：不超过 8px、0.6px 细，近端亮一点、远端几乎消失 —— 只给"在动"的暗示，不成条
    if (look.trail > 0.5) {
      const tail = -total / 2
      ctx.lineWidth = STROKE.fine
      ctx.strokeStyle = rgba(ORDER, alpha * 0.28)
      ctx.beginPath()
      ctx.moveTo(tail - look.trail * 0.5, 0)
      ctx.lineTo(tail, 0)
      ctx.stroke()
      ctx.strokeStyle = rgba(ORDER, alpha * 0.1)
      ctx.beginPath()
      ctx.moveTo(tail - look.trail, 0)
      ctx.lineTo(tail - look.trail * 0.5, 0)
      ctx.stroke()
    }

    // 尾羽：两片 4px 斜线，与杆成 ±28°
    const tailX = -total / 2 + 0.5
    const featherX = -Math.cos(ARROW_FEATHER_ANG) * ARROW_FEATHER * look.lenScale
    const featherY = Math.sin(ARROW_FEATHER_ANG) * ARROW_FEATHER * look.lenScale
    ctx.strokeStyle = rgba(ORDER, alpha * 0.75)
    ctx.lineWidth = Math.max(STROKE.light, shaftW * 0.6)
    ctx.beginPath()
    ctx.moveTo(tailX, 0)
    ctx.lineTo(tailX + featherX, featherY)
    ctx.moveTo(tailX, 0)
    ctx.lineTo(tailX + featherX, -featherY)
    ctx.stroke()

    // 杆
    ctx.fillStyle = rgba(ORDER, alpha)
    ctx.fillRect(-total / 2, -shaftW / 2, shaftLen, shaftW)

    // 箭头：比杆更亮（接近白），等腰三角
    const baseX = total / 2 - headLen
    ctx.fillStyle = rgba(PAL.orderWhite, Math.min(1, alpha + 0.08))
    ctx.beginPath()
    ctx.moveTo(total / 2, 0)
    ctx.lineTo(baseX, -headW / 2)
    ctx.lineTo(baseX, headW / 2)
    ctx.closePath()
    ctx.fill()

    // 裂箭档：箭头上一个斜叉，仍然是箭，不是"分叉线特效"
    if (look.fork) {
      ctx.strokeStyle = rgba(PAL.orderWhite, alpha * 0.9)
      ctx.lineWidth = Math.max(STROKE.light, shaftW * 0.5)
      ctx.beginPath()
      ctx.moveTo(baseX - 1, -headW * 0.35)
      ctx.lineTo(total / 2 - 0.5, headW * 0.35)
      ctx.moveTo(baseX - 1, headW * 0.35)
      ctx.lineTo(total / 2 - 0.5, -headW * 0.35)
      ctx.stroke()
    }
    ctx.restore()

    // 追箭档：头后 6px 一个很淡的短残影（不是拖尾）
    if (look.ghost) {
      ctx.save()
      ctx.translate(x - Math.cos(ang) * 6, y - Math.sin(ang) * 6)
      ctx.rotate(ang)
      ctx.fillStyle = rgba(ORDER, alpha * 0.28)
      ctx.fillRect(-total / 2, -shaftW / 2, shaftLen, shaftW)
      ctx.restore()
    }
  }

  /** 把一条弹丸的 form / visual / 穿透段数折算成箭形参数 */
  private arrowLook(
    p: GameState['projectiles'][number],
    form: Form,
    cell: number,
  ): ArrowLook {
    const style = projectileStyle(p.visual)
    const isSplit = (p.splitDepth ?? 0) > 0
    // 裂弹会 `{...主弹}` 继承 pierceTotal，但它自己 pierceLeft=0 —— 不能再按主弹的穿透段数缩一次
    const stage = isSplit ? 0 : Math.max(0, (p.pierceTotal ?? 0) - p.pierceLeft)
    const pierce = Math.pow(0.85, stage)
    // 最后一穿：弹丸这一帧之后就会消失，先把它画暗一档，收尾不"啪"地断掉
    const wither = !isSplit && (p.pierceTotal ?? 0) > 0 && p.pierceLeft === 1 ? 0.55 : 1
    // 重 / 裂 / 追三档仍保留差异：越重越长越粗
    const tierLen = 0.85 + 0.15 * style.width
    const tierW = 0.7 + 0.3 * style.width
    return {
      lenScale: (isSplit ? 0.72 : 1) * pierce * tierLen,
      wScale: Math.max(0.55, form.widthMul) * (isSplit ? 0.72 : 1) * pierce * tierW,
      alpha: 0.92 * pierce * wither,
      style,
      trail: Math.min(ARROW_TRAIL_MAX, Math.max(0, form.trail * cell)),
      ghost: style.ghost,
      fork: style.fork,
    }
  }

  /**
   * 58 号 M-77：分裂出的小箭第一次出现在场上时，在炸开点补一个 0.1s 白点 +
   * N 条 4px 方向线。弹丸和标记都由渲染层看 `state.projectiles` 生成，
   * 不需要 sim 再多推一种 fx（M-77 已经删掉了旧的 splitLine 特效）。
   */
  private noticeSplitBursts(state: GameState): void {
    if (state.projectiles.length === 0) return
    let maxId = this.seenProjMax
    const fresh: GameState['projectiles'] = []
    for (const p of state.projectiles) {
      if (p.launchDelay && p.launchDelay > 0) continue
      if (p.id > maxId) maxId = p.id
      if (p.id > this.seenProjMax && (p.splitDepth ?? 0) > 0) fresh.push(p)
    }
    this.seenProjMax = maxId
    if (fresh.length === 0) return
    const groups = new Map<string, GameState['projectiles']>()
    for (const p of fresh) {
      const key = `${Math.round((p.mx ?? p.x) * 4)}:${Math.round((p.my ?? p.y) * 4)}`
      const list = groups.get(key)
      if (list) list.push(p)
      else groups.set(key, [p])
    }
    for (const list of groups.values()) {
      const ox = list[0].mx ?? list[0].x
      const oy = list[0].my ?? list[0].y
      list.forEach((p, i) => {
        this.marks.push({
          kind: 'splitBurst',
          x: ox,
          y: oy,
          x2: ox + p.vx * 4,
          y2: oy + p.vy * 4,
          life: 0.1,
          maxLife: 0.1,
          size: 4,
          // 只有第一条画白点，其余只画方向线（同一个点不重复叠亮）
          value: i === 0 ? 1 : 0,
        })
      })
      // N19：电流分裂瞬间，原点再补一道 2px 电花（白点 + 方向线是"炸"，电花才是"电"）
      if (list.some((p) => p.form?.glow === 'arc')) {
        this.marks.push({
          kind: 'arcSpark',
          x: ox,
          y: oy,
          life: 0.12,
          maxLife: 0.12,
          size: FORM_LOOK.zapSparkSplit,
        })
      }
    }
  }

  /** V3：抛物线 = 二次贝塞尔，控制点抬到中点上方 0.45 × 距离；终点跟目标当前位置 */
  private drawArcShot(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    p: GameState['projectiles'][number],
    form: Form,
    now: number,
  ): void {
    const tgt = state.enemies.find((e) => e.id === p.targetId && e.hp > 0)
    const ex = tgt ? tgt.x : p.x
    const ey = tgt ? tgt.y : p.y
    const sx = p.mx ?? p.x
    const sy = p.my ?? p.y
    const dist = Math.hypot(ex - sx, ey - sy)
    const cx = (sx + ex) / 2
    const cy = (sy + ey) / 2 - dist * (form.arcHeight ?? 0.45)
    const at = (u: number): { x: number; y: number } => {
      const m = 1 - u
      return { x: m * m * sx + 2 * m * u * cx + u * u * ex, y: m * m * sy + 2 * m * u * cy + u * u * ey }
    }
    const t = Math.min(1, Math.max(0, p.arcT ?? 0))
    const stone = form.body === 'stone'
    // 2026-11-11 量感打通：下限从 1px 放到 0.6px（细弹要能比箭细，否则 0.75/0.8/0.9 全被抬平）
    const w = Math.max(0.6, form.widthMul)
    const head = at(t)
    if (form.body === 'arrow') {
      // 箭形抛物线：不画长弧线拖尾（那又会变成"甩不掉的长条"），
      // 弧线由**箭头随切线旋转**表达：上升段朝上、下落段朝下，一眼能看出是在走弧。
      const dxdt = 2 * (1 - t) * (cx - sx) + 2 * t * (ex - cx)
      const dydt = 2 * (1 - t) * (cy - sy) + 2 * t * (ey - cy)
      this.drawArrow(ctx, head.x, head.y, Math.atan2(dydt, dxdt), this.arrowLook(p, form, state.cell))
      return
    }
    // 拖尾沿弧线回退一小段（不是直线，所以能看出弧）
    // 2026-11-11：段长跟随 form.trail —— 之前写死 0.22，配重抛臂 0.6 / 扭力绞盘 0.3 全被吞掉
    // N06 石：拖尾再收短一档，并且厚、暗 —— 和箭的极细渐隐区分开
    const span = stone
      ? Math.min(0.18, Math.max(0.06, 0.22 * (form.trail / 0.25)))
      : Math.min(0.55, Math.max(0.06, 0.22 * (form.trail / 0.25)))
    const from = Math.max(0, t - span)
    ctx.strokeStyle = stone ? rgba(PAL.grayMid, 0.32) : rgba(ORDER, 0.75)
    ctx.lineWidth = stone ? FORM_LOOK.stoneTrailW : w
    ctx.beginPath()
    for (let i = 0; i <= 5; i++) {
      const pt = at(from + (t - from) * (i / 5))
      if (i === 0) ctx.moveTo(pt.x, pt.y)
      else ctx.lineTo(pt.x, pt.y)
    }
    ctx.stroke()
    if (stone) {
      const dxdt = 2 * (1 - t) * (cx - sx) + 2 * t * (ex - cx)
      const dydt = 2 * (1 - t) * (cy - sy) + 2 * t * (ey - cy)
      this.drawStoneBody(ctx, head.x, head.y, Math.atan2(dydt, dxdt), now, p)
    } else {
      ctx.fillStyle = ORDER
      const s = 1 + w
      ctx.fillRect(head.x - s / 2, head.y - s / 2, s, s)
    }
  }

  /**
   * N06 光：一条极细的直线（白芯 1px）+ 2px 亮点头部，**不许拖尾**。
   *
   * 线从炮口一直指到弹头（不是从弹头往回拖），所以读起来是「打过去的一道」，
   * 不是「飞着的一根箭」。外晕只做很淡的一层：远处可见，但轮廓仍然细。
   * 粗细仍由 `form.widthMul` 收放（激光 1.2、聚焦环 0.55），不会变成平行判断。
   */
  private drawBeam(ctx: CanvasRenderingContext2D, p: GameState['projectiles'][number], form: Form): void {
    const sx = p.mx ?? p.x
    const sy = p.my ?? p.y
    // 58 号 M-74：丢目标后只留 0.08s，按剩余寿命淡出（不然白线会"啪"地断在半空）
    const fade = p.life < MISS_FADE_PAD ? Math.max(0, p.life / MISS_FADE_PAD) : 1
    const core = Math.max(STROKE.thin, Math.min(FORM_LOOK.beamHead, FORM_LOOK.beamCore * form.widthMul))
    ctx.strokeStyle = rgba(PAL.orderSoft, 0.32 * fade)
    ctx.lineWidth = FORM_LOOK.beamHalo
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ctx.strokeStyle = rgba(PAL.white, fade)
    ctx.lineWidth = core
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    // 亮点头部：2px 方点，跟着弹头走
    const head = Math.max(FORM_LOOK.beamHead, core * 1.5)
    ctx.fillStyle = rgba(PAL.white, fade)
    ctx.fillRect(p.x - head / 2, p.y - head / 2, head, head)
  }

  /**
   * N06 浆：一团会呼吸的团块。
   *
   * · 主体 = 半径 4px 的圆，边缘按 `sin(now)` 呼吸（每颗相位由 id 定死）
   * · 2~3 个更小的伴随点绕着主体转 —— 轮廓是"团 + 点"，不是线
   * · 拖尾 = 3 团更小更淡的圆，沿速度反方向铺开，短、软、渐隐
   */
  private drawPlasmaBlob(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    p: GameState['projectiles'][number],
    form: Form,
    now: number,
  ): void {
    // 58 号 M-74：丢目标后的 0.08s 收尾，整团淡出
    const fade = p.life < MISS_FADE_PAD ? Math.max(0, p.life / MISS_FADE_PAD) : 1
    // widthMul 只做 0.85~1.15 的收放：等离子体 ≈ 4px，离子束略小，但仍是一团
    const r =
      FORM_LOOK.plasmaRadius *
      Math.max(0.85, Math.min(1.15, Math.sqrt(Math.max(0.1, form.widthMul))))
    const phase = hash01(p.id * 11.3) * Math.PI * 2
    const breath = 1 + FORM_LOOK.plasmaBreath * Math.sin(now * 7 + phase)
    const body = r * breath

    // 拖尾：短、软、渐隐
    const step = (form.trail * state.cell) / FORM_LOOK.plasmaTrailPuffs
    for (let i = FORM_LOOK.plasmaTrailPuffs - 1; i >= 0; i--) {
      const k = (i + 1) / FORM_LOOK.plasmaTrailPuffs
      const tr = body * (0.62 - 0.14 * i)
      ctx.fillStyle = rgba(PAL.orderBright, 0.16 * fade * (1 - k * 0.6))
      ctx.beginPath()
      ctx.arc(p.x - p.vx * step * (i + 1), p.y - p.vy * step * (i + 1), tr, 0, Math.PI * 2)
      ctx.fill()
    }

    // 外晕 + 主体
    ctx.fillStyle = rgba(PAL.orderBright, 0.32 * fade)
    ctx.beginPath()
    ctx.arc(p.x, p.y, body, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = rgba(PAL.orderSoft, 0.75 * fade)
    ctx.beginPath()
    ctx.arc(p.x, p.y, body * 0.78, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = rgba(PAL.orderPale, 0.9 * fade)
    ctx.beginPath()
    ctx.arc(p.x, p.y, body * 0.42, 0, Math.PI * 2)
    ctx.fill()

    // 2~3 个更小的伴随点：绕主体转，周期与主体呼吸错开
    const companions = FORM_LOOK.plasmaCompanions + (hash01(p.id * 5.3) > 0.5 ? 1 : 0)
    for (let i = 0; i < companions; i++) {
      const a = now * 2.4 + (i / companions) * Math.PI * 2 + phase
      const orbit = body * FORM_LOOK.plasmaOrbit
      const cr = FORM_LOOK.plasmaCompanionR * (1 + 0.25 * Math.sin(now * 9 + i * 1.7 + phase))
      ctx.fillStyle = rgba(PAL.orderSoft, 0.55 * fade)
      ctx.beginPath()
      ctx.arc(p.x + Math.cos(a) * orbit, p.y + Math.sin(a) * orbit, cr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  /**
   * N19 电：抖动的闪电，不再是"高压石头"。
   *
   * · 方向式锯齿：每段 4~7px，方向在上一段基础上 ±35°（`hash01` 确定式）
   * · 同一 24ms 时间桶内形状固定，下一桶重采；每 192ms 再整体跳一次相位（"活着"）
   * · 分层：外圈柔光（宽 ×1.6 / alpha .22 / `#7fe6ff`）+ 内芯硬线（1px / `#eaffff`）；
   *   链上有等离子体（`plasmaCore`）时内芯 2px 亮白、外圈 alpha 提到 .32
   * · 裂出来的小弹只画 3~4 段短电弧，不再是直线
   * · 两端锚死：炮口不动、弹头必须落在 (bx, by)
   */
  private drawCurrent(ctx: CanvasRenderingContext2D, state: GameState, p: GameState['projectiles'][number], form: Form, nowMs: number): void {
    const tgt = p.free ? null : state.enemies.find((e) => e.id === p.targetId && e.hp > 0)
    const split = (p.splitDepth ?? 0) > 0
    let ax: number
    let ay: number
    let bx: number
    let by: number
    if (form.track === 'arc' && tgt) {
      const ex = tgt.x
      const ey = tgt.y
      const sx = p.mx ?? p.x
      const sy = p.my ?? p.y
      const dist = Math.hypot(ex - sx, ey - sy)
      const cx = (sx + ex) / 2
      const cy = (sy + ey) / 2 - dist * (form.arcHeight ?? 0.45)
      const t = Math.min(1, Math.max(0.001, p.arcT ?? 0))
      const t0 = Math.max(0, t - 0.16)
      const at = (u: number): { x: number; y: number } => {
        const m = 1 - u
        return { x: m * m * sx + 2 * m * u * cx + u * u * ex, y: m * m * sy + 2 * m * u * cy + u * u * ey }
      }
      const a = at(t0)
      const b = at(t)
      ax = a.x
      ay = a.y
      bx = b.x
      by = b.y
    } else {
      // 裂弹是"一截短电"，不是主弹那条等长的线
      const len = state.cell * (split ? 0.2 : 0.35 + form.trail)
      ax = p.x - p.vx * len
      ay = p.y - p.vy * len
      bx = p.x
      by = p.y
    }
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy) || 1
    const baseAng = Math.atan2(dy, dx)
    const bucket = Math.floor(nowMs / FORM_LOOK.zapBucketMs)
    // 192ms 一档的相位：叠在 24ms 重采样上，整条线会"跳"一次
    const gustSeed = Math.floor(nowMs / FORM_LOOK.zapGustEveryMs)
    const steps = split
      ? FORM_LOOK.zapSplitSegMin + (hash01(p.id * 1.7 + gustSeed) > 0.5 ? 1 : 0)
      : Math.max(2, Math.min(16, Math.ceil(len / FORM_LOOK.zapSegTarget)))
    // 同一时间桶内每帧一致；下一桶换一组方向 —— "闪"来自重采样
    const trace = (buck: number): void => {
      const seed = p.id * 2654435761 + buck * 40503 + gustSeed * 7919
      const pts: number[] = [ax, ay]
      let ang = baseAng
      let x = ax
      let y = ay
      for (let i = 1; i <= steps; i++) {
        // ±35° 左右交替：方向式抖动如果纯随机，相邻两段会互相抵消成一条直线；
        // 交替后每一折都朝同一侧甩出去，才读得出「闪电」而不是「折了一下」。
        const turn =
          (0.55 + 0.45 * hash01(seed + i * 7.13)) *
          FORM_LOOK.zapAngleDev *
          (i % 2 === 1 ? 1 : -1)
        ang += turn
        const seg = FORM_LOOK.zapSegMin + (FORM_LOOK.zapSegMax - FORM_LOOK.zapSegMin) * hash01(seed + i * 3.7)
        x += Math.cos(ang) * seg
        y += Math.sin(ang) * seg
        pts.push(x, y)
      }
      // 两端锚死：把末端误差按顶点序号摊回去（炮口不动，弹头落在 b 上）
      const exErr = x - bx
      const eyErr = y - by
      ctx.beginPath()
      for (let i = 0; i <= steps; i++) {
        const px = pts[i * 2] - exErr * (i / steps)
        const py = pts[i * 2 + 1] - eyErr * (i / steps)
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
    }
    trace(bucket)
    // 外圈柔光：同一条折线，宽 ×1.6、很淡
    ctx.strokeStyle = rgba(
      PAL.order,
      form.plasmaCore ? FORM_LOOK.zapHaloAlphaCore : FORM_LOOK.zapHaloAlpha,
    )
    ctx.lineWidth = (form.plasmaCore ? FORM_LOOK.zapCoreWPlasma : FORM_LOOK.zapCoreW) * FORM_LOOK.zapHaloMul
    ctx.stroke()
    // 内芯硬线：1px 青白；有等离子体时 2px 亮白
    if (form.plasmaCore) {
      ctx.strokeStyle = rgba(PAL.white, 0.95)
      ctx.lineWidth = FORM_LOOK.zapCoreWPlasma
    } else {
      ctx.strokeStyle = rgba(PAL.arcCore, 0.95)
      ctx.lineWidth = FORM_LOOK.zapCoreW
    }
    ctx.stroke()
    // 弹头只留 2×2 的小亮点：4×4 的白方块会把闪电重新读成"一截石头"
    ctx.fillStyle = form.plasmaCore ? PAL.white : PAL.orderPale
    ctx.fillRect(bx - 1, by - 1, 2, 2)
  }

  // ------------------------------------------------------------ 编辑器

  private drawEditorPaths(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    if (!view.editor) return
    const cell = state.cell
    ctx.lineWidth = STROKE.line
    ctx.strokeStyle = GREEN
    const shades = {
      [ROAD_NARROW]: rgba(GREEN, 0.12),
      [ROAD_WIDE]: rgba(GREEN, 0.20),
      [ROAD_PLAZA]: rgba(GREEN, 0.30),
      [ROAD_JUNCTION]: rgba(ORDER, 0.28),
    }
    const { surface } = view.editor
    for (let y = 0; y < state.rows; y++) {
      const row = y * state.cols
      for (let x = 0; x < state.cols;) {
        const kind = surface[row + x] as keyof typeof shades
        if (!kind) { x++; continue }
        let end = x + 1
        while (end < state.cols && surface[row + end] === kind) end++
        ctx.fillStyle = shades[kind]
        ctx.fillRect(x * cell, y * cell, (end - x) * cell, cell)
        x = end
      }
    }
    // 手绘岔口：把每个"岔口组"的格子框出来，组权重写在中间
    for (const j of view.editor.junctions) {
      for (let gi = 0; gi < j.groups.length; gi++) {
        const g = j.groups[gi]
        if (g.cells.length === 0) continue
        const on = j.id === view.editor.selJunction && gi === view.editor.selGroup
        ctx.strokeStyle = on ? rgba(ORDER, 0.95) : rgba(GREEN, 0.75)
        ctx.lineWidth = on ? STROKE.bold : STROKE.line
        ctx.setLineDash(on ? [] : [3, 3])
        for (const cellIdx of g.cells) {
          const c = cellCenterOf(cellIdx, state.cols, cell)
          ctx.strokeRect(c.x - cell / 2 + 1.5, c.y - cell / 2 + 1.5, cell - 3, cell - 3)
        }
        ctx.setLineDash([])
        // 权重写在组的重心
        let cx = 0
        let cy = 0
        for (const cellIdx of g.cells) {
          const c = cellCenterOf(cellIdx, state.cols, cell)
          cx += c.x
          cy += c.y
        }
        cx /= g.cells.length
        cy /= g.cells.length
        ctx.fillStyle = on ? ORDER : GREEN
        ctx.font = `bold ${Math.max(9, Math.round(cell * 0.42))}px ui-monospace, monospace`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(g.weight), cx, cy)
        ctx.textAlign = 'start'
        ctx.textBaseline = 'alphabetic'
      }
    }

    for (const s of view.editor.errorSpawns) {
      const c = cellCenterOf(s, state.cols, cell)
      ctx.strokeStyle = rgba(ERROR, 0.9)
      ctx.strokeRect(c.x - cell / 2 + 0.5, c.y - cell / 2 + 0.5, cell - 1, cell - 1)
    }
  }

  private drawEditorGhost(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    if (!view.editor) return
    const cell = state.cell
    const e = view.editor

    // Ctrl 选区：起点框 + 到鼠标的矩形预览（区块网格由 drawBlocks 负责）
    if (e.anchor) {
      const ax = e.anchor.x * cell
      const ay = e.anchor.y * cell
      ctx.strokeStyle = rgba(ORDER, 0.95)
      ctx.lineWidth = STROKE.line
      ctx.strokeRect(ax + 0.5, ay + 0.5, cell - 1, cell - 1)
      ctx.fillStyle = rgba(ORDER, 0.9)
      const mx = ax + cell / 2
      const my = ay + cell / 2
      ctx.fillRect(mx - 4, my - 0.5, 8, 1)
      ctx.fillRect(mx - 0.5, my - 4, 1, 8)
      if (e.ghost) {
        const gx = Math.min(e.anchor.x, e.ghost.x)
        const gy = Math.min(e.anchor.y, e.ghost.y)
        const w = Math.abs(e.ghost.x - e.anchor.x) + 1
        const h = Math.abs(e.ghost.y - e.anchor.y) + 1
        ctx.setLineDash([4, 4])
        ctx.strokeStyle = rgba(ORDER, 0.55)
        ctx.strokeRect(gx * cell + 0.5, gy * cell + 0.5, w * cell - 1, h * cell - 1)
        ctx.setLineDash([])
      }
    }
    if (!e.ghost) return
    // 光标框：地图外也照画（铺到哪长到哪），青色，不再用"整张图是否合法"染色
    const { x, y } = e.ghost
    ctx.fillStyle = rgba(ORDER, 0.08)
    ctx.fillRect(x * cell, y * cell, cell, cell)
    ctx.strokeStyle = rgba(ORDER, 0.95)
    ctx.lineWidth = STROKE.line
    ctx.strokeRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1)
  }

  // ------------------------------------------------------------ 当前格坐标

  /** 光标所在格的绝对坐标：任何时候都显示，贴视口边时自动收进来 */
  private drawCellLabel(ctx: CanvasRenderingContext2D, state: GameState, view: ViewState): void {
    if (!view.editor) return
    const g = view.editor.ghost
    if (!g) return
    const cell = state.cell
    const text = `(${g.x + view.editor.ox}, ${g.y + view.editor.oy})`
    const size = Math.max(9, Math.min(12, Math.round(cell * 0.3)))
    ctx.font = `${size}px ui-monospace, Consolas, monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const w = ctx.measureText(text).width + 6
    const h = size + 4
    const cam = view.camera
    const wx0 = -cam.x / cam.scale
    const wy0 = -cam.y / cam.scale
    const wx1 = wx0 + this.cssW / cam.scale
    const wy1 = wy0 + this.cssH / cam.scale
    let lx = g.x * cell + 2
    let ly = g.y * cell + 2
    lx = Math.max(wx0 + 2, Math.min(wx1 - w - 2, lx))
    ly = Math.max(wy0 + 2, Math.min(wy1 - h - 2, ly))
    ctx.fillStyle = rgba(PAL.bg, 0.82)
    ctx.fillRect(lx, ly, w, h)
    ctx.strokeStyle = rgba(ORDER, 0.8)
    ctx.strokeRect(lx + 0.5, ly + 0.5, w - 1, h - 1)
    ctx.fillStyle = ORDER
    ctx.fillText(text, lx + 3, ly + h / 2)
  }

  // ------------------------------------------------------------ FX

  /** N19：每帧把电弧弹的位置记进 250ms 窗口（旧位置也留着，供命中帧回溯）。 */
  private trackArcProjectiles(state: GameState, nowMs: number): void {
    const live: { x: number; y: number; t: number }[] = []
    for (const p of state.projectiles) {
      if (p.launchDelay && p.launchDelay > 0) continue
      if (p.form?.glow === 'arc') live.push({ x: p.x, y: p.y, t: nowMs })
    }
    for (const old of this.arcSeen) {
      if (nowMs - old.t <= 250) live.push(old)
    }
    if (live.length > 128) live.splice(0, live.length - 128)
    this.arcSeen = live
  }

  /** 这一点附近 250ms 内有没有电弧弹经过 */
  private arcNear(x: number, y: number, r: number): boolean {
    for (const e of this.arcSeen) {
      if (Math.hypot(e.x - x, e.y - y) <= r) return true
    }
    return false
  }

  private consumeFx(state: GameState): void {
    if (state.fx.length === 0) return
    // N05：只用来认「贯穿末段」——sim 在最后一穿时紧挨着 pierceLine 推一条 value=0 的 flash，
    // 且 flash 的落点就是 pierceLine 的出口点（两个变量一起判，避免把别的轻档误抬成重档）。
    let prevFxKind: string | null = null
    let prevPierceX = NaN
    let prevPierceY = NaN
    for (const fx of state.fx) {
      if (fx.kind === 'kill') {
        this.marks.push({ kind: 'kill', x: fx.x, y: fx.y, life: 0.22, maxLife: 0.22, size: 4 })
      } else if (fx.kind === 'anchorHit') {
        // 只在锚附近留一圈涟漪，**不动屏幕**：多只怪同时啃时全屏闪会闪成频闪灯
        this.marks.push({ kind: 'anchorHit', x: fx.x, y: fx.y, life: 0.5, maxLife: 0.5, size: 8 })
      } else if (fx.kind === 'sell' || fx.kind === 'sellAll') {
        const scale = clamp(Math.sqrt((fx.value ?? 0) / 40), 0.7, 2.1)
        const life = fx.kind === 'sellAll' ? 0.73 : 0.59
        this.marks.push({ kind: fx.kind, x: fx.x, y: fx.y, life, maxLife: life, size: state.cell * scale })
      } else if (fx.kind === 'build') {
        this.marks.push({ kind: 'build', x: fx.x, y: fx.y, life: 0.3, maxLife: 0.3, size: 6 })
      } else if (fx.kind === 'towerHit') {
        this.marks.push({ kind: 'towerHit', x: fx.x, y: fx.y, life: 0.15, maxLife: 0.15, size: 3 })
      } else if (fx.kind === 'towerDown') {
        this.marks.push({ kind: 'towerDown', x: fx.x, y: fx.y, life: 0.6, maxLife: 0.6, size: state.cell * 0.3 })
      } else if (fx.kind === 'surge') {
        this.marks.push({ kind: 'surge', x: fx.x, y: fx.y, life: 0.6, maxLife: 0.6, size: 6 })
      } else if (fx.kind === 'dissolve') {
        this.marks.push({ kind: 'dissolve', x: fx.x, y: fx.y, life: 0.45, maxLife: 0.45, size: 5 })
      } else if (fx.kind === 'repair') {
        this.marks.push({ kind: 'repair', x: fx.x, y: fx.y, life: 0.4, maxLife: 0.4, size: 5 })
      } else if (fx.kind === 'splash') {
        // 溅射：方形冲击波（直角 = 序），半径随建筑格换算
        this.marks.push({
          kind: 'splash',
          x: fx.x,
          y: fx.y,
          life: 0.3,
          maxLife: 0.3,
          size: Math.max(6, (fx.r ?? 0.8) * state.cell),
        })
      } else if (fx.kind === 'chain') {
        this.marks.push({
          kind: 'chain',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: 0.22,
          maxLife: 0.22,
          size: 3,
          // N19：电弧弹跳出来的链也要锯齿化，纯直线一眼就"不是电"
          value: this.arcNear(fx.x, fx.y, state.cell * 1.5) ? 1 : 0,
          // 54 号 V11：刻拍晚 60ms 出现
          delay: 0.06,
        })
        // N05：电链每跳到一只身上也是一次命中 —— 落点按轻档补一发共用反馈。
        // 主档（被主弹打中的那只）仍由 sim 推的 flash 决定，不在这里重复。
        this.emitHitFeedback(state, fx.x2 ?? fx.x, fx.y2 ?? fx.y, 0)
      } else if (fx.kind === 'reflect') {
        this.marks.push({ kind: 'reflect', x: fx.x, y: fx.y, life: 0.24, maxLife: 0.24, size: 5 })
      } else if (fx.kind === 'levelUp') {
        // N24/T9.9.5：升级演出全部从这里起（事件驱动，不每帧轮询等级）。
        // `lv` 是 sim 升完之后写进事件的新等级，演出档位按它分。
        this.handleLevelUp(state, fx.x, fx.y, fx.lv)
      } else if (fx.kind === 'slow') {
        this.marks.push({ kind: 'slow', x: fx.x, y: fx.y, life: 0.45, maxLife: 0.45, size: 4 })
      } else if (fx.kind === 'trial') {
        // 试射：塔口闪一圈方框（和建造同一套"方框 = 序"的语言，不新增颜色）
        this.marks.push({ kind: 'build', x: fx.x, y: fx.y, life: 0.24, maxLife: 0.24, size: 4 })
      } else if (fx.kind === 'beam') {
        // 54 号 V4：抵达后整条线留在原地淡出（画的是完整一条，不是拖尾）。
        // 17:0x：0.06s → 0.16s，并把开火那一帧的 widthMul 带进来 —— 残影和飞行中的线同粗细。
        this.marks.push({
          kind: 'beam',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: BEAM_LIFE,
          maxLife: BEAM_LIFE,
          size: fx.value && fx.value > 0 ? fx.value : 1.2,
        })
      } else if (fx.kind === 'flash') {
        // 54 号 V4：过曝白点。N05 起半径/时长/碎屑/冲击波/震屏/顿帧
        // 全部从 HIT_FEEDBACK 三档表取 —— 这里不再出现任何手调数字。
        const tier = fx.value === undefined ? 1 : fx.value >= 2 ? 2 : fx.value >= 1 ? 1 : 0
        // 贯穿末段：sim 在最后一穿时紧挨着 pierceLine 推一条 value=0 的 flash，
        // 落点与 pierceLine 的出口点重合。表里把「贯穿末段」归为重档，
        // 所以这里就地抬档（只改表现，不改伤害）。
        const finalPierce =
          prevFxKind === 'pierceLine' &&
          fx.value === 0 &&
          Math.hypot(fx.x - prevPierceX, fx.y - prevPierceY) < 0.01
        this.emitHitFeedback(state, fx.x, fx.y, finalPierce ? 2 : tier)
      } else if (fx.kind === 'smoke') {
        // 54 号 V4：一撮细烟，0.4s 向上漂
        this.marks.push({ kind: 'smoke', x: fx.x, y: fx.y, life: 0.4, maxLife: 0.4, size: 2 })
      } else if (fx.kind === 'zap') {
        // 54 号 V5：命中点向外 3 条小电弧
        this.marks.push({ kind: 'zap', x: fx.x, y: fx.y, life: 0.12, maxLife: 0.12, size: 8, delay: 0.06 })
      } else if (fx.kind === 'splitLine') {
        // 54 号 V8：分裂细弧，不画白点；电流 0.8、箭 0.7
        this.marks.push({
          kind: 'splitLine',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: 0.15,
          maxLife: 0.15,
          size: 1,
          value: fx.value ?? 0.8,
          delay: 0.06,
        })
        // N05：溅射/分裂打到第二只、第三只也是命中 —— 终点按轻档走同一张表。
        this.emitHitFeedback(state, fx.x2 ?? fx.x, fx.y2 ?? fx.y, 0)
      } else if (fx.kind === 'pierceLine') {
        // 58 号 M-77 / N08：贯穿孔开在目标身上，0.25s 淡出。
        // x/y 与 x2/y2 是身体两侧，画的时候只用它定弹道方向。
        const px2 = fx.x2 ?? fx.x
        const py2 = fx.y2 ?? fx.y
        if (this.arcNear(px2, py2, state.cell * 1.5)) {
          // N19：电流穿过目标 —— 出口留一段 0.15s 的横向锯齿电弧残段，不是深色圆孔
          this.marks.push({
            kind: 'arcPierce',
            x: fx.x,
            y: fx.y,
            x2: px2,
            y2: py2,
            life: 0.15,
            maxLife: 0.15,
            size: 1,
            value: fx.value ?? 1,
          })
        } else {
          this.marks.push({
            kind: 'pierceLine',
            x: fx.x,
            y: fx.y,
            x2: px2,
            y2: py2,
            life: DECAL.pierceLife,
            maxLife: DECAL.pierceLife,
            size: 1,
            value: fx.value ?? 1,
          })
        }
        prevPierceX = px2
        prevPierceY = py2
      } else if (fx.kind === 'burn') {
        // 54 号 V6：2px 黑点 + 红热圈 0.25s
        this.marks.push({ kind: 'burn', x: fx.x, y: fx.y, life: 0.25, maxLife: 0.25, size: 2, delay: 0.06 })
      } else if (fx.kind === 'boom') {
        // 54 号 V6/V10：白 → 橙 → 烟的爆炸环
        this.marks.push({
          kind: 'boom',
          x: fx.x,
          y: fx.y,
          life: 0.3,
          maxLife: 0.3,
          size: Math.max(6, (fx.r ?? 0.5) * state.cell),
        })
      } else if (fx.kind === 'pelletBurst') {
        // 54 号 V10：8 颗钢珠向外飞 0.3 格
        this.marks.push({
          kind: 'pelletBurst',
          x: fx.x,
          y: fx.y,
          life: 0.35,
          maxLife: 0.35,
          size: 1.5,
          value: fx.value ?? 8,
          x2: (fx.r ?? 0.3) * state.cell,
        })
      } else if (fx.kind === 'dust') {
        // 54 号 V3 / N08：落地尘环（0.5 格），由外向内收缩，0.25s
        this.marks.push({
          kind: 'dust',
          x: fx.x,
          y: fx.y,
          life: DECAL.dustLife,
          maxLife: DECAL.dustLife,
          size: Math.max(6, (fx.r ?? 0.5) * state.cell),
        })
      } else if (fx.kind === 'rail') {
        // 56 V16：两条平行轨道余辉
        this.marks.push({
          kind: 'rail',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: 0.15,
          maxLife: 0.15,
          size: 1,
        })
      } else if (fx.kind === 'spearTip') {
        // 56 V17：枪尖留在目标上 0.2s（x2/y2 存方向单位向量）
        this.marks.push({
          kind: 'spearTip',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? 1,
          y2: fx.y2 ?? 0,
          life: 0.2,
          maxLife: 0.2,
          size: 3,
        })
      } else if (fx.kind === 'prism') {
        // 56 V18：三色折光（其实是三道细光，不用新颜色）
        this.marks.push({ kind: 'prism', x: fx.x, y: fx.y, life: 0.15, maxLife: 0.15, size: 6 })
      } else if (fx.kind === 'embers') {
        // 56 V19：泼洒边缘 3 个橙色小点
        this.marks.push({ kind: 'embers', x: fx.x, y: fx.y, life: 0.2, maxLife: 0.2, size: 2 })
      } else if (fx.kind === 'frostCrack') {
        // 56 V20：4 条霜裂
        this.marks.push({ kind: 'frostCrack', x: fx.x, y: fx.y, life: 0.12, maxLife: 0.12, size: 7 })
      } else if (fx.kind === 'focusLines') {
        // 56 V24：聚焦环两条辅助线
        this.marks.push({
          kind: 'focusLines',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: 0.08,
          maxLife: 0.08,
          size: 0.3,
        })
      } else if (fx.kind === 'bounce') {
        // 56 V22：V 形折线（比普通 chain 更尖）
        // N19：电流弹的跳跃路径要锯齿化，跳点再炸一枚 4px 小电花（value=1）
        this.marks.push({
          kind: 'bounce',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? fx.x,
          y2: fx.y2 ?? fx.y,
          life: 0.22,
          maxLife: 0.22,
          size: 3,
          value: this.arcNear(fx.x, fx.y, state.cell * 1.5) ? 1 : 0,
          delay: 0.06,
        })
        // N05：弹跳的落点同样是一次命中，走轻档共用反馈。
        this.emitHitFeedback(state, fx.x2 ?? fx.x, fx.y2 ?? fx.y, 0)
      } else if (fx.kind === 'brake') {
        // 56 V22：朝后的虚线（x2/y2 是弹道方向单位向量）
        this.marks.push({
          kind: 'brake',
          x: fx.x,
          y: fx.y,
          x2: fx.x2 ?? -1,
          y2: fx.y2 ?? 0,
          life: 0.2,
          maxLife: 0.2,
          size: 4,
          delay: 0.06,
        })
      } else if (fx.kind === 'armorCrack') {
        // 56 V22：两条裂纹 0.25s
        this.marks.push({ kind: 'armorCrack', x: fx.x, y: fx.y, life: 0.25, maxLife: 0.25, size: 6, delay: 0.06 })
      } else if (fx.kind === 'echo') {
        // N10「回响」：第二段补刀的落点 —— 一个 1.5px 小方框，向上飘一段后淡出。
        // 只是标记，不是又一次命中反馈；轻档白点由 sim 同时推的 `flash value=0` 负责。
        this.marks.push({ kind: 'echo', x: fx.x, y: fx.y, life: 0.25, maxLife: 0.25, size: 1.5 })
      } else if (fx.kind === 'heavyHit') {
        // N05：震屏/顿帧已统一由 `flash` 的 tier 2 走 HIT_FEEDBACK 表。
        // sim 仍会推这个历史事件，但这里不再写死 2px / 0.15s，
        // 否则会覆盖表里的重档 3.5px / 180ms（且把 4 帧顿帧压回旧值）。
      }
      prevFxKind = fx.kind
    }
    // 54 号 §6：短线/粒子总池 512 —— 超了丢最旧的视觉，不丢伤害
    if (this.marks.length > 512) this.marks.splice(0, this.marks.length - 512)
    state.fx.length = 0
  }

  private consumeDamageNumbers(state: GameState, zoom: number, nowMs: number): void {
    const labels = this.damageLabels
    let expired = 0
    while (expired < labels.length && nowMs - labels[expired]!.bornMs >= DAMAGE_FEEDBACK.labelLifeMs) expired++
    if (expired) labels.splice(0, expired)
    const queue = state.damageNumbers
    if (!queue?.length) return
    const overflow = labels.length + queue.length - DAMAGE_FEEDBACK.maxLabels
    if (overflow > 0) labels.splice(0, overflow)
    const oldCount = labels.length
    const radiusSq = (DAMAGE_FEEDBACK.crowdRadius / zoom) ** 2
    for (let i = 0; i < queue.length; i++) {
      const event = queue[i]!
      let nearby = 0
      let occupied = 0
      for (let j = 0; j < labels.length; j++) {
        const label = labels[j]!
        if ((label.x - event.x) ** 2 + (label.y - event.y) ** 2 > radiusSq) continue
        occupied |= 1 << label.slot
        if (j < oldCount) nearby++
      }
      // 同一帧的伤害都参与密度计算，但每个标签只计一次。
      for (let j = 0; j < queue.length; j++) {
        if (i === j) continue
        const other = queue[j]!
        if ((other.x - event.x) ** 2 + (other.y - event.y) ** 2 <= radiusSq) nearby++
      }
      let slot = DAMAGE_LABEL_SLOTS.findIndex((_, index) => !(occupied & (1 << index)))
      if (slot < 0) slot = (nearby + i) % DAMAGE_LABEL_SLOTS.length
      const damage = event.damage
      labels.push({
        x: event.x,
        y: event.y,
        bornMs: nowMs,
        text: Number.isInteger(damage) ? String(damage) : damage.toFixed(1),
        size: damageFontSize(damage, nearby),
        kind: event.kind,
        slot,
        pulseMs: damagePulseDurationMs(damage),
      })
    }
    queue.length = 0
  }

  /**
   * N05：一次命中的共用反馈。主弹命中（sim 的 `flash`）和次级命中
   * （溅射/分裂的 `splitLine`、电链/弹跳的 `chain`/`bounce`）都走这里，
   * 保证所有命中路径用的是同一张表。
   */
  private emitHitFeedback(state: GameState, x: number, y: number, tier: 0 | 1 | 2): void {
    const spec = hitFeedbackOf(tier)
    const flashLife = spec.flashMs / 1000
    this.marks.push({
      kind: 'flash',
      x,
      y,
      life: flashLife,
      maxLife: flashLife,
      size: spec.flashRadius,
      tier,
    })
    // 碎屑：数量与初速分两个字段存，画的时候各算各的
    if (spec.debrisCount > 0) {
      const life = HIT_DEBRIS.lifeMs / 1000
      this.marks.push({
        kind: 'debris',
        x,
        y,
        life,
        maxLife: life,
        size: HIT_DEBRIS.lenMax,
        count: spec.debrisCount,
        speed: spec.debrisSpeed,
      })
    }
    // 环状冲击波：ring 档位直接决定画几道（0 无 / 1 内环 / 2 双环），不再看 tier
    if (spec.ring > 0) {
      const life = (spec.flashMs * HIT_RING.lifeMul) / 1000
      this.marks.push({
        kind: 'hitRing',
        x,
        y,
        life,
        maxLife: life,
        size: spec.ring >= 2 ? HIT_RING.heavyOuterRadius : HIT_RING.midRadius,
        tier,
        ring: spec.ring,
      })
    }
    this.applyHitFeel(state, spec)
  }

  /**
   * N05：震屏 + 顿帧。幅度/衰减/帧数都来自 HIT_FEEDBACK，不在这里写死。
   *
   * 顿帧这里写 `state.hitStopT`：sim.ts 只负责消费这个值（stepGame 每帧早退），
   * 本轮不允许改 sim.ts，所以由渲染层按表写入。写入后仍在 sim 的同一套冷却里跑，
   * 不会绕过游戏循环。`hitStopCd >= 1e6` 是压测脚本约定的「整局关闭顿帧」开关。
   */
  private applyHitFeel(state: GameState, spec: HitFeedbackSpec): void {
    // 屏震：同一帧多次命中取幅度更大的那次，不叠加；衰减时长也跟着那一次走
    const dur = spec.shakeDecayMs / 1000
    if (spec.shakeAmp >= this.shakeAmp || this.shakeT <= 0) {
      this.shakeAmp = spec.shakeAmp
      this.shakeDur = dur
    }
    this.shakeT = Math.max(this.shakeT, dur)

    // 压测脚本把 hitStopCd 设成 1e9 表示“整局关掉顿帧”（见 scripts/perf-vfx.mjs），照办
    if (state.hitStopCd > 1e6) return
    if (this.hitStopCd > 0) return
    // 表里的单位是 60fps 的帧数；sim.ts 的 hitStopT 单位是秒
    state.hitStopT = Math.max(state.hitStopT, spec.hitStopFrames / HIT_FEEDBACK_FPS)
    this.hitStopCd = HIT_STOP_COOLDOWN
  }

  /**
   * N24：等级色。`levelColor` 会临时分配对象，所以按等级缓存；
   * 数据在整局里不变，`reset()` 时清空。5/6 级有颜色就照取，不写死六种。
   */
  private levelColorOf(state: GameState, level: number): string {
    const lv = Math.max(1, Math.floor(level))
    const hit = this.levelColorCache.get(lv)
    if (hit) return hit
    const color = levelColor(state.cfg.upgrades, lv)
    this.levelColorCache.set(lv, color)
    return color
  }

  /**
   * N24/T9.9.5：收到一条 `levelUp` 事件。
   *
   * 序锚 / 塔靠**事件落点**区分（锚格中心 / 塔格中心），等级优先用事件里的 `lv`，
   * 老事件没带 `lv` 时才回落到当前状态（sim 已经升完级，读到的同样是新等级）。
   * 演出档位按新等级分：Lv2 / Lv3 / Lv4 三档越升越大。
   * 顿帧沿用 `state.hitStopT`；压测脚本把 `hitStopCd` 设成 1e9 时跳过。
   */
  private handleLevelUp(state: GameState, x: number, y: number, lv?: number): void {
    const isAnchor = Math.hypot(x - state.anchor.x, y - state.anchor.y) < state.cell * 0.25
    let tower: Tower | null = null
    if (!isAnchor) {
      const cx = Math.floor(x / state.cell)
      const cy = Math.floor(y / state.cell)
      tower = state.towers.find((t) => t.cx === cx && t.cy === cy) ?? null
    }
    const rawLevel = lv ?? (isAnchor ? state.anchorLevel : tower?.level ?? 1)
    const level = Math.max(1, Math.floor(rawLevel))
    const tier = Math.max(1, Math.min(4, level))
    this.upFx.push({
      x,
      y,
      level,
      fromLevel: Math.max(1, level - 1),
      tier,
      color: this.levelColorOf(state, level),
      anchor: isAnchor,
      t: 0,
      dur: isAnchor ? UPGRADE_LOOK.anchorDur[tier - 1] : UPGRADE_LOOK.towerDur[tier - 1],
      shook: false,
      seed: ++this.upFxSeq,
    })
    if (this.upFx.length > UPGRADE_LOOK.maxActive) {
      this.upFx.splice(0, this.upFx.length - UPGRADE_LOOK.maxActive)
    }
    if (isAnchor) {
      // 序锚换结构：旧等级淡出 / 新等级放大；Lv4 再开 0.35s 慢镜
      this.anchorGrow = { t: 0, fromLevel: Math.max(1, level - 1), level }
      if (tier >= 4) this.slowMoT = UPGRADE_LOOK.slowDur
    } else if (tower) {
      this.towerGrow.set(tower.id, {
        t: 0,
        fromLevel: Math.max(1, level - 1),
        level,
      })
    }
    if (state.hitStopCd <= 1e6) {
      const stop = isAnchor ? UPGRADE_LOOK.anchorStop[tier - 1] : UPGRADE_LOOK.towerStop[tier - 1]
      state.hitStopT = Math.max(state.hitStopT, stop)
    }
  }

  /** N24：推进会升级演出；震屏按档位触发一次，衰减沿用现有 shakeT 曲线。 */
  private stepLevelFx(dt: number): void {
    for (const f of this.upFx) {
      f.t += dt
      if (f.shook || f.t < UPGRADE_LOOK.shakeFrom) continue
      f.shook = true
      const spec = f.anchor ? HIT_FEEDBACK[2] : HIT_FEEDBACK[1]
      const dur = UPGRADE_LOOK.shakeTo - UPGRADE_LOOK.shakeFrom
      if (spec.shakeAmp >= this.shakeAmp || this.shakeT <= 0) {
        this.shakeAmp = spec.shakeAmp
        this.shakeDur = dur
      }
      this.shakeT = Math.max(this.shakeT, dur)
    }
    if (this.upFx.length > 0) this.upFx = this.upFx.filter((f) => f.t < f.dur)
    for (const [id, g] of this.towerGrow) {
      g.t += dt
      // T9.9.6：换结构动画只需 220ms，但 Lv4 亮点回执要看升级后 2s，
      // 所以条目留到安静期结束再删（t > 220ms 后画出来与平时完全一致）。
      if (g.t > LEVEL_LOOK.dotQuietAfter) this.towerGrow.delete(id)
    }
    if (this.anchorGrow) {
      this.anchorGrow.t += dt
      if (this.anchorGrow.t > ANCHOR_LOOK.growIn) this.anchorGrow = null
    }
  }

  private stepMarks(dt: number): void {
    for (const m of this.marks) {
      if ((m.delay ?? 0) > 0) {
        m.delay = Math.max(0, (m.delay ?? 0) - dt)
        continue
      }
      m.life -= dt
    }
    this.marks = this.marks.filter((m) => m.life > 0)
  }

  /**
   * 58 号（延时引信）：落点上烧着的引信 —— 0.5 秒里闪 3 次（亮 / 灭各占 1/6）。
   *
   * 直接读 `state.blasts`，不走 fx 事件：引信和真正爆炸用的是同一个计时器，
   * 倍速下也不会出现"炸完了引信还在闪"。
   */
  private drawFuses(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const b of state.blasts) {
      const total = Math.max(0.001, b.delay)
      const t = 1 - Math.max(0, b.t) / total // 0 → 1
      if (Math.floor(t * 6) % 2 === 1) continue // 灭的那三相
      const k = 1 - t * 0.35
      ctx.fillStyle = rgba(PAL.white, 0.9 * k)
      ctx.fillRect(b.x - 1.5, b.y - 1.5, 3, 3)
      ctx.strokeStyle = rgba(PAL.error, 0.7 * k)
      ctx.lineWidth = STROKE.line
      ctx.strokeRect(Math.round(b.x) - 3.5, Math.round(b.y) - 3.5, 7, 7)
    }
  }

  private drawDamageNumbers(ctx: CanvasRenderingContext2D, zoom: number, nowMs: number): void {
    for (const label of this.damageLabels) {
      const age = nowMs - label.bornMs
      const t = Math.max(0, age / DAMAGE_FEEDBACK.labelLifeMs)
      const alpha = Math.min(1, (1 - t) / 0.62)
      const pulse = damagePulseScale(age, label.pulseMs)
      const [dx, dy] = DAMAGE_LABEL_SLOTS[label.slot]!
      ctx.save()
      ctx.translate(label.x, label.y)
      ctx.scale(1 / zoom, 1 / zoom)
      ctx.translate(dx, dy - 12 - t * 20)
      ctx.scale(pulse, pulse)
      ctx.font = `600 ${label.size}px ui-monospace, Consolas, monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.globalAlpha *= alpha
      ctx.fillStyle = DAMAGE_FEEDBACK.colors[label.kind]
      ctx.fillText(label.text, 0, 0)
      ctx.restore()
    }
  }

  private drawMarks(ctx: CanvasRenderingContext2D): void {
    for (const m of this.marks) {
      // 54 号 V11：刻拍还没到，先不画
      if ((m.delay ?? 0) > 0) continue
      const t = 1 - m.life / m.maxLife
      const a = 1 - t
      if (m.kind === 'kill') {
        ctx.fillStyle = rgba(ENTROPY, a * 0.7)
        const s = m.size + t * 6
        ctx.fillRect(m.x - s / 2, m.y - s / 2, s, s)
      } else if (m.kind === 'towerDown') {
        ctx.strokeStyle = rgba(ENTROPY, a * 0.8)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * 22
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'anchorHit') {
        ctx.strokeStyle = rgba(ENTROPY, a * 0.8)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * 18
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'sell' || m.kind === 'sellAll') {
        const all = m.kind === 'sellAll'
        const count = Math.min(10, Math.max(3, Math.round(m.size / 7))) + Number(all)
        ctx.save()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        for (let i = 0; i < count; i++) {
          const p = clamp((t - i * 0.018) / (1 - i * 0.018), 0, 1)
          if (p === 0) continue
          const u = i / (count - 1)
          const x = (u - 0.5) * m.size * 1.36 * (1 - Math.exp(-4 * p))
          const y = m.size * (p * p * 0.36 - Math.sin(Math.PI * p) * (0.25 + (i % 3) * 0.09))
          ctx.font = `600 ${Math.max(7, Math.min(17, m.size * (0.15 + (i % 3) * 0.025)))}px monospace`
          ctx.fillStyle = rgba(all ? PAL.text : ORDER, (1 - p) ** 1.35 * 0.9)
          ctx.fillText('$', m.x + x, m.y + y)
          if (all) {
            const r = m.size * (0.2 + 0.37 * p)
            const angle = i * Math.PI * 2 / count
            ctx.fillStyle = rgba(ORDER, (1 - p) ** 2 * 0.65)
            ctx.fillRect(m.x + Math.cos(angle) * r, m.y + Math.sin(angle) * r, 1.7, 1.7)
          }
        }
        ctx.restore()
      } else if (m.kind === 'build') {
        ctx.strokeStyle = rgba(ORDER, a * 0.7)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * 10
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'surge') {
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.8)
        ctx.lineWidth = STROKE.bold
        const s = m.size + t * 42
        ctx.beginPath()
        ctx.arc(m.x, m.y, s, 0, Math.PI * 2)
        ctx.stroke()
      } else if (m.kind === 'dissolve') {
        ctx.fillStyle = rgba(PAL.text, a * 0.35)
        const s = m.size + t * 8
        ctx.fillRect(m.x - s / 2, m.y - s / 2, s, s)
        ctx.strokeStyle = rgba(PAL.grayMid, a * 0.5)
        ctx.lineWidth = STROKE.line
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'repair') {
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.7)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * 12
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'splash') {
        // 一圈方框由小到大扫开：看得见"这一下炸了多大"
        ctx.strokeStyle = rgba(ORDER, a * 0.85)
        ctx.lineWidth = STROKE.line
        const s = m.size * (0.35 + t * 0.75)
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'chain') {
        // 折线电弧：从被打的那个跳到下一个
        // N19：电流弹的链要把两段腿都锯齿化，不许纯直线连过去
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const mx = (m.x + x2) / 2
        const my = (m.y + y2) / 2
        const nx = -(y2 - m.y)
        const ny = x2 - m.x
        const len = Math.hypot(nx, ny) || 1
        const cx = mx + (nx / len) * m.size * 2.4
        const cy = my + (ny / len) * m.size * 2.4
        ctx.strokeStyle = rgba(ORDER, a * 0.9)
        ctx.lineWidth = STROKE.line
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        if ((m.value ?? 0) >= 1) {
          this.jaggedLeg(ctx, m.x, m.y, cx, cy, m.x * 1.3 + m.y * 0.7)
          this.jaggedLeg(ctx, cx, cy, x2, y2, x2 * 1.9 + y2 * 0.3)
        } else {
          ctx.lineTo(cx, cy)
          ctx.lineTo(x2, y2)
        }
        ctx.stroke()
        ctx.fillStyle = rgba(ORDER, a)
        ctx.fillRect(x2 - 1.5, y2 - 1.5, 3, 3)
      } else if (m.kind === 'reflect') {
        // 塔把咬的那一口还回去：熵体身上一个小红方框
        ctx.strokeStyle = rgba(ENTROPY, a * 0.95)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * 6
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'levelUp') {
        // 升级：塔外一个方框撑开一格
        ctx.strokeStyle = rgba(ORDER, a * 0.9)
        ctx.lineWidth = STROKE.line
        const s = m.size + t * m.size * 1.6
        ctx.strokeRect(m.x - s, m.y - s, s * 2, s * 2)
      } else if (m.kind === 'slow') {
        // 拖拽：脚下一小截暗色
        ctx.fillStyle = rgba(ENTROPY, a * 0.5)
        const s = m.size + t * 4
        ctx.fillRect(m.x - s, m.y + s, s * 2, 2)
      } else if (m.kind === 'echo') {
        // N10「回响」：1.5px 方框（直角 = 序）向上飘 10px，0.25s 内淡出。
        // 不扩散、不发光 —— 它是"慢半拍又打了一下"的刻度，不是第二次爆炸。
        const s = m.size * 0.5
        ctx.strokeStyle = rgba(ORDER, a * 0.9)
        ctx.lineWidth = 1
        ctx.strokeRect(m.x - s, m.y - t * 10 - s, s * 2, s * 2)
      } else if (m.kind === 'beam') {
        // 54 号 V4：整条线淡出（白芯 + 外晕，和飞行中同一套颜色 / 同一套粗细）。
        // 17:0x：前 BEAM_HOLD 段保持全亮 —— "一闪就没"看不见，先亮住再收才叫光束。
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const ba = t < BEAM_HOLD ? 1 : (1 - t) / (1 - BEAM_HOLD)
        const core = Math.max(0.6, m.size)
        ctx.strokeStyle = rgba(PAL.orderSoft, ba * 0.45)
        ctx.lineWidth = core * PULSE_HALO
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        ctx.strokeStyle = rgba(PAL.white, ba)
        ctx.lineWidth = core
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        ctx.lineTo(x2, y2)
        ctx.stroke()
      } else if (m.kind === 'flash') {
        // The contact core gives the exact hit location. The halo is reserved for heavy hits.
        const tier = m.tier ?? -1
        const size = Math.max(1, m.size * (1 - t * .58))
        if (tier === 2) {
          const radius = m.size * (1 + t * .45)
          const glow = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, radius)
          glow.addColorStop(0, rgba(PAL.orderWhite, a * .62))
          glow.addColorStop(1, rgba(PAL.orderWhite, 0))
          ctx.fillStyle = glow
          ctx.fillRect(m.x - radius, m.y - radius, radius * 2, radius * 2)
        }
        const half = size * (tier === 2 ? .39 : .33)
        ctx.fillStyle = rgba(PAL.white, a * (tier === 0 ? .72 : 1))
        ctx.beginPath()
        ctx.moveTo(m.x, m.y - half)
        ctx.lineTo(m.x + half, m.y)
        ctx.lineTo(m.x, m.y + half)
        ctx.lineTo(m.x - half, m.y)
        ctx.closePath()
        ctx.fill()
      } else if (m.kind === 'smoke') {
        // 54 号 V4：细烟向上漂、散开
        ctx.fillStyle = rgba(PAL.grayLight, a * 0.32)
        for (let i = 0; i < 3; i++) {
          const off = (i - 1) * 2.2
          const r = m.size + t * (3 + i)
          ctx.beginPath()
          ctx.arc(m.x + off + t * 3 * (i - 1), m.y - t * (8 + i * 2), r, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (m.kind === 'zap') {
        // 54 号 V5：命中点向外 3 条小电弧（6–10px）
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.9)
        ctx.lineWidth = STROKE.line
        for (let i = 0; i < 3; i++) {
          const ang = m.x * 0.37 + m.y * 0.11 + i * 2.1
          const len = 6 + 4 * hash01(m.x + m.y * 7 + i)
          ctx.beginPath()
          ctx.moveTo(m.x, m.y)
          ctx.lineTo(m.x + Math.cos(ang) * len, m.y + Math.sin(ang) * len)
          ctx.stroke()
        }
      } else if (m.kind === 'splitLine') {
        // 54 号 V8：分裂短线 10–16px，指向最近目标（方向对，不必真的搭到它身上）。
        // 折角够大，否则整条线埋进熵体身体里，看不出「分叉」。
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const dx = x2 - m.x
        const dy = y2 - m.y
        const full = Math.hypot(dx, dy) || 1
        const ux = dx / full
        const uy = dy / full
        const nx = -uy
        const ny = ux
        const side = hash01(m.x + m.y + x2) > 0.5 ? 1 : -1
        const bends = [7 * side, -5 * side, 6 * side]
        // 从身体边缘外 8px 起步，否则短线埋在自己身体里，看不见「分叉」
        const start = 8
        const span = Math.min(16, Math.max(8, full - start))
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.9)
        ctx.lineWidth = m.value ?? STROKE.lightPlus
        ctx.beginPath()
        ctx.moveTo(m.x + ux * start, m.y + uy * start)
        for (let i = 1; i <= 3; i++) {
          const u = i / 4
          ctx.lineTo(m.x + ux * span * u + nx * bends[i - 1], m.y + uy * span * u + ny * bends[i - 1])
        }
        ctx.stroke()
      } else if (m.kind === 'arcPierce') {
        // N19：电流穿透的出口残段 —— 沿弹道法线横着 6~10px 的锯齿，0.15s 淡出。
        // 不再画深色圆孔：电流穿过去是"烧出一道电痕"，不是"戳了个洞"。
        const ex = m.x2 ?? m.x
        const ey = m.y2 ?? m.y
        const dx = ex - m.x
        const dy = ey - m.y
        const ll = Math.hypot(dx, dy) || 1
        const ux = dx / ll
        const uy = dy / ll
        const nx = -uy
        const ny = ux
        const span = 6 + 4 * hash01(m.x * 1.7 + m.y * 2.3)
        const seed = m.x * 3.1 + m.y * 5.7
        const segs = 4
        ctx.beginPath()
        for (let i = 0; i <= segs; i++) {
          const u = i / segs
          const edge = i === 0 || i === segs ? 0 : 1
          const j = (hash01(seed + i * 7.3) - 0.5) * 2 * 1.5 * edge
          const px = ex + nx * (u - 0.5) * span + ux * j
          const py = ey + ny * (u - 0.5) * span + uy * j
          if (i === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.strokeStyle = rgba(PAL.order, a * 0.9)
        ctx.lineWidth = STROKE.line
        ctx.stroke()
        // 内芯再提一档白，让它读起来像"还在放电"
        ctx.strokeStyle = rgba(PAL.arcCore, a * 0.8)
        ctx.lineWidth = STROKE.thin
        ctx.stroke()
      } else if (m.kind === 'pierceLine') {
        // N08：贯穿孔 = 沿弹道方向的细长裂口（6~9px × 1.5px），两端各一个 1px 亮点。
        // 58 号 M-76 禁的是「命中后还在飞的残影」；这里是一条**静止的伤口**，
        // 不做亮线、不做拖尾，靠深色裂口 + 两个端点交代「从哪穿到哪」。
        const ex = m.x2 ?? m.x
        const ey = m.y2 ?? m.y
        const dx = ex - m.x
        const dy = ey - m.y
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        const nx = -uy
        const ny = ux
        // 连穿第 2、3 个时：孔沿法线略错开、角度略偏，形成节奏而不是同一个章
        const drift = (hash01(m.x * 0.37 + m.y * 0.61) - 0.5) * 2 * DECAL.pierceDrift
        const skew = (hash01(m.y * 0.43 + m.x * 0.29) - 0.5) * 2 * DECAL.pierceSkew
        const cos = Math.cos(skew)
        const sin = Math.sin(skew)
        const sx = ux * cos - uy * sin
        const sy = ux * sin + uy * cos
        const cx = m.x + dx * DECAL.pierceBias + nx * drift
        const cy = m.y + dy * DECAL.pierceBias + ny * drift
        const slit =
          DECAL.pierceLenMin +
          (DECAL.pierceLenMax - DECAL.pierceLenMin) * hash01(m.x * 1.7 + m.y * 2.3)
        const hx = sx * slit * 0.5
        const hy = sy * slit * 0.5
        // 裂口本体：深色，不是亮线
        ctx.strokeStyle = rgba(PAL.ink, Math.min(1, a * 1.35))
        ctx.lineWidth = DECAL.pierceW
        ctx.beginPath()
        ctx.moveTo(cx - hx, cy - hy)
        ctx.lineTo(cx + hx, cy + hy)
        ctx.stroke()
        // 两端各一个 1px 亮点（伤口边缘的高光，不是飞行方向指示）
        const dot = DECAL.pierceEndDot
        ctx.fillStyle = rgba(PAL.orderSoft, a)
        ctx.fillRect(cx - hx - dot / 2, cy - hy - dot / 2, dot, dot)
        ctx.fillRect(cx + hx - dot / 2, cy + hy - dot / 2, dot, dot)
      } else if (m.kind === 'arcSpark') {
        // N19：分裂原点的 2px 电花（弹跳跳点也复用这套画法，只是尺寸 4px）
        this.drawArcSpark(ctx, m.x, m.y, m.size, a)
      } else if (m.kind === 'splitBurst') {
        // 58 号 M-77：分裂炸开的一瞬间 —— N 条 4px 方向线 + 白点，0.1s 消失。
        // 白点最后画：压在线上面，"炸开"的那一下才够亮。
        const ex = m.x2 ?? m.x
        const ey = m.y2 ?? m.y
        ctx.strokeStyle = rgba(PAL.orderSoft, a)
        ctx.lineWidth = STROKE.mid
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        ctx.lineTo(ex, ey)
        ctx.stroke()
        if ((m.value ?? 0) >= 1) {
          // 白芯 + 一圈很淡的光：一个实心大白圆会像烟雾，不像"炸开的那一下"
          ctx.fillStyle = rgba(PAL.orderWhite, a * 0.32)
          ctx.beginPath()
          ctx.arc(m.x, m.y, 2.6 + t * 2.2, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = rgba(PAL.white, a)
          ctx.beginPath()
          ctx.arc(m.x, m.y, 1.4, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (m.kind === 'burn') {
        // 54 号 V6：3px 黑点 + 红热圈
        ctx.fillStyle = PAL.black
        ctx.beginPath()
        ctx.arc(m.x, m.y, m.size + 1, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = rgba(PAL.entropy, a)
        ctx.lineWidth = STROKE.bold
        ctx.beginPath()
        ctx.arc(m.x, m.y, m.size + 2 + t * 6, 0, Math.PI * 2)
        ctx.stroke()
      } else if (m.kind === 'boom') {
        // 54 号 V6/V10：白 → 橙 → 烟
        const color = t < 0.33 ? PAL.white : t < 0.66 ? PAL.error : PAL.grayMid
        const s = m.size * (0.25 + t * 0.85)
        ctx.strokeStyle = rgba(color, a * 0.9)
        ctx.lineWidth = STROKE.bold
        ctx.beginPath()
        ctx.arc(m.x, m.y, s, 0, Math.PI * 2)
        ctx.stroke()
        if (t < 0.4) {
          ctx.fillStyle = rgba(PAL.white, (0.4 - t) * 0.5)
          ctx.beginPath()
          ctx.arc(m.x, m.y, s * 0.5, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (m.kind === 'pelletBurst') {
        // 54 号 V10：8 颗小珠向外飞 0.3 格
        const n = Math.max(1, Math.floor(m.value ?? 8))
        const maxR = m.x2 ?? 12
        const dist = maxR * Math.min(1, t * 1.4)
        ctx.fillStyle = rgba(PAL.orderFlash, a)
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + 0.3
          ctx.fillRect(m.x + Math.cos(ang) * dist - 0.75, m.y + Math.sin(ang) * dist - 0.75, 1.5, 1.5)
        }
      } else if (m.kind === 'rail') {
        // 56 V16：两条平行细线，间距 1px
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const dx = x2 - m.x
        const dy = y2 - m.y
        const len = Math.hypot(dx, dy) || 1
        const nx = -dy / len
        const ny = dx / len
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.35)
        ctx.lineWidth = STROKE.thin
        for (const s of [-0.5, 0.5]) {
          ctx.beginPath()
          ctx.moveTo(m.x + nx * s, m.y + ny * s)
          ctx.lineTo(x2 + nx * s, y2 + ny * s)
          ctx.stroke()
        }
      } else if (m.kind === 'spearTip') {
        // 56 V17：2×3 细尖，沿弹道方向插在目标上
        const ux = m.x2 ?? 1
        const uy = m.y2 ?? 0
        const nx = -uy
        const ny = ux
        ctx.fillStyle = rgba(PAL.orderFlash, a)
        ctx.beginPath()
        ctx.moveTo(m.x + ux * 4, m.y + uy * 4)
        ctx.lineTo(m.x - ux * 2 + nx * 1.5, m.y - uy * 2 + ny * 1.5)
        ctx.lineTo(m.x - ux * 2 - nx * 1.5, m.y - uy * 2 - ny * 1.5)
        ctx.closePath()
        ctx.fill()
      } else if (m.kind === 'prism') {
        // 56 V18：3 条极短折射线（30°/60°/90°），不是火星
        ctx.strokeStyle = rgba(PAL.orderFlash, a * 0.9)
        ctx.lineWidth = STROKE.lightPlus
        for (let i = 0; i < 3; i++) {
          const side = hash01(m.x + m.y * 3 + i) > 0.5 ? 1 : -1
          const ang = side * ((30 + i * 30) * Math.PI) / 180
          const len = 4 + 3 * hash01(m.y + i * 7)
          ctx.beginPath()
          ctx.moveTo(m.x, m.y)
          ctx.lineTo(m.x + Math.cos(ang) * len, m.y + Math.sin(ang) * len)
          ctx.stroke()
        }
      } else if (m.kind === 'embers') {
        // 56 V19：3 个橙色小点，闪一次就灭
        ctx.fillStyle = rgba(PAL.error, a)
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2 + 0.7
          const d = m.size + 2 + t * 4
          ctx.fillRect(m.x + Math.cos(ang) * d, m.y + Math.sin(ang) * d, 1.5, 1.5)
        }
      } else if (m.kind === 'frostCrack') {
        // 56 V20：4 条霜裂线
        ctx.strokeStyle = rgba(PAL.frost, a * 0.8)
        ctx.lineWidth = STROKE.line
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + 0.4
          const len = 5 + 4 * hash01(m.x + m.y + i)
          ctx.beginPath()
          ctx.moveTo(m.x, m.y)
          ctx.lineTo(m.x + Math.cos(ang) * len, m.y + Math.sin(ang) * len)
          ctx.stroke()
        }
      } else if (m.kind === 'focusLines') {
        // 56 V24：两条极细辅助线（0.3px），沿弹道两侧
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const dx = x2 - m.x
        const dy = y2 - m.y
        const len = Math.hypot(dx, dy) || 1
        const nx = -dy / len
        const ny = dx / len
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.5)
        ctx.lineWidth = STROKE.hair
        for (const s of [-2, 2]) {
          ctx.beginPath()
          ctx.moveTo(m.x + nx * s, m.y + ny * s)
          ctx.lineTo(x2 + nx * s, y2 + ny * s)
          ctx.stroke()
        }
      } else if (m.kind === 'bounce') {
        // 56 V22：V 形折线 + 弹开处 1.5px 短闪
        const x2 = m.x2 ?? m.x
        const y2 = m.y2 ?? m.y
        const mx = (m.x + x2) / 2
        const my = (m.y + y2) / 2
        const dx = x2 - m.x
        const dy = y2 - m.y
        const len = Math.hypot(dx, dy) || 1
        const nx = -dy / len
        const ny = dx / len
        const cx = mx + nx * m.size * 3
        const cy = my + ny * m.size * 3
        // N19：电流弹的跳跃路径 —— 两条腿各自再锯齿化，跳点炸一枚 4px 电花
        const electric = (m.value ?? 0) >= 1
        ctx.strokeStyle = rgba(electric ? PAL.order : PAL.orderSoft, a * 0.9)
        ctx.lineWidth = STROKE.line
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        if (electric) {
          this.jaggedLeg(ctx, m.x, m.y, cx, cy, m.x * 1.3 + m.y * 0.7)
          this.jaggedLeg(ctx, cx, cy, x2, y2, x2 * 1.9 + y2 * 0.3)
        } else {
          ctx.lineTo(cx, cy)
          ctx.lineTo(x2, y2)
        }
        ctx.stroke()
        if (electric) this.drawArcSpark(ctx, m.x, m.y, FORM_LOOK.zapSparkBounce, a)
        ctx.fillStyle = rgba(PAL.orderFlash, a)
        ctx.fillRect(x2 - 1.5, y2 - 1.5, 3, 3)
      } else if (m.kind === 'brake') {
        // 56 V22：朝后的虚线 + 两个残影点
        const ux = m.x2 ?? -1
        const uy = m.y2 ?? 0
        const len = m.size * 4
        ctx.setLineDash([3, 3])
        ctx.strokeStyle = rgba(PAL.orderSoft, a * 0.75)
        ctx.lineWidth = STROKE.line
        ctx.beginPath()
        ctx.moveTo(m.x, m.y)
        ctx.lineTo(m.x - ux * len, m.y - uy * len)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = rgba(PAL.orderPale, a * 0.6)
        for (const k of [0.15, 0.3]) {
          const cell = 36
          ctx.fillRect(m.x - ux * cell * k - 1, m.y - uy * cell * k - 1, 2, 2)
        }
      } else if (m.kind === 'armorCrack') {
        // 56 V22：目标身上两条折线裂纹
        ctx.strokeStyle = rgba(PAL.orderFlash, a * 0.9)
        ctx.lineWidth = STROKE.line
        for (let i = 0; i < 2; i++) {
          const ang = 0.5 + i * 2.1
          const x1 = m.x + Math.cos(ang) * 3
          const y1 = m.y + Math.sin(ang) * 3
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x1 + Math.cos(ang + 0.5) * m.size * 0.6, y1 + Math.sin(ang + 0.5) * m.size * 0.6)
          ctx.lineTo(x1 + Math.cos(ang - 0.2) * m.size, y1 + Math.sin(ang - 0.2) * m.size)
          ctx.stroke()
        }
      } else if (m.kind === 'dust') {
        // N08：落点尘环 —— 由外向内收缩（不是扩散），同时 2~3 个尘粒向上飘 3~4px。
        // 环与尘粒都只由 hash01 定死，不 new 对象、不 Math.random()。
        const seed = m.x * 0.31 + m.y * 0.73
        const s = m.size * (DECAL.dustStart - (DECAL.dustStart - DECAL.dustEnd) * t)
        ctx.strokeStyle = rgba(PAL.grayMid, a * 0.8)
        ctx.lineWidth = STROKE.line
        ctx.beginPath()
        ctx.arc(m.x, m.y, Math.max(1, s), 0, Math.PI * 2)
        ctx.stroke()
        const n =
          DECAL.dustParticlesMin +
          Math.floor(
            hash01(seed) * (DECAL.dustParticlesMax - DECAL.dustParticlesMin + 1),
          )
        ctx.fillStyle = rgba(PAL.grayLight, a * 0.7)
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + hash01(seed + i * 5.3) * 1.1
          const ring = m.size * (DECAL.dustRingMin + DECAL.dustRingVar * hash01(seed + i * 7.9))
          const rise =
            DECAL.dustRiseMin +
            (DECAL.dustRiseMax - DECAL.dustRiseMin) * hash01(seed + i * 3.7)
          const px = m.x + Math.cos(ang) * ring
          const py = m.y + Math.sin(ang) * ring * DECAL.dustSquash - rise * t
          ctx.fillRect(px - 0.5, py - 0.5, 1, 1)
        }
      } else if (m.kind === 'debris') {
        // N13：命中碎屑从正方形改成短线段 —— 长度 2~5px（hash01 定），1px 线宽，
        // 沿飞散速度方向。尾段暗、头段亮，两笔画出"被甩出去"的方向感。
        // 数量 / 初速仍取 HIT_FEEDBACK；初速 px/帧 @60fps ×60 换成 px/s。
        const n = Math.max(0, Math.floor(m.count ?? 0))
        const v = m.speed ?? 0
        const dist = v * 60 * m.maxLife * (t - 0.35 * t * t)
        const maxLen = m.size
        ctx.lineWidth = HIT_DEBRIS.width
        for (let i = 0; i < n; i++) {
          const jitter = hash01(m.x * 0.37 + m.y * 0.11 + i * 3.7)
          const ang = (i / Math.max(1, n)) * Math.PI * 2 + jitter * 0.9
          const spd = 0.55 + 0.9 * hash01(m.y * 0.23 + m.x * 0.07 + i * 9.1)
          const d = dist * spd
          const px = m.x + Math.cos(ang) * d
          const py = m.y + Math.sin(ang) * d + t * t * 6
          // 速度方向：径向 + 一点下坠（跟 py 里的重力项同向）
          const vx = Math.cos(ang)
          const vy = Math.sin(ang) + t * 0.55
          const vl = Math.hypot(vx, vy) || 1
          const ux = vx / vl
          const uy = vy / vl
          const len =
            HIT_DEBRIS.lenMin +
            (maxLen - HIT_DEBRIS.lenMin) * hash01(m.x * 0.71 + m.y * 0.29 + i * 5.9)
          const half = len * 0.5
          const hx = px + ux * half
          const hy = py + uy * half
          const tailX = px - ux * half
          const tailY = py - uy * half
          // 尾段：暗
          ctx.strokeStyle = rgba(PAL.graySoft, a * 0.45)
          ctx.beginPath()
          ctx.moveTo(tailX, tailY)
          ctx.lineTo(px, py)
          ctx.stroke()
          // 头段：亮
          ctx.strokeStyle = rgba(PAL.orderWhite, a * 0.95)
          ctx.beginPath()
          ctx.moveTo(px, py)
          ctx.lineTo(hx, hy)
          ctx.stroke()
        }
      } else if (m.kind === 'hitRing') {
        // N13：双环冲击波。ring 0/1/2 直接决定画几道，不再看 tier：
        //   1 = 内环（1.5px / #e8fbff / 0.9）
        //   2 = 内环 + 外环（1px / #7fe6ff / 0.45 / 横向压扁 0.83）
        // 两环同步 0.55→1.15 扩张，透明度 1→0；寿命 = 过曝时长 × 1.6（emit 时已算好）。
        const ring = m.ring ?? 0
        if (ring > 0) {
          const grow =
            HIT_RING.startScale + (HIT_RING.endScale - HIT_RING.startScale) * t
          const r = m.size * grow
          if (ring >= 2) {
            ctx.save()
            ctx.translate(m.x, m.y)
            ctx.scale(HIT_RING.outerSquash, 1)
            ctx.strokeStyle = rgba(PAL.order, a * HIT_RING.outerAlpha)
            ctx.lineWidth = HIT_RING.outerWidth
            ctx.beginPath()
            ctx.arc(0, 0, r * HIT_RING.outerRatio, 0, Math.PI * 2)
            ctx.stroke()
            ctx.restore()
          }
          ctx.strokeStyle = rgba(PAL.orderWhite, a * HIT_RING.innerAlpha)
          ctx.lineWidth = HIT_RING.innerWidth
          ctx.beginPath()
          ctx.arc(m.x, m.y, r * HIT_RING.innerRatio, 0, Math.PI * 2)
          ctx.stroke()
        }
      } else {
        ctx.fillStyle = rgba(ENTROPY, a * 0.6)
        ctx.fillRect(m.x - 1, m.y - 1, 2, 2)
      }
    }
  }

  /**
   * N19：给一段折线加锯齿（调用前先 beginPath + moveTo 起点）。
   * 中途 3 个抖动点沿法线甩 ±2.2px，终点锚死 —— 连跳/弹跳都不许出现纯直线。
   */
  private jaggedLeg(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    base: number,
  ): void {
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy) || 1
    const nx = -dy / len
    const ny = dx / len
    for (let i = 1; i <= 3; i++) {
      const u = i / 3
      const edge = i === 3 ? 0 : 1
      const j = (hash01(base + i * 7.1) - 0.5) * 2 * 2.2 * edge
      ctx.lineTo(x1 + dx * u + nx * j, y1 + dy * u + ny * j)
    }
  }

  /**
   * N19：一小簇确定性电花 —— 分裂原点 2px、弹跳跳点 4px。
   * 三道短折线，角度/长度都由 `hash01(位置, 序号)` 定死，同一枚标记每帧形状一致。
   */
  private drawArcSpark(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    alpha: number,
  ): void {
    const seed = x * 3.7 + y * 9.1 + size
    ctx.strokeStyle = rgba(PAL.arcCore, alpha * 0.9)
    ctx.lineWidth = STROKE.line
    for (let i = 0; i < 3; i++) {
      const ang = hash01(seed + i * 11.3) * Math.PI * 2
      const len = size * (0.7 + 0.5 * hash01(seed + i * 5.9))
      const bend = (hash01(seed + i * 4.1) - 0.5) * 1.2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
      ctx.lineTo(x + Math.cos(ang + bend) * len * 1.6, y + Math.sin(ang + bend) * len * 1.6)
      ctx.stroke()
    }
  }

  /** 序锚吐息：白青色冲击波从锚心扫出去 */
  private drawBreath(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (state.breathT < 0 || state.breathT > 1.9) return
    const maxR = Math.hypot(state.cols * state.cell, state.rows * state.cell) + state.cell
    const r = Math.min(maxR, (state.breathT / 1.6) * maxR)
    if (r <= 0.5) return
    ctx.strokeStyle = rgba(PAL.orderSoft, 0.6)
    ctx.lineWidth = STROKE.bold
    ctx.beginPath()
    ctx.arc(state.anchor.x, state.anchor.y, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = rgba(PAL.orderSoft, 0.2)
    ctx.lineWidth = STROKE.line
    ctx.beginPath()
    ctx.arc(state.anchor.x, state.anchor.y, Math.max(1, r - state.cell * 0.9), 0, Math.PI * 2)
    ctx.stroke()
  }

  private drawScreenFx(ctx: CanvasRenderingContext2D, state: GameState, now: number, cam: Camera): void {
    const quiet = this.reducedMotion?.matches ?? false
    if (state.breathT >= 0 && state.breathT <= 0.8) {
      const fade = 1 - state.breathT / 0.8
      const y = this.cssH - 2
      ctx.fillStyle = rgba(PAL.orderSoft, fade * .6)
      ctx.fillRect(0, y, this.cssW, 1)
    }

    // High-tier upgrades propagate from the actual anchor position, in screen space.
    // The central playfield stays readable during the expansion.
    if (!quiet) for (const effect of this.upFx) {
      if (!effect.anchor || effect.tier < 3 || effect.t >= UPGRADE_LOOK.screenPulse) continue
      const x = cam.x + effect.x * cam.scale
      const y = cam.y + effect.y * cam.scale
      const progress = effect.t / UPGRADE_LOOK.screenPulse
      const reach = Math.hypot(this.cssW, this.cssH) * (1 - (1 - progress) ** 2)
      const echo = effect.tier >= 4 ? .68 : .43
      ctx.strokeStyle = rgba(effect.color, (1 - progress) ** 2 * echo)
      ctx.lineWidth = STROKE.line
      ctx.beginPath()
      for (const side of [-1, 1]) {
        const edge = x + side * reach
        const notch = Math.min(24, reach * .17)
        ctx.moveTo(edge, y - notch)
        ctx.lineTo(edge + side * notch, y)
        ctx.lineTo(edge, y + notch)
        ctx.moveTo(edge + side * notch, y)
        ctx.lineTo(edge + side * notch * 3, y)
      }
      ctx.stroke()
    }

    const ratio = state.maxIntegrity > 0 ? state.integrity / state.maxIntegrity : 1
    if (ratio > .35) return
    const pressure = (.35 - ratio) / .35
    const pulse = quiet ? 1 : .72 + .28 * Math.sin(now * 3.4)
    const length = 18 + 38 * pressure
    ctx.strokeStyle = rgba(ERROR, (.32 + .52 * pressure) * pulse)
    ctx.lineWidth = STROKE.bold
    ctx.beginPath()
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = sx > 0 ? 3 : this.cssW - 3
      const y = sy > 0 ? 3 : this.cssH - 3
      ctx.moveTo(x, y + sy * length)
      ctx.lineTo(x, y)
      ctx.lineTo(x + sx * length, y)
    }
    ctx.stroke()
  }
}
