import { projectStorage } from '../../save/fileStorage'
// T10.1：游戏属性控制器（图编模式顶部工具条并排的第二扇窗）。
//
// 左栏 = 大类分页，上沿 = 面包屑（当前在哪一层一目了然，点任一级跳回去）。
// 只显示当前值；存储仍走原有的覆盖层。
// 所有改动走 `core/tunables`，由 Provider 统一写盘 / 更新运行时内存。

import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react'
import { ENEMIES, PARTS, REGION, TOWERS, UPGRADES, findLevel } from '../../data'
import { PARTS6 } from '../../data/parts6'
import { MECH6_BY_NAME, partMech } from '../../core/sim'
import { applyEnemyBalance } from '../../core/balance'
import { DAMAGE_KIND_LABELS, damageKindOf, isDamageKind } from '../../core/damageFeedback'
import { formOf } from '../../core/vfx6'
import { partBehaviorKey } from '../../core/partRules6.mjs'
import { LEVEL_STEPS } from '../../core/upgrades'
import { composeTower, TOWER_STAT_FIELDS, towerStatKey, normalizeTowerStat, tuneTowerStats, tuneMineInterval, type TowerStatField } from '../../core/parts'
import { PART_RESOURCES, partCost6, partPriceKey, RESOURCE_LABELS } from '../../core/partStock6'
import {
  applyLevelTunables,
  economyStartEnergy,
  emptyTunables,
  flattenNumbers,
  parseTunables,
  serializeTunables,
  setEconomyOverride,
  setEnemyOverride,
  setMechDamageKind,
  setMechOverride,
  setPartOverride,
  setUpgradeOverride,
  type TunablesData,
} from '../../core/tunables'
import type { BalanceConfig, EnemyDef, Mechanics, PartStat } from '../../core/types'
import type { Part6 } from '../../core/part6'
import { NumField } from './NumField'
import { Tip } from './Tip'
import { useTunables } from './TunablesContext'
import {
  saveTunePanel,
  TUNABLES_KEY,
  TUNE_PANEL_KEY,
  TUNE_PANEL_MIN_H,
  TUNE_PANEL_MIN_W,
  type TunePanelBox,
  type TunePanelPrefs,
} from './tunablesStore'
import { towerCostKey } from '../../data/towers'
import {
  DetachedSlot,
  DetachedWindow,
  loadFloat,
  placeFloatBox,
  saveFloat,
  usePageDetach,
  useWindowZ,
  type FloatBox,
} from './SpawnPanel'
import './tunablesPanel.css'

/**
 * T10.0.06：第一次进图编时，游戏属性控制器默认收成顶栏「游戏属性」芯片，
 * 不再一上来就展开压在地图左上角。用户点开过一次之后，`collapsed=false`
 * 会由 MapEditorBar 正常写盘，下次保持展开。
 *
 * 这段放在模块初始化里：MapEditorBar 在渲染前就会 import 本模块，
 * 它随后读 `loadTunePanel()` 时就能拿到「默认收起」。
 */
function seedTunePanelDefault(): void {
  try {
    if (!projectStorage()) return
    if (projectStorage()!.getItem(TUNE_PANEL_KEY) !== null) return
    saveTunePanel({ x: 12, y: 92, w: 560, collapsed: true })
  } catch {
    /* 存不了就按旧默认展开，不影响游戏 */
  }
}
seedTunePanelDefault()

/* T10.0.12：右上角的「-」收成窄条（不是关闭）。窄条状态单独记，刷新后保持。 */
const TUNE_MIN_KEY = 'cunxu.tunables.min.v1'

function loadTuneMinimized(): boolean {
  try {
    if (!projectStorage()) return false
    return projectStorage()!.getItem(TUNE_MIN_KEY) === '1'
  } catch {
    return false
  }
}

function saveTuneMinimized(v: boolean): void {
  try {
    if (!projectStorage()) return
    if (v) projectStorage()!.setItem(TUNE_MIN_KEY, '1')
    else projectStorage()!.removeItem(TUNE_MIN_KEY)
  } catch {
    /* ignore */
  }
}

type PageId = 'attributes' | 'parts' | 'upgrades' | 'build' | 'economy'

const PART_GROUPS = [['combat', '战斗属性'], ['interface', '接口与星级'], ['cost', '购买消耗'], ['mechanism', '专属机制']] as const
type PartGroup = (typeof PART_GROUPS)[number][0]
const PART_AXES = [['platform', '基座'], ['power', '发射机构'], ['carrier', '弹体']] as const
const PART_STATS: { key: PartStat; label: string; unit?: string }[] = [
  { key: 'damage', label: '伤害', unit: '点' },
  { key: 'range', label: '射程', unit: '格' },
  { key: 'interval', label: '射击间隔', unit: '秒' },
  { key: 'armorPen', label: '破甲' },
  { key: 'projectileSpeed', label: '弹速', unit: '格/秒' },
  { key: 'structure', label: '结构上限' },
]

const ATTRIBUTE_GROUPS = [['enemy', '敌人'], ['tower', '塔'], ['anchor', '序锚']] as const

const PAGES: { id: PageId; label: string; hint: string }[] = [
  { id: 'attributes', label: '属性', hint: '敌人、塔和序锚的基础属性' },
  { id: 'parts', label: '配件', hint: '购买消耗 / 接口 / 星级 / 机制' },
  { id: 'upgrades', label: '升级', hint: '升级造价 / 升级倍率' },
  { id: 'build', label: '造价', hint: '建造时消耗的序流' },
  { id: 'economy', label: '经济', hint: '初始序流 / 掉落倍率 / 波次奖励' },
]

const PAGE_LABEL: Record<PageId, string> = {
  attributes: '属性',
  parts: '配件',
  upgrades: '升级',
  build: '造价',
  economy: '经济',
}

const ENEMY_LABELS: Record<string, string> = {
  hp: '生命',
  speed: '移速',
  radius: '体型半径',
  bounty: '掉落序流',
  dps: '攻击伤害（点/秒）',
  attackInterval: '攻击间隔',
  defense: '护甲（defense）',
  entropy: '熵量',
  visionK: '视野',
  perceiveRadius: '感知半径',
  softmaxT: 'softmax 温度',
  nearBias: '远近判断',
  threatWeight: '嗜战权重',
  windWeight: '风向权重',
  curious: '好奇',
  stubborn: '固执',
  failsMax: '死路回头上限',
  wisdom: '智慧',
}

/** EnemyDef 上出现过、但可能缺省的数值字段：即使当前是 undefined 也允许调 */
const ENEMY_OPTIONAL = [
  'visionK',
  'perceiveRadius',
  'softmaxT',
  'nearBias',
  'threatWeight',
  'windWeight',
  'curious',
  'stubborn',
  'failsMax',
  'wisdom',
] as const

const ENEMY_ORDER = [
  'hp',
  'speed',
  'radius',
  'bounty',
  'dps',
  'attackInterval',
  'defense',
  'entropy',
  ...ENEMY_OPTIONAL,
] as const

const INTEGER_FIELDS = new Set([
  'hp',
  'bounty',
  'defense',
  'visionK',
  'failsMax',
  'wisdom',
  'star',
])

