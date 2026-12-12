import type { Assemble, TowerType } from './part6'
import type { Form } from './vfx6'
import type { DamageKind } from './damageFeedback'
// T2 类型定义。core/ 只允许依赖本文件与纯函数，绝不碰 DOM。

export interface Vec2 {
  x: number
  y: number
}

export type DifficultyId = 'steadfast' | 'balanced' | 'shifting' | 'collapsing'
export type Phase = 'ready' | 'running' | 'won' | 'lost'

// ---------------------------------------------------------------- 地块

/**
 * 0 空置（地图外）· 1 普通 · 2 路面 · 4 刷怪点 · 5 序锚 · 6 墙 · 7 矿产 · 8 矿脉
 * （3 保留给"污浊"，污浊其实是 dirt > 0）
 */
export const TILE_EMPTY = 0
export const TILE_NORMAL = 1
export const TILE_PATH = 2
export const TILE_SPAWN = 4
export const TILE_ANCHOR = 5
/** 墙：和空置一样不可建不可走，但**属于地图内**（会被取景、会被画网格、可以放在地图中间） */
export const TILE_WALL = 6
/** T11α：矿产 —— 灰底 + 序青斑点，可建、不可走 */
export const TILE_ORE = 7
/** T11α：矿脉 —— 灰底 + 序青条纹，比矿产肥，可建、不可走 */
export const TILE_VEIN = 8

export const TILE_LABELS: Record<number, string> = {
  0: '空置',
  1: '普通',
  2: '路面',
  4: '刷怪点',
  5: '序锚',
  6: '墙',
  7: '矿产',
  8: '矿脉',
}

/** 熵体能走的格子：路面 / 刷怪点（T5：序锚是实心实体，走不进去） */
export function isWalkableTile(tile: number): boolean {
  return tile === TILE_PATH || tile === TILE_SPAWN
}

/**
 * 能立塔的格子：普通 / 路面 / 矿产 / 矿脉（还要看 dirt 与占用）。
 * 矿产 / 矿脉按「普通地块」处理：能站塔，但资源塔只能站这两种（下一单接）。
 */
export function isBuildableTile(tile: number): boolean {
  return (
    tile === TILE_NORMAL || tile === TILE_PATH || tile === TILE_ORE || tile === TILE_VEIN
  )
}

export interface FlowField {
  /** 到序锚的步数；-1 不可达 */
  dist: Int32Array
  /** 下一格；-1 无 */
  next: Int32Array
}

// ---------------------------------------------------------------- 配置表

export interface PartBase {
  id: string
  name: string
  range: number
  structure: number
  trait: string
}

export interface PartLauncher {
  id: string
  name: string
  interval: number
  turn: number
  trait: string
}

export interface PartProjectile {
  id: string
  name: string
  damage: number
  speed: number
  trait: string
}

export interface PartsConfig {
  bases: PartBase[]
  launchers: PartLauncher[]
  projectiles: PartProjectile[]
}

/**
 * T10.6 敌种行为。装甲体不需要单独分支（高 `defense` + 渲染层的壳就能认出来），
 * 所以这里只有两种会改变移动/攻击逻辑的怪：
 *   normal       —— 老实沿路径走，挡路的塔才拆（现有两种就是这个）
 *   bloodthirsty —— 感知范围内优先扑塔，拆完回路面（噬塔游絮）
 *   runner       —— 不拆塔、绕开走，直奔序锚（疾行细流）
 */
export type EnemyBehavior = 'normal' | 'bloodthirsty' | 'runner'

export interface EnemyDef {
  id: string
  name: string
  hp: number
  speed: number
  radius: number
  bounty: number
  dps: number
  /** T5：两次攻击之间的间隔（秒），拆塔与啃序锚共用；单次伤害 = dps × attackInterval */
  attackInterval: number
  /** T5：固定减伤（点）。实际伤害 = max(1, 塔单次伤害 - defense) */
  defense: number
  traits: string
  color: string
  core: string
  /** 被吐息崩解时进入熵井的熵量（T3） */
  entropy: number
  /** T4：看得见几格（默认取 perceiveRadius 或 4） */
  visionK?: number
  /** 感知半径（T3 旧名，等价 visionK） */
  perceiveRadius?: number
  /** softmax 温度，越大越"随便"；默认 1.4 */
  softmaxT?: number
  /**
   * 「看得出远近」的程度：0 = 完全均分（低智，默认）；1 = 按真实差距选（聪明）。
   * 这是"它看不见哪条近"的唯一开关。
   */
  nearBias?: number
  /** 嗜战权重（T4 只留字段，默认 0） */
  threatWeight?: number
  /** 会算风的类型（T4 只留字段，默认 0） */
  windWeight?: number
  /** 对没走过的分支的偏好（T4 只留字段，默认 0.2） */
  curious?: number
  /** 重复走同一条路的倾向（习惯强度，默认 0.8） */
  stubborn?: number
  /** 同一条死路最多回几次头（默认 3） */
  failsMax?: number
  /** 智慧等级（T4 只留字段） */
  wisdom?: number
  /**
   * T10.6：行为分支。缺省 = normal。
   *
   * 为什么必须加这个字段：`threatWeight` 能表达"爱打塔"，但表达不了"**不打**塔"；
   * 疾行体要能啃序锚（`dps` 不能是 0）却又必须无视挡路的塔，没有一个现有字段
   * 能同时说清这两件事。只加这一个可选行为标记，不动任何已有字段的口径。
   */
  behavior?: EnemyBehavior
}

export interface RegionDef {
  id: string
  name: string
  subtitle: string
  cols: number
  rows: number
  cell: number
  path: [number, number][]
  anchor: [number, number]
  well: { x: number; y: number; r: number }
  patches: { x: number; y: number; r: number; e: number }[]
  startEnergy: number
  towerCost: number
  integrity: number
  initialTower: [number, number]
}

export interface WaveGroupDef {
  enemy: string
  count: number
  interval: number
  delay: number
  /** T3：burst 一次涌出；stream 逐只（默认） */
  mode?: 'burst' | 'stream'
  /** burst 的撒点半径（格），默认 1.4 */
  spread?: number
  /** burst 内部分批的间隔（秒），默认 0 */
  gap?: number
}

export interface WaveDef {
  label: string
  name: string
  at: number
  speedMul?: number
  groups: WaveGroupDef[]
}

/**
 * 一天的相位。T10.2 起标准四段：
 *   潮前（不刷怪）→ 涨潮 → 满潮 → 退潮（不再出新怪，场上熵体沿原路退出）
 *
 * `name` 仍是普通字符串，是为了兼容旧存档 / 旧关卡的两段表（涨潮 → 满潮）。
 */
export interface TidePhaseDef {
  name: string
  /** 累计终点（秒）。旧关卡只有这个字段，时长按 `to - 上一段 to` 反推 */
  to: number
  /**
   * T10.0.04：显式时长（秒）。调试中心的潮表用它；
   * 缺省时按 `to - 上一段 to` 反推，不在磁盘上强制迁移。
   */
  seconds?: number
  /** T10.0.04：主题色（`#rrggbb`）。缺省按顺序取默认 / 备用色 */
  color?: string
  /** T10.0.04：稳定 id（拖动排序 / 选中用；旧数据缺省也能算） */
  id?: string
}

export interface TideDef {
  total: number
  phases: TidePhaseDef[]
  /**
   * T10.2：旧两段潮汐自动补齐四段时，新增「潮前」的长度（秒）。缺省 20。
   * 表里已经有「潮前」时忽略。
   */
  preTide?: number
  /**
   * T10.2：旧两段潮汐自动补齐四段时，新增「退潮」的长度（秒）。缺省 20。
   * 表里已经有「退潮」时忽略；`total` 由最后一段的 `to` 决定。
   */
  ebbTide?: number
}

