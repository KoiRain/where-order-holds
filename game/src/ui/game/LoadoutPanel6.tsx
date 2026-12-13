// T9.6 面板 —— 界面就是 T9.5.4 那一版，没有重写：
//   塔心在中间、平台/动力/载体三支扇形放射、拖拽平移、Ctrl+滚轮缩放、双击复位、
//   T11.11.0：WASD=拖动视图、滚轮=同列上下、Shift+滚轮=换列、Tab+滚轮=宿主↔附槽、
//            长按 T=八分模板盘（短按 T 仍是模板列表）、Shift+数字=翻页、
//   WASD 按屏幕方向切槽、数字键选槽/选候选、回车装件、Q 升级、0 或 Ctrl+S 存模板、
//   点塔心进模板、连线流光、装件爆发。
//
// 2026-11-09 Terry：「我只不过是让你们改了下已有的配件类型……至于直接把整个树结构全部重写？？
// 再其次就是加个附槽，只需要在原来节点右边加个格子就行了啊！按 Tab + D/A 就可以左右切换附槽。」
// 所以这里只改两处：① 配件从 parts6.json 读（根/口/附槽由件的口数长出来）② 每个节点右边加一格附槽。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Assemble, Part6, PartTable, TowerType } from '../../core/part6'
import { starOf } from '../../core/part6'
import { getTunablesRev, tunedPartTable } from '../../core/tunables'
import { partCost6, showCost6, PART_RESOURCES, type PartCost, type PartStock } from '../../core/partStock6'
import { ROOT_NAME } from '../../core/assemble6'
import { mechanismOwnershipIssues, requiredPartLevel } from '../../core/partRules6.mjs'
import { effectiveMechanisms } from '../../core/partEffects6.mjs'
import { VIEW_H, VIEW_W, layout6 } from './layout6'
import { Thumb } from './TowerStrip'
import { play, playEquip } from '../../audio/sfx'
import type { LibraryTemplate } from '../../save/portableTemplates'
import { TemplateWheel } from './TemplateWheel'

interface Props {
  asm: Assemble
  table: PartTable
  unlockedParts?: ReadonlySet<string>
  /** T11α-b：这座塔的塔型；候选件与塔型校验都用它 */
  towerType?: TowerType
  level: number
  /** 塔的实时属性（换件/升级后由 refitTower 重算）——右栏照 T9.5.5 原样显示 */
  stats?: { damage: number; interval: number; range: number }
  /** 结构完整度百分比 = structure / maxStructure */
  structurePct?: number
  god?: boolean
  levelCost?: number[]
  /** T11β：《本关最高等级》，缺省 4 */
  maxLevel?: number
  startWithTemplates: boolean
  templatePanel(saving: boolean, dismiss: () => void): ReactNode
  stock6?: PartStock
  wallet: PartCost
  /** T11.11.0：模板盘确认后，把整棵模板套到当前这座塔（由 GameScreen 执行校验与扣费） */
  onApplyTemplate?(entry: LibraryTemplate): void
  onPlace(path: string, partId: string | null): { asm: Assemble; errors: string[] }
  onLevelUp(): { ok: boolean; reason: string }
  onClose(): void
}

// N11：1→3 级是灰青亮度阶梯；N17：4★ 灰紫 / 5★ 淡金 / 6★ 炫彩。
// 色值只写进 loadoutPanel.css 的变量表（--star-4-line / --star-5-line / --star-6-line），这里不写裸色值。
const STAR6 = [
  'var(--star-1)',
  'var(--star-2)',
  'var(--star-3)',
  'var(--star-4-line)',
  'var(--star-5-line)',
  'var(--star-6-line)',
]
const starColor6 = (n: number): string => STAR6[Math.max(0, Math.min(5, n - 1))]

// N23：星点上限 = 配件表最高星（当前 6）。候选行不再固定 5 格。
const MAX_STAR = 6
const PAGE_SIZE = 9
const AVAILABILITY = { stock: 0, buy: 1, poor: 2 } as const

/** 树节点左下角的 n 个 1.5px 小方点（不画数字，数一下就知道几星） */
function StarDots({ star }: { star: number }) {
  const n = Math.max(1, Math.min(MAX_STAR, star))
  return (
    <span className="lo4-node-stars" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  )
}

/**
 * N21：6★ 的三个正方环（内 104% / 中 126% / 外 150%）。
 * 尺寸、线宽、转速、方向、透明度全在 loadoutPanel.css；这里只多渲三个空 <i>。
 * 只画装饰，不参与装配判定。
 */
function IridRings() {
  return (
    <>
      <i className="lo4-irid lo4-irid-inner" aria-hidden />
      <i className="lo4-irid lo4-irid-mid" aria-hidden />
      <i className="lo4-irid lo4-irid-outer" aria-hidden />
    </>
  )
}

/**
 * T10.0.10：Q 升级的颜色爆闪。
 *
 * 颜色跟目标等级走（1 白 / 2 绿 / 3 蓝 / 4 紫），由 CSS 的 `[data-level]` 取色。
 * 一圈方框由内向外扩（180ms）＋ 10 个方形粒子向外散（260ms）＋ 塔身染色渐退（240ms）。
 * 每次升级用新的 key 重挂，Lv2→Lv3→Lv4 连续升级不会因为上一次没放完就吞掉。
 */
function LevelUpFx({ level }: { level: number }) {
  return (
    <span className="lo4-levelup" data-fx="levelup" data-level={level} aria-hidden>
      <i className="lo4-levelup-tint" />
      <i className="lo4-levelup-ring" />
      {Array.from({ length: 10 }, (_, i) => (
        <i
          key={i}
          className="lo4-levelup-spark"
          style={{ ['--a' as string]: `${i * 36 + 18}deg` }}
        />
      ))}
    </span>
  )
}