const PART_LABELS: Record<string, string> = {
  'ports.base': '口数 · 基座',
  'ports.body': '口数 · 体',
  'attach.base': '附槽数 · 基座',
  'attach.body': '附槽数 · 体',
  star: '星级',
}

const MECH_LABELS: Record<string, string> = {
  'pierce.count': '穿透数',
  'pierce.falloff': '穿透衰减',
  'pierce.lastFalloff': '穿透末段衰减',
  'splash.targets': '溅射目标数',
  'splash.radius': '溅射半径',
  'splash.ratio': '溅射比例',
  'splash.delay': '溅射延迟',
  'chain.count': '弹跳次数',
  'chain.radius': '弹跳半径',
  'chain.falloff': '弹跳衰减',
  'slow.pct': '减速比例',
  'slow.time': '减速时长',
  'slow.radius': '减速半径',
  'multishot.n': '齐射发数',
  'multishot.spread': '齐射扇面',
  'burst.n': '连发数',
  'burst.spacing': '连发间隔',
  'burst.reload': '整轮装填加成',
  'charge.range': '射程加成',
  'charge.delay': '蓄力时间',
  'charge.hold': '蓄力保持',
  'mark.time': '标记时长',
  'mark.bonus': '标记增伤',
  'knock.distance': '击退距离',
  'haste.mul': '装填倍率',
  'split.n': '分裂数',
  'split.spread': '分裂角',
  'split.ratio': '分裂伤害比',
  'split.depth': '分裂层数',
}

/**
 * T10.0.04：悬停详解的正文。
 * 每一条都写三件事：这个值管什么、影响谁、改大 / 改小会怎样。
 */
const ENEMY_TIPS: Record<string, string> = {
  hp: '生命：这只熵体要挨多少伤害才会死。改大 = 更耐打、清场变慢；改小 = 更快被塔收掉。只影响之后出生的熵体。',
  speed: '移速：每秒走多少格。改大 = 更快摸到序锚，塔的命中窗口更短；改小 = 在火力下停留更久。',
  radius: '体型半径：受击判定的粗细，也影响互相挤开的距离。改大 = 更容易被弹丸擦中；改小 = 更容易从弹道缝里钻过去。',
  bounty: '掉落序流：击杀这一只给玩家多少资源。改大 = 经济更宽裕，能更早升级 / 加塔。',
  dps: '拆塔和啃序锚共用。每次攻击伤害 = 每秒伤害 × 攻击间隔；只对新出生的敌人生效。',
  attackInterval: '攻击间隔：每多少秒咬一口。单口伤害 = dps × 这个间隔，所以改大是「咬得更慢、每口更重」，总 dps 不变。',
  defense: '护甲：按防御公式减免每一次命中。改大 = 低伤害塔几乎打不动，需要更高单发或破甲；改小 = 更脆。',
  entropy: '熵量：死亡后进入序锚井的熵。改大 = 井浓度涨得更快、敌方血量加成更高；它不会消失，只会被搬运。',
  visionK: '视野系数：寻路时能看到多远的目标。改大 = 更早发现可啃的塔 / 更少走死路。',
  perceiveRadius: '感知半径（格）：能注意到周围威胁 / 目标的范围。改大 = 反应更早，绕路更聪明。',
  softmaxT: 'softmax 温度：路线选择的随机程度。改大 = 更随机、更爱分叉；改小 = 更死板地走最优路。',
  nearBias: '远近判断：在原路与近路之间偏向哪边。改大 = 更愿意抄近路。',
  threatWeight: '嗜战权重：把「拆塔」看得多重。改大 = 更愿意绕去啃塔；改小 = 更专心冲序锚。',
  windWeight: '风向权重：地形风对路线的影响。改大 = 更顺着风走，路线更不稳定。',
  curious: '好奇：遇到岔路时探索未知分支的倾向。改大 = 更容易走进岔口深处。',
  stubborn: '固执：走错后回头所需的时间 / 次数。改大 = 更晚放弃死路，会在墙上磨更久。',
  failsMax: '死路回头上限：连续碰壁几次后强制换路。改大 = 更能忍，可能长时间堵在死路。',
  wisdom: '智慧：整体决策质量档位。改大 = 更会权衡塔与序锚，路线更接近最优。',
}

const PART_TIPS: Record<string, string> = {
  'ports.base': '口数 · 基座：基座这一侧能接几个子件。改大 = 结构更复杂、能装更多分支；改小 = 树更窄。',
  'ports.body': '口数 · 体：体这一侧能接几个子件。改大 = 体上能继续长分支；改小 = 更接近单线。',
  'attach.base': '附槽数 · 基座：基座能挂几个机制件。改大 = 同一节点能叠更多机制；改小 = 更逼玩家取舍。',
  'attach.body': '附槽数 · 体：体能挂几个机制件。改大 = 机制更容易叠满；改小 = 每个附槽更珍贵。',
  star: '星级：这件配件的数值档。改大 = 所有基础数值按星级放大；改小 = 回到低星。',
}

const MECH_TIP = (label: string): string => `${label}：装上这个配件后生效。`

const STEP_LABELS: Record<'damage' | 'rate' | 'rangeMul' | 'structure', string> = {
  damage: '伤害倍率',
  rate: '攻速倍率',
  rangeMul: '射程倍率',
  structure: '结构倍率',
}

function enemyFieldKeys(def: EnemyDef): string[] {
  const keys: string[] = []
  for (const k of ENEMY_ORDER) {
    if (typeof (def as unknown as Record<string, unknown>)[k] === 'number' || ENEMY_OPTIONAL.includes(k as (typeof ENEMY_OPTIONAL)[number])) {
      keys.push(k)
    }
  }
  for (const k of Object.keys(def)) {
    const v = (def as unknown as Record<string, unknown>)[k]
    if (typeof v === 'number' && !keys.includes(k)) keys.push(k)
  }
  return keys
}

function enemyValue(def: EnemyDef, data: TunablesData, key: string): number | undefined {
  const override = data.enemies[def.id]?.[key]
  if (typeof override === 'number') return override
  const raw = (def as unknown as Record<string, unknown>)[key]
  return typeof raw === 'number' ? raw : undefined
}

function partDefault(part: Part6, key: string): number | undefined {
  switch (key) {
    case 'ports.base':
      return part.portsBy.base
    case 'ports.body':
      return part.portsBy.body
    case 'attach.base':
      return part.attachBy.base
    case 'attach.body':
      return part.attachBy.body
    case 'star':
      return part.stars[0]
    default:
      return undefined
  }
}

function partEffective(part: Part6, data: TunablesData, key: string): number | undefined {
  const override = data.parts[part.id]?.[key]
  return typeof override === 'number' ? override : partDefault(part, key)
}

function downloadJson(text: string, name: string): void {
  try {
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  } catch {
    /* 浏览器不给下载就算了 */
  }
}

interface FieldProps {
  fieldKey?: string
  label: string
  value: number | undefined
  selected: boolean
  step?: number
  integer?: boolean
  disabled?: boolean
  title?: string
  onSelect(): void
  onSet(v: number): void
}