// ---------------------------------------------------------------- T10.0.05 天 → 潮 → 波 → 批

/**
 * 一批怪。`groups` 是本批从哪些刷怪组里出（组 = `SpawnPlan.groups[].cells` 的集合）；
 * 旧数据的「组绑波」在这里降级成「批绑组」，一个批次可以同时从多个组出。
 */
export interface BatchNode {
  id: string
  enemy?: string
  mix?: { enemy: string; weight: number }[]
  count: number
  mode?: 'burst' | 'stream'
  /** burst 内部分批的间隔 / stream 的逐只间隔（秒）。旧字段 `gap` 迁移到这里 */
  interval?: number
  spread?: number
  delay?: number
  /** 整批重放的间隔（秒）；缺省只放一次。delay 是本批的独立起始偏移。 */
  repeatEvery?: number
  /** 这一批从哪些刷怪组里出；空 = 校验报错 */
  groups: string[]
  name?: string
}

export interface WaveNode {
  id: string
  /** 「波次 1」 */
  label: string
  /** 可改的显示名 */
  name?: string
  /** **相对本潮起点**的秒数，缺省 0。改潮时长 / 拖动潮顺序时自动跟着走 */
  at?: number
  speedMul?: number
  hpMul?: number
  countMul?: number
  /** 整波重放的间隔（秒）；缺省只放一次。 */
  repeatEvery?: number
  batches: BatchNode[]
}

export type ScheduleTitleTier = 'brief' | 'grand' | 'epic'

export interface ScheduleTitle {
  text: string
  subtitle?: string
  /** 入场演出主题色，缺省随潮。 */
  color?: string
  durationSeconds?: number
  notes?: string[]
  tier: ScheduleTitleTier
}

export interface TideNode {
  id: string
  name: string
  seconds: number
  color: string
  title?: ScheduleTitle
  waves: WaveNode[]
}

export interface DayNode {
  id: string
  name: string
  title?: ScheduleTitle
  tides: TideNode[]
}

/**
 * T10.0.05：天 → 潮 → 波 → 批 的归属靠父子关系，不再靠秒数猜。
 * 旧关卡没有这个字段时，由 `core/schedule.ts` 在读的时候迁移。
 */
export interface ScheduleDef {
  days: DayNode[]
  /** 备用色的轮转起点，界面用 */
  palette?: string[]
}

/** 摊平 / 迁移时用到的刷怪组（只关心 id 与格子） */
export interface ScheduleGroupDef {
  id: string
  cells: number[]
}

export interface LevelDef {
  id: string
  code: string
  name: string
  subtitle: string
  region: string
  enemies: string[]
  boss: boolean
  tide: TideDef
  /** 本关的波次表（T5：只剩守潮这一套，直接是数组） */
  spawn: WaveDef[]
  /** 没有自定义地图时，用全空网格而非地区样板。 */
  emptyMap?: boolean
  /**
   * T11α：本关默认地图上额外铺的地块（只允许铺在普通地块上）。
   * 目前只用于矿产 / 矿脉样例；编辑器存了自定义地图时以自定义地图为准。
   */
  extraTiles?: { x: number; y: number; tile: number }[]
  /**
   * T10.0.05：新嵌套结构。缺省 = 旧关卡，引擎仍走 `spawn` / 调试面板的
   * `planWaves`；有值时按天取本日的潮表与刷怪事件。
   */
  schedule?: ScheduleDef
  /**
   * T10.2：多天作战。缺省 1 = 旧单天关卡，行为不变。
   * 每过完一天：塔与序锚结构恢复，天数 +1，回到潮前并等「部署完毕」。
   */
  days?: number
  /**
   * T10.0.04：每天各自的潮表（下标 = 第几天，0 起）。
   * 缺省 = 每天都用 `tide` 同一份。波次表仍然每天重放同一份。
   */
  dayPhases?: TidePhaseDef[][]
}

export interface SectorDef {
  id: string
  name: string
  title: string
  locked: boolean
  levels: LevelDef[]
}

export interface LevelBook {
  version: string
  sectors: SectorDef[]
}

export interface DifficultyDef {
  id: DifficultyId
  name: string
  desc: string
  enemyHp: number
  enemyCount: number
  energyPct: number
  bountyPct: number
}

export interface GameConfig {
  level: LevelDef
  region: RegionDef
  parts: PartsConfig
  enemies: EnemyDef[]
  difficulty: DifficultyDef
  /** T9.1：成长树（根 / 机制 / 维度 / 配件 + 情境词表）。旧的 `items` 已退场 */
  upgrades: UpgradesData
}

/** 一局使用的地图数据（默认地图或编辑器结果） */
/** 岔口组：一条分支的"门口"，可以是一格也可以是几格 */
export interface JunctionGroup {
  cells: number[]
  weight: number
}

/**
 * 岔口分界：路线分开的那道门。至少两个岔口组，熵体按各组权重选一个进去。
 *
 * 把"组"（而不是单个格子）作为单位，是因为门口经常有两三格宽：
 * 一格一格标会让人分不清哪几格算同一条路。
 */
export interface Junction {
  id: number
  groups: JunctionGroup[]
}

/**
 * T11α-h：矿格纹样统一用 16×16 的像素格表示（Terry 指定的 16×16）。
 *
 * 一格地块的参考边长是 36px（和渲染层的 `VEIN_REF_CELL` 一致），
 * 所以每个小格恰好 3px；`oreArt[格]` 里存的是**小格下标**（0~143）。
 */
export const ORE_ART_GRID = 16
/** 一格地块里的小格总数（12×12） */
export const ORE_ART_CELLS = ORE_ART_GRID * ORE_ART_GRID

/**
 * T11α-e 的旧格式：一条 2px 粗的横线（36 参考像素坐标）。
 *
 * 只用于读旧存档时迁移成格块，运行期一律用 `number[]`（小格下标）。
 * @deprecated 存档数据入口会自动迁移，新代码不要再写这个格式。
 */
export interface OreArtSegment {
  x0: number
  y0: number
  len: number
}

export interface MapData {
  cols: number
  rows: number
  tiles: Uint8Array
  dirt: Float64Array
  spawns: number[]
  anchorCell: number
  /** 手绘岔口分界；为空 = 全部走自动最短路 */
  junctions?: Junction[]
  /**
   * T11α-f：手绘矿脉纹样。键 = 格子下标（十进制字符串），
   * 值是这一格里被填上的 16×16 小格下标（0~255）；
   * 没有的格子继续用 `orePatternOfTile` 程序生成。
   */
  oreArt?: Record<string, number[]>
  /** 编辑器里把初始塔删了：重开时不再自动放回 */
  noInitialTower?: boolean
  /** 编辑器显示坐标偏移：数组 (0,0) 对应的绝对坐标 */
  ox?: number
  oy?: number
}

// ---------------------------------------------------------------- T8 升级树

/**
 * v1 的机制词表（T8）。
 *
 * 字段全部可选：一件零件只写自己改的那几个数，合并时按「后装的覆盖先装的」逐字段走。
 * 这一层**只允许行为**，不允许"伤害 +20%"这类纯数值 —— 数值归塔的等级。
 */