/**
 * N20：5★ 闪鳞（3 枚菱形依次亮） / 6★ 星芒粒子（3 颗白点同时向外漂）。
 * 两条动效的周期、方向、同屏数量都不同，静帧也能看出区别。
 * 只画装饰，不参与装配判定。
 */
function StarFx({ star }: { star: number }) {
  if (star === 5) {
    return (
      <>
        {[1, 2, 3].map((n) => (
          <i key={n} className={`lo4-flake lo4-flake-${n}`} aria-hidden />
        ))}
      </>
    )
  }
  if (star >= 6) {
    return (
      <>
        {[1, 2, 3].map((n) => (
          <i key={n} className={`lo4-part lo4-part-${n}`} aria-hidden />
        ))}
      </>
    )
  }
  return null
}

/** 卡片字号：T9.5.4 的档位，按字数让位 */
const labelFont = (s: string, depth: number): number => {
  if (depth <= 1) return s.length >= 4 ? 17 : s.length === 3 ? 20 : 22
  return s.length >= 4 ? 11 : s.length === 3 ? 13 : 15
}

export function LoadoutPanel6({
  asm,
  table,
  unlockedParts,
  towerType = 'bolt',
  level,
  stats,
  structurePct,
  god = false,
  levelCost = [],
  maxLevel = 4,
  templatePanel, startWithTemplates,
  stock6 = {},
  wallet,
  onPlace,
  onLevelUp,
  onClose,
  onApplyTemplate,
}: Props) {
  const [tab, setTab] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [peek, setPeek] = useState<{ path: string; id: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [rev, setRev] = useState(0)
  // 没有选槽 = 属性页；选了槽 = 换件；点塔心 = 模板
  const [side, setSide] = useState<'info' | 'templates'>(startWithTemplates ? 'templates' : 'info')
  const [saving, setSaving] = useState(false)
  const [just, setJust] = useState<string | null>(null)
  // T10.0.10：Q 升级的颜色爆闪。每次升级换一个 id，连续升级不会吞掉上一次。
  const [levelFx, setLevelFx] = useState<{ id: number; level: number } | null>(null)
  const levelFxIdRef = useRef(0)
  // T10.0.11：升级不一定从面板自己的按键走（Q / 外部 / 引擎都会改 level）。
  // 面板只认「level 变大了」：不管谁触发，都补一次特效。
  const prevLevelRef = useRef(level)
  // 每个宿主「上次翻到第几格附槽」—— 全部格子都画，这个只记 Tab 进来时先落在哪一格
  const [attIdx, setAttIdx] = useState<Record<string, number>>({})
  // Tab 有没有按着：Tab+D / Tab+A 才是「翻附槽」，单按 A/D 是正常走位
  const tabHeldRef = useRef(false)

  const rippleId = useRef(0)
  const [ripple, setRipple] = useState<{ id: number; x: number; y: number } | null>(null)
  const viewRef = useRef<HTMLDivElement | null>(null)
  const wheelRef = useRef<HTMLDivElement | null>(null)
  const panRef = useRef({ x: 0, y: 0 })
  const zoomRef = useRef(1)
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  // 面板实际可用尺寸：虚拟画布 1280×860，canvas 比它小时整体等比缩，避免节点（像素定位）与 SVG 错位
  const [box, setBox] = useState({ w: VIEW_W, h: VIEW_H })

  const tuneRev = getTunablesRev()
  const layout = useMemo(
    () => layout6(asm, table, level, god, towerType),
    [asm, table, level, god, towerType, rev, tuneRev],
  )
  const full = layout.view
  const maxDepth = level
  // T10.1：口数 / 附槽数 / 星级可能被游戏属性控制器覆盖；面板展示与判定读同一份
  const parts = useMemo(() => new Map(tunedPartTable(table).parts.map(p => [p.id, p])), [table, tuneRev])

  // 模板盘开着时，面板自己的快捷键全让路
  const [wheelOpen, setWheelOpen] = useState(false)

  const close = (): void => {
    if (closing) return
    setClosing(true)
    window.setTimeout(onClose, 160)
  }

  useEffect(() => {
    const host = viewRef.current?.parentElement
    if (!host) return
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) setBox({ w: r.width, h: r.height })
    })
    ro.observe(host)
    return () => ro.disconnect()
  }, [])

  // 树按外接框缩（layout.scale），再夹进实际 canvas —— 窗口小的时候不会溢出/错位
  const fit = Math.min(1, box.w / VIEW_W, box.h / VIEW_H) * layout.scale
  const applyView = (): void => {
    const el = viewRef.current
    if (!el) return
    const s = fit * zoomRef.current
    el.style.transform = `translate(calc(-50% + ${panRef.current.x}px), calc(-50% + ${panRef.current.y}px)) scale(${s})`
  }
  useLayoutEffect(applyView, [tab, rev, fit])

  // 滚轮监听挪到 attachCount 之后（导航要用到附槽数），见下方「T11.11.0 滚轮导航」

  // ---- 附槽：一个宿主右边只摆一格，Tab 进、A/D 左右翻 ----
  const attachCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of layout.attach) m.set(a.host, a.count)
    return m
  }, [layout])

  // ---------------------------------------------------------------- T11.11.0 导航
  // 键位（Terry 定）：
  //   WASD        = 左键拖动（移动视图）
  //   滚轮        = 在「一列」里上下走；上下是**绝对屏幕上下**，跟枝往哪边长无关；
  //                 到岔口优先走绝对靠左的那一支
  //   Shift+滚轮  = 换列（同父兄弟按顺时针轮转）；没有同级就往内圈退一级
  //   Tab+滚轮    = 宿主节点 ↔ 附槽 1..N 轮转（向上：节点、附1、附2…）
  //   Ctrl+滚轮   = 缩放
  //   1-9         = 选候选件 / 选槽        Shift+1-9 = 翻到第 N 页
  const navRef = useRef({ tab, layout, attachCount })
  navRef.current = { tab, layout, attachCount }

  const parentPathOf = (path: string): string | null => {
    if (path.includes('#')) return path.split('#')[0]!
    if (path.includes('/')) return path.slice(0, path.lastIndexOf('/'))
    return ['p', 'w', 'c'].includes(path) ? 'tower' : null
  }

  /** 滚轮：沿当前这一列上下走一格 */
  const stepColumn = (dir: -1 | 1): void => {
    const { tab: cur, layout: lay } = navRef.current
    const tree = lay.nodes.filter((n) => n.kind !== 'tower')
    if (!cur) {
      const first = tree.find((n) => n.path === 'p') ?? tree[0]
      if (first) selectNode(first.path)
      return
    }
    const host = cur.includes('#') ? cur.split('#')[0]! : cur
    const from = tree.find((n) => n.path === host)
    if (!from) return
    const kids = tree.filter((n) => parentPathOf(n.path) === host)
    const parent = ['p', 'w', 'c'].includes(host) ? null : tree.find((n) => n.path === parentPathOf(host))
    const ahead = [...kids, ...(parent ? [parent] : [])].filter((n) => (dir < 0 ? n.y < from.y - 1 : n.y > from.y + 1))
    if (!ahead.length) return
    // 最近的一格优先；同一档高度里有岔口时，先走绝对靠左的那一支
    const bucket = (n: { y: number }): number => Math.round(Math.abs(n.y - from.y) / 24)
    ahead.sort((a, b) => bucket(a) - bucket(b) || a.x - b.x)
    selectNode(ahead[0]!.path)
  }

  /** Shift+滚轮：换列（同父兄弟顺时针轮转；没有同级就往内圈退一级） */
  const stepSibling = (dir: -1 | 1): void => {
    const { tab: cur, layout: lay } = navRef.current
    const tree = lay.nodes.filter((n) => n.kind !== 'tower')
    if (!cur) return
    const host = cur.includes('#') ? cur.split('#')[0]! : cur
    const parent = parentPathOf(host)
    const angle = (n: { x: number; y: number }): number => (Math.atan2(n.y, n.x) * 180) / Math.PI
    const sibs = tree.filter((n) => parentPathOf(n.path) === parent).sort((a, b) => angle(a) - angle(b))
    if (sibs.length > 1) {
      const i = sibs.findIndex((n) => n.path === host)
      const next = sibs[(i + (dir > 0 ? 1 : -1) + sibs.length) % sibs.length]
      if (next) selectNode(next.path)
      return
    }
    const up = tree.find((n) => n.path === parent)
    if (up) selectNode(up.path)
  }

  /** Tab+滚轮：宿主 ↔ 附槽轮转（0 = 宿主本身，1..N = 第几格附槽） */
  const stepAttach = (dir: -1 | 1): void => {
    const { tab: cur, attachCount: counts } = navRef.current
    if (!cur) return
    const host = cur.includes('#') ? cur.split('#')[0]! : cur
    const n = counts.get(host) ?? 0
    if (n === 0) return
    const index = cur.includes('#') ? Number(cur.split('#')[1]) + 1 : 0
    const next = (index + (dir > 0 ? 1 : -1) + (n + 1)) % (n + 1)
    if (next === 0) selectNode(host)
    else showAttach(host, next - 1)
  }

  // 原生非 passive 滚轮：preventDefault 才拦得住浏览器缩放
  useEffect(() => {
    const el = wheelRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      const dir: -1 | 1 = e.deltaY < 0 ? -1 : 1
      if (e.ctrlKey || e.metaKey) {
        zoomRef.current = Math.max(0.4, Math.min(2.4, zoomRef.current * (dir < 0 ? 1.08 : 1 / 1.08)))
        applyView()
        return
      }
      if (tabHeldRef.current) stepAttach(dir)
      else if (e.shiftKey) stepSibling(dir)
      else stepColumn(dir)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const selectNode = (path: string): void => {
    if (path.includes('#')) {
      const [host, i] = path.split('#')
      setAttIdx((prev) => ({ ...prev, [host]: Number(i) }))
    }
    setSide('info')
    if (tab !== path) setPage(0)
    setTab(path)
    setPeek(null)
    setMsg(null)
    if (tab !== path) play('select')
  }

  const pulseSlot = (x: number, y: number): void => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const canvas = wheelRef.current?.getBoundingClientRect()
    if (canvas) setRipple({ id: ++rippleId.current, x: x - canvas.left, y: y - canvas.top })
  }

  const slotInput = (path: string) => ({
    'data-slot-path': path,
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || !e.isPrimary) return
      pulseSlot(e.clientX, e.clientY)
      selectNode(path)
    },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      // A real mouse press already selected the node. Keyboard and touch keep native activation.
      if (e.detail > 0 && (e.nativeEvent as Partial<PointerEvent>).pointerType === 'mouse') return
      const rect = e.currentTarget.getBoundingClientRect()
      pulseSlot(e.detail === 0 ? rect.left + rect.width / 2 : e.clientX,
        e.detail === 0 ? rect.top + rect.height / 2 : e.clientY)
      selectNode(path)
    },
  })

  const showAttach = (host: string, i: number): void => {
    const n = attachCount.get(host) ?? 0
    if (n > 0) selectNode(`${host}#${((i % n) + n) % n}`)
  }

  // 布局与选槽在同一帧完成，避免树先跳到旧位置。
  useLayoutEffect(() => {
    if (!tab) return
    const v = viewRef.current
    const canvas = v?.closest('.lo4-canvas') as HTMLElement | null
    const el = v?.querySelector('.lo4-slot.is-sel') as HTMLElement | null
    if (!v || !canvas || !el) return
    const b = el.getBoundingClientRect()
    const c = canvas.getBoundingClientRect()
    const mx = c.width * 0.15
    const my = c.height * 0.15
    let ddx = 0
    let ddy = 0
    if (b.left < c.left + mx) ddx = c.left + mx - b.left
    else if (b.right > c.right - mx) ddx = c.right - mx - b.right
    if (b.top < c.top + my) ddy = c.top + my - b.top
    else if (b.bottom > c.bottom - my) ddy = c.bottom - my - b.bottom
    if (ddx !== 0 || ddy !== 0) {
      panRef.current.x += ddx
      panRef.current.y += ddy
      applyView()
    }
  }, [tab, rev, level, god])

  // T10.0.11：level 变大 = 刚升过级（Q、按钮、外部都算）→ 放一次等级色特效。
  // 首次挂载不算：prevLevelRef 初值就是当前等级。
  useEffect(() => {
    if (level > prevLevelRef.current) {
      levelFxIdRef.current += 1
      setLevelFx({ id: levelFxIdRef.current, level: Math.max(1, Math.min(4, level)) })
    }
    prevLevelRef.current = level
  }, [level])

  // 特效节点至少挂 600ms（动画 180ms / 260ms），别让 80ms 的轮询采样时节点已经卸载。
  // 连续升级时 key 换新、上一次的定时器被清掉，不会把新特效提前收走。
  useEffect(() => {
    if (!levelFx) return
    const t = window.setTimeout(() => setLevelFx(null), 600)
    return () => window.clearTimeout(t)
  }, [levelFx])

  // ---- 候选列表 ----
  const tabSlot = tab ? layout.slots.find((s) => s.path === tab) ?? null : null
  const curId = ((): string | null => {
    if (!tab) return null
    if (tab.includes('#')) {
      const [host, i] = tab.split('#')
      return asm.slots[host]?.[Number(i)] || null
    }
    if (tab === 'p') return asm.roots.platform
    if (tab === 'w') return asm.roots.power
    if (tab === 'c') return asm.roots.carrier
    return asm.tree[tab] || null
  })()
  const baseParts = useMemo(() => new Map(table.parts.map(p => [p.id, p])), [table])
  const list = tabSlot ? tabSlot.candidates.flatMap(id => {
    const part = parts.get(id)
    if (!part || (id !== curId && unlockedParts && !unlockedParts.has(id)) || requiredPartLevel(part, tabSlot.path, towerType) > level) return []
    const stock = stock6[id]?.length ?? 0
    const price = partCost6(baseParts.get(id) ?? part)
    // 换件可能从这次卸下的旧枝回收同型件；这种情况不需要再付钱。
    const free = id === curId || stock > 0 || tabSlot.removals[id]?.some(item => item.id === id)
    const availability = stock > 0 ? 'stock' : free || PART_RESOURCES.every(key => price[key] <= wallet[key]) ? 'buy' : 'poor'
    return [{ part, stock, price, free, availability, star: starOf(part) } as const]
  }).sort((a, b) => AVAILABILITY[a.availability] - AVAILABILITY[b.availability]
    || b.star - a.star || a.part.name.localeCompare(b.part.name, 'zh-Hans-CN')) : []
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const shownPage = Math.min(page, pageCount - 1)
  const visible = list.slice(shownPage * PAGE_SIZE, (shownPage + 1) * PAGE_SIZE)
  const previewId = peek?.path === tab && visible.some(({ part }) => part.id === peek?.id) ? peek?.id ?? null : null
  const removed = previewId ? tabSlot?.removals[previewId] ?? [] : []
  const redPaths = new Set(removed.map(p => p.path))
  const conflictColor = '#ff647f'
  const preview = (id: string | null): void => {
    setPeek(id && tab ? { path:tab, id } : null)
    setMsg(null)
  }

  const turnPage = (delta: number): void => {
    const next = (shownPage + delta + pageCount) % pageCount
    if (next === shownPage) return
    setPage(next)
    preview(null)
  }

  // 「特殊能力」= 装着的每一件（三根 + 口 + 附槽），同一件只列一次；件名按星级上色，不另编文案
  const installedParts = useMemo(() => {
    const ids: string[] = []
    for (const k of ['platform', 'power', 'carrier'] as const) {
      const id = asm.roots[k]
      if (id) ids.push(id)
    }
    for (const id of Object.values(asm.tree)) if (id) ids.push(id)
    for (const arr of Object.values(asm.slots)) for (const id of arr) if (id) ids.push(id)
    const seen = new Set<string>()
    const out: Part6[] = []
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      const p = parts.get(id)
      if (p) out.push(p)
    }
    return out
  }, [asm, parts])

  // 这座塔"此刻"真能装的件 = 所有现存槽的候选件并集（不能拿库里件数冒充）
  // 接口对不上的不算「能装」——否则「有几件装不进」这个数会骗人
  const usable = useMemo(() => {
    const set = new Set<string>()
    for (const s of full.slots) {
      for (const id of s.candidates) {
        if (!s.blocked[id] && (!unlockedParts || unlockedParts.has(id))) set.add(id)
      }
    }
    return set
  }, [full, unlockedParts])
  const deadCount = Math.max(0, table.parts.filter(p => !unlockedParts || unlockedParts.has(p.id)).length - usable.size)
  const treeDepth = useMemo(() => full.slots.reduce((m, s) => Math.max(m, s.depth), 0), [full])
  // T11.10.1：轴↔机制不符的件（口径见 塔防设定/60-弹射塔标准体系.md）
  const OWN_CN = { platform: '基座', power: '动力', carrier: '载体' } as Record<string, string>
  const axisMismatch = installedParts
    .map((part) => {
      const mechs = Object.keys(effectiveMechanisms(part))
      const issues = mechanismOwnershipIssues(part.axes ?? [], mechs)
      return { name: part.name, owners: [...new Set(issues.map((i) => OWN_CN[i.owner] ?? i.owner))] }
    })
    .filter((x) => x.owners.length > 0)
  const noPorts = useMemo(() => full.slots.filter((s) => s.kind !== 'attach').every((s) => s.kind === 'root'), [full])

  const install = (partId: string | null): void => {
    if (!tab) return
    // N16：安装音按本次装上去那件的星级变重（卸载没有星级，走 1★）
    const installed = partId ? parts.get(partId) ?? null : null
    const star = installed ? starOf(installed) : 1

    const r = onPlace(tab, partId)
    if (r.errors.length > 0) {
      setMsg(r.errors[0])
      return
    }
    setPeek(null)
    setMsg(null)
    setRev((v) => v + 1)
    if (partId) {
      setJust(tab)
      window.setTimeout(() => setJust(null), 260)
      playEquip(star)
    }
  }

  useEffect(() => {
    play('open')
    return () => { play('close') }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (side === 'templates' || closing || wheelOpen) return
      if (e.defaultPrevented || e.isComposing || t?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cx-panel')) return
      const openSave = (): void => {
        e.preventDefault()
        e.stopPropagation()
        setSaving(true)
        setSide('templates')
        setTab(null)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        openSave()
        return
      }
      // T 的长按/短按统一交给模板盘：短按仍然打开模板列表，长按调出八分圆盘

      if (!e.ctrlKey && !e.metaKey && !e.altKey && ['+','=','-','Home'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation()
        if (e.key === 'Home') { panRef.current = {x:0,y:0}; zoomRef.current = 1 }
        else zoomRef.current = Math.max(0.55,Math.min(2.2,zoomRef.current * (e.key === '-' ? 1/1.12 : 1.12)))
        applyView(); return
      }
      if (e.shiftKey && e.key.startsWith('Arrow')) {
        e.preventDefault(); e.stopPropagation()
        const p = panRef.current
        p.x = Math.max(-240,Math.min(240,p.x + (e.key==='ArrowLeft' ? -24 : e.key==='ArrowRight' ? 24 : 0)))
        p.y = Math.max(-200,Math.min(200,p.y + (e.key==='ArrowUp' ? -24 : e.key==='ArrowDown' ? 24 : 0)))
        applyView(); return
      }
      if (tab && curId && e.key === 'Delete') {
        e.preventDefault(); e.stopPropagation(); if (!e.repeat) install(null)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (tab) setTab(null)
        else close()
        return
      }
      if (e.key === '0') {
        openSave()
        return
      }
      // Tab：命中宿主配件时进附槽；已经在附槽里就不再动（Tab 这时是修饰键，Tab+D/A 才翻格）
      if (e.key === 'Tab') {
        e.preventDefault()
        e.stopPropagation()
        tabHeldRef.current = true
        if (tab && tab.includes('#')) return
        if (!tab || !attachCount.has(tab)) return
        showAttach(tab, attIdx[tab] ?? 0)
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'q') {
        e.preventDefault()
        e.stopPropagation()
        const r = onLevelUp()
        if (r.ok) {
          setMsg(null)
          setRev((v) => v + 1)
          // 特效不在这里放：等 level prop 真的变大后由上面的 effect 统一触发
        } else setMsg(r.reason)
        return
      }
      // 附槽里：Tab 按住 + D 左移一格、+ A 右移一格（Terry 定的键位）
      if (tabHeldRef.current && tab && tab.includes('#') && (k === 'a' || k === 'd')) {
        e.preventDefault()
        e.stopPropagation()
        const host = tab.split('#')[0]
        showAttach(host, (attIdx[host] ?? 0) + (k === 'd' ? -1 : 1))
        return
      }
      // 附槽里直接按 A：固定回宿主（宿主必在它左边）
      if (k === 'a' && tab && tab.includes('#')) {
        e.preventDefault()
        e.stopPropagation()
        selectNode(tab.split('#')[0])
        return
      }
      // T11.11.0：WASD = 左键拖动（移动视图）。切槽交给滚轮，不再按屏幕方向找槽。
      if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
        e.preventDefault()
        e.stopPropagation()
        const step = e.shiftKey ? 64 : 28
        panRef.current = {
          x: Math.max(-240, Math.min(240, panRef.current.x + (k === 'a' ? -step : k === 'd' ? step : 0))),
          y: Math.max(-200, Math.min(200, panRef.current.y + (k === 'w' ? -step : k === 's' ? step : 0))),
        }
        applyView()
        return
      }
      if (tabSlot && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '·' || e.key === '`' || e.key === '~' || e.code === 'Backquote')) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) turnPage(e.shiftKey ? -1 : 1)
        return
      }
      if (tab && (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') && previewId) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) install(previewId)
        return
      }
      if (tab && visible.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        e.stopPropagation()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const index = visible.findIndex(({ part }) => part.id === previewId)
        const next = index < 0 ? (delta > 0 ? 0 : visible.length - 1)
          : (index + delta + visible.length) % visible.length
        preview(visible[next].part.id)
        return
      }
      // Shift+数字：直接翻到第 N 页（数字选定 / 空格确定照旧，多页切换加在 Shift 上）
      if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code) && tabSlot) {
        e.preventDefault()
        e.stopPropagation()
        const target = Math.min(pageCount - 1, Number(e.code.slice(5)) - 1)
        if (target !== shownPage) {
          setPage(target)
          preview(null)
        }
        return
      }
      const n = Number(e.key)
      if (n >= 1 && n <= PAGE_SIZE && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        e.stopPropagation()
        if (tab) {
          const item = visible[n - 1]
          if (item) preview(item.part.id)
        } else {
          const node = layout.slots[n - 1]
          if (node) selectNode(node.path)
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [tab, side, saving, previewId, rev, layout, attIdx, attachCount, visible, pageCount, shownPage, closing, onClose, asm, onPlace, onLevelUp])

  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') tabHeldRef.current = false
    }
    const onBlur = (): void => {
      tabHeldRef.current = false
    }
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      tabHeldRef.current = false
    }
  }, [])


  return (
    <div className="lo4-layer" onPointerDown={(e) => e.stopPropagation()}>
      <i className="lo4-stars" aria-hidden />
      <div className={`lo4-panel${closing ? ' is-closing' : ''}${tabSlot ? ' is-list' : ''}`} role="dialog" aria-modal="true" aria-label="配件装配台">
        <header className="lo4-head">
          <small className="bo-code">ASSEMBLY / 分线台</small>
          <span className="lo4-status">
            Lv{level} · 已装 {installedParts.length} 件
            {full.missing.length > 0 ? ` · 缺${full.missing.join('/')}` : ''}
            {full.issues.length > 0 ? (
              <b className="lo4-tower-warn" title={full.issues.map(issue => `${issue.path}：${issue.reason}`).join('\n')}>
                {' '}· {full.issues.length} 处装配冲突
              </b>
            ) : null}
          </span>
          <span className="lo4-title">{towerType === 'ore' ? '资源塔' : '弹射塔'} · 生长</span>
          <button type="button" className="bo-return" onClick={close}>返回战场</button>
        </header>

        <style>{`
          .lo4-panel .lo4-slot[data-conflict] { border-color: ${conflictColor} !important; }
          .lo4-panel .lo4-slot[data-conflict] .lo4-label { color: ${conflictColor}; }
          .lo4-panel .lo4-svg [data-conflict] > line { stroke: ${conflictColor} !important; }
        `}</style>
        <div
          ref={wheelRef}
          className="lo4-canvas"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return
            dragRef.current = { x: e.clientX, y: e.clientY, px: panRef.current.x, py: panRef.current.y }
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
            setTab(null)
          }}
          onPointerMove={(e) => {
            const d = dragRef.current
            if (!d) return
            panRef.current = {
              x: Math.max(-240, Math.min(240, d.px + e.clientX - d.x)),
              y: Math.max(-200, Math.min(200, d.py + e.clientY - d.y)),
            }
            applyView()
          }}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerLeave={() => {
            dragRef.current = null
          }}
          onDoubleClick={() => {
            panRef.current = { x: 0, y: 0 }
            zoomRef.current = 1
            applyView()
          }}
        >
          <div ref={viewRef} className="lo4-view" style={{ width: VIEW_W, height: VIEW_H }}>
            <svg width={VIEW_W} height={VIEW_H} className="lo4-svg" aria-hidden>
              {layout.links.map((l) => {
                const a = layout.nodes.find((n) => n.id === l.from)
                const toPath = layout.nodes.find((n) => n.id === l.to)?.path ?? ''
                const id = toPath === 'p' ? asm.roots.platform : toPath === 'w' ? asm.roots.power : toPath === 'c' ? asm.roots.carrier : asm.tree[toPath]
                const part = id ? parts.get(id) : null
                const star = part ? starOf(part) : 1
                const color = redPaths.has(toPath) ? conflictColor : part ? starColor6(star) : 'var(--star-empty)'
                const width = Math.max(1, 2.6 - Math.min(3, a?.depth ?? 0) * 0.5)
                const dur = 2.4 - (star - 1) * 0.35
                const cx = VIEW_W / 2
                const cy = VIEW_H / 2
                return (
                  <g key={`${l.from}-${l.to}`} data-conflict={redPaths.has(toPath) || undefined}>
                    <line
                      className="lo4-link"
                      x1={cx + l.x1}
                      y1={cy + l.y1}
                      x2={cx + l.x2}
                      y2={cy + l.y2}
                      vectorEffect="non-scaling-stroke"
                      style={{ stroke: color, strokeWidth: width }}
                    />
                    <line
                      className="lo4-pulse"
                      x1={cx + l.x1}
                      y1={cy + l.y1}
                      x2={cx + l.x2}
                      y2={cy + l.y2}
                      vectorEffect="non-scaling-stroke"
                      style={{ stroke: color, strokeWidth: width, animationDuration: `${dur}s` }}
                    />
                  </g>
                )
              })}
            </svg>

            {/* 塔心：三根的共同起点；点它进模板（T9.5.4 就是 button） */}
            <button
              type="button"
              className="lo4-tower"
              style={{ left: VIEW_W / 2, top: VIEW_H / 2 }}
              onClick={(e) => {
                e.stopPropagation()
                setSide('templates')
                setSaving(false)
                setTab(null)
              }}
              aria-label="模板"
            >
              <Thumb name={towerType === 'ore' ? '资源塔' : '弹射塔'} kind={towerType} poor={false} />
            </button>

            {layout.nodes.map((n) => {
              if (n.kind === 'tower') return null
              const s = n.slot
              const path = n.path
              const id = path === 'p' ? asm.roots.platform : path === 'w' ? asm.roots.power : path === 'c' ? asm.roots.carrier : asm.tree[path]
              const part = id ? parts.get(id) ?? null : null
              const star = part ? starOf(part) : 1
              const label = part ? part.name : s?.state === 'end' ? '到底' : '空口'
              return (
                <button
                  key={path}
                  type="button"
                  className={`lo4-slot lo4-d${Math.min(2, n.depth)}${part ? ' is-filled' : ' is-empty'}${!part && s?.state === 'end' ? ' is-end' : ''} is-star${star}${tab === path ? ' is-sel' : ''}${just === path ? ' is-just' : ''}`}
                  style={{
                    left: VIEW_W / 2 + n.x,
                    top: VIEW_H / 2 + n.y,
                    borderColor: redPaths.has(path) ? conflictColor : part ? starColor6(star) : undefined,
                    ['--star' as string]: redPaths.has(path) ? conflictColor : starColor6(star),
                    ['--d' as string]: n.depth,
                    color: redPaths.has(path) ? conflictColor : part ? starColor6(star) : undefined,
                  } as React.CSSProperties}
                  data-conflict={redPaths.has(path) || undefined}
                  {...slotInput(path)}
                >
                  {tab === path ? <i className="lo4-selection-halo" aria-hidden /> : null}
                  {part ? <i className="lo4-aura" aria-hidden /> : null}
                  {part ? <StarDots star={star} /> : null}
                  {part && star >= 4 ? <i className="lo4-ring" aria-hidden /> : null}
                  {part && star >= 5 ? <i className="lo4-ring lo4-ring-rev" aria-hidden /> : null}
                  {part && star >= 6 ? <IridRings /> : null}
                  {part ? <StarFx star={star} /> : null}
                  {part && star >= 5 ? <i className="lo4-tip-mark" aria-hidden /> : null}
                  {part ? (
                    <span className="lo4-label" style={{ fontSize: labelFont(label, n.depth) }}>
                      {label}
                    </span>
                  ) : null}
                </button>
              )
            })}

            {/* 附槽：宿主右边横排，有几格画几格；Tab 进来，Tab+D/A 左右翻 */}
            {layout.attach.map((a) => {
              const id = asm.slots[a.host]?.[a.index]
              const part = id ? parts.get(id) ?? null : null
              const star = part ? starOf(part) : 1
              const label = part ? part.name : a.count > 1 ? `${a.index + 1}` : '附'
              const fs = part ? (part.name.length <= 2 ? 13 : part.name.length === 3 ? 11 : 10) : 13
              return (
                <button
                  key={a.slot.path}
                  type="button"
                  className={`lo4-slot lo4-attach${part ? ' is-filled' : ' is-empty'} is-star${star}${tab === a.slot.path ? ' is-sel' : ''}${just === a.slot.path ? ' is-just' : ''}`}
                  style={{
                    left: VIEW_W / 2 + a.x,
                    top: VIEW_H / 2 + a.y,
                    borderColor: redPaths.has(a.slot.path) ? conflictColor : part ? starColor6(star) : undefined,
                    ['--star' as string]: redPaths.has(a.slot.path) ? conflictColor : starColor6(star),
                    color: redPaths.has(a.slot.path) ? conflictColor : part ? starColor6(star) : undefined,
                  } as React.CSSProperties}
                  title={part ? `${part.name}（附槽 ${a.index + 1}/${a.count}）` : `附槽 ${a.index + 1}/${a.count}`}
                  data-conflict={redPaths.has(a.slot.path) || undefined}
                  {...slotInput(a.slot.path)}
                >
                  {tab === a.slot.path ? <i className="lo4-selection-halo" aria-hidden /> : null}
                  {part ? <i className="lo4-aura" aria-hidden /> : null}
                  {part ? <StarDots star={star} /> : null}
                  {part && star >= 4 ? <i className="lo4-ring" aria-hidden /> : null}
                  {part && star >= 5 ? <i className="lo4-ring lo4-ring-rev" aria-hidden /> : null}
                  {part && star >= 6 ? <IridRings /> : null}
                  {part ? <StarFx star={star} /> : null}
                  {part && star >= 5 ? <i className="lo4-tip-mark" aria-hidden /> : null}
                  <span className="lo4-label" style={{ fontSize: fs }}>
                    {label}
                  </span>
                </button>
              )
            })}

            {levelFx ? <LevelUpFx key={levelFx.id} level={levelFx.level} /> : null}
          </div>
          {ripple && <i
            key={ripple.id}
            className="ui-feedback-ripple lo4-slot-ripple"
            aria-hidden="true"
            style={{ left: ripple.x, top: ripple.y }}
            onAnimationEnd={() => setRipple((current) => current?.id === ripple.id ? null : current)}
          />}
        </div>

        <aside className={`lo4-list${tabSlot ? ' lo4-candidate' : ''}`}>
          {tab && tabSlot ? (
            <>
              <header className="lo4-side-head">
                {tab.includes('#')
                  ? `附槽 ${Number(tab.split('#')[1]) + 1}/${attachCount.get(tab.split('#')[0]) ?? 1}`
                  : tab === 'p' || tab === 'w' || tab === 'c'
                    ? `${ROOT_NAME[tab as 'p' | 'w' | 'c']}根`
                    : '换件'}
                {curId ? ' · 已装' : ' · 候选'}
              </header>
              {msg ? <p className="lo4-msg" role="status">{msg}</p> : null}
              <ul key={`${tab}:${shownPage}`} className="lo4-items lo4-items-immediate">
                {visible.map(({ part, star, stock, price, free, availability }, i) => {
                  const chosen = previewId === part.id
                  const evicted = tabSlot.removals[part.id] ?? []
                  const reason = tabSlot.blocked[part.id]
                  return (
                    <li key={part.id}>
                      <button
                        type="button"
                        className={`lo4-item is-star${star}${curId === part.id ? ' is-cur' : ''}${chosen ? ' is-preview' : ''}${availability === 'poor' ? ' is-poor' : free ? '' : ' is-buy'}`}
                        data-part-id={part.id}
                        data-availability={availability}
                        aria-pressed={chosen}
                        aria-keyshortcuts={String(i + 1)}
                        style={{
                          ['--star-c' as string]: starColor6(star === 1 ? 2 : star),
                          ...(chosen ? { outline: `1px solid ${evicted.length || reason ? conflictColor : 'var(--order-bright)'}`, outlineOffset: -1 } : {}),
                        }}
                        onMouseEnter={() => preview(part.id)}
                        onMouseLeave={() => setPeek(prev => prev?.path === tab && prev.id === part.id ? null : prev)}
                        onClick={() => install(part.id)}
                      >
                        <span className="lo4-row"><kbd>{i + 1}</kbd><span className="lo4-name">{part.name}</span></span>
                        <span className="lo4-candidate-meta"><span>{showCost6(price)}</span><span>库存 ×{stock}</span></span>
                      </button>
                    </li>
                  )
                })}
                {list.length === 0 ? <li className="lo4-none">这里没有对应部位的配件</li> : null}
              </ul>
              <div className="lo4-pages" aria-label="候选分页">
                <button type="button" onClick={() => turnPage(-1)} disabled={pageCount === 1} aria-label="上一页">‹</button>
                <span>{shownPage + 1} / {pageCount} · Shift+· / ·</span>
                <button type="button" onClick={() => turnPage(1)} disabled={pageCount === 1} aria-label="下一页">›</button>
              </div>
              {curId ? (
                <button type="button" className="lo4-btn" onClick={() => install(null)}>
                  拆下这件 · Del
                </button>
              ) : null}
              <button type="button" className="lo4-back" onClick={() => setTab(null)}>
                返回属性
              </button>
            </>
          ) : (
            <div className="lo4-info">
              <button className="lo4-btn" type="button" onClick={()=>{setSaving(false);setSide('templates')}}>套用模板 · T</button>
              <div className="lo4-info-name">{towerType === 'ore' ? '资源塔' : '弹射塔'}</div>
              <div className="lo4-info-lv">
                Lv{level}
                <span>{level >= maxLevel ? '已满级' : `→ Lv${level + 1} · Q 升级 · ${levelCost[level] ?? 0} 序流`}</span>
              </div>
              <dl className="lo4-stats">
                <div>
                  <dt>攻击</dt>
                  <dd>{stats ? stats.damage.toFixed(1) : '—'}</dd>
                </div>
                <div>
                  <dt>攻速</dt>
                  <dd>
                    {stats ? stats.interval.toFixed(2) : '—'}
                    <span>秒/发</span>
                  </dd>
                </div>
                <div>
                  <dt>射程</dt>
                  <dd>
                    {stats ? stats.range.toFixed(1) : '—'}
                    <span>格</span>
                  </dd>
                </div>
                <div>
                  <dt>结构</dt>
                  <dd>{structurePct == null ? '—' : `${structurePct}%`}</dd>
                </div>
              </dl>
              <div className="lo4-abil">
                <h4>库存</h4>
                <p className="lo4-none">{Object.keys(stock6).length ? Object.entries(stock6)
                  .map(([id, list]) => `${parts.get(id)?.name ?? id} ×${list.length}`).join('、') : '空'}</p>
                <h4>特殊能力</h4>
                {installedParts.length > 0 ? (
                  <div className="lo4-chips">
                    {installedParts.map((p) => (
                      <span
                        key={p.id}
                        className="lo4-chip"
                        style={{ borderColor: starColor6(starOf(p)), color: starColor6(starOf(p)) }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="lo4-none">无</p>
                )}
              </div>
              <p className="lo4-mini">
                树深 第 {treeDepth} 层 · 上限 第 {maxDepth} 层 · 能装 {usable.size} 件
                <span className={deadCount > 0 ? 'is-dead' : undefined}> · 装不进去 {deadCount} 件</span>
              </p>
              {axisMismatch.length > 0 ? (
                <p className="lo4-warn">
                  轴段不符：{axisMismatch.map((x) => `${x.name}（${x.owners.join('/')}）`).join('、')}
                  {' '}—— 这几件带的机制不属于它标的轴，回构造台补轴后重新同步。
                </p>
              ) : null}
              {noPorts ? (
                <p className="lo4-warn">
                  三个根都是封口件（0 口）—— 树上没有可接的口，树不会再往下长。
                </p>
              ) : null}
              {full.missing.length > 0 ? (
                <p className="lo4-missing">缺 {full.missing.join(' / ')} · 装齐三个根才能开火</p>
              ) : null}
              {msg ? <p className="lo4-msg">{msg}</p> : null}
              <p className="lo4-tip">
                滚轮：同列上下 · Shift+滚轮：换列 · Tab+滚轮：宿主↔附槽 · Ctrl+滚轮 / ±：缩放 · WASD：拖动视图 · 数字：选件 · Shift+数字：翻页 · 空格：装上 · 长按 T：模板盘（短按 T：模板列表）· Q：升级
              </p>
            </div>
          )}
        </aside>
        {side === 'templates' && templatePanel(saving, () => {
          if (startWithTemplates) onClose()
          else { setSide('info'); setSaving(false) }
        })}
        <TemplateWheel
          table={table}
          disabled={side === 'templates' || closing}
          onOpenChange={setWheelOpen}
          onTap={() => { setSaving(false); setSide('templates') }}
          onConfirm={(entry) => onApplyTemplate?.(entry)}
        />
      </div>
    </div>
  )
}