function TuneField({
  fieldKey,
  label,
  value,
  selected,
  step,
  integer,
  disabled,
  title,
  onSelect,
  onSet,
}: FieldProps) {
  return (
    <label
      className={`tune-field${selected ? ' is-sel' : ''}`}
      onPointerDown={onSelect}
      data-tip={title}
      data-field-key={fieldKey}
    >
      <span className="tune-lbl">{label}</span>
      <Tip text={title ?? `${label}：这个数值影响这一项的生效结果。`} />
      <NumField
        value={value}
        step={step}
        integer={integer}
        disabled={disabled}
        title={title}
        onChange={onSet}
      />
    </label>
  )
}

export interface TunablesPanelProps {
  balance: BalanceConfig
  anchor?: { value: number; original: number; locked: boolean; onEdit(value: number | null): string | undefined }
  collapsed: boolean
  onCollapse(v: boolean): void
  box: TunePanelBox
  onBox(patch: Partial<TunePanelBox>): void
  prefs: TunePanelPrefs
  onPrefs(patch: Partial<TunePanelPrefs>): void
  onDragStart(e: PointerEvent): void
}

export function TunablesPanel({
  balance,
  anchor,
  collapsed,
  onCollapse,
  box,
  onBox,
  prefs,
  onPrefs,
  onDragStart,
}: TunablesPanelProps) {
  const tune = useTunables()
  const data = tune.data
  const fileRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const resizeStart = useRef<{ w: number; h: number; x: number; y: number; id: number } | null>(null)

  const [attributeGroup, setAttributeGroup] = useState<(typeof ATTRIBUTE_GROUPS)[number][0]>('enemy')
  const [anchorError, setAnchorError] = useState<string>()
  const [page, setPage] = useState<PageId>('attributes')
  const [enemyId, setEnemyId] = useState<string | null>(null)
  const [partId, setPartId] = useState<string | null>(null)
  const [partQuery, setPartQuery] = useState('')
  const [partTower, setPartTower] = useState('')
  const [partAxis, setPartAxis] = useState('')
  const [partStar, setPartStar] = useState('')
  const [partSort, setPartSort] = useState('table')
  const [partGroup, setPartGroup] = useState<PartGroup>('combat')
  /** T10.0.10b：展开的是哪一个造价的本关覆盖栏 */
  const [costLevelKey, setCostLevelKey] = useState<string | null>(null)
  const [field, setField] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  /** T10.1.02：建造造价「写盘后回读」的结果，不弹假成功 */
  const [buildSaveState, setBuildSaveState] = useState<'已保存' | '未保存' | null>(null)
  /** T10.0.12：右上角「-」收成的窄条（不是关闭） */
  const [minimized, setMinimized] = useState<boolean>(() => loadTuneMinimized())
  /** 本窗口自己的 z（和调试中心 / 拖出窗口共用一个计数器） */
  const { z: winZ, activate } = useWindowZ('tune-main')
  /** 已经拖出去的页面，按页签保存位置。 */
  const [detached, setDetached] = useState<Record<string, FloatBox>>(() => {
    const out: Record<string, FloatBox> = {}
    for (const p of PAGES) {
      const s = loadFloat(`tune.${p.id}`)
      if (s?.open) out[p.id] = { x: s.x, y: s.y, w: s.w, h: s.h }
    }
    return out
  })
  const detachTimers = useRef<Record<string, number>>({})

  const enemyBase = enemyId ? ENEMIES.find((e) => e.id === enemyId) : undefined
  const enemy = enemyBase ? applyEnemyBalance(enemyBase, balance) : null
  const part = partId ? PARTS6.parts.find((p) => p.id === partId) ?? null : null
  const effectiveMech = part ? partMech(part, data) : {}

  /**
   * T10.0.12：「本关」页签删掉后，本关独有的三项搬到这里：
   * 初始序流 → 经济页；可用敌种 / boss → 敌人页顶部。
   * 潮汐时长已经在波次系统的潮行里改，不再重复一份。
   */
  const rawLevel = findLevel(tune.levelId)
  const levelDef = rawLevel ? applyLevelTunables(rawLevel, data) : null
  const levelRow = rawLevel ? data.levels[rawLevel.code] ?? {} : {}
  const inheritedStartEnergy = balance.globals?.startEnergy ?? REGION.startEnergy
  const globalStartEnergy = economyStartEnergy(data) ?? inheritedStartEnergy

  const replace = tune.replace

  const goPage = (id: PageId): void => {
    setPage(id)
    setEnemyId(null)
    setPartId(null)
    setField(null)
    setCostLevelKey(null)
  }

  // ------------------------------------------------------------ 页签拖出 / 收回

  const detachPage = (id: string, clientX: number, clientY: number): void => {
    const pid = id as PageId
    const box = placeFloatBox(clientX, clientY, 560, 560)
    setDetached((prev) => ({ ...prev, [pid]: box }))
    saveFloat(`tune.${pid}`, box, true)
    goPage(pid)
  }

  const returnPage = (id: string): void => {
    // 先掐掉还没落盘的拖动防抖，否则它会在「收回」之后又把 open 写回 true
    if (detachTimers.current[id]) {
      window.clearTimeout(detachTimers.current[id])
      delete detachTimers.current[id]
    }
    setDetached((prev) => {
      if (!prev[id]) return prev
      const next = { ...prev }
      saveFloat(`tune.${id}`, next[id]!, false)
      delete next[id]
      return next
    })
    setPage(id as PageId)
  }

  const updateDetached = (id: string, patch: Partial<FloatBox>): void => {
    setDetached((prev) => {
      const cur = prev[id]
      if (!cur) return prev
      const next = { ...cur, ...patch }
      if (detachTimers.current[id]) window.clearTimeout(detachTimers.current[id])
      detachTimers.current[id] = window.setTimeout(() => {
        delete detachTimers.current[id]
        saveFloat(`tune.${id}`, next, true)
      }, 200)
      return { ...prev, [id]: next }
    })
  }

  const pageDetach = usePageDetach(detachPage)

  const toggleMinimized = (): void => {
    setMinimized((v) => {
      const next = !v
      saveTuneMinimized(next)
      return next
    })
  }

  /**
   * T10.1.02：× 是「关进顶部引导条」，不是「关成窄条」。
   * 先把窄条状态清掉，这样点芯片回来时看到的是完整窗口（和调试中心一致）。
   */
  const closeTunePanel = (): void => {
    if (minimized) {
      setMinimized(false)
      saveTuneMinimized(false)
    }
    onCollapse(true)
  }

  // ------------------------------------------------------------ 面包屑

  const crumbs: { label: string; onClick: () => void; active: boolean }[] = [
    {
      // 根级只写「全局」：避免和调试中心的「属性」页在按钮文本上撞车
      //（成品验收用文本找按钮，根写成「全局属性」会先把这一下吃掉）。
      label: '全局',
      onClick: () => goPage(page),
      active: false,
    },
    {
      label: PAGE_LABEL[page],
      onClick: () => {
        setEnemyId(null)
        setPartId(null)
        setField(null)
      },
      active: !enemy && !part,
    },
  ]
  if ((page === 'attributes' && attributeGroup === 'enemy') && enemy) {
    crumbs.push({
      label: enemy.name,
      onClick: () => setField(null),
      active: field === null,
    })
    if (field) crumbs.push({ label: ENEMY_LABELS[field] ?? field, onClick: () => undefined, active: true })
  }
  if (page === 'parts' && part) {
    crumbs.push({
      label: part.name,
      onClick: () => setField(null),
      active: field === null,
    })
    if (field) {
      const label = PART_LABELS[field] ?? MECH_LABELS[field] ?? field
      crumbs.push({ label, onClick: () => undefined, active: true })
    }
  }
  if (page === 'upgrades' && field) {
    crumbs.push({ label: '升级', onClick: () => setField(null), active: false })
    crumbs.push({ label: field, onClick: () => undefined, active: true })
  }
  if (page === 'build' && field) {
    crumbs.push({ label: '造价', onClick: () => setField(null), active: false })
    crumbs.push({ label: field, onClick: () => undefined, active: true })
  }

  // ------------------------------------------------------------ 改动入口

  const setEnemy = (def: EnemyDef, key: string, v: number): void => {
    replace(setEnemyOverride(data, def.id, key, key === 'dps' ? Math.max(0, v) : v))
  }

  const setPart = (p: Part6, key: string, v: number): void => {
    replace(setPartOverride(data, p.id, key, v))
  }

  const setMech = (name: string, path: string, v: number): void => {
    replace(setMechOverride(data, name, path, v))
  }

  /**
   * T10.1.02：建造造价写进全局覆盖（`upgrades['towerCost.<id>']`）。
   *
   * 写完立刻把 localStorage 读回来比对一次：输入框显示的是值，
   * 但真正算数的是盘上的那一份；不一致就红字「未保存」，不弹假成功。
   */
  const setBuildCost = (id: string, v: number): void => {
    const key = towerCostKey(id)
    const next = setUpgradeOverride(data, key, v)
    replace(next)
    try {
      const raw = !projectStorage() ? null : projectStorage()!.getItem(TUNABLES_KEY)
      const back = raw ? parseTunables(raw) : emptyTunables()
      const want = next.upgrades[key]
      const got = back?.upgrades[key]
      setBuildSaveState(want === undefined ? (got === undefined ? '已保存' : '未保存') : got === want ? '已保存' : '未保存')
    } catch {
      setBuildSaveState('未保存')
    }
  }

  // ------------------------------------------------------------ 缩放

  const z = prefs.zoom
  const startResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const rect = panelRef.current?.getBoundingClientRect()
    if (!rect) return
    resizeStart.current = { w: rect.width / z, h: rect.height / z, x: e.clientX, y: e.clientY, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const st = resizeStart.current
    if (!st || st.id !== e.pointerId) return
    e.stopPropagation()
    const dx = (e.clientX - st.x) / z
    const dy = (e.clientY - st.y) / z
    const maxW = Math.max(TUNE_PANEL_MIN_W, window.innerWidth - 8)
    onBox({
      w: Math.max(TUNE_PANEL_MIN_W, Math.min(maxW, st.w + dx)),
      h: Math.max(TUNE_PANEL_MIN_H, Math.min(window.innerHeight - box.y - 8, st.h + dy)),
    })
  }
  const endResize = (e: ReactPointerEvent<HTMLDivElement>): void => {
    resizeStart.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    const rect = panelRef.current?.getBoundingClientRect()
    if (rect) {
      onBox({
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width / z),
        h: Math.round(rect.height / z),
      })
    }
  }

  // 折叠只收起主窗口；已经拖出去的独立窗口照常留着（return 在最后统一处理）

  // ------------------------------------------------------------ 各页内容

  /**
   * T10.0.12：原「本关 → 敌种 / boss」搬到敌人页顶部。
   * 可用敌种 = 这一关允许出现的敌种；boss 只影响图鉴 / 结算文案。
   */
  const levelEnemiesSection =
    rawLevel && levelDef ? (
      <section className="spawn-sec tune-level-sec" data-role="level-enemies">
        <p className="spawn-hint">
          本关可用敌种（{rawLevel.code}）。勾掉的不再出现；boss 标记只影响图鉴 / 结算文案。
        </p>
        <div className="spawn-chips">
          {ENEMIES.map((def) => {
            const on = levelDef.enemies.includes(def.id)
            return (
              <button
                key={def.id}
                type="button"
                data-role="level-enemy"
                data-enemy-id={def.id}
                className={on ? 'spawn-chip is-on' : 'spawn-chip'}
                title={`${def.name}（${def.id}）`}
                onClick={() => {
                  const next = on
                    ? levelDef.enemies.filter((id) => id !== def.id)
                    : [...levelDef.enemies, def.id]
                  const same =
                    next.length === rawLevel.enemies.length &&
                    next.every((id, i) => id === rawLevel.enemies[i])
                  tune.setLevel('enemies', same ? null : next.join(','))
                }}
              >
                {def.name}
              </button>
            )
          })}
        </div>
        <label className="spawn-set spawn-set-check">
          <input
            type="checkbox"
            data-role="level-boss"
            checked={levelDef.boss}
            onChange={(e) =>
              tune.setLevel('boss', e.target.checked === rawLevel.boss ? null : e.target.checked)
            }
          />
          <span>本关有 boss</span>
        </label>
      </section>
    ) : null

  const enemiesPage = (): ReactElement => {
    if (!enemy) {
      return (
        <section className="spawn-sec">
          {levelEnemiesSection}
          <p className="spawn-hint">选一个敌种，改它的全部数值。改完下一局（或下一只出生）立即生效。</p>
          <div className="tune-list">
            {ENEMIES.map((base) => {
              const def = applyEnemyBalance(base, balance)
              return (
                <button
                  key={def.id}
                  type="button"
                  data-enemy-id={def.id}
                  className="tune-card"
                  onClick={() => {
                    setEnemyId(def.id)
                    setField(null)
                  }}
                >
                  <span className="tune-card-name">{def.name}</span>
                  <span className="tune-card-sub">
                    {def.id} · 生命 {enemyValue(def, data, 'hp') ?? def.hp} · 移速{' '}
                    {enemyValue(def, data, 'speed') ?? def.speed} · 伤害 {enemyValue(def, data, 'dps') ?? def.dps}/秒
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )
    }
    const keys = enemyFieldKeys(enemy)
    return (
      <section className="spawn-sec">
        <div className="tune-detail-head">
          <b>{enemy.name}</b>
          <span className="spawn-hint">{enemy.id}</span>
        </div>
        <p className="spawn-hint" data-role="enemy-hit-damage">
          单次攻击伤害：{Number(((enemyValue(enemy, data, 'dps') ?? 0) * (enemyValue(enemy, data, 'attackInterval') ?? 0)).toPrecision(8))} 点。拆塔、啃序锚共用，新出生时生效。
        </p>
        <div className="tune-fields">
          {keys.map((key) => (
            <TuneField
              key={key}
              fieldKey={key}
              label={ENEMY_LABELS[key] ?? key}
              value={enemyValue(enemy, data, key)}
              selected={field === key}
              step={INTEGER_FIELDS.has(key) ? 1 : 0.05}
              integer={INTEGER_FIELDS.has(key)}
              title={`${ENEMY_TIPS[key] ?? `${ENEMY_LABELS[key] ?? key}：这一敌种的数值；改大更强、改小更弱，只影响之后出生的熵体。`}`}
              onSelect={() => setField(key)}
              onSet={(v) => setEnemy(enemy, key, v)}
            />
          ))}
        </div>
      </section>
    )
  }

  const partsPage = (): ReactElement => {
    const starsOf = (p: Part6) => partEffective(p, data, 'star') ?? 0
    if (!part) {
      const query = partQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
      const shown = PARTS6.parts.filter(p => {
        const axes = PART_AXES.filter(([id]) => p.axes.includes(id)).map(([, label]) => label)
        const index = [p.name, p.id, ...p.tags, ...p.axes, ...axes].join(' ').toLocaleLowerCase()
        return query.every(word => index.includes(word)) && (!partTower || (p.tower ?? 'bolt') === partTower)
          && (!partAxis || p.axes.some(axis => axis === partAxis)) && (!partStar || starsOf(p) === Number(partStar))
      })
      if (partSort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      else if (partSort === 'star-high') shown.sort((a, b) => starsOf(b) - starsOf(a))
      else if (partSort === 'star-low') shown.sort((a, b) => starsOf(a) - starsOf(b))
      const stars = [...new Set(PARTS6.parts.map(starsOf))].sort((a, b) => a - b)
      return <section className="spawn-sec">
        <input type="search" aria-label="搜索配件" className="spawn-input" placeholder="搜配件名、编号或标签"
          value={partQuery} onChange={e => setPartQuery(e.target.value)} />
        <div className="spawn-chips">
          <select className="spawn-input" aria-label="塔型筛选" value={partTower} onChange={e => setPartTower(e.target.value)}>
            <option value="">全部塔型</option><option value="bolt">弹射塔</option><option value="ore">资源塔</option>
          </select>
          <select className="spawn-input" aria-label="部位筛选" value={partAxis} onChange={e => setPartAxis(e.target.value)}>
            <option value="">全部部位</option>{PART_AXES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <select className="spawn-input" aria-label="星级筛选" value={partStar} onChange={e => setPartStar(e.target.value)}>
            <option value="">全部星级</option>{stars.map(star => <option key={star} value={star}>{star}★</option>)}
          </select>
          <select className="spawn-input" aria-label="配件排序" value={partSort} onChange={e => setPartSort(e.target.value)}>
            <option value="table">表内顺序</option><option value="name">名称</option>
            <option value="star-high">星级从高到低</option><option value="star-low">星级从低到高</option>
          </select>
        </div>
        <p className="spawn-hint" role="status">{shown.length ? `${shown.length} 件配件` : '没有符合条件的配件'}</p>
        <div className="tune-list">
          {shown.map(p => <button key={p.id} type="button" data-part-id={p.id} className="tune-card"
            onClick={() => { setPartId(p.id); setField(null) }}>
            <span className="tune-card-name">{p.name}</span>
            <span className="tune-card-sub">{starsOf(p)}★ · {p.tower === 'ore' ? '资源塔' : '弹射塔'} · {PART_AXES.filter(([id]) => p.axes.includes(id)).map(([, label]) => label).join(' / ')}</span>
          </button>)}
        </div>
      </section>
    }

    const cost = partCost6(part, data)
    const form = formOf(partBehaviorKey(part))
    const kind = effectiveMech.damageKind
    const inheritedKind = form && damageKindOf(form)
    const autoKind = inheritedKind && (inheritedKind !== 'physical' || form?.body) ? DAMAGE_KIND_LABELS[inheritedKind] : '随弹体'
    const stats = PART_STATS.filter(({ key }) => part.tower !== 'ore' || key === 'structure')
    const mechanism = flattenNumbers(effectiveMech).filter(({ path }) => path !== 'damageMul' && !path.startsWith('stats.') && !path.startsWith('statsMul.'))
    const num = (key: string, label: string, value: number | undefined, onSet: (v: number) => void, integer = false, title?: string) =>
      <TuneField key={key} fieldKey={key} label={label} value={value} step={integer ? 1 : 0.05}
        integer={integer} selected={field === key} onSelect={() => setField(key)} onSet={onSet} title={title} />

    return <section className="spawn-sec">
      <div className="tune-detail-head"><b>{part.name}</b><span className="spawn-hint">{part.id} · {starsOf(part)}★</span></div>
      <div className="spawn-chips" aria-label="配件属性分组" role="group">
        {PART_GROUPS.map(([id, label]) => <button key={id} type="button" data-part-group={id}
          className={`spawn-chip${id === partGroup ? ' is-on' : ''}`} aria-pressed={id === partGroup}
          onClick={() => { setPartGroup(id); setField(null) }}>{label}</button>)}
      </div>
      <div className="tune-fields" key={part.id + ':' + partGroup}>
        {partGroup === 'combat' && <>
          <p className="spawn-hint">先合计各配件的加值，再乘各配件的倍率；负加值表示扣减。</p>
          {stats.map(({ key, label, unit }) => {
            const mulKey = key === 'damage' ? 'damageMul' : `statsMul.${key}`
            const mul = key === 'damage' ? effectiveMech.damageMul : effectiveMech.statsMul?.[key]
            return <div key={key} className="tune-fields">
              {num(`stats.${key}`, `${label}加值${unit ? `（${unit}）` : ''}`, effectiveMech.stats?.[key] ?? 0,
                v => setMech(part.name, `stats.${key}`, v))}
              {num(mulKey, `${label}倍率`, mul ?? 1, v => setMech(part.name, mulKey, v))}
            </div>
          })}
          {part.tower !== 'ore' && <label className="tune-field" data-field-key="damageKind">
            <span className="tune-lbl">伤害类型</span>
            <select className="spawn-input" aria-label="伤害类型" value={kind ?? ''}
              onChange={e => { if (isDamageKind(e.target.value)) replace(setMechDamageKind(data, part.name, e.target.value)) }}>
              {!kind && <option value="" disabled>{autoKind}</option>}
              {Object.entries(DAMAGE_KIND_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>}
        </>}
        {partGroup === 'interface' && ['ports.base', 'ports.body', 'attach.base', 'attach.body', 'star'].map(key =>
          num(key, PART_LABELS[key], partEffective(part, data, key), v => setPart(part, key, v), true, PART_TIPS[key]))}
        {partGroup === 'cost' && PART_RESOURCES.map(resource => {
          const key = partPriceKey(resource)
          return num(key, RESOURCE_LABELS[resource], cost[resource], v => setPart(part, key, Math.max(0, v)), true, '库存用完后购买一件的价格。')
        })}
        {partGroup === 'mechanism' && (mechanism.length ? mechanism.map(({ path, value }) => {
          const label = MECH_LABELS[path] ?? path
          const integer = path.endsWith('.n') || path.endsWith('.count') || path === 'splash.targets' || path === 'split.depth'
          return num(path, label, value, v => setMech(part.name, path, v), integer, MECH_TIP(label))
        }) : <p className="spawn-hint">这件配件没有可调的专属机制。</p>)}
      </div>
    </section>
  }

  /**
   * T10.0.10b：造价一行。
   *
   * 左边是全局值（原来就在这改）；来源芯片点一下展开「本关覆盖」那一栏。
   * 本关覆盖空 = 继承全局，清空输入框就退回继承。
   * 生效优先级：本关覆盖 > 全局 > 关卡默认。
   */
  const costRow = (kind: 'levelCost' | 'anchorCost', i: number): ReactElement => {
    const base = (kind === 'levelCost' ? UPGRADES.levelCost : UPGRADES.anchorCost)?.[i] ?? 0
    const key = `${kind}.${i}`
    const levelKey = `upgrade.${key}`
    const globalValue = data.upgrades[key] ?? base
    const rawLevel = data.levels[tune.levelId]?.[levelKey]
    const levelValue =
      typeof rawLevel === 'number' && Number.isFinite(rawLevel) ? rawLevel : undefined
    const source = levelValue === undefined ? '全局' : '本关覆盖'
    const open = costLevelKey === key
    const prefix = kind === 'levelCost' ? '塔' : '序锚'
    return (
      <div key={key} className="tune-cost">
        <div
          className={`tune-field${field === key ? ' is-sel' : ''}`}
          onPointerDown={() => setField(key)}
        >
          <span
            className="tune-lbl"
            style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'normal' }}
          >
            {prefix} Lv{i}→Lv{i + 1} 造价（序流）
            <button
              type="button"
              className="spawn-chip tune-cost-source"
              data-role="cost-source"
              title={`当前生效来源：${source}。点一下${open ? '收起' : '展开'}本关覆盖`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setCostLevelKey(open ? null : key)}
            >
              {source}
            </button>
          </span>
          <NumField
            value={globalValue}
            integer
            step={10}
            title={`全局造价（序流）。本关覆盖优先于它；只影响之后的升级。`}
            onChange={(v) => replace(setUpgradeOverride(data, key, v))}
          />
        </div>
        {open ? (
          <div className="tune-field tune-cost-level" data-role="cost-level-row">
            <span className="tune-lbl">本关覆盖 · {prefix} Lv{i}→Lv{i + 1}</span>
            <NumField
              value={levelValue ?? globalValue}
              integer
              step={10}
              title="只影响本关的升级造价"
              onChange={(v) => tune.setLevel(levelKey, v)}
            />
          </div>
        ) : null}
      </div>
    )
  }

  const upgradesPage = (): ReactElement => {
    const rows: ReactElement[] = []
    for (let i = 1; i < (UPGRADES.levelCost?.length ?? 0); i++) rows.push(costRow('levelCost', i))
    for (let i = 1; i < (UPGRADES.anchorCost?.length ?? 0); i++) rows.push(costRow('anchorCost', i))

    // T11β-c：全局「最高等级」一项已撤掉；上限改由调试中心「属性 → 本关」按关设置。
    const scaleRows: ReactElement[] = []
    for (const step of LEVEL_STEPS) {
      for (const key of ['damage', 'rate', 'rangeMul', 'structure'] as const) {
        const id = `step.${step.level}.${key}`
        scaleRows.push(
          <TuneField
            key={id}
            label={`Lv${step.level} ${STEP_LABELS[key]}`}
            value={data.upgrades[id] ?? step[key]}
            selected={field === id}
            step={0.01}
            title={
              key === 'damage'
                ? `Lv${step.level} 的伤害倍率：乘在塔的伤害上。改大 = 这一级更痛；改小 = 更刮。`
                : key === 'rate'
                  ? `Lv${step.level} 的攻速倍率：乘在发射频率上。改大 = 出手更快；改小 = 更慢。`
                  : key === 'rangeMul'
                    ? `Lv${step.level} 的射程倍率：乘在射程上。改大 = 打得更远、覆盖更多路；改小 = 更贴身。`
                    : `Lv${step.level} 的结构倍率：乘在塔的结构值上。改大 = 更耐拆；改小 = 更容易被熵体啃掉。`
            }
            onSelect={() => setField(id)}
            onSet={(v) => replace(setUpgradeOverride(data, id, v))}
          />,
        )
      }
    }

    return (
      <section className="spawn-sec">
        <p className="spawn-hint">
          <b>升级</b>造价在最上面。优先级写死：<b>本关覆盖 &gt; 全局 &gt; 关卡默认</b>；点来源芯片展开本关覆盖，
          只想改本关时，编辑展开的数值。改大 = 每次升级更贵，节奏更慢。
        </p>
        <div className="tune-fields">{rows}</div>
        <p className="spawn-hint">
          建造费用在「造价」页；配件购买价格在「配件」页。
        </p>
        <p className="spawn-hint">解锁条件（写死）：塔等级 ≤ 序锚等级；塔必须先升序锚才能继续升级。</p>
        <div className="tune-fields">{scaleRows}</div>
      </section>
    )
  }

  const towerStats = (): ReactElement => (
    <>
        <p className="spawn-hint">基础属性先于等级和配件计算。改动也作用于已建的塔。</p>
        {TOWERS.map(t => {
          const base = composeTower(PARTS, t).stats
          const effective = tuneTowerStats(base, t.id, data)
          const labels: Record<TowerStatField, string> = {
            damage: '伤害', armorPen: '破甲（抵消防御）', interval: '射击间隔（秒/发，越小越快）', range: '射程（格）',
            turn: '转向速度（弧度/秒）', projectileSpeed: '弹速', structure: '结构上限',
          }
          const fields = t.type === 'ore' ? ['structure'] as const : TOWER_STAT_FIELDS
          const mineKey = towerStatKey(t.id, 'mineInterval')
          return <div className="tune-fields" key={t.id}>
            <p className="spawn-hint"><b>{t.name}</b></p>
            {fields.map(stat => {
              const key = towerStatKey(t.id, stat)
              return <TuneField key={key} label={`基础${labels[stat]}`} value={effective[stat] ?? 0}
                selected={field === key} step={stat === 'interval' ? 0.05 : 0.1}
                title={`${t.name} · 基础${labels[stat]}`} onSelect={() => setField(key)}
                onSet={v => replace(setUpgradeOverride(data, key, normalizeTowerStat(stat, v)))}
                />
            })}
            {t.type === 'ore' ? <TuneField label="基础采集间隔（秒）" value={tuneMineInterval(t.id, data)}
              selected={field === mineKey} step={0.1}
              onSelect={() => setField(mineKey)}
              onSet={v => replace(setUpgradeOverride(data, mineKey, Math.max(0.1, v)))}
            /> : null}
          </div>
        })}
    </>
  )

  /**
   * T10.1.02：造价页 —— 只管「从手里放下这座塔花多少序流」。
   *
   * 一行一座塔，全部按 towers.json 列（现在只有弹射塔，以后加塔只加 JSON，
   * 这里自动多一行）。改的是全局覆盖，不按关卡隔离；写盘后立刻回读比对。
   * 序锚没有「建造」，它的造价就是升级梯度里的 anchorCost，留在「升级」页。
   */
  const buildPage = (): ReactElement => {
    const rows = TOWERS.map((t) => {
      const key = towerCostKey(t.id)
      const value = data.upgrades[key] ?? t.cost
      return (
        <label
          key={t.id}
          className={`tune-field${field === key ? ' is-sel' : ''}`}
          data-role="build-cost-row"
          data-tower-id={t.id}
          data-tip={`${t.name}的建造造价：从手里放下时扣多少序流。`}
          onPointerDown={() => setField(key)}
        >
          <span className="tune-lbl">{t.name} · 建造造价（序流）</span>
          <Tip
            text={`${t.name}：从手里放下这座塔时扣多少序流，只影响建造、不影响升级。改大 = 铺塔更贵、开局更紧；改小 = 能更快铺满。下一座塔立刻按新价扣。`}
          />
          <NumField
            value={value}
            integer
            step={10}
            title={`全局建造造价（序流）；下一座塔立刻生效。`}
            onChange={(v) => setBuildCost(t.id, v)}
          />
        </label>
      )
    })

    return (
      <section className="spawn-sec">
        <p className="spawn-hint">
          <b>建造造价 = 从手里放下这座塔花多少序流。</b>只影响建造那一下，不叠加到升级；
          下一座塔立刻按新价扣。改完会写进全局覆盖，并立刻回读校验。
        </p>
        <div className="tune-fields">{rows}</div>

        <div className="tune-field" data-role="anchor-build-cost-row">
          <span className="tune-lbl">序锚造价</span>
          <Tip text="序锚不能从手里放下，所以没有「建造造价」；它的造价就是逐级升级的 anchorCost，放在「升级」页按等级梯度调。" />
          <span className="spawn-input" title="序锚不建造；升级造价见「升级」页">
            按等级
          </span>
          <span className="spawn-hint" title="同升级梯度里的序锚造价">
            「升级」页
          </span>
          <button
            type="button"
            className="spawn-btn"
            onClick={() => goPage('upgrades')}
            title="跳到「升级」页调序锚的等级造价"
          >
            去升级页
          </button>
        </div>

        <p className="spawn-hint" data-role="build-cost-save">
          {buildSaveState
            ? buildSaveState === '已保存'
              ? '已保存 · 建造造价已写入本机存储，并已回读比对。'
              : '未保存：回读校验没通过，先别关页面。'
            : '改完自动保存；关掉游戏、重开浏览器，下一座塔仍按新价扣。'}
        </p>
      </section>
    )
  }

  const economyPage = (): ReactElement => {
    const rows = [
      {
        key: 'startEnergy',
        label: '初始序流',
        base: inheritedStartEnergy,
        step: 10,
        integer: true,
        title: '对所有关卡生效的开局序流。改大 = 开局更宽裕、能更早加塔；下面的「本关覆盖」更具体，会盖过这里。',
      },
      {
        key: 'bountyMul',
        label: '击杀掉落倍率',
        base: 1,
        step: 0.05,
        integer: false,
        title: '击杀获得的序流 × 该倍率。改大 = 经济滚得更快；改小 = 更吃紧。',
      },
      {
        key: 'waveReward',
        label: '波次结算奖励',
        base: 0,
        step: 1,
        integer: true,
        title: '每波涌来时发一次序流。改大 = 波次之间更宽裕，等于降低整关难度。',
      },
    ]
    return (
      <section className="spawn-sec">
        <p className="spawn-hint">调整开局序流、击杀收益和波次奖励。</p>
        <div className="tune-fields">
          {rows.map((r) => (
            <TuneField
              key={r.key}
              label={r.label}
              value={data.economy[r.key] ?? r.base}
              selected={field === r.key}
              step={r.step}
              integer={r.integer}
              title={r.title}
              onSelect={() => setField(r.key)}
              onSet={(v) => replace(setEconomyOverride(data, r.key, v))}
            />
          ))}
        </div>

        {/* T10.0.12：原「本关 → 初始资源」搬到这里。空 = 继承全局。 */}
        {rawLevel ? (
          <>
            <div className="tune-fields">
              <label
                className={`tune-field${field === 'level.startEnergy' ? ' is-sel' : ''}`}
                data-role="level-start-energy-row"
                onPointerDown={() => setField('level.startEnergy')}
              >
                <span className="tune-lbl">本关覆盖 · 初始序流</span>
                <NumField
                  value={typeof levelRow.startEnergy === 'number' ? levelRow.startEnergy : globalStartEnergy}
                  integer
                  step={10}
                  onChange={(v) => tune.setLevel('startEnergy', v)}
                />
              </label>
            </div>
            <p className="spawn-hint">
              本关覆盖（{rawLevel.code}）&gt; 全局 &gt; 关卡默认。
            </p>
          </>
        ) : null}
      </section>
    )
  }

  const attributesPage = (): ReactElement => (
    <section className="spawn-sec" data-role="attribute-page">
      <div className="spawn-chips" role="group" aria-label="属性分类">
        {ATTRIBUTE_GROUPS.map(([id, label]) => (
          <button key={id} type="button" data-attribute-group={id}
            className={`spawn-chip${id === attributeGroup ? ' is-on' : ''}`}
            aria-pressed={id === attributeGroup}
            onClick={() => {
              setAttributeGroup(id)
              setEnemyId(null)
              setField(null)
              setCostLevelKey(null)
              setAnchorError(undefined)
            }}
          >{label}</button>
        ))}
      </div>
      <div key={attributeGroup} data-attribute-content={attributeGroup}>
        {attributeGroup === 'enemy' && <>
          {enemy && <button type="button" className="spawn-btn" onClick={() => {
            setEnemyId(null)
            setField(null)
          }}>← 敌人列表</button>}
          {enemiesPage()}
        </>}
        {attributeGroup === 'tower' && towerStats()}
        {attributeGroup === 'anchor' && anchor && <section className="spawn-sec">
          <p className="spawn-hint">{anchor.locked ? '神模式下锁定序锚耐久。' : '耐久上限立即生效。'}</p>
          <div className="tune-fields" data-role="anchor-max">
            <TuneField label="序锚耐久上限" value={anchor.value}
              selected={field === 'anchorMax'} integer step={1}
              disabled={anchor.locked} onSelect={() => setField('anchorMax')}
              onSet={v => setAnchorError(anchor.onEdit(v))}
              />
          </div>
          {anchorError && <p role="alert" className="spawn-hint">{anchorError}</p>}
          <button type="button" className="spawn-btn" onClick={() => goPage('upgrades')}>去升级页调整序锚造价</button>
        </section>}
      </div>
    </section>
  )

  /** 某一页的正文（主窗口和拖出的独立窗口共用） */
  const pageBody = (pid: PageId): ReactElement =>
    pid === 'attributes' ? attributesPage()
    : pid === 'parts'
        ? partsPage()
        : pid === 'upgrades'
          ? upgradesPage()
          : pid === 'build'
            ? buildPage()
            : economyPage()

  /** 拖出去的独立窗口：位置 / 大小按页签名记，刷新后自动恢复 */
  const detachedWindows = (
    <>
      {(Object.keys(detached) as PageId[]).map((pid) => {
        const b = detached[pid]
        if (!b) return null
        return (
          <DetachedWindow
            key={pid}
            scope="tune"
            page={pid}
            title={PAGE_LABEL[pid]}
            box={b}
            minW={TUNE_PANEL_MIN_W}
            minH={TUNE_PANEL_MIN_H}
            onBox={(patch) => updateDetached(pid, patch)}
            onClose={() => returnPage(pid)}
          >
            {pid === 'parts' && part ? (
              <button
                type="button"
                className="spawn-btn cx-win-back"
                onClick={() => {
                  setPartId(null)
                  setField(null)
                }}
              >
                ← 配件列表
              </button>
            ) : null}
            {pageBody(pid)}
          </DetachedWindow>
        )
      })}
    </>
  )

  const headDrag = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    onDragStart(e.nativeEvent)
  }

  return (
    <>
      {collapsed ? null : minimized ? (
        /* T10.0.12：「-」收成的窄条 —— 只剩标题和页签名，不是关闭 */
        <div
          ref={panelRef}
          className={`tune-panel is-min${prefs.zoom !== 1 ? ' is-zoomed' : ''}`}
          data-role="tune-min-bar"
          style={{
            left: box.x,
            top: box.y,
            ...(box.w ? { width: box.w } : null),
            height: 28,
            zIndex: winZ,
            ...(prefs.zoom !== 1
              ? { transform: `scale(${prefs.zoom})`, transformOrigin: 'top left' }
              : null),
            ...(prefs.alpha < 1 ? { ['--panel-alpha' as string]: prefs.alpha } : null),
          }}
          {...activate}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="spawn-head tune-min-head" onPointerDown={headDrag}>
            <span className="spawn-title">游戏属性控制器</span>
            <nav className="tune-min-pages" aria-label="跳转分类">
              {PAGES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={page === p.id ? 'is-on' : ''}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    goPage(p.id)
                    saveTuneMinimized(false)
                    setMinimized(false)
                  }}
                >
                  {p.label}
                </button>
              ))}
            </nav>
            <button
              type="button"
              className="spawn-icon"
              data-role="tune-min"
              title="展开回完整窗口"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleMinimized}
            >
              ▢
            </button>
            <button
              type="button"
              className="spawn-icon"
              data-role="tune-close"
              title="关闭（收进顶部引导条）"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={closeTunePanel}
            >
              ×
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          className="tune-panel"
          style={{
            left: box.x,
            top: box.y,
            ...(box.w ? { width: box.w } : null),
            ...(box.h ? { height: box.h } : null),
            zIndex: winZ,
            ...(prefs.zoom !== 1
              ? { transform: `scale(${prefs.zoom})`, transformOrigin: 'top left' }
              : null),
            ...(prefs.alpha < 1 ? { ['--panel-alpha' as string]: prefs.alpha } : null),
          }}
          {...activate}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="spawn-head" onPointerDown={headDrag}>
            <span className="spawn-title">游戏属性控制器</span>
            <span className="spawn-total" aria-hidden="true" />
            <button
              type="button"
              className={`spawn-icon${showSettings ? ' is-on' : ''}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setShowSettings((v) => !v)}
              title="窗口设置（透明度 / 缩放）"
            >
              ⚙
            </button>
            <button
              type="button"
              className="spawn-icon"
              data-role="tune-min"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleMinimized}
              title="收成一条窄条（再点一下展开；不是关闭）"
            >
              —
            </button>
            <button
              type="button"
              className="spawn-icon"
              data-role="tune-close"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onCollapse(true)}
              title="关闭（收进顶部引导条）"
            >
              ×
            </button>
          </div>

          {showSettings ? (
            <div className="spawn-settings">
              <label className="spawn-set">
                <span>透明度</span>
                <input
                  type="range"
                  min={0.35}
                  max={1}
                  step={0.05}
                  value={prefs.alpha}
                  onChange={(e) => onPrefs({ alpha: Number(e.target.value) })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
                <em>{Math.round(prefs.alpha * 100)}%</em>
              </label>
              <label className="spawn-set">
                <span>缩放</span>
                <input
                  type="range"
                  min={0.85}
                  max={1.3}
                  step={0.05}
                  value={prefs.zoom}
                  onChange={(e) => onPrefs({ zoom: Number(e.target.value) })}
                  onPointerDown={(e) => e.stopPropagation()}
                />
                <em>{Math.round(prefs.zoom * 100)}%</em>
              </label>
            </div>
          ) : null}

          <div className="tune-crumbs" aria-label="面包屑">
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`} className="tune-crumb-wrap">
                {i > 0 ? <span className="tune-crumb-sep">/</span> : null}
                <button
                  type="button"
                  className={`tune-crumb${c.active ? ' is-on' : ''}`}
                  onClick={c.onClick}
                >
                  {c.label}
                </button>
              </span>
            ))}
          </div>

          <div className="tune-main">
            <nav className="tune-nav" aria-label="分类">
              {PAGES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-role="tune-nav-page"
                  data-page-id={p.id}
                  {...pageDetach.bind(p.id, p.label)}
                  className={`${page === p.id ? 'is-on' : ''}${detached[p.id] ? ' is-detached' : ''}`}
                  title={`${p.hint}（按住往外拖可变成独立窗口）`}
                  onClick={pageDetach.guarded(() => goPage(p.id))}
                >
                  {p.label}
                </button>
              ))}
            </nav>
            <div className="spawn-body tune-body">
              {detached[page] ? (
                <DetachedSlot label={PAGE_LABEL[page]} onReturn={() => returnPage(page)} />
              ) : (
                pageBody(page)
              )}
            </div>
          </div>

          <div className="spawn-foot">
            <div className="spawn-row">
              <button
                type="button"
                className="spawn-btn"
                onClick={() => downloadJson(serializeTunables(data), '存序无终-游戏属性.json')}
                title="导出当前全部覆盖值，方便备份或换机器"
              >
                导出 JSON
              </button>
              <button type="button" className="spawn-btn" onClick={() => fileRef.current?.click()} title="导入之前导出的调参 JSON">
                导入 JSON
              </button>
            </div>
            {msg ? <p className="spawn-hint">{msg}</p> : null}
            <p className="spawn-hint">
              覆盖值写入当前浏览器的本地存储，也可以导出 JSON 备份。每项的生效时机见字段说明。
            </p>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (!f) return
                f.text()
                  .then((text) => {
                    setMsg(tune.importJson(text) ? '调参已导入' : '调参 JSON 解析失败')
                  })
                  .catch(() => setMsg('读取文件失败'))
                e.target.value = ''
              }}
            />
          </div>

          <div
            className="spawn-resize"
            title="拖动缩放游戏属性控制器（双击恢复默认大小）"
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onDoubleClick={() => onBox({ w: undefined, h: undefined })}
          />
        </div>
      )}
      {detachedWindows}
      {pageDetach.ghost}
    </>
  )
}

/** 机制表里所有能调的数值（给测试 / 外部工具用） */
export function listMechFields(): { name: string; path: string; value: number }[] {
  const out: { name: string; path: string; value: number }[] = []
  for (const [name, mech] of Object.entries(MECH6_BY_NAME as Record<string, Mechanics>)) {
    for (const f of flattenNumbers(mech)) out.push({ name, path: f.path, value: f.value })
  }
  return out
}