export interface PierceSpec {
  /** 最多打穿几个（含第一个） */
  count?: number
  /** 每穿一个衰减多少（0.25 = 下一个人只吃 75%） */
  falloff?: number
  /**
   * 最后一穿的衰减。0 = 最后一穿不衰减（透体）；未写 = 沿用 `falloff`。
   */
  lastFalloff?: number
}
export interface SplashSpec {
  /** 半径（格） */
  radius?: number
  /** 溅射伤害比例（0.45 = 四成五） */
  ratio?: number
  /** 边缘额外衰减（0.25 = 边上一圈只吃 75%）；0 = 整圈一样重 */
  edgeFalloff?: number
  /** 命中点最多再分给几个目标（分裂·数量）；未写 = 圈内全打 */
  targets?: number
  /** 炸完再裂几次（分裂·次数）；0/未写 = 只炸一次 */
  repeat?: number
  /**
   * 58 号（延时引信）：落地后等多少秒再结算。
   * 只改**结算时机**，不改伤害总量 —— 弹丸本身的直击伤害照旧当场算。
   */
  delay?: number
}
export interface ChainSpec {
  /** 跳几下（含第一下） */
  count?: number
  /** 每跳找多远的（格） */
  radius?: number
  /** 每跳衰减（0.3 = 下一跳 70%） */
  falloff?: number
}
export interface SlowSpec {
  /** 减速比例（0.3 = 慢三成） */
  pct?: number
  /** 持续秒数 */
  time?: number
  /** 命中点周围也一起减速的半径（格）；未写 = 只慢命中的那只 */
  radius?: number
}
export interface MultishotSpec {
  /** 一次几枚 */
  n?: number
  /** 每枚的伤害比例 */
  ratio?: number
  /** 扇面张开的角度（弧度）；未写 = 0.1 */
  spread?: number
  /** 几发之间的横向错位（格）；未写 = 0 */
  spacing?: number
}
export interface BurstSpec {
  /** 一次扣扳机打几发 */
  n?: number
  /** 两发之间的间隔（秒） */
  spacing?: number
  /** 装填惩罚（0.3 = 一轮多花 30%） */
  reload?: number
}
export interface ReflectSpec {
  /** 把挨的伤害还回去多少 */
  ratio?: number
  /** 还手时顺带打周围一圈的半径（格）；未写 = 只还攻击者 */
  radius?: number
  /** 结构比例低于这个值时反噬翻倍；未写 = 不翻倍 */
  trigger?: number
}
export interface ChargeSpec {
  /** 射程加几格（唯一带数值形状的机制，见规格 §6.4） */
  range?: number
  /** 开火前延迟几秒 */
  delay?: number
  /** 目标离开后蓄力还能保持几秒（0/未写 = 立刻散掉） */
  hold?: number
}
/** 标记：命中后一段时间内该敌受伤放大。 */
export interface MarkSpec {
  /** 标记持续秒数 */
  time?: number
  /** 受伤加成（0.25 = 受伤 +25%） */
  bonus?: number
  /** 命中点周围一起被标的半径（格）；未写 = 只标命中的那只 */
  radius?: number
}
/** 击退：命中后把熵体沿路径推回去。 */
export interface KnockSpec {
  /** 沿路径后退多少格（规格上限 0.4） */
  distance?: number
}
/**
 * 58 号（散热片）：把装填时间打个折 —— 散热是"条件"，不是"弹体"。
 * `mul` 是**倍率**（0.85 = 装填时间 ×0.85 = 快一档），与数值加成不同维度。
 */
export interface HasteSpec {
  /** 装填时间倍率；越小越快 */
  mul?: number
}

/**
 * 58 号 M-77（Terry）：「分裂就是主箭矢遇敌消失后变成两个或以上的箭，
 * 朝不同随机角度继续移动。」
 *
 * 不是溅射（溅射是"这一发同时伤几个"，弹丸本身还在原地结算），
 * 而是**主弹消失、裂出实体子弹**继续飞、继续各自命中。所以它跟 `splash` 是两个键。
 */
export interface SplitSpec {
  /** 裂成几支（不含原来的主弹：主弹命中即消失） */
  n?: number
  /** 最大偏转角（弧度），每支在 ±spread 内散开 */
  spread?: number
  /** 分给全部裂弹的伤害比例（不是每支各复制一次） */
  ratio?: number
  /** 旧属性控制器字段，仅保留读取兼容；下游由装配树决定。 */
  depth?: number
}

/**
 * T11α-b：资源塔的采集修饰（钻头 / 矿斗 / 分选盘 / 矿灯）。
 * 只对 `type === 'ore'` 的塔生效；资源塔不开火，所以这些字段不进战斗弹道。
 */
export interface MineSpec {
  /** 采集间隔倍率；越小挖得越勤（钻头 0.8） */
  intervalMul?: number
  /** 每次基础产出加多少基础矿物（矿斗 +1） */
  yieldAdd?: number
  /** 矿脉出高阶的概率覆盖（分选盘 0.55）；不写 = 矿脉基础 35% */
  rareChance?: number
  /** 每次采集额外 +1 基础矿物的概率（矿灯 0.25） */
  bonusChance?: number
}

/**
 * 机制键是**封闭集合**：
 * 往 `MechanicSpecs` 里加一个键，`core/upgrades.ts` 的 `applyMechanic` 少了分支就编译不过
 * （`never` 兜底）。这样"表里有、sim 里没有"的占位机制从类型上就不存在。
 *
 * 口径说明：T8 规格 §5 只列了七个机制，但 §6.4 的「晶座·蓄能」也必须有 mechanics 键
 * （§11 第 3 条），所以 T8 是八个键 —— `charge` 是唯一带数值形状的。
 * T9 新增 `mark` / `knock`，T9.1 十个键全部接线。
 */
export interface MechanicSpecs {
  pierce: PierceSpec
  splash: SplashSpec
  chain: ChainSpec
  slow: SlowSpec
  multishot: MultishotSpec
  burst: BurstSpec
  reflect: ReflectSpec
  charge: ChargeSpec
  mark: MarkSpec
  knock: KnockSpec
  /** 58 号新增（散热片）：装填时间倍率。第十一个键，别再往后加占位键 */
  haste: HasteSpec
  /** 58 号新增（M-77 分裂）：命中后裂出实体子弹，不是溅射 */
  split: SplitSpec
  /** T11α-b：资源塔采集修饰（只对 ore 塔生效） */
  mine: MineSpec
}

export type MechanicKey = keyof MechanicSpecs

/**
 * T9.12 目标选择：只改「先打谁」，不改怎么打。
 * 缺省 `progress` = 现状（路径剩余最短）。
 */
/**
 * 选目标的口径（2026-11-13 和 Terry 对齐）：
 *   progress = 沿路径剩余最短（离序锚最近的那只，引擎默认）
 *   near     = 离塔最近
 *   far      = 离塔最远（"远程"就是这个）
 *   anchor   = 到序锚的直线距离最近（不走路径，看的是直线）
 *   hp       = 血最多
 *   low      = 血最少
 */
export type TargetingMode = 'progress' | 'near' | 'far' | 'anchor' | 'hp' | 'low'

/**
 * T9.12 开火条件：只改「什么时候扣扳机」，不改弹道。
 * 缺省 `always` = 现状。
 */
export type FireCondition = 'always' | 'full' | 'low' | 'close'

/**
 * 一件零件的机制载荷：只写自己改的字段。
 *
 * T9.12 的 `targeting` / `fireWhen` 是**开关型**机制（值是枚举，不是数值档），
 * 所以不进 `MechanicSpecs` 的机制键封闭集合；装配合并时由 sim 单独搬运。
 */
export type PartStat = 'damage' | 'range' | 'interval' | 'armorPen' | 'projectileSpeed' | 'structure'

export type Mechanics = Partial<MechanicSpecs> & {
  targeting?: TargetingMode
  fireWhen?: FireCondition
  damageMul?: number
  damageKind?: DamageKind
  stats?: Partial<Record<PartStat, number>>
  statsMul?: Partial<Record<Exclude<PartStat, 'damage'>, number>>
}
/** 把 `{ pierce: {...} }` 摊成可穷尽 switch 的判别联合 */
export type MechanicEntry = {
  [K in MechanicKey]: { key: K; spec: MechanicSpecs[K] }
}[MechanicKey]

/** 零件内部代价（乘数/加数）。**面板与运行时读的是同一份，禁止藏惩罚。** */
export interface PartPenalty {
  damageMul?: number
  intervalMul?: number
  speedMul?: number
  rangeAdd?: number
  structureMul?: number
}

export interface PartCraft {
  /** 造价（序流）。经济系统以后要改，只改这一处 */
  cost: number
  /** v1 恒为 0；材料/建造时间以后放这里 */
  time?: number
}

/** 渲染层要读的外观标记（第 8 步才真正用上；本轮只留位） */
export type PartVisual = Record<string, string>

export type TreeNodeKind = 'tower' | 'slot' | 'part'

/**
 * 成长树上的一个节点。
 *
 * `parent` 是**可达关系**，不是推荐路径；`depth` 决定它落在哪一圈
 * （1 根 / 2 机制 / 3 维度 / 4 配件）。
 */
export interface TreeNode {
  id: string
  kind: TreeNodeKind
  name: string
  parent: string | null
  depth: number
  /** 根节点专用：角度（弹射物 −90 / 发射机构 150 / 基座 30） */
  angle?: number
  /** `kind === 'part'` 时指向 `parts[]` 里的 L4 配件 */
  partId?: string
  /** 槽：接受的零件 id（**仅内部过滤，界面不显示**） */
  accept?: string[]
  /** 槽：哪些 L1 起点件能把它长出来 */
  openers?: string[]
}

/**
 * 一件配件。
 *
 * T9.1 的四层：L1 起点件挂在根上（`tree`），L4 配件挂在维度上（`axis`）。
 * `star` 是内容厚度（P/D/B），**不参与任何数值结算，也不做层号门槛**。
 */
export interface PartDef {
  id: string
  name: string
  /** T9.4：件属于第几档（1–4） */
  depth: 1 | 2 | 3 | 4
  /** T9.4：内部过滤类别（永不显示） */
  cls: string
  /** 工艺星级 1–4（5/6 预留）。只是分类，不带数值 */
  star: number
  /** L1 起点件：它挂在哪棵树的根上 */
  tree?: string
  /** L4 配件：它装进哪个维度 */
  axis?: string
  /** 40 号 v2：它装在哪个槽（L1 = 根槽 id；L4 = 轴槽 id） */
  slotId?: string
  /** 40 号 v2：装上后长出几个槽（叶子为 0） */
  sockets?: number
  /** T9.4：装上后长出哪几个槽定义（递归） */
  openSlots: string[]
  /** T9.4：效果由件声明 */
  grants?: Record<string, number>
  /** 默认件：免费、不占库存、三棵树各一件 */
  isDefault?: boolean
  /** L1 起点件开放哪些机制（L4 配件为空；旧字段，兼容用） */
  opens?: string[]
  mechanics?: Mechanics
  /** 适用的情境（详情浮层第二行；词表见 UpgradesData.situations） */
  situational?: string[]
  penalty: PartPenalty
  craft: PartCraft
  visual?: PartVisual
  desc?: string
}

export interface SlotDef {
  id: string
  /** 内部过滤类别；界面永不显示 */
  accept: string[]
}

export interface SituationDef {
  id: string
  label: string
  desc: string
}

export interface UpgradesData {
  /** 手动升级造价：索引 = 当前等级（Lv1→2 花 60…），占位数值 */
  levelCost?: number[]
  /** T9.9.0：塔 / 序锚最高等级（缺省 4；以后开 5/6 级只改这里并补表） */
  maxLevel?: number
  /** T9.9.0：序锚升级造价，索引 = 当前等级（Lv1→2 花 150…） */
  anchorCost?: number[]
  /** T9.9.0：等级配色，键 = 等级（1..maxLevel）；缺档时取最后一档 */
  levelColors?: Record<string, string>
  nodes: TreeNode[]
  slots?: SlotDef[]
  situations: SituationDef[]
  parts: PartDef[]
}

/** 一份命名装配模板（T8.1 §9）：整份 loadout 的快照，最多 8 个 */
export interface LoadoutTemplate {
  id: string
  name: string
  /** 装配键 → 零件 id：`root:<tree>` 或维度 id */
  loadout: Record<string, string>
}

/** 局内库存：整局共享，一件零件同时只能装在一座塔上 */
export interface UpgradesState {
  /** 零件 id → 拥有数量（默认件永不进库存） */
  stock: Record<string, number>
  /** 可用配件；每条记录保留一件配件的实付资源。 */
  stock6: import('./partStock6').PartStock
  /** 命名模板（不写存档，跟着局走）。**T8 旧 loadout 口径，T9.6 已不用** */
  templates: LoadoutTemplate[]
  /** 最近保存 / 套用的模板 id：新塔自动套用它 */
  lastTemplateId: string | null
  /**
   * T9.6 装配模板：存的是整棵 `Assemble`（三根 + 树 + 附槽），不是旧的 `loadout` 键值表。
   * 与 `templates` 分开存：旧的 `loadout` 口径已退场，混在一起会让 `autoApplyTemplate` 读到没有 loadout 的模板。
   */
  templates6: Template6[]
  /** 最近保存 / 套用的 T9.6 模板 id */
  lastTemplate6: string | null
}

/** T9.6 装配模板：给整棵树起个名字，一键套到同类塔上 */
export interface Template6 {
  id: string
  name: string
  /** 深拷贝的整棵装配（换件不会改到模板） */
  asm: Assemble
  /** 存下来那一刻的件数，列表里显示用 */
  count: number
}

// ---------------------------------------------------------------- 塔（旧 T6 口径，T8 已退场）

/**
 * 物品属性加成（T6.1）。
 * **T8 起不在运行路径上**：零件改行为、等级改数值，详见 `PartDef` / `applyParts`。
 * 这个类型只为保留 `core/loadout.ts`（已退场的旧模块）而留下，新代码不要用。
 */
export interface ItemMods {
  rangeAdd?: number
  rangeMul?: number
  structureMul?: number
  intervalMul?: number
  damageMul?: number
  speedMul?: number
  /** 副弹丸：伤害 = 主伤害 × 该系数 */
  secondary?: number
}

/** 一个槽（弹射物 / 发射机构 / 基座 / 箭头 / 箭身 / 箭尾） */
export interface SlotDef {
  id: string
  name: string
  /** 主干槽：永远可见（T8）。没写 = 枝槽，由路线根 + 等级长出来 */
  root?: boolean
}

/**
 * 一件能装进槽里的**旧**物品（T6.1）。
 * T8 起退场：运行路径只认 `PartDef`。旧档里出现也只是被丢弃/忽略。
 */
export interface ItemDef {
  id: string
  name: string
  slot: string
  /** 建塔时的默认装载（只有三条 L1 槽有） */
  isDefault?: boolean
  /** 装了它之后长出来的子槽 id */
  children: string[]
  mods: ItemMods
  desc: string
}

export interface ItemsData {
  slots: SlotDef[]
  items: ItemDef[]
}

export interface TowerStats {
  range: number
  interval: number
  turn: number
  damage: number
  armorPen?: number
  projectileSpeed: number
  structure: number
}

export interface BuildInfo {
  baseId: string
  launcherId: string
  projectileId: string
}

/**
 * T5：可放置的塔定义（`src/data/towers.json`）。
 * 加塔只加数组元素：引导条自动多一格，数字键自动往后退。
 */
export interface TowerDef {
  id: string
  name: string
  /** 引导条上显示的数字键 */
  hotkey: string
  cost: number
  /**
   * T11α-b：塔型。缺省 `bolt`。
   * `ore` = 资源塔：只能立在矿产 / 矿脉上，不攻击、不挡路、按间隔采集。
   */
  type?: TowerType
  baseId: string
  launcherId: string
  projectileId: string
}

export interface TowersConfig {
  towers: TowerDef[]
}

// ---------------------------------------------------------------- T5 调试属性覆盖

/** 熵体属性的覆盖层（`cunxu.balance.v1`）；缺省字段 = 用 enemies.json 原值 */
export interface EnemyBalancePatch {
  id: string
  hp?: number
  speed?: number
  attackInterval?: number
  defense?: number
  entropy?: number
}

/** 全局项（调试用） */
export interface BalanceGlobals {
  /** 序锚血量上限；-1 = 无限。缺省 = 关卡默认 */
  anchorMax?: number
  /** 起始序流；缺省 = 关卡默认 */
  startEnergy?: number
  /** 敌血倍率（再乘一次），默认 1 */
  enemyHpMul?: number
}

export interface BalanceConfig {
  enemies: EnemyBalancePatch[]
  globals?: BalanceGlobals
}

export interface Tower {
  id: number
  cx: number
  cy: number
  /** T11α-b：塔型（缺省 bolt；资源塔 = ore） */
  type: TowerType
  aim: number
  cooldown: number
  flash: number
  /** T11α-b：资源塔下一次采集倒计时（秒）；战斗塔不用 */
  mineT: number
  /** T11α-b：采集动作的余辉（秒，1→0），渲染层据此把方块往上顶 */
  minePulse: number
  /** T11α-b：这次采集是否出了高阶矿产（画两个方块） */
  minePulseRare: boolean
  stats: TowerStats
  /** 造价与配置身份记在塔上；后来调价不会改变这座塔的退款。 */
  definitionId?: string
  buildPaid?: number
  upgradePaid?: number
  partsPaid6?: import('./partStock6').PartStock
  parts: BuildInfo
  /** 装配键 → 零件 id：`root:<tree>` 或维度 id（T9.1 自由组合） */
  loadout: Record<string, string>
  /** T9.6 三根装配（平台/动力/载体）；旧 loadout 留给 T9.5.5 的模拟 */
  assemble?: Assemble
  /** 等级 1–5。**唯一的数值成长线**，同时决定能装到第几层（Lv2=L2 / Lv4=L4） */
  level: number
  /** 升级经验（击杀为主、存活波次为辅；不花序流） */
  xp: number
  /** 当前装配合并出来的机制载荷（装/换零件时重算） */
  mech: Mechanics
  /** T9.6：三根装配件推出来的机制（穿透/连发/分裂/减速），换件立刻重算（A31） */
  mech6?: Mechanics
  /** T8 连发：这一轮还剩几发、下一发还要等多久 */
  burstLeft: number
  burstT: number
  /** T8 蓄能：已经蓄了多久（>= delay 才放箭） */
  windup: number
  structure: number
  maxStructure: number
  kills: number
  hitFlash: number
  attackingCount: number
}

// ---------------------------------------------------------------- 熵体

export interface Enemy {
  id: number
  typeId: string
  name: string
  hp: number
  maxHp: number
  speed: number
  radius: number
  bounty: number
  dps: number
  /** 两次攻击之间的间隔（秒）；单次伤害 = dps × attackInterval */
  attackInterval: number
  /** 固定减伤（点）：实际伤害 = max(1, 塔单次伤害 - defense) */
  defense: number
  traits: string
  color: string
  core: string
  /** 当前格（最后抵达的格） */
  cell: number
  /** 到序锚的格子序列（最短流场） */
  path: number[]
  /** 下一个目标格在 path 里的下标 */
  pathIndex: number
  /** 平滑转向用的方向向量 */
  vx: number
  vy: number
  /** 横向车道偏移（-0.3~0.3 格），宽路上铺开 */
  lane: number
  /** 被吐息崩解时进熵井的熵量 */
  entropy: number
  /** 岔口习惯：junction cell -> 上次走的出口格 */
  memory: Map<number, number>
  /** 选中了第几条候选路线（-1 = 还没选）；重算时沿用它，避免来回改主意 */
  routeIndex?: number
  /** 最近走过的格（防环） */
  recent: number[]
  /** 决策锁截止时间（秒） */
  lockUntil: number
  /** T4：同一条死路回头次数（超过 failsMax 就退回最短路） */
  fails: number
  x: number
  y: number
  wobble: number
  hitFlash: number
  age: number
  /** 正在拆的塔 id；T5 起 -1 = 正在啃序锚；null = 没在攻击 */
  attacking: number | null
  attackFlash: number
  /** T4.0.1 撞塔节奏：0 = 冲撞，1 = 反冲 */
  bumpPhase: 0 | 1
  /** 反冲剩余时间（秒） */
  bumpT: number
  /** 本次冲撞的方位角（世界坐标，绕塔心） */
  bumpAng: number
  /**
   * 啃咬强度 0~1：>0 表示正在啃塔（贴住了、在等冷却）。
   * 渲染层用它做啃咬形变——等待期间**位置不能动**（动了就破坏判定、
   * 还会推挤邻居），但形状可以动，所以"在动"由形变表达。
   */
  bumpK: number
  /** 上一次撞击结算伤害的时刻（按间隔结算，平均 dps 不变） */
  hitAt: number
  /** 原地不动累计（秒）：用来兜底自救，绝不允许原地打转 */
  stuckT: number
  /** T8 拖拽：剩余减速秒数（>0 才生效） */
  slowT: number
  /** T8 拖拽：减速比例（0.3 = 慢三成） */
  slowPct: number
  /** T9 校准：剩余标记秒数（>0 时受伤放大） */
  markT: number
  /** T9 校准：受伤放大（0.25 = +25%） */
  markBonus: number
  /** T8 记账：最后一击来自哪座塔（-1 = 不是塔打的）。塔的击杀数与升级靠它 */
  hitBy: number
  /** 54 号 V11：命中挤压剩余秒数（0.06s 回弹） */
  squashT: number
  /** 54 号 V11：挤压轴 = 弹道方向 */
  squashAng: number
  /** 56 V21 捕网：罩住剩余秒数 / 总时长（0 = 没被网住） */
  netT: number
  netMax: number
  netRadius?: number
  /**
   * T10.2 的退潮回程路。
   * **T10.0.07 起废弃**：退潮只是不再刷新怪，场上熵体继续走向序锚，不倒流。
   * 没有代码再写入或读取这两个字段；保留定义只为旧测试 / 旧对象不必迁移。
   */
  retreatPath?: number[]
  /** 已废弃，见 `retreatPath` */
  retreatIndex?: number

  // ── T10.6 敌种行为（只有噬塔游絮会用后三项；字段可选，旧测试构造的 Enemy 不用补） ──
  /** 行为分支，缺省 normal */
  behavior?: EnemyBehavior
  /** 感知半径（格）：噬塔游絮找塔用 */
  huntRadius?: number
  /** 正在拆的塔 id（-1 / 未写 = 没在猎塔）；拆完自动回 `returnCell` */
  huntTower?: number
  /** 离路猎塔前记住的「回路面」格；回来就重新接上到序锚的路 */
  returnCell?: number
}

export interface SplitStage {
  form: import('./vfx6').Form
  forks: SplitBranch[]
  mech: Mechanics
}

export interface SplitBranch {
  spec: SplitSpec
  outputs?: Record<number, SplitStage>
  defaultOutput?: SplitStage
}

export interface OilPatch {
  x: number
  y: number
  life: number
  lit: boolean
  burnT: number
  towerId: number
  damage: number
  armorPen: number
  damageKind?: DamageKind
  spec: SplashSpec
}

export interface Projectile {
  id: number
  x: number
  y: number
  px: number
  py: number
  vx: number
  vy: number
  targetId: number
  damage: number
  armorPen?: number
  speed: number
  life: number
  /** T8：哪座塔打的（击杀记账 / 升级） */
  towerId: number
  /** T8 穿透：还能打穿几个（0 = 命中即消失） */
  pierceLeft: number
  /** T8 穿透：每穿一个衰减多少 */
  pierceFalloff: number
  /** T9.1 穿透：最后一穿的衰减（0 = 不衰减） */
  pierceLastFalloff: number
  /** T8：已经打过的熵体（穿透不再二次命中） */
  hitIds: number[]
  /** T8：自由飞行（穿透后的弹丸不再追踪目标，沿直线继续飞） */
  free: boolean
  /** T8：命中时结算的行为快照（塔被拆/换件不影响已经在飞的弹丸） */
  splash: SplashSpec | null
  /** 58 号 M-77：命中后裂出实体子弹的快照（不是溅射） */
  split?: SplitSpec | null
  /** 只携带自己这一支的下游分裂件。 */
  splitPlan?: SplitBranch[]
  launchDelay?: number
  splitDepth?: number
  flightAge?: number
  /** 电流裂支已经分配好的目标与本次放电共用命中表。 */
  arcTargetId?: number
  arcVisited?: Set<number>
  arcReserved?: Set<number>
  chain: ChainSpec | null
  slow: SlowSpec | null
  /** T9：命中给目标挂标记（受伤放大） */
  mark: MarkSpec | null
  /** T9：命中把目标沿路径击退 */
  knock: KnockSpec | null
  /** T8.1：试射弹（换件后打的那一发：真实弹道、零伤害、不记 fired） */
  trial: boolean
  /** 旧弹丸外观（T8 遗留；T9.6 起渲染只看 form） */
  visual: string
  /** 54 号 V1：开火那一刻按整条装配链快照的形态。老弹丸可能没有 → 按 arrow 画 */
  form?: Form
  /** 54 号 V3：炮口位置（抛物线起点 / 激光束起点） */
  mx?: number
  my?: number
  /** 54 号 V3：开火瞬间到目标的距离（算抛物线进度用） */
  arcTotal?: number
  /** 54 号 V3：抛物线飞行进度 0~1（渲染用，不参与判定） */
  arcT?: number
  /** 54 号 V9：连发里的第几发（0 起）与这一轮总数（渲染用宽度阶梯） */
  shotIndex?: number
  shotCount?: number
  /** 54 号 V9：多发扇面 —— 瞄点相对目标中心的偏移（px），让 4 发落成一个面 */
  aimOffX?: number
  aimOffY?: number
  /** 51 A32 单次追踪：出手时方向定死，沿直线飞、撞到谁算谁 */
  snap?: boolean
  /** 58 号 M-77：最远飞多远（px）。0/未写 = 不限制（穿透弹用） */
  maxDist?: number
  /**
   * 58 号 M-77：当前处在装配链的第几段。
   * 穿透命中一次就 +1 —— 追踪档位按段查（附槽只管宿主节点）。
   */
  stageIdx?: number
  /** 54 号 V7：开火时的穿透次数（算贯穿线粗细衰减） */
  pierceTotal?: number
}

/** 54 号 V11：地面留痕。独立数组，不参与碰撞/存档/判定，只负责画和褪色 */
export interface Decal {
  kind: 'crater' | 'burn' | 'frost' | 'splat'
  x: number
  y: number
  /** 半径（px） */
  r: number
  life: number
  maxLife: number
}

/**
 * 58 号（延时引信）：已经落地、引信还在烧的溅射。
 *
 * 结算用的东西全部**当场快照**（塔被拆、目标走开都不影响这一炸），
 * 到点只做一件事：按存下来的点炸一圈。渲染层读 `t / delay` 画引信闪。
 */
export interface PendingBlast {
  x: number
  y: number
  /** 剩余秒数（模拟时间，随倍速走） */
  t: number
  /** 总时长（引信闪 3 次就是按它分的） */
  delay: number
  spec: SplashSpec
  damage: number
  armorPen?: number
  towerId: number
  form?: Form
  /** 打响这一发的那只熵体（爆炸时不重复吃同一下） */
  primaryId: number
}

export interface FxEvent {
  kind:
    | 'kill'
    | 'anchorHit'
    | 'sell'
    | 'sellAll'
    | 'build'
    | 'towerHit'
    | 'towerDown'
    | 'surge'
    | 'dissolve'
    | 'repair'
    /** T8 溅射：命中点一圈方形冲击波 */
    | 'splash'
    /** T8 连锁：从 (x,y) 跳到 (x2,y2) 的一道折线 */
    | 'chain'
    /** T8 反弹：塔把咬它的熵体弹回去 */
    | 'reflect'
    /** T8 升级：等级涨了 */
    | 'levelUp'
    /** T8 拖拽：被命中减速 */
    | 'slow'
    /** T8.1 试射：换件后当场打的那一发（塔口闪一格） */
    | 'trial'
    /** 54 号 V4：激光抵达后整条线淡出 */
    | 'beam'
    /** 54 号 V4：命中处过曝白点 */
    | 'flash'
    /** 54 号 V4：命中处一撮细烟（向上漂） */
    | 'smoke'
    /** 54 号 V6：等离子烧穿孔（黑点 + 红热圈） */
    | 'burn'
    /** 54 号 V6/V10：爆炸环（白 → 橙 → 烟） */
    | 'boom'
    /** 54 号 V7：穿透的入口→出口贯穿线 */
    | 'pierceLine'
    // 58 号 M-76：原 54 号 V11 的 `cone`（沿弹道方向的锥形扩散）已撤。
    // 原因：它是"命中后唯一还带弹道方向的形状"，3/5/8 根短线看上去就是这一发还在飞。
    // 命中反馈只剩点状白闪 + 敌人挤压 + 各件自己的机制签名。
    /** 54 号 V10：榴弹散出的 8 颗钢珠 */
    | 'pelletBurst'
    /** 56 V16：磁轨两条轨道余辉（x,y → x2,y2） */
    | 'rail'
    /** 56 V17：标枪枪尖留在目标上 */
    | 'spearTip'
    /** 56 V18：棱镜折光斑 */
    | 'prism'
    /** 56 V19：燃油罐泼洒边缘火星 */
    | 'embers'
    /** 56 V20：冰锥霜裂线 */
    | 'frostCrack'
    /** 56 V24：聚焦环两侧辅助线 */
    | 'focusLines'
    /** 56 V22 弹跳：V 形折线 + 弹开处短闪 */
    | 'bounce'
    /** 56 V22 制动索：朝后的虚线 + 残影点 */
    | 'brake'
    /** 56 V22 破甲弹芯：目标身上的两条裂纹 */
    | 'armorCrack'
    /** 54 号 V5：电流命中点向外的小电弧 */
    | 'zap'
    /** 54 号 V5c：电流分裂出去的一条细弧（终点在 x2/y2） */
    | 'splitLine'
    /** 54 号 V3：抛物线落地的一圈尘 */
    | 'dust'
    /** 54 号 V2：重档命中的震屏 */
    | 'heavyHit'

    /**
     * N10「回响」：第二段补刀命中点向上飘的 1.5px 小方框。
     * 只是渲染事件（不进存档、不参与判定）——机制仍是 splash.delay，键集没加。
     */
    | 'echo'
  x: number
  y: number
  value?: number
  /** 线段终点（chain 用） */
  x2?: number
  y2?: number
  /** 半径（格；splash 用） */
  r?: number
  /**
   * T9.9.5：`levelUp` 事件携带的**新等级**。
   * 渲染层据此决定演出档位（Lv2 小 / Lv3 中 / Lv4 大），不再靠每帧读状态猜。
   */
  lv?: number
}

/** T11.1.0：独立于通用特效队列的已结算伤害提示，避免高频跳字挤掉命中表现。 */
export interface DamageNumberEvent {
  x: number
  y: number
  damage: number
  kind: DamageKind
  targetId: number
}

export interface SimEvent {
  id: number
  t: number
  kind: string
  text: string
}

/**
 * 音效提示（T7）。
 *
 * 和 `fx` 分开走：`fx` 是给渲染层画粒子用的，每帧被渲染层清空，
 * 而且有 90 条上限；命中这种高频事件塞进去会把击杀标记挤掉。
 * 音效只关心"这一帧发生过什么"，位置暂时不用，留字段方便以后做声场。
 */
export interface SfxCue {
  kind: 'hit' | 'kill' | 'towerHit' | 'towerDown' | 'anchorHit' | 'build' | 'breath' | 'shatter'
  x?: number
  y?: number
}

export interface GameStats {
  kills: number
  /** T5：序锚被啃的次数（φ = 0） */
  anchorHits: number
  /** T5：序锚累计被啃掉的血 */
  anchorDamage: number
  built: number
  fired: number
  earned: number
  spent: number
  towersLost: number
  /** T3：每只熵体出生时的路径长度（无头诊断用） */
  pathLens: number[]
  /** T3：被吐息冲掉的熵体数 */
  breathKills: number
  /** T10.0.10b：实时演算里触及序锚后直接消散的熵体数（不计伤害） */
  vanished: number
}

// ---------------------------------------------------------------- 局

// ---------------------------------------------------------------- T4 图模型

/**
 * T4：一层地块。单层时 layer=0；以后加"地下"直接多推一层。
 * 本版 speedMul 全 1、oneWay 全 0、风全 0，只把接口留好。
 */
export interface TileLayer {
  cols: number
  rows: number
  tiles: Uint8Array
  /** 每格速度倍率：1 = 普通，轨道 >1，泥沼 <1 */
  speedMul: Float32Array
  /** 单向：0 无限制，1=上 2=右 3=下 4=左（本版全 0） */
  oneWay: Uint8Array
  /** 风：每格恒定推力（格/秒），本版全 0 */
  windX: Float32Array
  windY: Float32Array
}

export interface MapGrid {
  layers: TileLayer[]
  /** 层间连接（楼梯/井道/传送）；本版空数组 */
  portals: { from: number; to: number; cost: number; bidir: boolean }[]
}

export interface CostWeights {
  threat: number
  wind: number
}

export interface CostField {
  /** cellId -> 到序锚的最小代价 */
  cost: Float32Array
  /** cellId -> 下一跳（朝锚）；-1 = 不可达 */
  next: Int32Array
  key: string
}

// ---------------------------------------------------------------- T3.1 刷怪方案

export interface SpawnBatchDef {
  count: number
  mode: 'burst' | 'stream'
  spread?: number
  gap?: number
  delay?: number
  enemy?: string
  mix?: { enemy: string; weight: number }[]
}

export interface SpawnWaveDef {
  label: string
  name?: string
  /** 相对开局秒数（与 phase 二选一） */
  at?: number
  /** 绑潮汐相位 */
  phase?: 'rise' | 'peak' | 'ebb'
  phaseOffset?: number
  speedMul?: number
  hpMul?: number
  countMul?: number
  batches: SpawnBatchDef[]
}

export interface SpawnGroupDef {
  id: string
  name: string
  /** 刷怪格（单层数组下标） */
  cells: number[]
  waves: SpawnWaveDef[]
}

export interface SpawnPlan {
  cols: number
  rows: number
  groups: SpawnGroupDef[]
}

/** 运行时：相位已解析成秒 */
export interface PlanBatchRuntime {
  enemy?: string
  mix?: { enemy: string; weight: number }[]
  count: number
  mode: 'burst' | 'stream'
  spread?: number
  gap?: number
  delay?: number
  cells: number[]
  speedMul: number
  hpMul: number
  countMul: number
}

export interface PlanWaveRuntime {
  at: number
  label: string
  batches: PlanBatchRuntime[]
  /** 只在启用循环的波上提供，旧排程维持原行为。 */
  loop?: { until: number; every?: number; batchPeriods: (number | undefined)[] }
}

export interface SpawnItem {
  at: number
  type: string
  speedMul?: number
  /** T3：burst 批次 */
  burst?: boolean
  /** burst 撒点半径（格） */
  spread?: number
  /** T3.1：这一批从哪些刷怪格里出 */
  cells?: number[]
  /** T3.1：本波血量倍率 */
  hpMul?: number
}

/**
 * T11α：局内资源仓库。
 * UI 上分别叫「基础矿物」「高阶矿产」；内部字段名 `ore` / `rare` 只是短名。
 * 开局都是 0；采集循环留给资源塔那一单。
 */
export interface StockState {
  /** 基础矿物 */
  ore: number
  /** 高阶矿产 */
  rare: number
}

export interface GameState {
  unlocks?: { towers: ReadonlySet<string>; parts: ReadonlySet<string> }
  cfg: GameConfig
  /** T11α：本局资源（开局 0） */
  stock: StockState
  /**
   * T11α-b：采集掷骰的种子与计数器。
   * 用确定性 PRNG（`mulberry32(seed ^ 计数)`），同一种子同一条序列；
   * 测试传 `CreateGameOptions.seed` 即可复现，不依赖 `Math.random`。
   */
  oreSeed: number
  oreRolls: number
  /**
   * T5 调试属性覆盖（`cunxu.balance.v1`）。
   * **只对之后出生的熵体生效**；场上已有的按出生时的数值走。
   */
  balance: BalanceConfig
  /**
   * T8 局内库存（全局共享，一件零件同时只能装在一座塔上）。
   * 本轮只进局内状态：塔与库存都不写 `cunxu.save`，持久化等"局内存盘"。
   */
  upgrades: UpgradesState
  cols: number
  rows: number
  cell: number
  /** T4 图模型（本版单层） */
  grid: MapGrid
  /** T4 代价场：塔不挡路（它"以为"的路） */
  baseCost: CostField
  /** T4 代价场：塔挡路（真实） */
  cost: CostField
  /** 中心线图：每格到最近非路面格的距离（宽路走中间用） */
  clearance: Int16Array
  /** 吐息：-1 未触发；>=0 已进行的秒数（守潮潮汐结束时） */
  breathT: number
  breathDone: boolean
  /** 吐息扫完全图后是否直接结算（守潮自动吐息 / 测试命令 /breath） */
  breathSettle: boolean
  /** 手绘岔口分界；空 = 全自动最短路 */
  junctions: Junction[]
  /**
   * 派路计数器：每派一次路线 +1，取黄金比小数位当相位。
   * **必须是全局计数**，不能按格子计数 —— 以前按格子存相位，
   * 结果每只怪站在不同格子上都从同一起点开始，全部落到第一条路（实测 0:30）。
   */
  routeSeq: number
  /** 编辑器删掉了初始塔，重开时不再放回 */
  noInitialTower: boolean
  /** 编辑器显示坐标偏移 */
  ox: number
  oy: number
  /** tiles[y * cols + x] */
  tiles: Uint8Array
  dirt: Float64Array
  dirtInitial: Float64Array
  /** T11α-f：地图带进来的手绘纹样（只用于渲染，不参与任何玩法计算） */
  oreArt?: Record<string, number[]>
  spawns: number[]
  spawnCursor: number
  anchorCell: number
  anchor: Vec2
  /** 动态流场（把塔当成不可通行） */
  field: FlowField
  /** 静态流场（只看地形；塔把路堵死时用来"走到塔前"） */
  baseField: FlowField
  sinkInitial: number
  sinkEntropy: number
  waves: WaveDef[]
  /** T3.1：自定义刷怪方案（相位已解析）；为空则走 levels.ts */
  planWaves: PlanWaveRuntime[]
  /**
   * T10.0.05：本关若走新嵌套结构，这里存整份 `ScheduleDef`（跨天换潮 / 换波要用）；
   * 旧关卡为 null。
   */
  schedule: ScheduleDef | null
  /** 与 `schedule` 配套的刷怪组（id → 格子），摊平成事件时解析 `BatchNode.groups` */
  scheduleGroups: ScheduleGroupDef[]
  tide: TideDef | null
  time: number
  /**
   * T10.2：第几天（1 起）与总天数。`time` 是**当天**的秒数 ——
   * 跨天时归零，波次表与潮汐表因此每天重跑一遍。
   */
  day: number
  days: number
  /**
   * T10.2：这一天还没开始，世界冻结（等价于 `/stop`），等玩家按「部署完毕」。
   * 冻结期间仍可建造 / 升级 / 装换配件。
   */
  deployPending: boolean
  /** 退潮已开始：不再有新怪；场上熵体**继续正常前进**（T10.0.07 起不倒流） */
  retreating: boolean
  /** 已废弃：退潮不再建回程流场，恒为 null（保留字段只为旧存档兼容） */
  retreatField: FlowField | null
  /**
   * T10.2：被拆掉的塔。跨天恢复时按这份快照原样放回；
   * 恢复后清空（同一座塔不会在第二天重复冒出来）。
   */
  fallenTowers: Tower[]
  /**
   * 当前倍速（默认 1，由主循环每帧写入）。纯视觉计时（受击变红、咬合方框）
   * 按真实时间衰减 = 按模拟时间除以它衰减——否则三倍速下 0.12 秒的受击
   * 闪红只剩 2~3 帧，整个怪群红色频闪。逻辑数值一律不受它影响。
   */
  visSpeed: number
  /**
   * 当前时间倍率（真实值，可能是 0.5 这种慢放）。
   *
   * 吐息冲刷这类**终局演出**要按真实时间走：倍速 3 时它不该三倍速冲完，
   * 否则玩家连冲击波扫过全场都看不清。逻辑数值（血量/伤害/路径）不受它影响。
   */
  speedFactor: number
  /**
   * T10.0.10b：实时演算（只在 /1 图编模式里开）。
   * 世界照常推进；熵体碰到序锚直接消散，不啃、不扣血、不触发终局。
   * 只影响运行时，不写存档、不改关卡数据。
   */
  realtime?: boolean
  phase: Phase
  wavesStarted: number
  spawnQueue: SpawnItem[]
  /** 序锚当前血量（棱晶完整度） */
  integrity: number
  /**
   * 序锚血量上限。**-1 = 无限**（本作用 -1 统一表示"无限"）：
   * 此时被啃也不再掉血，也不会失败；0 表示"碰一下就碎"。
   */
  maxIntegrity: number
  /** 冻结剩余秒数 > 0 时，全场熵体停止移动与攻击（测试命令 /freeze） */
  freezeT: number
  energy: number
  /**
   * T9.9.0：序锚等级（1..maxLevel）。塔只能升到「锚等级」，
   * 所以它是塔等级的前置门槛。/god 会把锚与全部塔一起顶到 maxLevel。
   */
  anchorLevel: number
  /** /god on：装载跳过等级门槛 */
  godLevelIgnore?: boolean
  godPrevious?: { energy: number; ore: number; rare: number; maxIntegrity: number; stock: Record<string, number> }
  towers: Tower[]
  enemies: Enemy[]
  projectiles: Projectile[]
  /** 54 号 V11：地面留痕（上限 64，丢最旧；不入存档） */
  decals: Decal[]
  /** 58 号：已落地、等引信烧完的溅射（延时引信） */
  blasts: PendingBlast[]
  oil?: OilPatch[]
  flames?: { x: number; y: number; radius: number; life: number }[]
  /** 54 号 V11：重档命中的顿帧剩余秒数（40ms） */
  hitStopT: number
  /** 54 号 V11：顿帧冷却（防止 20 座重塔把整局按成幻灯片） */
  hitStopCd: number
  stats: GameStats
  events: SimEvent[]
  fx: FxEvent[]
  /** T11.1.0：战斗伤害数字队列，与通用 FX 分开限长。 */
  damageNumbers?: DamageNumberEvent[]
  /** 本帧待播的音效（主循环每帧取走清空） */
  sfx: (SfxCue | { kind: 'upgrade' } | { kind: 'sell' } | { kind: 'sellAll' } | { kind: 'purchase' })[]
  nextId: number
  spawnedTypes: string[]
  result: { won: boolean; phi: boolean } | null
}

// ---------------------------------------------------------------- 界面快照

export interface TowerSummary {
  id: number
  cx: number
  cy: number
  baseName: string
  launcherName: string
  projectileName: string
  damage: number
  interval: number
  range: number
  structure: number
  maxStructure: number
  kills: number
  /** T8：等级与升级进度 */
  level: number
  xp: number
  /** 离下一级还差多少经验（满级 = 0） */
  xpNext: number
}

export interface EnemySummary {
  id: number
  typeId: string
  name: string
  hp: number
  maxHp: number
  speed: number
  dps: number
  traits: string
  x: number
  y: number
  radius: number
  color: string
  attacking: boolean
}

export interface TideStatus {
  total: number
  now: number
  /** T10.0.07：带上潮自己的主题色，HUD 的潮汐带按它上色（没有则按顺序取色板） */
  phases: { name: string; from: number; to: number; color?: string }[]
  phaseIndex: number
  phaseProgress: number
  remain: number
  snow: boolean
}

export interface Snapshot {
  phase: Phase
  difficulty: DifficultyId
  time: number
  /** T11α：顶栏资源读数（基础矿物 / 高阶矿产） */
  stock: StockState
  /** T10.2：第几天 / 共几天 / 是否在等「部署完毕」 */
  day: number
  days: number
  deployPending: boolean
  integrity: number
  /** 上限；-1 = 无限（界面显示 ∞） */
  maxIntegrity: number
  energy: number
  towerCost: number
  concentration: number
  hpBonus: number
  dirtCells: number
  entropyTotal: number
  waveIndex: number
  waveTotal: number
  waveLabel: string
  waveName: string
  remaining: number
  tide: TideStatus | null
  towers: TowerSummary[]
  enemies: EnemySummary[]
  anchorCell: Vec2
  /** T9.9.0：序锚等级与上限（顶栏升级按钮用） */
  anchorLevel: number
  anchorMaxLevel: number
  kills: number
  /** T5：序锚受击次数（φ = 0） */
  anchorHits: number
  towersLost: number
  /** T10.0.10b：实时演算里触及序锚消散的累计数 */
  vanished: number
  /** T10.0.10b：实时演算开关（只影响运行时） */
  realtime: boolean
  events: SimEvent[]
  result: { won: boolean; phi: boolean } | null
}
