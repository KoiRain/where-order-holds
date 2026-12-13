import { advanceFill, commitTemplate, createFillPlan, previewTemplate, releaseManualSlots, type FillPlan } from '../core/portableFit'
import { occupiedSlots, snapshotTemplate } from '../core/portableTemplate'
import { tunedPartTable } from '../core/tunables'
import { PortableTemplatePanel } from '../ui/game/PortableTemplatePanel'
import { TemplateWheel } from '../ui/game/TemplateWheel'
import type { LibraryTemplate } from '../save/portableTemplates'
import { flushFiles, getRole, getStorageStatus } from '../save/fileStorage'
import { canEditLevel, canRunCommand } from '../save/permissions'
import { setRuntimeTunables } from '../core/tunables'
import { parseCommand } from '../ui/game/commands'
import { BALANCE_GLOBAL_DEFAULTS, editAttribute } from '../ui/game/commandAttributes'
import { commandNumber, editResources, editStock } from '../ui/game/commandResources'
import { getRuntimeTunables } from '../core/tunables'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  buildCheck,
  burstEnemiesAt,
  classifyPlaceClick,
  setGodMode,
  upgradeAnchorLevel,
  upgradeTowerLevel,
  createGame,
  deploy,
  describeTide,
  forceEnd,
  jumpToWave,
  dirtCells,
  killEnemies,
  makeSnapshot,
  rebuildField,
  removeTowerFromBoard,
  refreshTowerStats,
  sellTower,
  setBalance,
  setEnergy,
  spawnEnemiesAt,
  syncAssemble6,
  tideStatus,
  towerAtCell,
  triggerBreath,
} from '../core/sim'
import { costAt } from '../core/upgrades'
import {
  clampSpeed,
  damageAnchor,
  describeCell,
  freezeEnemies,
  healAnchor,
  hpText,
  jumpTide,
  junctionsInfo,
  listEnemies,
  scaleEnemies,
  setAnchorHp,
  setAnchorMax,
  setDirtAll,
  setTime,
  simulateAnchorHits,
  stateSummary,
  towersInfo,
} from '../core/debug'
import { cellCenterOf, mapBounds } from '../core/map'
import {

  patchBalanceGlobals,
} from '../core/balance'
import { findLevel, findSector, makeConfig } from '../data'
import { TEST_BUILD } from '../buildFlags'
import { TILE_ANCHOR, TILE_LABELS, TILE_ORE, TILE_VEIN } from '../core/types'
import type {
  BalanceConfig,
  DifficultyId,
  GameState,
  Junction,
  ScheduleDef,
  ScheduleGroupDef,
  Snapshot,
  SpawnPlan,
  Tower,
  TowerDef,
} from '../core/types'
import { Renderer, oreProgramBlocksOf, type Camera, type HoverState, type ViewState } from '../render/renderer'
import { play, playCues, playEnd } from '../audio/sfx'
import type { Settings } from '../save/types'
import type { InfoView, ResultView } from '../ui/contracts'
import '../ui/game/battle-optical.css'
import { OpticalBeam } from '../ui/game/OpticalBeam'
import { TopHud } from '../ui/game/TopHud'
import { InfoPopup } from '../ui/game/InfoPopup'
import { LoadoutPanel6 } from '../ui/game/LoadoutPanel6'
import { defaultAssemble } from '../core/part6'
import { showCost6 } from '../core/partStock6'
import { previewPlacement } from '../core/assemble6'
import { PARTS6 } from '../data/parts6'
import { ResultOverlay } from '../ui/game/ResultOverlay'
import { Toast } from '../ui/game/Toast'
import { MapEditorBar } from '../ui/game/MapEditorBar'
import { LiveRunBar } from '../ui/game/LiveRunBar'
import { WorkshopPanel } from '../ui/game/WorkshopPanel'
import { WORKSHOP_LOCK_TEXT, WORKSHOP_LOCKED } from './workshop'
import { useTunables } from '../ui/game/TunablesContext'
import { towersWithBuildCost } from '../data/towers'
import { FADE_LABELS, useFade } from '../ui/FadeLayer'
import {
  TileStrip,
  brushForKey,
  brushIndexOf,
  sectionOfBrush,
  type TileSectionId,
} from '../ui/game/TileStrip'
import { SpawnPanel, type TidePreview } from '../ui/game/SpawnPanel'
import { tideDefFromDay } from '../core/schedule'
import { ScheduleTitleOverlay } from '../ui/game/ScheduleTitle'
import { scheduleTitlePosition, scheduleTitlesAt, type ScheduleTitleCue, type ScheduleTitlePosition } from './scheduleTitles'
import { loadTunables, persistTunables } from '../ui/game/tunablesStore'
import { loadBalance, persistBalance } from '../save/balance'
import {
  defaultPlan,
  exportPlan,
  growPlan,
  loadPanelPos,
  loadPanelPrefs,
  loadSchedule,
  loadSpawnPlan,
  type PanelBox,
  type PanelPrefs,
  parsePlan,
  pruneSpawnCells,
  resolvePlan,
  savePanelPos,
  savePanelPrefs,
  saveSpawnPlan,
  saveSchedule,
  validatePlan,
} from './spawnPlan'
import { CommandBar, type CommandResult } from '../ui/game/CommandBar'
import { EnergyEditor } from '../ui/game/EnergyEditor'
import { PauseOverlay } from '../ui/game/PauseOverlay'
import { TowerStrip } from '../ui/game/TowerStrip'
import { escAction, pauseExitLabel } from './interaction'
import { bumpSpeed, cycleSpeed, nextFrameDeadline, runFrame } from './loop'
import { towerForHotkey, towerRange, tryPlaceTower } from './placement'
import { beginBoardPress, dragDelta, isBoardClick, type BoardPress } from './boardPress'
import {
  addDiscoveredJunctions,
  addJunctionGroup,
  applyBrush,
  type GrowResult,
  cloneOreArt,
  clearOreArtCell,
  copyOreArtToKind,
  draftFromState,
  newJunction,
  paintOreArtBlocks,
  randomOreArtBlocks,
  removeJunction,
  removeJunctionGroup,
  ensureBounds,
  setOreArtBlocks,
  shiftStateForGrow,
  exportDraft,
  lineCells,
  loadSavedDraft,
  parseDraft,
  restoreDraft,
  saveDraft,
  snapshotDraft,
  validateDraft,
} from './editor'
import type { BrushId, DraftSnapshot, MapDraft } from './editor'
import { OreArtPanel } from '../ui/game/OreArtPanel'

type Selection = { kind: 'tower' | 'anchor'; x: number; y: number } | { kind: 'enemy'; id: number }

/**
 * 面板该显示什么格块：手绘过的按手绘，没画过的预填程序生成结果。
 * 这样打开面板就能看到画布上的当前纹理，改动后才写进 `oreArt`。
 */
function draftOreBlocks(draft: MapDraft, cell: number): number[] {
  const own = draft.oreArt?.[String(cell)]
  if (own && own.length > 0) return own
  if (!Number.isInteger(cell) || cell < 0 || cell >= draft.tiles.length) return []
  return oreProgramBlocksOf(draft.tiles[cell]!, cell % draft.cols, Math.floor(cell / draft.cols))
}

interface EditSession {
  brush: BrushId
  /** 地块条当前段（Tab 切换；点格子 / 按数字键会跟着笔刷走） */
  tileSection: TileSectionId
  /** 当前段内被键盘光标点亮的第几颗（0 起），只影响角标高亮 */
  tileCursor: number
  /** T11α-e：纹样笔激活时地块笔刷暂时失效，点矿格改开纹样面板 */
  patternMode: boolean
  draft: MapDraft
  surface: Uint8Array
  errorSpawns: number[]
  errors: string[]
  valid: boolean
  ghost: { x: number; y: number } | null
  stroke: { last: { x: number; y: number }; erase: boolean } | null
  /** Ctrl 选区的第一个角 */
  anchor: { x: number; y: number } | null
  /** 撤销栈（每次落笔/填充前存一份） */
  history: DraftSnapshot[]
}

/**
 * T10.0.06：把本关持久化的 ScheduleDef 接到引擎上。
 *
 * `SpawnPlan` 只出「组 id → 刷怪格」；波 / 批全在 ScheduleDef 里。
 * 没有存档时返回 undefined，createGame 仍然走旧的 level.spawn / planWaves 口径。
 */
function engineScheduleOptions(
  levelId: string,
  plan: SpawnPlan | null,
): { schedule: ScheduleDef; groups: ScheduleGroupDef[] } | undefined {
  const schedule = loadSchedule(levelId)
  if (!schedule) return undefined
  const groups: ScheduleGroupDef[] = (plan?.groups ?? []).map((g) => ({
    id: g.id,
    cells: [...g.cells],
  }))
  return { schedule, groups }
}

interface Props {
  levelId: string
  difficulty: DifficultyId
  settings: Settings
  result: ResultView | null
  unlocks: NonNullable<GameState['unlocks']>
  overlayPaused: boolean
  onRunEnd(state: GameState): void
  onRetry(): void
  onExit(): void
  onOpenSettings(): void
  /** T11β-d：空关卡「进去布置」——进关后自动放开部署并打开图编 */
  startInEditor?: boolean
}





export function GameScreen({
  levelId,
  difficulty,
  settings,
  result,
  unlocks,
  overlayPaused,
  onRunEnd,
  onRetry,
  onExit,
  onOpenSettings,
  startInEditor = false,
}: Props) {
  // T10.5：进出调试模式（图编）的过场
  const fade = useFade()
  // T10.1.02：建造造价可被「游戏属性控制器 → 造价」覆盖。
  // 塔列表每次覆盖变化都重算，引导条 / 放置预览 / 真正扣费读同一份。
  const role = getRole()
  const mayEditLevel = canEditLevel(role, levelId)
  const mayCheat = role === 'developer' || role === 'cheat'
  const tune = useTunables()
  const replaceTunables = tune.replace
  const templateTable = useMemo(()=>tunedPartTable(PARTS6),[tune.data])
  const towers = useMemo(() => towersWithBuildCost(tune.data).filter(tower => unlocks.towers.has(tower.id)), [tune.data, unlocks])
  const towersRef = useRef(towers)
  towersRef.current = towers
  const rootRef = useRef<HTMLDivElement | null>(null)
  const gameRef = useRef<GameState | null>(null)
  if (!gameRef.current) {
    const saved = loadSavedDraft(levelId)
    // main.tsx has loaded the live tunables; reloading here notifies App during render.
    const bootCfg = makeConfig(levelId, difficulty)
    const savedPlan = loadSpawnPlan(levelId)
    gameRef.current = createGame(
      bootCfg,
      saved ?? undefined,
      savedPlan ? resolvePlan(savedPlan, bootCfg.level.tide) : undefined,
      loadBalance(),
      { deploy: true, unlocks, ...(engineScheduleOptions(levelId, savedPlan) ?? {}) },
    )
    // T11α-e：地图带进来的手绘纹样跟着本局走（只用于渲染）
    if (saved?.oreArt) gameRef.current.oreArt = cloneOreArt(saved.oreArt)
  }
  const [spawnPlan, setSpawnPlan] = useState<SpawnPlan | null>(() => loadSpawnPlan(levelId))
  const spawnPlanRef = useRef<SpawnPlan | null>(spawnPlan)
  /** T5 G：属性覆盖层（cunxu.balance.v1）；改动即写盘 */
  const [balance, setBalanceState] = useState<BalanceConfig>(() => gameRef.current!.balance)
  const balanceRef = useRef<BalanceConfig>(balance)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fpsRef = useRef<HTMLSpanElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const camRef = useRef<Camera>({ x: 0, y: 0, scale: 1 })
  const camInitRef = useRef(false)
  const hoverRef = useRef<HoverState>({ cell: null, ok: false, reason: '' })
  const editRef = useRef<EditSession | null>(null)
  const editSaveErrorRef = useRef(false)
  const scheduleDraftRef = useRef<ScheduleDef | null>(null)
  /** 地图草稿的落盘合流计时器（120ms） */
  const draftSaveTimer = useRef(0)
  const xHeldRef = useRef(false)
  const blocksOnRef = useRef(false)
  const debugPathRef = useRef(false)
  /** /god 之前的上限，用来切回来 */
  const viewRef = useRef<ViewState>({
    camera: camRef.current,
    hover: hoverRef.current,
    selected: null,
    showGrid: settings.grid,
    showRanges: settings.ranges,
    editor: null,
  })
  const dragRef = useRef<BoardPress | null>(null)
  const pausedRef = useRef(false)
  /**
   * `/stop`：世界冻结，但不锁界面（仍可建造 / 升级 / 装配）。
   * 和 paused 分开：ESC 的暂停弹窗与 stop 互不影响，两个都开时以弹窗为准。
   */
  const stoppedRef = useRef(false)
  const speedRef = useRef<number>(settings.speed)
  const fpsLimitRef = useRef<Settings['fpsLimit']>(settings.fpsLimit)
  /**
   * T10.0.10b：实时演算开关的即时镜像。
   * 主循环每帧要读最新值；用 ref 才不会等 React 重渲染。
   */
  const realtimeRef = useRef(false)
  /**
   * T7：生长面板开着时的额外减速（0.1 = 正常 1x 的 10%）。
   *
   * 以前是把整个模拟暂停掉，用户觉得"开面板等于按了暂停"，缺了紧迫感。
   * 现在世界还在走，只是慢到十分之一 —— 挑零件的时候潮水确实在涨。
   */
  const LOADOUT_SLOW = 0.1
  const slowRef = useRef(1)
  const overlayPausedRef = useRef(overlayPaused)
  const endedRef = useRef(false)
  const onRunEndRef = useRef(onRunEnd)
  onRunEndRef.current = onRunEnd

  const [snap, setSnap] = useState<Snapshot>(() => makeSnapshot(gameRef.current!))
  type TitlePlayback = { id: number; cue: ScheduleTitleCue }
  const titleId = useRef(0)
  const titleCursor = useRef<{ run: GameState; position: ScheduleTitlePosition | null } | null>(null)
  const [titleQueue, setTitleQueue] = useState<TitlePlayback[]>([])
  const [titlePreview, setTitlePreview] = useState<TitlePlayback | null>(null)
  const finishLiveTitle = useCallback(() => setTitleQueue((queue) => queue.slice(1)), [])
  const finishTitlePreview = useCallback(() => setTitlePreview(null), [])
  const [tidePreview, setTidePreview] = useState<TidePreview | null>(null)
  const [paused, setPausedState] = useState(false)
  const [stopped, setStoppedState] = useState(false)
  /** T5 A2：暂停弹窗（与 paused 同步开合） */
  const [pauseModal, setPauseModalState] = useState(false)
  const pauseModalRef = useRef(false)
  /** T5 B2：放置态（选中的塔；null = 没在放置） */
  const [placingId, setPlacingId] = useState<string | null>(null)
  const placingRef = useRef<string | null>(null)
  /** T11.11.0：放塔态下选好的「模板塔」——放下的塔会立刻套上这套模板 */
  const [templateForPlace, setTemplateForPlace] = useState<LibraryTemplate | null>(null)
  const templateForPlaceRef = useRef<LibraryTemplate | null>(null)
  templateForPlaceRef.current = templateForPlace
  /** T11.11.0：Shift+左键拖动批量放置（此时不再拖动地图） */
  const batchRef = useRef<{ active: boolean; last: { x: number; y: number } | null } | null>(null)
  // 输入状态只在事件里同步更新，渲染不能把它回写成旧值。
  const [speed, setSpeedState] = useState<number>(settings.speed)
  const [selection, setSelection] = useState<Selection | null>(null)
  /** selection 的实时镜像：键盘处理里要读最新值（闭包里拿不到） */
  const selectionRef = useRef<Selection | null>(null)
  selectionRef.current = selection
  /** T6.1：辐射状物品槽面板正在看哪座塔（null = 关着） */
  const [startWithTemplates,setStartWithTemplates] = useState(false)
  const [loadoutTowerId, setLoadoutTowerId] = useState<number | null>(null)
  const loadoutTowerIdRef = useRef<number | null>(null)
  const fillsRef = useRef(new Map<number, FillPlan>())
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  /** 刷怪控制下最后停留的分页：从「岔口」切回来时不用重新点一次 */
  const [lastSub, setLastSub] = useState<'cells' | 'waves' | 'tide'>('cells')
  /**
   * 调试中心窗口的位置与大小（父层持有）。
   *
   * 为什么提到这里：拖动要在"窗口 ↔ 字块"之间**实时**切换
   * （拖到引导条上立刻变小、离开引导条立刻变回窗口），这段状态必须活在
   * 两个组件之外 —— 子组件一卸载，拖动就断了。
   */
  const [panelBox, setPanelBox] = useState<PanelBox>(() => {
    const p = loadPanelPos()
    // 大小永远读回；位置看"记住位置"开关（关了就回默认位置）
    const w = p?.w
    const h = p?.h
    if (!p) return { x: Math.max(0, window.innerWidth - 396), y: 150 }
    const remember = loadPanelPrefs().remember
    return {
      x: remember ? p.x : Math.max(0, window.innerWidth - 396),
      y: remember ? p.y : 150,
      w,
      h,
    }
  })
  /** 调试中心是否收起（收起后入口变成操作条上的一个可拖芯片） */
  const [panelCollapsed, setPanelCollapsed] = useState(() => loadPanelPos()?.collapsed === true)
  /** 属性控制器的开合（由 MapEditorBar 注册）：ESC 排序要在同一处决定，避免两个窗口抢同一下按键 */
  const tuneApiRef = useRef<{ isOpen(): boolean; collapse(): void } | null>(null)
  /** 地图工坊：null 关闭 / 'browse' 浏览 / 'publish' 投稿 */
  const [workshopMode, setWorkshopMode] = useState<'browse' | 'publish' | null>(null)
  const [workshopBundle, setWorkshopBundle] = useState<unknown>(null)
  /** 调试中心的外观设置：透明度 / 缩放 / 是否记住位置 */
  const [panelPrefs, setPanelPrefs] = useState<PanelPrefs>(() => loadPanelPrefs())
  /** 从操作条把面板拖下来时的落点 */
  const [editorUI, setEditorUI] = useState<{
    brush: BrushId
    tileSection: TileSectionId
    tileCursor: number
    errors: string[]
    canFinish: boolean
    canUndo: boolean
    spawns: number[]
    /** 岔口（手绘路线） */
    junctions: Junction[]
    selJunction: number
    selGroup: number
    /** Ctrl 选区正在拉的矩形 */
    sel: { x0: number; y0: number; x1: number; y1: number } | null
    /** T11α-f：纹样笔状态 + 当前草稿的手绘纹样（面板渲染用） */
    patternMode: boolean
    oreArt?: Record<string, number[]>
  } | null>(null)
  /** T11α-e：纹样面板开在哪一格、贴在屏幕哪里 */
  const [orePanel, setOrePanel] = useState<{ cell: number; x: number; y: number } | null>(null)
  const [commandOpen, setCommandOpen] = useState(false)
  const lastCellRef = useRef<{ x: number; y: number } | null>(null)
  const [energyOpen, setEnergyOpen] = useState(false)

  overlayPausedRef.current = overlayPaused

  const setPaused = useCallback((v: boolean) => {
    pausedRef.current = v
    setPausedState(v)
  }, [])

  const setStopped = useCallback((v: boolean) => {
    stoppedRef.current = v
    setStoppedState(v)
  }, [])

  const setSpeed = useCallback((v: number) => {
    speedRef.current = v
    setSpeedState(v)
  }, [])

  /**
   * T10.0.10b：实时演算开关。
   * 打开 = 图编也放行世界；关掉 = 恢复图编冻结与正常漏怪规则。
   * 只改运行时状态，不写盘、不改关卡数据。
   */
  /** 演算开新局（由 reloadRun 注入，避免声明顺序问题） */
  const liveRestartRef = useRef<(() => boolean) | null>(null)

  const setRealtime = useCallback(
    (on: boolean) => {
      const st = gameRef.current
      if (!st) return
      if (!on) {
        st.realtime = false
        realtimeRef.current = false
        setPaused(true)
        setSpeed(Math.min(3, speedRef.current))
        setSnap(makeSnapshot(st))
        return
      }
      // 演算从零开始计：用图编里当前的地图与刷怪方案重开一局，再放行时间轴。
      // （reloadRun 声明在后面，走 ref 拿，避免 deps 里的暂时性死区）
      const restart = liveRestartRef.current
      if (!restart || !restart()) {
        setToast({ id: Date.now() + Math.random(), text: '无法重开本局 · 演算未开始' })
        return
      }
      const fresh = gameRef.current!
      fresh.realtime = true
      realtimeRef.current = true
      // 万一进图编前序锚已经碎了，至少给 1 点，别一开演算就判负
      if (fresh.integrity <= 0) fresh.integrity = 1
      // 演算不等部署：勾选框、Enter 两条入口都必须把时间轴放开
      if (fresh.deployPending) deploy(fresh)
      setPaused(false)
      setSnap(makeSnapshot(fresh))
    },
    [setPaused, setSpeed],
  )

  /** 放置态对应的塔定义 */
  const changePlacing = useCallback((def: TowerDef | null) => {
    const next = def?.id ?? null
    if (placingRef.current === next) return
    placingRef.current = next
    const state = gameRef.current
    viewRef.current.placing = def && state ? { range: towerRange(state, def) } : null
    if (def) setSelection(null)
    setPlacingId(next)
  }, [])

  const exitPlacing = useCallback(() => {
    changePlacing(null)
    setTemplateForPlace(null)
  }, [changePlacing])



  const setPauseModal = useCallback((v: boolean) => {
    pauseModalRef.current = v
    setPauseModalState(v)
  }, [])

  /** 打开暂停弹窗：模拟真的停（pausedRef → false 之后主循环不再推进） */
  const openPause = useCallback(() => {
    play('uiOpen')
    setSelection(null)
    setPaused(true)
    setPauseModal(true)
  }, [setPaused, setPauseModal, setSelection])
  /**
   * 打开暂停但**保留选中**。
   *
   * 用户报过：选中一座塔时按 ESC，塔的信息窗被关掉了 —— 想要的是直接暂停。
   * 选中态是"我正在看这座塔"，按 ESC 不该把它丢掉。
   */
  const openPauseKeepSelection = useCallback(() => {
    play('uiOpen')
    setPaused(true)
    setPauseModal(true)
  }, [setPaused, setPauseModal])
  /** 关弹窗继续；调试模式里仍要保持暂停（编辑时本来就不推进） */
  const closePause = useCallback((playBack = true) => {
    if (playBack) play('back')
    setPauseModal(false)
    setPaused(editRef.current !== null)
  }, [setPaused, setPauseModal])

  const changeSpeedByUser = useCallback((next: number) => {
    const current = speedRef.current
    if (next === current) return
    play('select')
    setSpeed(next)
  }, [setSpeed])

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now() + Math.random(), text })
  }, [])

  /**
   * T11.11.0：把一套模板套到某座塔上。校验、扣费、提示都走 portableFit 那一套，
   * 和「模板库 → 套用」是同一条路径，不另写一份判定。
   */
  const applyTemplateToTower = useCallback((entry: LibraryTemplate, towerId: number, quiet = false): boolean => {
    const st = gameRef.current
    const tower = st?.towers.find((t) => t.id === towerId)
    if (!st || !tower) {
      showToast('这座塔已经不在了')
      return false
    }
    const plan = previewTemplate(st, tower, entry, PARTS6, false)
    if (plan.error) {
      showToast(plan.error)
      return false
    }
    const r = commitTemplate(st, tower, entry, PARTS6, false, plan)
    if (!r.ok) {
      showToast(r.reason)
      return false
    }
    for (const id of plan.targets) fillsRef.current.delete(id)
    setSnap(makeSnapshot(st))
    if (!quiet) showToast(`已套用模板：${entry.snapshot.name}`)
    return true
  }, [showToast])

  /**
   * T11.11.0：Shift+拖动批量放置时的一格。
   * 放不了就**原地停住**（不刷屏、不退出放置态），松手时统一退出。
   */
  const placeBatchCell = useCallback((c: { x: number; y: number }): boolean => {
    const st = gameRef.current
    const placingNow = placingRef.current ? towersRef.current.find((t) => t.id === placingRef.current) : null
    if (!st || !placingNow) return false
    const target = classifyPlaceClick(st, c.x, c.y, placingNow.cost, placingNow.type ?? 'bolt')
    if (target.exit || target.action === 'blocked') return false
    const attempt = tryPlaceTower(st, placingNow, c.x, c.y)
    if (attempt.kind !== 'placed') return false
    const tpl = templateForPlaceRef.current
    if (tpl) {
      const placed = st.towers.find((t) => t.cx === c.x && t.cy === c.y)
      if (placed) applyTemplateToTower(tpl, placed.id, true)
    }
    setSnap(makeSnapshot(st))
    return true
  }, [applyTemplateToTower])

  /** T11.11.0：模板盘确认之后——放塔态就换成模板塔，选中塔就直接套上去 */
  const onTemplateConfirmed = useCallback((entry: LibraryTemplate) => {
    const placingNow = placingId ? towersRef.current.find((t) => t.id === placingId) : null
    if (placingNow) {
      setTemplateForPlace(entry)
      showToast(`模板塔：${entry.snapshot.name} · 左键放下，Shift+拖动可连放`)
      return
    }
    const sel = selectionRef.current
    if (sel && sel.kind === 'tower') {
      const tower = gameRef.current?.towers.find((t) => t.cx === sel.x && t.cy === sel.y)
      if (tower) {
        applyTemplateToTower(entry, tower.id)
        return
      }
    }
    showToast('先选一座塔，或按数字键进放塔模式，再长按 T 用模板盘')
  }, [applyTemplateToTower, placingId, showToast])

  /**
   * 图编里 Enter 的两种作用：没演算就开始，正在演算就结束。
   * 开始 = 放开世界 + 收回两个控制窗口；结束 = 停表、退回编辑布局。
   */
  const toggleLiveRun = useCallback(() => {
    const st = gameRef.current
    if (!editRef.current || !st) return
    if (realtimeRef.current) {
      setRealtime(false)
      showToast('演算结束 · 回到图编')
      return
    }
    // 演算不等部署：还没按过「部署完毕」也直接把时间轴放开，否则一波熵体都不会出生。
    if (st.deployPending && st.phase === 'running') {
      deploy(st)
      setSnap(makeSnapshot(st))
    }
    setRealtime(true)
    play('uiOpen')
    showToast('实时演算 · 空格暂停 · Enter 结束')
  }, [setRealtime, showToast])

  /**
   * T5 G5：换属性覆盖层。
   * 改动即写入存档；序锚上限立刻生效，敌属性只影响之后出生的熵体。
   */
  const changeBalance = useCallback((next: BalanceConfig) => {
    const state = gameRef.current!
    const prev = balanceRef.current
    balanceRef.current = next
    setBalanceState(next)
    setBalance(state, next)

    const prevMax = prev.globals?.anchorMax
    const nextMax = next.globals?.anchorMax
    if (nextMax !== prevMax) {
      setAnchorMax(state, nextMax ?? state.cfg.region.integrity)
      setSnap(makeSnapshot(state))
    }

    if (getRole() === 'developer') persistBalance(next)
  }, [])

  /**
   * 刷怪方案改动：立刻更新内存和存档。
   *
   * 以前只在按「完成」时才存盘 —— 改了一半切关卡 / 关页面就全丢了。
   * 现在和地图草稿、属性覆盖层一样，改一下就存。
   */
  const changePlan = useCallback((next: SpawnPlan) => {
    spawnPlanRef.current = next
    setSpawnPlan(next)
    saveSpawnPlan(levelId, next)
  }, [levelId])

  /** 每秒落盘；离开调试前再补一次，最后一笔不用等定时器。 */
  const saveAllEdits = useCallback(() => {
    const edit = editRef.current
    const plan = spawnPlanRef.current
    const saved: string[] = []
    const failed: string[] = []
    if (edit) (saveDraft(levelId, edit.draft) ? saved : failed).push('地图')
    const schedule = scheduleDraftRef.current
    if (edit && schedule) (saveSchedule(levelId, schedule).ok ? saved : failed).push('排程')
    if (edit && plan) (saveSpawnPlan(levelId, plan) ? saved : failed).push('刷怪')
    if (getRole() === 'developer') {
      ;(persistBalance(balanceRef.current) ? saved : failed).push('属性')
      ;(persistTunables(getRuntimeTunables(), false) ? saved : failed).push('控制器属性')
    }
    if (failed.length && !editSaveErrorRef.current) {
      showToast(`无法保存调试数据：${failed.join('、')} · 请先导出备份`)
    }
    editSaveErrorRef.current = failed.length > 0
    return { saved, failed }
  }, [levelId, showToast])

  const editingForAutosave = editorUI !== null
  useEffect(() => {
    if (!editingForAutosave) return
    const timer = window.setInterval(() => {
      if (editRef.current) saveAllEdits()
    }, 1000)
    return () => window.clearInterval(timer)
  }, [editingForAutosave, saveAllEdits])

  // ---------------------------------------------------------- 调试中心窗口

  /** 拖动会话：'window' = 拖着窗口，'chip' = 拖着引导条里的字块 */
  const panelDragRef = useRef<{
    kind: 'window' | 'chip'
    /** 鼠标相对窗口左上角的偏移 */
    offX: number
    offY: number
    moved: boolean
  } | null>(null)
  const panelBoxRef = useRef(panelBox)
  panelBoxRef.current = panelBox
  /** 窗口尺寸变化的防抖落盘 */
  const panelSaveTimerRef = useRef<number | null>(null)

  /** 顶部引导条（"撤销 / 全图"那一行）的下沿 */
  const panelBarBottom = (): number => {
    const bar = document.querySelector('.g-editor-row')
    return bar ? bar.getBoundingClientRect().bottom : 56
  }

  /**
   * 记住窗口状态。
   *
   * 透明度 / 缩放 / 窗口大小**永远**记（用户要求"下次打开自动导入"）；
   * 只有**位置**受"记住位置"开关控制 —— 位置是个人习惯，大小是使用需要。
   */
  const persistPanel = useCallback((): void => {
    const b = panelBoxRef.current
    const x = panelPrefs.remember ? Math.round(b.x) : Math.max(0, window.innerWidth - 396)
    const y = panelPrefs.remember ? Math.round(b.y) : 150
    savePanelPos({ x, y, w: b.w, h: b.h, collapsed: panelCollapsed })
  }, [panelPrefs.remember, panelCollapsed])

  /**
   * 开始拖动（窗口标题栏 / 引导条里的字块都走这里）。
   *
   * 关键：**拖动过程中形态实时切换**，不用松手：
   *   · 窗口拖到引导条上 → 立刻缩成"调试中心"字块
   *   · 字块拖离引导条   → 立刻变回完整窗口（并且可以自由上下左右拖）
   */
  const startPanelDrag = useCallback((e: PointerEvent, kind: 'window' | 'chip'): void => {
    if (e.button !== 0) return
    const b = panelBoxRef.current
    panelDragRef.current = {
      kind,
      offX: kind === 'window' ? e.clientX - b.x : Math.min(90, (b.w ?? 372) / 2),
      offY: kind === 'window' ? e.clientY - b.y : 14,
      moved: false,
    }
  }, [])

  useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      const d = panelDragRef.current
      if (!d) return
      d.moved = true
      const barBottom = panelBarBottom()
      if (d.kind === 'window') {
        const nx = Math.max(0, Math.min(window.innerWidth - 200, e.clientX - d.offX))
        const ny = Math.max(0, Math.min(window.innerHeight - 60, e.clientY - d.offY))
        // 窗口上沿碰到引导条：立刻缩成字块（不用等松手）
        if (ny <= barBottom) {
          d.kind = 'chip'
          setPanelBox((b) => ({ ...b, x: nx, y: ny }))
          setPanelCollapsed(true)
          return
        }
        setPanelBox((b) => ({ ...b, x: nx, y: ny }))
      } else if (e.clientY > barBottom) {
        // 离开引导条：立刻变回完整窗口，接着可以自由拖（上下左右都行）
        d.kind = 'window'
        d.offX = Math.min(90, (panelBoxRef.current.w ?? 372) / 2)
        d.offY = 14
        setPanelCollapsed(false)
        setPanelBox((b) => ({
          ...b,
          x: Math.max(0, Math.min(window.innerWidth - 200, e.clientX - d.offX)),
          y: Math.max(0, Math.min(window.innerHeight - 60, e.clientY - d.offY)),
        }))
      }
    }
    const onUp = (): void => {
      const d = panelDragRef.current
      panelDragRef.current = null
      if (d && d.kind === 'chip' && !d.moved) {
        // 只是点了一下字块 → 原地展开窗口
        setPanelCollapsed(false)
      }
      persistPanel()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [persistPanel])

  /** 收起 / 展开：改完立刻记盘 */
  const setPanelCollapsedAndSave = useCallback(
    (v: boolean) => {
      setPanelCollapsed(v)
      const b = panelBoxRef.current
      const x = panelPrefs.remember ? Math.round(b.x) : Math.max(0, window.innerWidth - 396)
      const y = panelPrefs.remember ? Math.round(b.y) : 150
      savePanelPos({ x, y, w: b.w, h: b.h, collapsed: v })
    },
    [panelPrefs.remember],
  )

  /**
   * 窗口位置/大小变化。
   *
   * 不在这里存盘 —— 拖动/缩放过程中每帧都写 localStorage 太浪费。
   * 统一由拖动会话结束时（pointerup）落盘，见 `persistPanel`。
   */
  /**
   * 窗口位置/大小变化。
   *
   * 不在每帧都写 localStorage（拖动时每帧都写太浪费），
   * 而是 300ms 防抖落盘 —— 改完尺寸松手就一定存下来了。
   */
  const updatePanelBox = useCallback((patch: Partial<PanelBox>) => {
    // 同步算好再 setState：ref 要立刻更新（存盘时读的是它）
    const next = { ...panelBoxRef.current, ...patch }
    panelBoxRef.current = next
    setPanelBox(next)
    if (panelSaveTimerRef.current !== null) window.clearTimeout(panelSaveTimerRef.current)
    panelSaveTimerRef.current = window.setTimeout(() => {
      panelSaveTimerRef.current = null
      persistPanel()
    }, 300)
  }, [persistPanel])

  /** 外观设置变化：立刻记盘 */
  const updatePanelPrefs = useCallback((patch: Partial<PanelPrefs>) => {
    setPanelPrefs((p) => {
      const next = { ...p, ...patch }
      savePanelPrefs(next)
      return next
    })
  }, [])

  const saveAllRef = useRef(saveAllEdits)
  useEffect(() => {
    saveAllRef.current = saveAllEdits
  }, [saveAllEdits])

  /**
   * 退出就自动存档：关标签 / 刷新 / 切到后台 / 离开对局都存一次。
   * 下次进来时 loadSavedDraft / loadSpawnPlan / loadBalance 会自动读回。
   */
  useEffect(() => {
    const flush = (): void => {
      if (editRef.current) saveAllRef.current()
    }
    const onVis = (): void => {
      if (document.visibilityState === 'hidden') flush()
    }
    const saveBeforeReload = (event: Event) => {
      if (editRef.current && saveAllRef.current().failed.length) event.preventDefault()
    }
    window.addEventListener('cunxu:save-before-reload', saveBeforeReload)
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('cunxu:save-before-reload', saveBeforeReload)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', onVis)
      flush()
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = toast.id
    const timer = window.setTimeout(() => {
      setToast((cur) => (cur && cur.id === id ? null : cur))
    }, 2200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    viewRef.current.showGrid = settings.grid
    viewRef.current.showRanges = settings.ranges
  }, [settings.grid, settings.ranges])

  useEffect(() => {
    speedRef.current = settings.speed
    setSpeedState(settings.speed)
  }, [settings.speed])

  useEffect(() => {
    fpsLimitRef.current = settings.fpsLimit
  }, [settings.fpsLimit])

  // 结算层出现时收掉暂停弹窗：两者不该同时挂着
  useEffect(() => {
    if (result && pauseModalRef.current) {
      pauseModalRef.current = false
      setPauseModalState(false)
    }
  }, [result])

  // ---------------------------------------------------------------- 相机

  const contentRect = useCallback(() => {
    const state = gameRef.current!
    const edit = editRef.current
    const tiles = edit ? edit.draft.tiles : state.tiles
    const cols = edit ? edit.draft.cols : state.cols
    const rows = edit ? edit.draft.rows : state.rows
    const b = mapBounds(tiles, cols, rows)
    const c = state.cell
    // 编辑时四周留 6 格：能看到坐标轴与四个象限的标签
    const pad = edit ? 6 : 0
    return {
      left: (b.x0 - pad) * c,
      top: (b.y0 - pad) * c,
      right: (b.x1 + 1 + pad) * c,
      bottom: (b.y1 + 1 + pad) * c,
    }
  }, [])

  const clampCamera = useCallback(
    (vw: number, vh: number) => {
      // 编辑模式下不夹：要能拖到地图外面去铺新地块
      if (editRef.current) return
      const cam = camRef.current
      const r = contentRect()
      const s = cam.scale
      cam.x = Math.min(vw - 40 - r.left * s, Math.max(40 - r.right * s, cam.x))
      cam.y = Math.min(vh - 40 - r.top * s, Math.max(40 - r.bottom * s, cam.y))
    },
    [contentRect],
  )

  const fitCamera = useCallback(
    (vw: number, vh: number) => {
      const r = contentRect()
      const w = Math.max(1, r.right - r.left)
      const h = Math.max(1, r.bottom - r.top)
      const scale = Math.min(vw / w, vh / h)
      if (!Number.isFinite(scale) || scale <= 0) return
      const cam = camRef.current
      cam.scale = scale
      cam.x = (vw - w * scale) / 2 - r.left * scale
      cam.y = (vh - h * scale) / 2 - r.top * scale
      clampCamera(vw, vh)
    },
    [clampCamera, contentRect],
  )

  const zoomAt = useCallback(
    (sx: number, sy: number, factor: number) => {
      const cam = camRef.current
      const next = cam.scale * factor
      if (!Number.isFinite(next) || next <= 0 || next === cam.scale) return
      const wx = (sx - cam.x) / cam.scale
      const wy = (sy - cam.y) / cam.scale
      const x = sx - wx * next
      const y = sy - wy * next
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      cam.x = x
      cam.y = y
      cam.scale = next
      const vp = rendererRef.current?.viewport
      if (vp) clampCamera(vp.w, vp.h)
    },
    [changePlan, clampCamera],
  )

  // 渲染 + 规则主循环
  useEffect(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    const board = boardRef.current
    if (!canvas || !stage || !board) return

    const renderer = new Renderer(canvas)
    rendererRef.current = renderer

    const fit = () => {
      // 用 stage 的**内容盒**：右侧要给塔引导条留一条不挡战场的空带
      // （之前直接用 getBoundingClientRect 会把 padding 也算进棋盘，右边会溢出）
      const cs = window.getComputedStyle(stage)
      const w = Math.max(
        1,
        Math.floor(stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)),
      )
      const h = Math.max(
        1,
        Math.floor(stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)),
      )
      board.style.width = `${w}px`
      board.style.height = `${h}px`
      // 以 canvas 的实际 CSS 尺寸为准：stage 有 padding、board 有边框，
      // 用 stage 尺寸会得到一个比画面大一圈的视口，缩放/点击会越远越偏。
      const cr = canvas.getBoundingClientRect()
      const cw = Math.max(1, Math.floor(cr.width))
      const ch = Math.max(1, Math.floor(cr.height))
      renderer.resize(cw, ch, window.devicePixelRatio || 1)
      if (!camInitRef.current) {
        camInitRef.current = true
        fitCamera(cw, ch)
      } else {
        clampCamera(cw, ch)
      }
    }
    const ro = new ResizeObserver(fit)
    ro.observe(stage)
    fit()

    let raf = 0
    let timer = 0
    const frameChannel = new MessageChannel()
    let lastFrame = performance.now()
    let frameDeadline = lastFrame
    let scheduledLimit: typeof fpsLimitRef.current = 0
    let acc = 0
    let lastPublish = 0
    let fpsStart: number | null = null
    let fpsFrames = 0

    const resetFps = () => {
      fpsStart = null
      fpsFrames = 0
      if (fpsRef.current) fpsRef.current.textContent = '—'
    }
    document.addEventListener('visibilitychange', resetFps)

    const scheduleNext = () => {
      const limit = fpsLimitRef.current
      if (document.hidden) {
        scheduledLimit = 0
        raf = requestAnimationFrame(loop)
      } else if (limit === 0) {
        scheduledLimit = 0
        frameChannel.port2.postMessage(0)
      } else {
        const now = performance.now()
        if (scheduledLimit !== limit) frameDeadline = lastFrame
        scheduledLimit = limit
        frameDeadline = nextFrameDeadline(frameDeadline, lastFrame, limit)
        const delay = frameDeadline - now
        if (delay <= 0) frameChannel.port2.postMessage(0)
        else timer = window.setTimeout(() => loop(performance.now()), delay)
      }
    }
    frameChannel.port1.onmessage = () => loop(performance.now())

    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000))
      lastFrame = now
      const state = gameRef.current!
      const editing = editRef.current !== null
      // T10.0.10b：实时演算开着时，图编也放行模拟（不再被 editing / 编辑暂停冻住）。
      const live = realtimeRef.current
      acc = runFrame(state, {
        // 演算时默认不停，但「停止」按钮按下的暂停要生效（否则停不住）
        paused: pausedRef.current,
        overlayPaused: overlayPausedRef.current,
        editing: live && !pausedRef.current ? false : editing,
        stopped: stoppedRef.current,
        speed: speedRef.current * slowRef.current,
        dt,
        acc,
      }).acc

      const titleRunChanged = titleCursor.current?.run !== state
      const previous = titleRunChanged ? null : titleCursor.current!.position
      if (editing || state.phase !== 'running' || !state.schedule) {
        if (titleRunChanged || previous) {
          titleCursor.current = { run: state, position: null }
          setTitleQueue([])
        }
      } else {
        const position = scheduleTitlePosition(state)
        if (!previous || previous.day !== position.day || previous.tide !== position.tide) {
          titleCursor.current = { run: state, position }
          const cues = scheduleTitlesAt(state, position, previous).map((cue) => ({ id: ++titleId.current, cue }))
          const firstTide = previous?.day === position.day && previous.tide === -1
          if (titleRunChanged || previous?.day !== position.day) setTitleQueue(cues)
          else if (cues.length) {
            // 如果玩家马上完成部署，让当天标题先播完；其他潮标题在切潮时直接出现。
            setTitleQueue((queue) => firstTide && queue[0]?.cue.scope === 'day' ? [queue[0], ...cues] : cues)
          }
        }
      }

      if (!editing && !overlayPausedRef.current) {
        for (const [id, plan] of fillsRef.current) {
          if (plan.run !== state || state.phase !== 'running' || !state.towers.includes(plan.tower) || plan.tower.structure <= 0) fillsRef.current.delete(id)
          else advanceFill(state, plan, PARTS6)
        }
      }
      // 模拟层攒下的音效提示：这一帧发生过什么就播什么（限速在音频层做）
      if (state.sfx.length > 0) {
        const cues = state.sfx.splice(0, state.sfx.length)
        for (const cue of cues) {
          if (cue.kind === 'purchase') play('purchase')
          else if (cue.kind === 'upgrade' || cue.kind === 'sell' || cue.kind === 'sellAll') play('confirm')
        }
        playCues(cues.filter(cue => cue.kind !== 'upgrade' && cue.kind !== 'sell' && cue.kind !== 'sellAll' && cue.kind !== 'purchase'))
      }

      if ((state.phase === 'won' || state.phase === 'lost') && !endedRef.current) {
        endedRef.current = true
        setSelection(null)
        // 面板开着的时候世界还在走（0.1 倍速），完全可能就在面板里打完这一局：
        // 结算层必须露出来，别被生长面板压住
        if (loadoutTowerIdRef.current !== null) {
          loadoutTowerIdRef.current = null
          setLoadoutTowerId(null)
          slowRef.current = 1
        }
        playEnd(state.phase === 'won')
        if (editRef.current) {
          // 图编/演算里不弹结算画面：停在最后一帧，等人自己决定继续还是结束演算
          setPaused(true)
          showToast(state.phase === 'won' ? '演算结束 · 序锚守住了（已暂停）' : '演算结束 · 序锚碎了（已暂停）')
        } else {
          onRunEndRef.current(state)
        }
      }

      const view = viewRef.current
      view.camera = camRef.current
      view.hover = hoverRef.current
      view.debugPath = debugPathRef.current
      const placingNow = placingRef.current ? towersRef.current.find((t) => t.id === placingRef.current) : null
      view.placing = placingNow ? { range: towerRange(state, placingNow) } : null
      const edit = editRef.current
      if (edit) {
        view.editor = {
          active: true,
          ghost: edit.ghost,
          valid: edit.valid,
          surface: edit.surface,
          junctions: (edit.draft.junctions ?? []).map((j) => ({
            id: j.id,
            groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })),
          })),
          selJunction: edit.draft.selJunction ?? -1,
          selGroup: edit.draft.selGroup ?? -1,
          errorSpawns: edit.errorSpawns,
          anchor: edit.anchor,
          blocks: blocksOnRef.current,
          ox: edit.draft.ox ?? 0,
          oy: edit.draft.oy ?? 0,
          oreArt: edit.draft.oreArt,
        }
        const draft = edit.draft
        const preview: GameState = {
          ...state,
          cols: draft.cols,
          rows: draft.rows,
          tiles: draft.tiles,
          dirt: draft.dirt,
          spawns: draft.spawns,
          anchorCell: draft.anchorCell >= 0 ? draft.anchorCell : 0,
          anchor: cellCenterOf(draft.anchorCell >= 0 ? draft.anchorCell : 0, draft.cols, state.cell),
          towers: state.towers,
        }
        renderer.draw(preview, view, now)
      } else {
        view.editor = null
        renderer.draw(state, view, now)
      }
      // Count drawn frames against wall time, not fixed simulation ticks or game speed.
      if (!document.hidden) {
        if (fpsStart === null) fpsStart = now
        else if (++fpsFrames && now - fpsStart >= 250) {
          const text = String(Math.round(fpsFrames * 1000 / (now - fpsStart)))
          const target = fpsRef.current
          if (target && target.textContent !== text) target.textContent = text
          fpsStart = now
          fpsFrames = 0
        }
      }
      if (now - lastPublish > 100) {
        lastPublish = now
        setSnap(makeSnapshot(state))
      }
      scheduleNext()
    }
    scheduleNext()

    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      frameChannel.port1.close()
      frameChannel.port2.close()
      document.removeEventListener('visibilitychange', resetFps)
      ro.disconnect()
      renderer.releaseBodyAtlas()
      rendererRef.current = null
    }
  }, [clampCamera, fitCamera])

  // 滚轮缩放
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015))
      const edit = editRef.current
      const game = gameRef.current
      if (edit && game) {
        const camera = camRef.current
        const cell = game.cell * camera.scale
        edit.ghost = { x: Math.floor((sx - camera.x) / cell), y: Math.floor((sy - camera.y) / cell) }
      }
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // ---------------------------------------------------------------- 坐标

  const eventWorld = useCallback((e: ReactPointerEvent<HTMLCanvasElement>, clientX = e.clientX, clientY = e.clientY) => {
    const state = gameRef.current!
    const rect = e.currentTarget.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    const cam = camRef.current
    const wx = (sx - cam.x) / cam.scale
    const wy = (sy - cam.y) / cam.scale
    const x = Math.floor(wx / state.cell)
    const y = Math.floor(wy / state.cell)
    if (x >= 0 && y >= 0 && x < state.cols && y < state.rows) {
      lastCellRef.current = { x, y }
      hoverRef.current = { ...hoverRef.current, cell: { x, y } }
    } else {
      hoverRef.current = { ...hoverRef.current, cell: null }
    }
    return { sx, sy, wx, wy, x, y }
  }, [])

  /** 编辑器里按 X 覆盖塔 = 真把它删掉，之后同一格不用再按 X */
  const deleteTowerForEdit = useCallback((edit: EditSession, tower: Tower): void => {
    const state = gameRef.current!
    removeTowerFromBoard(state, tower)
    if (tower.cx + (edit.draft.ox ?? 0) === state.cfg.region.initialTower[0]
      && tower.cy + (edit.draft.oy ?? 0) === state.cfg.region.initialTower[1]) {
      edit.draft.noInitialTower = true
    }
  }, [])

  const syncEditor = useCallback((changed = true) => {
    const edit = editRef.current
    if (!edit) return
    if (changed) {
      // 地图改动立刻排队落盘，不等每秒的兜底写盘
      window.clearTimeout(draftSaveTimer.current)
      draftSaveTimer.current = window.setTimeout(() => {
        const cur = editRef.current
        if (cur) saveDraft(levelId, cur.draft)
      }, 120)
      const plan = spawnPlanRef.current
      if (plan) {
        const next = pruneSpawnCells(plan, edit.draft)
        if (next !== plan) changePlan(next)
      }
      const v = validateDraft(edit.draft)
      edit.surface = v.surface
      edit.errors = v.errors
      edit.valid = v.ok
      edit.errorSpawns = v.unreachable
    }
    const g = edit.ghost
    const a = edit.anchor
    const ox = edit.draft.ox ?? 0
    const oy = edit.draft.oy ?? 0
    const sel =
      a && g
        ? {
            x0: Math.min(a.x, g.x) + ox,
            y0: Math.min(a.y, g.y) + oy,
            x1: Math.max(a.x, g.x) + ox,
            y1: Math.max(a.y, g.y) + oy,
          }
        : null
    setEditorUI({
      brush: edit.brush,
      tileSection: edit.tileSection,
      tileCursor: edit.tileCursor,
      errors: edit.errors,
      canFinish: edit.valid,
      canUndo: edit.history.length > 0,
      spawns: [...edit.draft.spawns],
      junctions: (edit.draft.junctions ?? []).map((j) => ({
        id: j.id,
        groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })),
      })),
      selJunction: edit.draft.selJunction ?? -1,
      selGroup: edit.draft.selGroup ?? -1,
      sel,
      patternMode: edit.patternMode,
      oreArt: cloneOreArt(edit.draft.oreArt),
    })
  }, [changePlan, levelId])

  /**
   * 地图长网格之后，一次性把三样东西对齐：
   *   1. 对局状态（怪物 / 塔 / 序锚 / 路径 / 岔口的下标与坐标）
   *   2. 刷怪方案（组里的格子下标）
   *   3. 相机（往左/上长的时候补偿，画面别跳）
   *
   * 少做任何一步，都会出现"怪物整体位移 / 岔口坐标全错 / 刷怪格报错"。
   */
  const rebaseAfterGrow = useCallback(
    (edit: EditSession, state: GameState, grow: GrowResult, oldCols: number, oldRows: number) => {
      const left = grow.left
      const top = grow.top
      const cols = edit.draft.cols
      const rows = edit.draft.rows
      if (cols === oldCols && rows === oldRows) return
      shiftStateForGrow(state, { left, top, oldCols, newCols: cols, newRows: rows })
      rebuildField(state)
      const plan = spawnPlanRef.current
      if (plan) {
        const next = growPlan(plan, { left, top, oldCols, newCols: cols, newRows: rows })
        if (next !== plan) changePlan(next)
      }
      if (left || top) {
        const cam = camRef.current
        cam.x -= left * state.cell * cam.scale
        cam.y -= top * state.cell * cam.scale
        const vp = rendererRef.current?.viewport
        if (vp) clampCamera(vp.w, vp.h)
      }
    },
    [changePlan, clampCamera],
  )

  /** 每次落笔/填充前存一份，撤销用 */
  const pushHistory = useCallback((edit: EditSession) => {
    edit.history.push(snapshotDraft(edit.draft, spawnPlanRef.current))
  }, [])

  /** 改草稿的通用入口：先存历史，再改，再刷新界面 */
  const withDraft = useCallback(
    (fn: (d: MapDraft) => void) => {
      const edit = editRef.current
      if (!edit) return
      pushHistory(edit)
      fn(edit.draft)
      syncEditor()
    },
    [pushHistory, syncEditor],
  )

  const undoEdit = useCallback(() => {
    const edit = editRef.current
    if (!edit || edit.history.length === 0) return
    const snap = edit.history.pop()!
    restoreDraft(edit.draft, snap)
    if (snap.spawnPlan) changePlan(snap.spawnPlan)
    edit.anchor = null
    syncEditor()
    showToast('已撤销')
  }, [changePlan, showToast, syncEditor])

  /** T11α-e · 点矿格：面板贴在格子右边（放不下就贴左边） */
  const openOrePanel = useCallback((cell: number) => {
    const state = gameRef.current
    const canvas = canvasRef.current
    if (!state || !canvas) return
    const rect = canvas.getBoundingClientRect()
    const cam = camRef.current
    const cx = cell % state.cols
    const cy = Math.floor(cell / state.cols)
    const cellW = state.cell * cam.scale
    const left = rect.left + cam.x + cx * cellW
    const top = rect.top + cam.y + cy * cellW
    const W = 232
    const H = 300
    let x = left + cellW + 10
    if (x + W > window.innerWidth - 8) x = left - W - 10
    if (x < 8) x = Math.max(8, Math.min(window.innerWidth - W - 8, left))
    const y = Math.max(8, Math.min(window.innerHeight - H - 8, top))
    setOrePanel({ cell, x, y })
  }, [])

  // ---------------------------------------------------------------- 指针

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const edit = editRef.current
      if (edit) {
        // 平移只留：中键拖动 / Shift+左键拖动（空格已解绑）
        const pan = e.button === 1 || (e.button === 0 && e.shiftKey)
        // 演算中只许看：平移照旧，笔刷一律不落地，免得一边跑一边把地图改了
        if (realtimeRef.current) {
          if (pan) {
            dragRef.current = beginBoardPress(e, false)
            e.currentTarget.setPointerCapture(e.pointerId)
          } else {
            showToast('演算中不改地图 · 先结束演算')
          }
          return
        }
        if (pan) {
          dragRef.current = beginBoardPress(e, false)
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }

        // T11α-e：纹样笔 —— 只认矿格。点别的格子 / 右键 = 关面板，
        // 地块笔刷完全不走（避免"想点开面板却刷掉一格"）。
        if (edit.patternMode) {
          const c = eventWorld(e)
          if (e.button === 0) {
            const inside = c.x >= 0 && c.y >= 0 && c.x < edit.draft.cols && c.y < edit.draft.rows
            const cell = inside ? c.y * edit.draft.cols + c.x : -1
            const tile = cell >= 0 ? edit.draft.tiles[cell] : -1
            if (tile === TILE_ORE || tile === TILE_VEIN) openOrePanel(cell)
            else setOrePanel(null)
          } else if (e.button === 2) {
            setOrePanel(null)
          }
          return
        }

        // Ctrl + 左/右键：选区。第一下记角，第二下填矩形，点回原点取消。
        if (e.ctrlKey && (e.button === 0 || e.button === 2)) {
          const c = eventWorld(e)
          let changed = false
          if (!edit.anchor) {
            edit.anchor = { x: c.x, y: c.y }
            edit.ghost = { x: c.x, y: c.y }
          } else if (edit.anchor.x === c.x && edit.anchor.y === c.y) {
            edit.anchor = null
          } else {
            const ax = edit.anchor.x
            const ay = edit.anchor.y
            const x0 = Math.min(ax, c.x)
            const x1 = Math.max(ax, c.x)
            const y0 = Math.min(ay, c.y)
            const y1 = Math.max(ay, c.y)
            const erase = e.button === 2
            const state = gameRef.current!
            pushHistory(edit)
            const { cols, rows } = edit.draft
            let shift = { left: 0, top: 0, right: 0, bottom: 0 }
            try {
              if (erase || edit.brush !== 6) shift = ensureBounds(edit.draft, x1, y1, x0, y0)
            } catch (error) {
              if (!(error instanceof RangeError)) throw error
              edit.history.pop()
              showToast('系统内存不足，未填充；原地图保留')
              return
            }
            rebaseAfterGrow(edit, state, shift, cols, rows)
            for (let yy = Math.max(0, y0 + shift.top); yy <= Math.min(edit.draft.rows - 1, y1 + shift.top); yy++) {
              for (let xx = Math.max(0, x0 + shift.left); xx <= Math.min(edit.draft.cols - 1, x1 + shift.left); xx++) {
                const tower = towerAtCell(state, xx, yy)
                if (tower) {
                  if (!xHeldRef.current) continue
                  deleteTowerForEdit(edit, tower)
                }
                applyBrush(edit.draft, xx, yy, edit.brush, erase)
              }
            }
            edit.anchor = null
            edit.ghost = { x: c.x + shift.left, y: c.y + shift.top }
            changed = true
            showToast(`已填充 ${x1 - x0 + 1} × ${y1 - y0 + 1}`)
          }
          syncEditor(changed)
          e.currentTarget.setPointerCapture(e.pointerId)
          return
        }

        if (e.button === 0 || e.button === 2) {
          const c = eventWorld(e)
          const erase = e.button === 2
          const state = gameRef.current!
          const tower = towerAtCell(state, c.x, c.y)
          if (tower && !xHeldRef.current) {
            showToast('塔占着这格 · 按住 X 覆盖')
            return
          }
          if (tower) deleteTowerForEdit(edit, tower)
          pushHistory(edit)
          const oldCols = edit.draft.cols
          const oldRows = edit.draft.rows
          const grow = applyBrush(edit.draft, c.x, c.y, edit.brush, erase)
          rebaseAfterGrow(edit, state, grow, oldCols, oldRows)
          // 岔口笔刷点两下即可，若进入拖拽会反复开关，所以不设 stroke
          edit.stroke = edit.brush === 8 ? null : { last: { x: c.x, y: c.y }, erase }
          edit.ghost = { x: c.x + grow.left, y: c.y + grow.top }
          syncEditor()
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        return
      }

      // T5 B2：放置态下右键 = 取消放置（不弹浏览器菜单）
      if (e.button === 2 && placingRef.current) {
        e.preventDefault()
        exitPlacing()
        return
      }

      // T11.11.0：放塔态 + Shift + 左键 = 批量放置（拖动时**不平移地图**，松手才退出放置）
      if (placingRef.current && e.button === 0 && e.shiftKey && gameRef.current?.phase === 'running') {
        e.preventDefault()
        const start = eventWorld(e)
        batchRef.current = { active: true, last: start }
        placeBatchCell(start)
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }

      dragRef.current = beginBoardPress(e, e.button === 0 && placingRef.current !== null)
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    [deleteTowerForEdit, eventWorld, exitPlacing, openOrePanel, pushHistory, rebaseAfterGrow, showToast, syncEditor],
  )

  const updateHover = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = gameRef.current!
    const c = eventWorld(e)
    if (c.x < 0 || c.y < 0 || c.x >= state.cols || c.y >= state.rows) {
      hoverRef.current = { cell: null, ok: false, reason: '' }
      return
    }
    const occupied = towerAtCell(state, c.x, c.y) !== null
    const anchorX = state.anchorCell % state.cols
    const anchorY = Math.floor(state.anchorCell / state.cols)
    if (occupied || (c.x === anchorX && c.y === anchorY)) {
      hoverRef.current = { cell: { x: c.x, y: c.y }, ok: true, reason: '' }
      return
    }
    const placingNow = towersRef.current.find(t => t.id === placingRef.current)
    const check = buildCheck(state, c.x, c.y, placingNow?.cost, placingNow?.type ?? 'bolt')
    hoverRef.current = { cell: { x: c.x, y: c.y }, ok: check.ok, reason: check.reason }
  }, [eventWorld])

  const panBoard = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const delta = dragDelta(drag, e)
    if (!delta) return
    camRef.current.x += delta.x
    camRef.current.y += delta.y
    const vp = rendererRef.current?.viewport
    if (vp) clampCamera(vp.w, vp.h)
    e.currentTarget.style.cursor = 'grabbing'
  }, [clampCamera])

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      // 批量放置拖动：沿路径逐格放，绝不落到平移分支
      const batch = batchRef.current
      if (batch?.active) {
        const c = eventWorld(e)
        const last = batch.last
        if (!last || last.x !== c.x || last.y !== c.y) {
          for (const cell of lineCells(last?.x ?? c.x, last?.y ?? c.y, c.x, c.y)) placeBatchCell(cell)
          batch.last = c
        }
        return
      }
      const edit = editRef.current
      if (edit) {
        const c = eventWorld(e)
        edit.ghost = { x: c.x, y: c.y }
        if (edit.stroke) {
          const state = gameRef.current!
          let shiftX = 0
          let shiftY = 0
          for (const p of lineCells(edit.stroke.last.x, edit.stroke.last.y, c.x, c.y)) {
            const px = p.x + shiftX
            const py = p.y + shiftY
            const tower = towerAtCell(state, px, py)
            if (tower) {
              if (!xHeldRef.current) continue
              deleteTowerForEdit(edit, tower)
            }
            const oldCols = edit.draft.cols
            const oldRows = edit.draft.rows
            const grow = applyBrush(edit.draft, px, py, edit.brush, edit.stroke.erase)
            if (grow.left || grow.top) {
              shiftX += grow.left
              shiftY += grow.top
            }
            rebaseAfterGrow(edit, state, grow, oldCols, oldRows)
          }
          edit.stroke.last = { x: c.x + shiftX, y: c.y + shiftY }
          edit.ghost = { x: c.x + shiftX, y: c.y + shiftY }
          syncEditor()
        }
        // 选区待第二点时，拖动也要实时更新预览矩形与宽高
        if (edit.anchor && !edit.stroke) syncEditor(false)
        panBoard(e)
        return
      }

      panBoard(e)
      updateHover(e)
    },
    [deleteTowerForEdit, eventWorld, panBoard, syncEditor, updateHover],
  )

  /**
   * 这次信息窗是不是"放完塔自动弹的"（紧凑 / 右侧 / 半透明）。
   * 手动点选任何对象都会把它关掉 —— 手动要看详情，就该给完整大小。
   */

  const select = useCallback((next: Selection | null) => {
    setSelection((cur) => {
      if (next && cur) {
        const same =
          (next.kind === 'enemy' && cur.kind === 'enemy' && next.id === cur.id) ||
          (next.kind !== 'enemy' && cur.kind === next.kind && cur.x === next.x && cur.y === next.y)
        return same ? null : next
      }
      return next
    })
  }, [])

  /**
   * 点序锚格：**只打开详情，不升级**（2026-11-12 Terry：点序锚应该是看，不是花钱）。
   * 升级入口只有两处：顶栏「锚 Lv↑」按钮 与 R 键。
   *
   * 抽成回调是因为放塔态下点序锚也要走**完全一样**的动作：
   * 先退出放塔，再做这里 —— 顺序反了会把刚打开的详情又关掉。
   */
  const clickAnchor = useCallback(
    (x: number, y: number) => {
      select({ kind: 'anchor', x, y })
    },
    [select],
  )

  const endBoardPress = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const press = dragRef.current
    if (press && press.pointerId !== e.pointerId) return null
    dragRef.current = null
    if (editRef.current) editRef.current.stroke = null
    e.currentTarget.style.cursor = 'crosshair'
    return press
  }, [])

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      // 批量放置：松手就退出放置态（与单放一致）
      if (batchRef.current?.active) {
        batchRef.current = null
        exitPlacing()
        return
      }
      const press = endBoardPress(e)
      if (editRef.current || !press || !isBoardClick(press, e)) return
      const state = gameRef.current!
      if (state.phase !== 'running') return
      // 放置以按下时瞄准的格子为准：松手抖过格线也不会落到隔壁。
      const c = press.placing ? eventWorld(e, press.startX, press.startY) : eventWorld(e)
      if (c.x < 0 || c.y < 0 || c.x >= state.cols || c.y >= state.rows) {
        // 放塔是弱模式：点出地图 = 干净退出，不提示、不选中
        if (placingRef.current) exitPlacing()
        else setSelection(null)
        return
      }
      // T5 B2：放置态下左键 = 直接放；
      // T9.9.1：点序锚 / 已有塔 / 地图外 → **先退出放置，再执行那个目标原本的动作**
      const placingNow = placingRef.current ? (towersRef.current.find((t) => t.id === placingRef.current) ?? null) : null
      if (placingNow) {
        const target = classifyPlaceClick(state, c.x, c.y, placingNow.cost, placingNow.type ?? 'bolt')
        if (target.exit) {
          exitPlacing()
          if (target.action === 'anchor') clickAnchor(target.x, target.y)
          else if (target.action === 'tower') select({ kind: 'tower', x: target.x, y: target.y })
          // action === 'outside'：什么都不做
          return
        }
        if (target.action === 'blocked') {
          // 墙 / 刷怪点 / 污浊 / 熵体占格 / 序流不足：留在放置态，只说一句
          showToast(target.reason)
          return
        }
        const attempt = tryPlaceTower(state, placingNow, c.x, c.y)
        if (attempt.kind === 'placed') {
          // T11.11.0：模板塔 —— 刚放下的这座立刻套上选好的模板
          const tpl = templateForPlaceRef.current
          if (tpl) {
            const fresh = state.towers.find((t) => t.cx === c.x && t.cy === c.y)
            if (fresh) applyTemplateToTower(tpl, fresh.id, true)
          }
          // 放下就弹出这座塔的信息（紧凑样式，右侧半透明）
          exitPlacing()
          setSelection({ kind: 'tower', x: c.x, y: c.y })
          setSnap(makeSnapshot(state))
        } else if (attempt.kind === 'tower') {
          exitPlacing()
          select({ kind: 'tower', x: c.x, y: c.y })
        } else {
          showToast(attempt.reason)
          if (attempt.exitPlacing) exitPlacing()
        }
        return
      }
      const tower = towerAtCell(state, c.x, c.y)
      if (tower) {
        select({ kind: 'tower', x: c.x, y: c.y })
        return
      }
      const anchorX = state.anchorCell % state.cols
      const anchorY = Math.floor(state.anchorCell / state.cols)
      if (c.x === anchorX && c.y === anchorY) {
        // T9.9.0：点序锚格 = 升序锚（与顶栏按钮 / R 同一个入口）
        clickAnchor(c.x, c.y)
        return
      }
      let best: { id: number; d: number } | null = null
      for (const en of state.enemies) {
        const d = Math.hypot(en.x - c.wx, en.y - c.wy)
        if (d <= en.radius + 8 && (!best || d < best.d)) best = { id: en.id, d }
      }
      if (best) {
        select({ kind: 'enemy', id: best.id })
        return
      }
      // 点空地：只取消选中，不弹任何信息框（T6.3 删掉地块信息）
      setSelection(null)
    },
    [clickAnchor, endBoardPress, eventWorld, exitPlacing, select, showToast],
  )

  const onPointerLeave = useCallback(() => {
    hoverRef.current = { cell: null, ok: false, reason: '' }
    if (editRef.current) editRef.current.ghost = null
  }, [])

  useEffect(() => {
    if (selection && selection.kind !== 'enemy') {
      viewRef.current.selected = { x: selection.x, y: selection.y }
    } else {
      viewRef.current.selected = null
    }
  }, [selection])

  // ---------------------------------------------------------------- 编辑器

  const enterEditorCore = useCallback(() => {
    if (!TEST_BUILD || !canEditLevel(getRole(), levelId)) return
    const state = gameRef.current!
    if (state.phase !== 'running') {
      showToast('需先进入关卡')
      return
    }
    if (editRef.current) return
    // T10.0.10b：每次进图编都从「实时演算关」开始，规则可预期
    state.realtime = false
    realtimeRef.current = false
    const draft = loadSavedDraft(levelId) ?? draftFromState(state)
    const v = validateDraft(draft)
    const plan =
      spawnPlanRef.current &&
      spawnPlanRef.current.cols === draft.cols &&
      spawnPlanRef.current.rows === draft.rows
        ? pruneSpawnCells(spawnPlanRef.current, draft)
        : defaultPlan(levelId, draft.spawns, draft.cols, draft.rows)
    spawnPlanRef.current = plan
    setSpawnPlan(plan)
    editRef.current = {
      brush: 2,
      tileSection: 'map',
      tileCursor: brushIndexOf('map', 2),
      patternMode: false,
      draft,
      surface: v.surface,
      errorSpawns: v.unreachable,
      errors: v.errors,
      valid: v.ok,
      ghost: null,
      stroke: null,
      anchor: null,
      history: [],
    }
    setEditorUI({
      brush: 2,
      tileSection: 'map',
      tileCursor: brushIndexOf('map', 2),
      errors: v.errors,
      canFinish: v.ok,
      sel: null,
      canUndo: false,
      spawns: [...draft.spawns],
      junctions: (draft.junctions ?? []).map((j) => ({
        id: j.id,
        groups: j.groups.map((g) => ({ cells: [...g.cells], weight: g.weight })),
      })),
      selJunction: draft.selJunction ?? -1,
      selGroup: draft.selGroup ?? -1,
      patternMode: false,
      oreArt: cloneOreArt(draft.oreArt),
    })
    setOrePanel(null)
    setSelection(null)
    setPauseModal(false)
    setPaused(true)
    blocksOnRef.current = false
    window.setTimeout(() => {
      const vp = rendererRef.current?.viewport
      if (vp) fitCamera(vp.w, vp.h)
    }, 60)
    showToast('调试模式 · 左键铺设，右键擦除')
  }, [fitCamera, setPaused, setPauseModal, showToast])

  // T10.5：进出图编也走黑屏过场。守卫留在外面 —— 进不去时别先黑一下再弹提示
  const enterEditor = useCallback(() => {
    if (!TEST_BUILD || !canEditLevel(getRole(), levelId)) return
    const state = gameRef.current
    if (state && state.phase !== 'running') {
      showToast('需先进入关卡')
      return
    }
    if (editRef.current) return
    // 先把世界停在这一瞬，再走过场：图编看到的时间轴、波次、场上敌人
    // 就是玩家按下去那一刻的样子（演算才会另起一局从零开始计）
    setPaused(true)
    fade.run(FADE_LABELS.editor, enterEditorCore)
  }, [fade, enterEditorCore, showToast])

  const fitEditor = useCallback(() => {
    const vp = rendererRef.current?.viewport
    if (vp) fitCamera(vp.w, vp.h)
  }, [fitCamera])

  const reloadRun = useCallback((requireDraft = false, keepEditor = false): boolean => {
    const saved = loadSavedDraft(levelId)
    if (requireDraft && !saved) {
      showToast('未能读回地图 · 请先导出备份')
      return false
    }
    const plan = loadSpawnPlan(levelId)
    const savedBalance = loadBalance()
    loadTunables()
    const cfg = makeConfig(levelId, difficulty)
    gameRef.current = createGame(
      cfg,
      saved ?? undefined,
      plan ? resolvePlan(plan, cfg.level.tide) : undefined,
      savedBalance,
      { deploy: true, unlocks, ...(engineScheduleOptions(levelId, plan) ?? {}) },
    )
    if (saved?.oreArt) gameRef.current.oreArt = cloneOreArt(saved.oreArt)
    fillsRef.current.clear()
    spawnPlanRef.current = plan
    setSpawnPlan(plan)
    scheduleDraftRef.current = null
    setTitlePreview(null)
    balanceRef.current = savedBalance
    setBalanceState(savedBalance)
    endedRef.current = false
    realtimeRef.current = false
    if (!keepEditor) {
      editRef.current = null
      setEditorUI(null)
      setOrePanel(null)
    }
    setSelection(null)
    exitPlacing()
    rendererRef.current?.reset()
    setPaused(false)
    setStopped(false)
    setSpeed(Math.min(3, speedRef.current))
    setSnap(makeSnapshot(gameRef.current))
    window.setTimeout(() => {
      const vp = rendererRef.current?.viewport
      if (vp) fitCamera(vp.w, vp.h)
    }, 60)
    return true
  }, [difficulty, exitPlacing, fitCamera, levelId, setPaused, setSpeed, setStopped, showToast, unlocks])

  /** 演算开新局：写盘当前草稿，再按存档重开，图编状态不动 */
  useEffect(() => {
    liveRestartRef.current = () => {
      const edit = editRef.current
      if (!edit) return false
      saveDraft(levelId, edit.draft)
      return reloadRun(true, true)
    }
  }, [levelId, reloadRun])

  /** 「完成」和 /1 共用：保存、校验、重新读档进关。 */
  const finishEditor = useCallback(() => {
    const edit = editRef.current
    if (!edit || saveAllEdits().failed.length) return
    const v = validateDraft(edit.draft)
    if (!v.ok) {
      showToast(v.errors[0] ?? '地图不合法')
      return
    }
    if (spawnPlanRef.current) {
      const pv = validatePlan(spawnPlanRef.current, edit.draft.spawns)
      if (pv.errors.length > 0) {
        showToast(pv.errors[0])
        return
      }
    }
    fade.run(FADE_LABELS.enter, () => {
      const active = editRef.current
      if (!active) return
      // 完成图编不自动放塔；写进地图，重开和重新进关也遵循同一规则。
      active.draft.noInitialTower = true
      if (!saveAllEdits().failed.length && reloadRun(true)) showToast('已读取最新地图，本局重开')
    })
  }, [fade, reloadRun, saveAllEdits, showToast])

  /**
   * 整图导出：本地图里一切和白板不同的东西 —— 地块、污浊、刷怪点、岔口、
   * 矿脉纹样、序锚与初始塔、外加刷怪方案与天潮波批排程。
   */
  /** 当前草稿的整图包：导出与「投稿工坊」共用同一份 */
  const buildBundle = useCallback(() => {
    const edit = editRef.current
    if (!edit) return null
    const level = findLevel(levelId)
    return {
      format: 'cunxu-map-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      level: {
        id: levelId,
        code: level?.code ?? '',
        name: level?.name ?? '',
        sector: level?.region ?? '',
      },
      draft: JSON.parse(exportDraft(edit.draft)),
      plan: spawnPlanRef.current ? JSON.parse(exportPlan(spawnPlanRef.current)) : null,
      schedule: scheduleDraftRef.current ?? loadSchedule(levelId),
    }
  }, [levelId])

  const exportEditor = useCallback(() => {
    const payload = buildBundle()
    if (!payload) return
    const level = findLevel(levelId)
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `存序无终-${level?.code ?? levelId}-整图.json`
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    showToast('整图已导出 · 地图 / 刷怪 / 排程')
  }, [buildBundle, levelId, showToast])

  /** 整图导入：地图、刷怪方案、排程一起落地，并立刻写盘。 */
  /** 把一份整图包文本落到当前图编（文件导入 / 工坊下载共用） */
  const applyBundleText = useCallback(
    (text: string) => {
          const edit = editRef.current
          if (!edit) return
          let raw: unknown
          try { raw = JSON.parse(text) } catch { showToast('整图 JSON 解析失败'); return }
          const bundle = raw && typeof raw === 'object' && (raw as { format?: string }).format === 'cunxu-map-bundle'
            ? raw as { draft?: unknown; plan?: unknown; schedule?: unknown }
            : null
          const d = parseDraft(JSON.stringify(bundle ? bundle.draft : raw))
          if (!d) {
            showToast('地图数据无效，未导入')
            return
          }
          edit.draft = d
          let brought = ['地图']
          if (bundle?.plan) {
            const p = parsePlan(JSON.stringify(bundle.plan))
            if (p) {
              spawnPlanRef.current = p
              setSpawnPlan(p)
              saveSpawnPlan(levelId, p)
              brought.push('刷怪')
            }
          }
          if (bundle?.schedule) {
            const s = bundle.schedule as ScheduleDef
            scheduleDraftRef.current = s
            if (saveSchedule(levelId, s).ok) brought.push('排程')
          }
          if (!saveDraft(levelId, d)) showToast('地图写盘失败：请检查存储权限')
          syncEditor()
          showToast(`已导入：${brought.join(' / ')}`)
          reloadRun(true)
    },
    [levelId, reloadRun, showToast, syncEditor],
  )

  const importEditor = useCallback(
    (file: File) => {
      file.text().then((text) => applyBundleText(text)).catch(() => showToast('读取文件失败'))
    },
    [applyBundleText, showToast],
  )

  const setBrush = useCallback((brush: BrushId) => {
    const edit = editRef.current
    if (!edit) return
    // 点哪一段的格子 / 哪个数字键，当前段就跟着过去，光标落到那一颗
    const tileSection = sectionOfBrush(brush)
    const tileCursor = Math.max(0, brushIndexOf(tileSection, brush))
    edit.brush = brush
    edit.tileSection = tileSection
    edit.tileCursor = tileCursor
    setEditorUI((ui) => (ui ? { ...ui, brush, tileSection, tileCursor } : ui))
  }, [])

  /** 点上方页签：切到那一段，光标落回第一颗，不动已选中的笔刷 */
  const pickTileSection = useCallback((next: TileSectionId) => {
    const edit = editRef.current
    if (!edit) return
    edit.tileSection = next
    edit.tileCursor = 0
    setEditorUI((ui) => (ui ? { ...ui, tileSection: next, tileCursor: 0 } : ui))
  }, [])

  /** Tab：只切当前段并把角标亮到该段第一颗，不动已选中的笔刷 */
  const switchTileSection = useCallback(() => {
    const edit = editRef.current
    if (!edit) return
    const tileSection: TileSectionId = edit.tileSection === 'map' ? 'play' : 'map'
    edit.tileSection = tileSection
    edit.tileCursor = 0
    setEditorUI((ui) => (ui ? { ...ui, tileSection, tileCursor: 0 } : ui))
  }, [])

  // ---------------------------------------------------------------- 纹样笔（T11α-e）

  /** 开 / 关纹样笔：开着时地块笔刷暂时失效，光标变十字 */
  const togglePatternMode = useCallback(() => {
    const edit = editRef.current
    if (!edit) return
    edit.patternMode = !edit.patternMode
    edit.stroke = null
    if (!edit.patternMode) setOrePanel(null)
    setEditorUI((ui) => (ui ? { ...ui, patternMode: edit.patternMode } : ui))
    showToast(edit.patternMode ? '纹样笔 · 点一格矿产 / 矿脉开始摆' : '纹样笔已退出')
  }, [showToast])

  /** 面板里一次拖动结束 = 一笔，撤销栈只记一次 */
  const commitOreArt = useCallback(
    (next: number[]) => {
      const cell = orePanel?.cell
      if (cell === undefined) return
      withDraft((d) => setOreArtBlocks(d, cell, next))
    },
    [orePanel, withDraft],
  )

  const clearOreArt = useCallback(() => {
    const cell = orePanel?.cell
    if (cell === undefined) return
    withDraft((d) => clearOreArtCell(d, cell))
  }, [orePanel, withDraft])

  const randomOreArt = useCallback(() => {
    const cell = orePanel?.cell
    if (cell === undefined) return
    withDraft((d) =>
      setOreArtBlocks(d, cell, paintOreArtBlocks(draftOreBlocks(d, cell), randomOreArtBlocks(), 1)),
    )
  }, [orePanel, withDraft])

  const copyOreArt = useCallback(() => {
    const edit = editRef.current
    const cell = orePanel?.cell
    if (!edit || cell === undefined) return
    const blocks = draftOreBlocks(edit.draft, cell)
    if (blocks.length === 0) {
      showToast('先画几格再复制')
      return
    }
    const kind = edit.draft.tiles[cell]!
    const name = TILE_LABELS[kind] ?? '同类格'
    withDraft((d) => copyOreArtToKind(d, cell, kind, blocks))
    showToast(`已复制到所有${name}`)
  }, [orePanel, showToast, withDraft])

  // ---------------------------------------------------------------- 命令

  const runCommand = useCallback(
    (raw: string): CommandResult => {
      if (!TEST_BUILD) return { text: '测试命令未开启', error: true }
      const parsed = parseCommand(raw)
      if (parsed.id === undefined) return parsed
      const { id, args, usage } = parsed
      if (!canRunCommand(getRole(), id, args, levelId)) return { text: '当前身份无权执行此指令', error: true }
      const state = gameRef.current!
      const bad = (text = `用法 ${usage}`): CommandResult => ({ text, error: true })
      const done = (result: CommandResult): CommandResult => {
        if (!result.error) setSnap(makeSnapshot(state))
        return result
      }
      const value = args[0] === undefined ? NaN : commandNumber(args[0])
      const withinMap = (x: number, y: number) => Number.isInteger(x) && Number.isInteger(y) &&
        x >= 0 && x < state.cols && y >= 0 && y < state.rows
      const knownEnemy = (type: string) => state.cfg.enemies.some(e => e.id === type)

      switch (id) {
        case 'editor': {
          const editing = !!editRef.current
          if (editing) finishEditor()
          else enterEditor()
          setCommandOpen(false)
          return { text: editing ? '退出调试模式' : '进入调试模式' }
        }
        case 'restart': {
          if (editRef.current) {
            finishEditor()
            setCommandOpen(false)
            return { text: '从调试模式重新进关' }
          }
          return { text: reloadRun() ? '本局已重开' : '读档失败' }
        }
        case 'save': {
          const { saved, failed } = saveAllEdits()
          void flushFiles().then(ok => { if (!ok) showToast(getStorageStatus()) })
          return { text: failed.length ? `未能保存：${failed.join('、')}` : `已提交保存 · ${saved.join(' · ')}` }
        }
        case 'clearLog': return { text: '', clearLog: true }
        case 'stat': return { text: stateSummary(state) }
        case 'anchorStatus': return { text: `序锚 ${hpText(state)}` }
        case 'hp': return Number.isInteger(value) && value >= -1 ? done(setAnchorHp(state, value)) : bad()
        case 'maxhp': return Number.isInteger(value) && value >= -1 ? done(setAnchorMax(state, value)) : bad()
        case 'damage': return Number.isFinite(value) ? done(damageAnchor(state, value)) : bad()
        case 'heal': return done(healAnchor(state))
        case 'hit': return Number.isInteger(value) && value >= 1 ? done(simulateAnchorHits(state, value)) : bad()
        case 'god': {
          const enabled = args[0] === 'on' || (args[0] === undefined && !state.godLevelIgnore)
          setGodMode(state, enabled)
          return done({ text: `神模式${enabled ? '开' : '关'} · ${hpText(state)}` })
        }
        case 'stop': {
          const next = args[0] === undefined ? !stoppedRef.current : args[0] === 'on'
          setStopped(next)
          return { text: next ? '已停止：世界冻结，仍可建造/升级/装配' : '已恢复' }
        }
        case 'time': return Number.isFinite(value) && value >= 0 ? done(setTime(state, value)) : bad()
        case 'tide': {
          if (args[0]) {
            const result = jumpTide(state, args[0])
            return result.error ? bad(result.text.replace('/tide ', '/game time tide ')) : done(result)
          }
          const tide = tideStatus(state)
          return { text: tide ? `${tide.phases[tide.phaseIndex]?.name ?? '—'} · 剩 ${tide.remain.toFixed(1)} 秒` : '本局没有潮汐表' }
        }
        case 'speed': {
          if (!Number.isFinite(value)) return bad()
          const speed = clampSpeed(value)
          changeSpeedByUser(speed)
          return { text: `速度 ×${speed}` }
        }
        case 'pause': {
          const now = !pausedRef.current
          if (now) openPause()
          else closePause()
          return { text: now ? '已暂停' : '继续' }
        }
        case 'freeze': return args[0] === undefined || (Number.isFinite(value) && value >= 0)
          ? done(freezeEnemies(state, args[0] === undefined ? 10 : value)) : bad()
        case 'kill': {
          if (args.length === 2) {
            const x = value, y = commandNumber(args[1])
            if (!withinMap(x, y)) return bad('请填地图内的整数坐标')
            const count = killEnemies(state, { x, y })
            return count > 0 ? done({ text: `删除 (${x}, ${y}) 的 ${count} 个熵体` }) : bad(`(${x}, ${y}) 没有熵体`)
          }
          const type = args[0].toLowerCase()
          if (type === 'all') return done({ text: `全删：删除 ${killEnemies(state)} 个熵体` })
          if (!knownEnemy(type)) return bad(`未知熵体类型 ${type} · 输入 /world enemy list`)
          const count = killEnemies(state, { type })
          return count > 0 ? done({ text: `删除 ${count} 个 ${type}` }) : bad(`场上没有 ${type}`)
        }
        case 'spawn':
        case 'burst': {
          const type = args[0].toLowerCase()
          if (!knownEnemy(type)) return bad(`未知熵体类型 ${type} · 输入 /world enemy list`)
          const isBurst = id === 'burst'
          const count = args[1] === undefined ? (isBurst ? 12 : 1) : commandNumber(args[1])
          if (!Number.isSafeInteger(count) || count < 1) return bad('数量必须是可精确表示的正整数')
          const cell = lastCellRef.current
          if (!cell) return bad('鼠标不在图上')
          const at = cell.y * state.cols + cell.x
          const spawned = isBurst ? burstEnemiesAt(state, type, count, at, 1.6) : spawnEnemiesAt(state, type, count, at)
          return spawned > 0 ? done({ text: `在 (${cell.x}, ${cell.y}) ${isBurst ? '涌出' : '刷了'} ${spawned} 个 ${type}` }) : bad('这一格不能刷怪')
        }
        case 'wave':
        case 'skip': {
          if (id === 'wave' && (!Number.isInteger(value) || value < 1)) return bad()
          const wave = id === 'wave' ? value : state.wavesStarted + 1
          if (!jumpToWave(state, wave)) return bad(id === 'skip' ? '本日没有下一波' : '本日没有这一波')
          return done({ text: `跳到第 ${wave} 波` })
        }
        case 'list': return { text: listEnemies(state) }
        case 'scale': {
          const factor = commandNumber(args[1])
          if (!Number.isFinite(factor) || factor <= 0) return bad('倍率必须是正数')
          const hp = args[0] === 'hp'
          if (state.enemies.some(e => !Number.isFinite((hp ? e.maxHp : e.speed) * factor))) return bad('倍率结果超出数值范围')
          return done(scaleEnemies(state, hp ? factor : 1, hp ? 1 : factor))
        }
        case 'get':
        case 'set':
        case 'add':
        case 'sub':
        case 'mul': return done(editResources(state, id, args))
        case 'stockGet':
        case 'stockSet': return done(editStock(state, id === 'stockSet', args))
        case 'attrGet':
        case 'attrSet':
        case 'attrReset': {
          const op = id === 'attrGet' ? 'get' : id === 'attrSet' ? 'set' : 'reset'
          const result = editAttribute(state, getRuntimeTunables(), op, args)
          if (result.tunables) {
            if (getRole() === 'developer') replaceTunables(result.tunables)
            else setRuntimeTunables(result.tunables)
          }
          if (result.balance) changeBalance(result.balance)
          return { text: result.text, error: result.error }
        }
        case 'dirt': {
          if (args[0] === undefined) return { text: `全场污浊 · 脏格 ${dirtCells(state)}` }
          return value >= 0 && value <= 1 ? done(setDirtAll(state, value)) : bad()
        }
        case 'where': {
          const cell = args.length ? { x: value, y: commandNumber(args[1] ?? '') } : lastCellRef.current
          if (!cell) return bad('鼠标不在图上')
          return withinMap(cell.x, cell.y) ? describeCell(state, cell.x, cell.y) : bad('请填地图内的整数坐标')
        }
        case 'towers': return { text: towersInfo(state) }
        case 'junction': return { text: junctionsInfo(state) }
        case 'breath': {
          triggerBreath(state, true)
          return done({ text: '序锚呼气 · 冲刷（扫完即结算）' })
        }
        case 'path': {
          debugPathRef.current = !debugPathRef.current
          return { text: debugPathRef.current ? '路径线：开' : '路径线：关' }
        }
        case 'result': {
          const won = args[0] === 'win'
          forceEnd(state, won)
          setCommandOpen(false)
          return done({ text: won ? '已判定胜利' : '已判定失败' })
        }
        case 'help': return { text: '/help' }
      }
    },
    [changeBalance, changeSpeedByUser, closePause, difficulty, enterEditor, finishEditor, levelId, openPause, reloadRun, replaceTunables, saveAllEdits, showToast, setPaused, setSpeed, setStopped],
  )

  // ---------------------------------------------------------------- 建造 / 弹窗

  const onUpgrade = useCallback((templates = false) => {
    const st = gameRef.current!
    if (selection && selection.kind === 'tower') {
      const tower = towerAtCell(st, selection.x, selection.y)
      if (tower) {
        setStartWithTemplates(templates)
        loadoutTowerIdRef.current = tower.id
        setLoadoutTowerId(tower.id)
        // 不暂停：把时间压到 10%，玩家能一边挑零件一边看着潮水走
        slowRef.current = LOADOUT_SLOW
        return
      }
    }
    showToast('先点选一座塔')
  }, [selection, showToast])

  const closeLoadout = useCallback(() => {
    loadoutTowerIdRef.current = null
    setLoadoutTowerId(null)
    selectionRef.current = null
    setSelection(null)
    slowRef.current = 1
    // 进面板之前就停着的（调试编辑），关掉面板也别把它解开
    if (editRef.current !== null) setPaused(true)
  }, [setPaused])

  /**
   * 放塔是弱模式：点 HUD / 面板 / 地图外空白也一律退出（不提示）。
   *
   * 画布自己处理格子内的点击；这里只兜住"点到了界面别处"——
   * 塔引导条例外：它是放置态的开关，点同一座要能取消、点别的要能换塔。
   */
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!placingRef.current) return
      const target = e.target
      if (!(target instanceof Element)) return
      if (target.closest('.game-canvas') || target.closest('.tower-strip')) return
      exitPlacing()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [exitPlacing])

  /**
   * T10.1.02：在游戏根节点上屏蔽浏览器自带手势。
   *
   * 拦的是「浏览器行为」，不是「游戏行为」：
   *   · 右键菜单 —— 右键在游戏里是取消放置 / 图编擦除，不能弹菜单；
   *   · Ctrl + 滚轮 / Ctrl + +−0 —— 页面缩放；
   *   · gesturestart / change / end —— Safari / 触控板的双指捏合；
   *   · selectstart / dragstart —— 拖拽选字、图片/链接的浏览器拖影；
   *   · 画布上的横向双指滑动 —— 浏览器前进/后退手势（Chrome 只能拦 wheel，
   *     系统级触控板手势如果没走 wheel 就拦不到，这点在交付里写明）。
   *
   * 输入框 / 文本域 / contenteditable 一律放行：面板里的数字要能正常选中、
   * 复制、拖动光标，不能一刀切。
   */
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const editable = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false
      if (target.closest('input, textarea, select')) return true
      const ce = target.closest('[contenteditable]')
      return !!ce && ce.getAttribute('contenteditable') !== 'false'
    }
    const block = (e: Event): void => {
      if (!editable(e.target)) e.preventDefault()
    }
    const onContext = (e: MouseEvent): void => block(e)
    const onDragStart = (e: DragEvent): void => block(e)
    const onSelectStart = (e: Event): void => block(e)
    const onWheel = (e: WheelEvent): void => {
      if (editable(e.target)) return
      // Ctrl + 滚轮 = 浏览器整页缩放（触控板捏合在 Chrome 里也走这条）
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        return
      }
      // 画布上的横向双指滑动：游戏里没有横向滚轮语义，默认会触发浏览器前进/后退
      if (
        Math.abs(e.deltaX) > Math.abs(e.deltaY) &&
        e.target instanceof Element &&
        e.target.closest('.game-canvas')
      ) {
        e.preventDefault()
      }
    }
    const onGesture = (e: Event): void => {
      if (!editable(e.target)) e.preventDefault()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (editable(e.target)) return
      if (!(e.ctrlKey || e.metaKey)) return
      // Ctrl/Cmd + 加号 / 减号 / 0 = 浏览器缩放。只拦这几个，不碰 Ctrl+S / Ctrl+Z。
      if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0') {
        e.preventDefault()
      }
    }
    root.addEventListener('contextmenu', onContext)
    root.addEventListener('dragstart', onDragStart)
    root.addEventListener('selectstart', onSelectStart)
    root.addEventListener('wheel', onWheel, { passive: false })
    root.addEventListener('gesturestart', onGesture as EventListener, { passive: false })
    root.addEventListener('gesturechange', onGesture as EventListener, { passive: false })
    root.addEventListener('gestureend', onGesture as EventListener, { passive: false })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      root.removeEventListener('contextmenu', onContext)
      root.removeEventListener('dragstart', onDragStart)
      root.removeEventListener('selectstart', onSelectStart)
      root.removeEventListener('wheel', onWheel)
      root.removeEventListener('gesturestart', onGesture as EventListener)
      root.removeEventListener('gesturechange', onGesture as EventListener)
      root.removeEventListener('gestureend', onGesture as EventListener)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  // 部署按钮和回车共用入口。
  const onDeployNow = useCallback(() => {
    const st = gameRef.current
    if (!st?.deployPending || st.phase !== 'running') return
    deploy(st)
    setSnap(makeSnapshot(st))
    showToast(`第 ${st.day} 天 · 开始`)
  }, [showToast])

  useEffect(() => {
    const st = gameRef.current
    if (!st) return
    refreshTowerStats(st)
    setSnap(makeSnapshot(st))
  }, [tune.data])

  // 快捷键
  useEffect(() => {
    let saleTimer: number | undefined
    const cancelSale = () => {
      window.clearTimeout(saleTimer)
      saleTimer = undefined
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const selection = selectionRef.current
      if (e.key === 'Control' && editRef.current) blocksOnRef.current = true
      if (e.key !== 'Shift' && e.code !== 'KeyS') cancelSale()
      if (overlayPausedRef.current || e.defaultPrevented || e.isComposing) return
      // Ctrl/Cmd+S：立刻保存调试改动（浏览器默认的"保存网页"按掉）
      if (canEditLevel(getRole(), levelId) && (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault()
        const { saved, failed } = saveAllEdits()
        void flushFiles().then(ok => showToast(!ok ? getStorageStatus() : failed.length ? `保存失败：${failed.join('、')}` : `已保存 · ${saved.join(' · ')}`))
        return
      }
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) {
        // 输入框里按 ESC 只退出输入（别让数字框吞掉全局的暂停键）
        if (e.key === 'Escape') (target as HTMLInputElement).blur()
        return
      }

      if (e.key === '/' && !commandOpen) {
        e.preventDefault()
        play('uiOpen')
        setCommandOpen(true)
        return
      }
      if (commandOpen) {
        if (e.key === 'Escape') {
          e.stopPropagation()
          play('back')
          setCommandOpen(false)
        }
        return
      }
      if (e.key === 'Escape') {
        // T5 A2：命令条 > 暂停弹窗 > 放置态 > 打开暂停；T6.1 物品槽面板最优先
        e.preventDefault()
        // 图编里展开的窗口（调试中心 / 刷怪控制 / 关卡表）最优先：ESC 只收进引导条
        if (editRef.current && !panelCollapsed) {
          setPanelCollapsedAndSave(true)
          return
        }
        // 其次是最上面的「游戏属性控制器」
        if (editRef.current && tuneApiRef.current?.isOpen()) {
          tuneApiRef.current.collapse()
          return
        }
        if (loadoutTowerIdRef.current !== null) {
          closeLoadout()
          return
        }
        const action = escAction({
          commandOpen: false,
          pauseModal: pauseModalRef.current,
          placing: placingRef.current,
        })
        if (action === 'resume') {
          closePause()
        } else if (selectionRef.current !== null && action !== 'closeCommand') {
          // 选着东西（塔 / 序锚 / 熵体）时按 ESC：**直接暂停**，不丢掉选中
          exitPlacing()
          openPauseKeepSelection()
        } else if (action === 'cancelPlacing') {
          exitPlacing()
        } else if (action === 'openPause') {
          openPause()
        }
        return
      }
      if (pauseModalRef.current) return
      if (loadoutTowerIdRef.current !== null) return
      if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        const st = gameRef.current
        // 图编：Enter 进出演算，演算中空格暂停/继续；其余键位保持原样。
        if (editRef.current) {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (!e.repeat) toggleLiveRun()
            return
          }
          if (e.code === 'Space' && realtimeRef.current) {
            e.preventDefault()
            if (!e.repeat) setPaused(!pausedRef.current)
            return
          }
        }
        if (e.key === 'Enter' && !editRef.current && st?.deployPending) {
          e.preventDefault()
          if (!e.repeat) onDeployNow()
          return
        }
        if (e.code === 'Space' && st?.phase === 'running') {
          e.preventDefault()
          if (!e.repeat) changeSpeedByUser(cycleSpeed(speedRef.current, editRef.current !== null))
          return
        }
        if (e.code === 'KeyS' && !editRef.current && st?.phase === 'running') {
          const selected = selectionRef.current
          const tower = selected?.kind === 'tower' ? towerAtCell(st, selected.x, selected.y) : null
          if (!tower) return
          e.preventDefault()
          if (e.repeat) return
          const sell = (withParts: boolean) => {
            const now = selectionRef.current
            if (gameRef.current !== st || now?.kind !== 'tower' || towerAtCell(st, now.x, now.y) !== tower ||
                overlayPausedRef.current || pauseModalRef.current || editRef.current || loadoutTowerIdRef.current !== null) return
            const r = sellTower(st, tower.id, withParts)
            if (!r.ok) return
            setSelection(null)
            setSnap(makeSnapshot(st))
            showToast(`${withParts ? '连配件出售' : '配件已入库'} · +${showCost6(r.resources)}`)
          }
          if (e.shiftKey) sell(true)
          else saleTimer = window.setTimeout(() => sell(false), 500)
          return
        }
      }
      // T11α-d：图编里 Tab 在两段之间切换（只挪当前段 + 段首角标，不换笔刷）
      if (editRef.current && e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        switchTileSection()
        return
      }
      // T11α-e：P = 纹样笔（只在图编里响应）
      if (
        editRef.current &&
        (e.key === 'p' || e.key === 'P') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault()
        togglePatternMode()
        return
      }
      // T11α-d：数字键按**当前段内的序号**选笔刷。图编里不再回退到选塔。
      // 当前段没有这一颗（如功能玩法段按 5）就什么都不做，也不报错。
      if (editRef.current && /^[1-9]$/.test(e.key)) {
        const brush = brushForKey(editRef.current.tileSection, Number(e.key))
        if (brush !== null) {
          e.preventDefault()
          setBrush(brush)
        }
        return
      }
      if (editRef.current && (e.key === 'z' || e.key === 'Z') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        undoEdit()
        return
      }
      // T10.0.10b：↑ / ↓ 调速一档。图编 1~10，对局 1~3；
      // 输入框里的方向键在上面已经提前 return，不会被抢。
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const delta = e.key === 'ArrowUp' ? 1 : -1
        changeSpeedByUser(bumpSpeed(speedRef.current, delta, editRef.current !== null))
        return
      }
      // T5 B3：数字键 1..9 选塔；Shift+1/2/3 切倍速
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)
      if (digit) {
        e.preventDefault()
        if (e.shiftKey) {
          const n = Number(digit[1])
          if (n <= 3) changeSpeedByUser(n)
        } else {
          // 数字键只选塔，不翻转状态。上一击没放成时重按也不会取消；
          // 长按产生的自动重复不能在成功落塔后重新进入放置态。
          if (e.repeat || editRef.current || e.ctrlKey || e.metaKey || e.altKey) return
          const def = towerForHotkey(towersRef.current, digit[1])
          if (def) changePlacing(def)
        }
        return
      }
      if (e.key === 'x' || e.key === 'X') {
        xHeldRef.current = true
        if (editRef.current) e.preventDefault()
        return
      }
      // T9.9.0：R = 升级序锚（不含 Ctrl/Alt；输入框已在上方提前 return）
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const st = gameRef.current!
        const r = upgradeAnchorLevel(st)
        if (r.ok) {
          setSnap(makeSnapshot(st))
          showToast(`序锚升到 Lv${st.anchorLevel}`)
        } else {
          showToast(r.reason)
        }
        return
      }
      if (e.key === 'q' || e.key === 'Q') {
        // Q = 升级**当前选中的东西**（塔或序锚）。2026-11-12 Terry：点过序锚再按 Q 不该被骂。
        if (selection && selection.kind === 'anchor') {
          const st = gameRef.current!
          const r = upgradeAnchorLevel(st)
          if (r.ok) {
            setSnap(makeSnapshot(st))
            showToast(`序锚升到 Lv${st.anchorLevel}`)
          } else showToast(r.reason)
        } else if (selection && selection.kind === 'tower') {
          const tower = towerAtCell(gameRef.current!, selection.x, selection.y)
          if (tower) {
            const r = upgradeTowerLevel(gameRef.current!, tower.id)
            if (r.ok) setSnap(makeSnapshot(gameRef.current!))
            else showToast(r.reason)
          }
        } else showToast('先点选一座弹射塔或序锚')
      } else if (e.key === 'e' || e.key === 'E') {
        if (selection && selection.kind === 'tower') onUpgrade()
        else showToast('先点选一座弹射塔')
      } else if (e.key === '+') {
        const vp = rendererRef.current?.viewport
        if (vp) zoomAt(vp.w / 2, vp.h / 2, 1.15)
      } else if (e.key === '-' || e.key === '_') {
        // 调试模式下 "-" 收/开调试中心（缩放还有滚轮）；游玩模式仍然是缩小
        if (editRef.current) {
          e.preventDefault()
          setPanelCollapsedAndSave(!panelCollapsed)
        } else {
          const vp = rendererRef.current?.viewport
          if (vp) zoomAt(vp.w / 2, vp.h / 2, 1 / 1.15)
        }
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') blocksOnRef.current = e.ctrlKey
      if (e.code === 'KeyS') cancelSale()
      if (e.key === 'x' || e.key === 'X') xHeldRef.current = false
    }
    const onBlur = () => {
      blocksOnRef.current = false
      cancelSale()
      xHeldRef.current = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerdown', cancelSale, true)
    window.addEventListener('focusin', cancelSale)
    document.addEventListener('visibilitychange', cancelSale)
    return () => {
      cancelSale()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', cancelSale, true)
      window.removeEventListener('focusin', cancelSale)
      document.removeEventListener('visibilitychange', cancelSale)
    }
  }, [changePlacing, changeSpeedByUser, closePause, closeLoadout, commandOpen, exitPlacing, onDeployNow, onUpgrade, openPause, panelCollapsed, saveAllEdits, setBrush, setSpeed, showToast, switchTileSection, toggleLiveRun, togglePatternMode, undoEdit, zoomAt, setPanelCollapsedAndSave])

  // 调试口：新名 __CX__，旧名 __XJ__ 留一个版本给旧脚本
  useEffect(() => {
    if (getRole() !== 'developer') return
    type Hook = {
      state: GameState
      camera: Camera
      editing: boolean
      ghost: { x: number; y: number } | null
      viewport: { w: number; h: number } | null
      /** T11α-f：图编草稿（验收脚本读 oreArt 用） */
      draft: MapDraft | null
      /** T11α-f：上一帧真正按手绘图画过的格子 */
      oreArtDrawn: number[]
      /** T11α-f：某格程序生成的格块（验收脚本核对面板预填数量用） */
      oreProgramBlocks(cell: number): number[]
    }
    const w = window as unknown as { __CX__?: Hook; __XJ__?: Hook }
    const hook: Hook = {
      get state() {
        return gameRef.current!
      },
      get camera() {
        return camRef.current
      },
      get editing() {
        return editRef.current !== null
      },
      get ghost() {
        return editRef.current?.ghost ?? null
      },
      get viewport() {
        return rendererRef.current?.viewport ?? null
      },
      get draft() {
        return editRef.current?.draft ?? null
      },
      get oreArtDrawn() {
        return rendererRef.current?.lastOreArtCells ?? []
      },
      oreProgramBlocks(cell: number) {
        const draft = editRef.current?.draft
        if (!draft || !Number.isInteger(cell) || cell < 0 || cell >= draft.tiles.length) return []
        return oreProgramBlocksOf(
          draft.tiles[cell]!,
          cell % draft.cols,
          Math.floor(cell / draft.cols),
        )
      },
    }
    w.__CX__ = hook
    w.__XJ__ = hook
    return () => {
      const target = w as { __CX__?: Hook; __XJ__?: Hook }
      delete target.__CX__
      delete target.__XJ__
    }
  }, [])

  const loadoutTower =
    loadoutTowerId !== null
      ? (gameRef.current!.towers.find((t) => t.id === loadoutTowerId) ?? null)
      : null

  const info = useMemo<InfoView | null>(() => {
    if (!selection) return null
    if (selection.kind === 'tower') {
      const t = snap.towers.find((x) => x.cx === selection.x && x.cy === selection.y)
      if (!t) return null
      return {
        kind: 'tower',
        level: t.level,
        xp: t.xp,
        xpNext: t.xpNext,
        attack: t.damage,
        interval: t.interval,
        range: t.range,
        structure: t.structure,
        maxStructure: t.maxStructure,
        kills: t.kills,
        maxLevel: gameRef.current?.cfg.upgrades.maxLevel ?? 4,
      }
    }
    if (selection.kind === 'anchor') {
      return {
        kind: 'anchor',
        integrity: snap.integrity,
        maxIntegrity: snap.maxIntegrity,
        anchorHits: snap.anchorHits,
        concentration: snap.concentration,
        hpBonus: snap.hpBonus,
        remaining: snap.enemies.length,
      }
    }
    if (selection.kind === 'enemy') {
      const e = snap.enemies.find((x) => x.id === selection.id)
      if (!e) return null
      return {
        kind: 'enemy',
        name: e.name,
        hp: e.hp,
        maxHp: e.maxHp,
        speed: e.speed,
        dps: e.dps,
        traits: e.traits,
        color: e.color,
      }
    }
    return null
  }, [selection, snap])

  // T9.9.0：序锚升级按钮的状态（满级不给造价；钱不够只把文字变暗）
  const anchorMaxed = snap.anchorLevel >= snap.anchorMaxLevel
  const anchorCost = anchorMaxed
    ? null
    : costAt(gameRef.current!.cfg.upgrades.anchorCost, snap.anchorLevel)
  const onUpgradeAnchorNow = () => {
    const st = gameRef.current!
    const r = upgradeAnchorLevel(st)
    if (r.ok) {
      setSnap(makeSnapshot(st))
      showToast(`序锚升到 Lv${st.anchorLevel}`)
    } else {
      showToast(r.reason)
    }
  }

  // T11β-d：顶栏左上显示「0-1 · 训练场 · 存序」——关卡 code · 扇区标题 · 关卡名
  const levelIdentity = (() => {
    const lv = findLevel(levelId)
    const sec = findSector(levelId)
    if (!lv) return levelId
    return `${lv.code} · ${sec?.title ?? ''} · ${lv.name}`.replace(/ ·  · /g, ' · ')
  })()

  /**
   * T11β-d：空关卡「进去布置」。
   * 进关默认冻结等部署；这里自动放开部署（让世界进入 running），再打开图编，
   * 用户画完点「完成」重开本局即可。
   */
  useEffect(() => {
    if (!startInEditor || !mayEditLevel) return
    const t = window.setTimeout(() => {
      const st = gameRef.current
      if (st && st.deployPending) deploy(st)
      enterEditor()
    }, 500)
    return () => window.clearTimeout(t)
    // 只在首次挂载时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const board = gameRef.current
  const hasAnchor = board?.tiles[board.anchorCell] === TILE_ANCHOR
  const preview = editorUI && !snap.realtime ? tidePreview : null
  const previewDay = preview?.schedule.days[preview.dayIndex]
  const hudTide = previewDay ? describeTide(tideDefFromDay(previewDay), 0) : snap.tide

  return (
    <div ref={rootRef} className={`game-root battle-optical${stopped ? ' is-stopped' : ''}`}>
      {editorUI && titlePreview ? (
        <ScheduleTitleOverlay key={titlePreview.id} cue={titlePreview.cue} preview onDone={finishTitlePreview} />
      ) : null}
      <div className="game-hud" inert={!!result || !!loadoutTower || pauseModal || overlayPaused}>
        <TopHud
          canPause={!editorUI}
          fpsRef={fpsRef}
          levelIdentity={levelIdentity}
          remaining={snap.enemies.length}
          deployPending={snap.deployPending}
          anchorHits={hasAnchor ? snap.anchorHits : undefined}
          energy={snap.energy}
          stock={snap.stock}
          paused={paused}
          speed={speed}
          tide={hudTide}
          day={preview ? preview.dayIndex + 1 : snap.day}
          days={preview ? preview.schedule.days.length : snap.days}
          anchorLevel={snap.anchorLevel}
          anchorMaxLevel={snap.anchorMaxLevel}
          anchorCost={anchorCost}
          canAffordAnchor={anchorCost !== null && snap.energy >= anchorCost}
          onUpgradeAnchor={onUpgradeAnchorNow}
          testMode={TEST_BUILD && mayCheat}
          onEditEnergy={TEST_BUILD && mayCheat ? () => setEnergyOpen(true) : undefined}
          onTogglePause={() => {
            if (pausedRef.current) closePause()
            else openPause()
          }}
          onCycleSpeed={() => {
            setSelection(null)
            changeSpeedByUser(cycleSpeed(speedRef.current, editRef.current !== null))
          }}
          onOpenSettings={() => {
            setSelection(null)
            onOpenSettings()
          }}
        />
      </div>

      {editorUI && !snap.realtime ? (
        <TileStrip
          brush={editorUI.brush}
          section={editorUI.tileSection}
          cursor={editorUI.tileCursor}
          onPick={setBrush}
          onSection={pickTileSection}
        />
      ) : null}

      {!editorUI && !result ? (
        <TowerStrip
          towers={towers}
          placingId={placingId}
          energy={snap.energy}
          onPick={(id) => {
            const def = towers.find((t) => t.id === id)
            if (def) changePlacing(placingRef.current === id ? null : def)
          }}
        />
      ) : null}

      {editorUI && !snap.realtime ? (
        <MapEditorBar
          onTuneApi={(api) => { tuneApiRef.current = api }}
          allowGlobalAttributes={role === 'developer'}
          balance={balance}
          anchor={role === 'developer' ? {
            value: balance.globals?.anchorMax ?? BALANCE_GLOBAL_DEFAULTS.anchorMax,
            original: BALANCE_GLOBAL_DEFAULTS.anchorMax,
            locked: !!gameRef.current?.godLevelIgnore,
            onEdit: (value) => {
              const args = ['global', 'anchorMax']
              if (value !== null) args.push(String(value))
              const result = editAttribute(gameRef.current!, getRuntimeTunables(), value === null ? 'reset' : 'set', args)
              if (result.error) return result.text
              if (result.balance) changeBalance(result.balance)
            },
          } : undefined}
          brush={editorUI.brush}
          errors={editorUI.errors}
          canFinish={editorUI.canFinish}
          canUndo={editorUI.canUndo}
          sel={editorUI.sel}
          pattern={editorUI.patternMode}
          onTogglePattern={togglePatternMode}
          onBrush={setBrush}
          onUndo={undoEdit}
          onFit={fitEditor}
          onExport={exportEditor}
          onImport={importEditor}
          onWorkshop={() => (WORKSHOP_LOCKED ? showToast(WORKSHOP_LOCK_TEXT) : setWorkshopMode('browse'))}
          onPublish={() => (WORKSHOP_LOCKED
            ? showToast(WORKSHOP_LOCK_TEXT)
            : (setWorkshopBundle(buildBundle()), setWorkshopMode('publish')))}
          onCancel={finishEditor}
          onDone={finishEditor}
          panel={{
            collapsed: panelCollapsed,
            onDragStart: (e) => startPanelDrag(e, 'chip'),
            onExpand: () => setPanelCollapsedAndSave(false),
          }}
        />
      ) : null}

      {editorUI && orePanel && editRef.current
        ? (() => {
            const draft = editRef.current!.draft
            const cell = orePanel.cell
            const tile = draft.tiles[cell]
            if (tile !== TILE_ORE && tile !== TILE_VEIN) return null
            return (
              <OreArtPanel
                cell={cell}
                col={(cell % draft.cols) + (draft.ox ?? 0)}
                row={Math.floor(cell / draft.cols) + (draft.oy ?? 0)}
                tileName={TILE_LABELS[tile] ?? '矿'}
                blocks={draftOreBlocks(draft, cell)}
                pos={{ x: orePanel.x, y: orePanel.y }}
                onCommit={commitOreArt}
                onClear={clearOreArt}
                onRandom={randomOreArt}
                onCopy={copyOreArt}
                onClose={() => setOrePanel(null)}
              />
            )
          })()
        : null}

      {editorUI && spawnPlan && !snap.realtime ? (
        <SpawnPanel
          onTidePreview={setTidePreview}
          collapsed={panelCollapsed}
          onCollapse={setPanelCollapsedAndSave}
          box={panelBox}
          onBox={updatePanelBox}
          prefs={panelPrefs}
          onPrefs={updatePanelPrefs}
          onDragStart={(e) => startPanelDrag(e, 'window')}
          onBrush={setBrush}
          rememberedSub={lastSub}
          onRememberSub={setLastSub}
          realtime={snap.realtime}
          onToggleRealtime={setRealtime}
          speed={speed}
          onSpeed={setSpeed}
          vanished={snap.vanished}
          alive={snap.enemies.length}
          paused={paused}
          onTogglePause={() => setPaused(!pausedRef.current)}
          allowGlobalAttributes={role === 'developer'}
          balance={{
            config: balance,
            globalDefaults: BALANCE_GLOBAL_DEFAULTS,
            onPatchGlobals: (patch) =>
              changeBalance(patchBalanceGlobals(balanceRef.current, patch, BALANCE_GLOBAL_DEFAULTS)),

          }}
          junctions={editorUI.junctions}
          selJunction={editorUI.selJunction}
          selGroup={editorUI.selGroup}
          onNewJunction={() => withDraft((d) => newJunction(d))}
          onDiscoverJunctions={() => withDraft((d) => {
            const count = addDiscoveredJunctions(d)
            showToast(count ? `新增 ${count} 个岔口权重卡` : '没有新的可调岔口')
          })}
          onAddGroup={(id) => withDraft((d) => addJunctionGroup(d, id))}
          onRemoveGroup={(id) => withDraft((d) => removeJunctionGroup(d, id))}
          onRemoveJunction={() => withDraft((d) => removeJunction(d))}
          onSelectJunction={(id, gi) => withDraft((d) => { d.selJunction = id; d.selGroup = gi })}
          onGroupWeight={(delta) =>
            withDraft((d) => {
              const j = d.junctions?.find((x) => x.id === d.selJunction)
              const g = j?.groups[Math.min(Math.max(0, d.selGroup ?? 0), (j?.groups.length ?? 1) - 1)]
              if (g) g.weight = Math.max(0, g.weight + delta)
            })
          }
          onClearGroup={() =>
            withDraft((d) => {
              const j = d.junctions?.find((x) => x.id === d.selJunction)
              const g = j?.groups[Math.max(0, d.selGroup ?? 0)]
              if (g) g.cells = []
            })
          }
          plan={spawnPlan}
          spawnCells={editorUI.spawns}
          ox={editRef.current?.draft.ox ?? 0}
          oy={editRef.current?.draft.oy ?? 0}
          enemies={makeConfig(levelId, difficulty).enemies?.map((e) => e.id) ?? ['mote', 'clot']}
          onChange={changePlan}
          onApply={finishEditor}
          onScheduleDraft={(schedule) => { scheduleDraftRef.current = schedule }}
          onTitlePreview={(cue) => setTitlePreview({ id: ++titleId.current, cue })}
        />
      ) : null}

      {/* T11.11.0：长按 T 的模板盘（选中塔 / 放塔态都能用）。升级树面板开着时让位给面板里那份。 */}
      <TemplateWheel
        table={PARTS6}
        disabled={!!editorUI || !!loadoutTowerId || pauseModal || !!result}
        onConfirm={onTemplateConfirmed}
        onTap={() => {
          const st = gameRef.current
          if (!editRef.current && st?.phase === 'running') onUpgrade(true)
        }}
      />

      {editorUI && workshopMode ? (
        <WorkshopPanel
          mode={workshopMode}
          bundle={workshopBundle}
          defaultAuthor=""
          onClose={() => setWorkshopMode(null)}
          onApply={(text) => applyBundleText(text)}
          onToast={showToast}
        />
      ) : null}

      {editorUI && snap.realtime ? (
        <LiveRunBar
          paused={paused}
          speed={speed}
          vanished={snap.vanished}
          alive={snap.enemies.length}
          onSpeed={setSpeed}
          onTogglePause={() => setPaused(!pausedRef.current)}
          onEnd={toggleLiveRun}
        />
      ) : null}

      <div className="game-stage" ref={stageRef} data-live={snap.realtime ? 'on' : undefined}>
        {!editorUI && titleQueue[0] ? (
          <ScheduleTitleOverlay key={titleQueue[0].id} cue={titleQueue[0].cue} preview={false} onDone={finishLiveTitle} />
        ) : null}
        <div className="game-board" ref={boardRef}>
          <canvas
            ref={canvasRef}
            className="game-canvas"
            style={editorUI?.patternMode ? { cursor: 'crosshair' } : undefined}
            data-pattern={editorUI?.patternMode ? 'on' : undefined}
            tabIndex={-1}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={endBoardPress}
            onLostPointerCapture={endBoardPress}
            onPointerLeave={onPointerLeave}
            onMouseDown={(e) => {
              // 中键按下的默认动作是浏览器自动滚动（那个"向下滚动"浮层），按掉
              if (e.button === 1) e.preventDefault()
            }}
            onAuxClick={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
          />
        </div>

        {snap.deployPending && !paused && !overlayPaused && !editorUI && !result && !loadoutTower ? (
          <button type="button" className="g-hud-btn g-hud-deploy" onClick={onDeployNow} title="部署完毕（Enter）">
            <OpticalBeam /><span><small className="bo-code">DEPLOY / {String(snap.day).padStart(2, '0')}</small>部署完毕</span><kbd>Enter ↵</kbd>
          </button>
        ) : null}

        {TEST_BUILD ? <div className="g-test-badge">TEST</div> : null}

        {stopped ? (
          <div
            className="g-stop-ind"
            title="世界已停止 · 仍可建造 / 升级 / 装配（再输 /stop 恢复）"
            role="status"
          >
            <span className="g-stop-mark" aria-hidden />
            停
          </div>
        ) : null}

        <CommandBar
          open={commandOpen}
          mouseCell={lastCellRef.current}
          getMouseCell={() => lastCellRef.current}
          enemyIds={gameRef.current?.cfg.enemies.map((e) => e.id) ?? []}
          onClose={() => setCommandOpen(false)}
          onCommand={runCommand}
        />

        {energyOpen ? (
          <EnergyEditor
            energy={snap.energy}
            onApply={(v) => {
              setEnergy(gameRef.current!, v)
              setSnap(makeSnapshot(gameRef.current!))
              setEnergyOpen(false)
            }}
            onClose={() => setEnergyOpen(false)}
          />
        ) : null}

        <InfoPopup
          towerName={selection?.kind === 'tower' && board && towerAtCell(board, selection.x, selection.y)?.type === 'ore' ? '资源塔' : '弹射塔'}
          view={placingId ? null : info}
          onClose={() => setSelection(null)}
          onTemplates={()=>onUpgrade(true)}
          onUpgrade={()=>onUpgrade()}
        />

        {loadoutTower ? (
          <LoadoutPanel6
            asm={loadoutTower.assemble ?? defaultAssemble()}
            unlockedParts={gameRef.current!.godLevelIgnore ? undefined : unlocks.parts}
            table={PARTS6}
            towerType={loadoutTower.type ?? 'bolt'}
            level={loadoutTower.level}
            stats={loadoutTower.stats}
            structurePct={
              loadoutTower.maxStructure > 0
                ? Math.round((loadoutTower.structure / loadoutTower.maxStructure) * 100)
                : 0
            }
            levelCost={gameRef.current!.cfg.upgrades.levelCost}
            maxLevel={gameRef.current!.cfg.upgrades.maxLevel ?? 4}
            god={!!gameRef.current!.godLevelIgnore}
            stock6={gameRef.current!.upgrades.stock6}
            wallet={{ energy: snap.energy, ...snap.stock }}
            onPlace={(path, partId) => {
              const st = gameRef.current!
              const cur = loadoutTower.assemble ?? defaultAssemble()
              const r = previewPlacement(
                cur,
                PARTS6,
                path,
                partId,
                loadoutTower.level,
                loadoutTower.type ?? 'bolt',
              )
              if (r.errors.length === 0) {
                // 校验、库存与钱包同时提交；不足时保留整棵旧树。
                const result = syncAssemble6(st, loadoutTower, r.asm, PARTS6)
                if (!result.ok) return { asm: cur, errors: [result.reason] }
                const fill = fillsRef.current.get(loadoutTower.id)
                if (fill) releaseManualSlots(fill, [path, ...r.removed.map(p => p.path)])
                setSnap(makeSnapshot(st))
              }
              return r
            }}
            onApplyTemplate={(entry) => { applyTemplateToTower(entry, loadoutTower.id) }}
            onLevelUp={() => {
              const r = upgradeTowerLevel(gameRef.current!, loadoutTower.id)
              if (r.ok) setSnap(makeSnapshot(gameRef.current!))
              return r
            }}
            startWithTemplates={startWithTemplates}
            templatePanel={(saving,dismiss)=><PortableTemplatePanel saving={saving} onClose={dismiss}
              table={templateTable}
              old={gameRef.current!.upgrades.templates6}
              current={(name, old) => snapshotTemplate(name, old ? (occupiedSlots(old.asm).some(([, id]) => PARTS6.parts.find(p => p.id === id)?.tower === 'ore') ? 'ore' : 'bolt') : loadoutTower.type,
                old ? Math.max(1, ...Object.keys(old.asm.tree).map(p => p.split('/').length)) : loadoutTower.level,
                old?.asm ?? loadoutTower.assemble ?? defaultAssemble(), PARTS6)}
              preview={(template, batch) => previewTemplate(gameRef.current!, loadoutTower, template, PARTS6, batch)}
              apply={(template, batch, approved) => {
                const st = gameRef.current!
                if (template.format !== 'CX3') {
                  const r = commitTemplate(st, loadoutTower, template, PARTS6, batch, approved)
                  if (r.ok) {
                    for (const id of approved.targets) fillsRef.current.delete(id)
                    setSnap(makeSnapshot(st))
                  }
                  return r
                }
                const check = previewTemplate(st, loadoutTower, template, PARTS6)
                if (check.error || check.signature !== approved.signature) return {ok:false,reason:check.error || '条件已变化，请重新确认预览'}
                const plan = createFillPlan(st, loadoutTower, template, PARTS6)
                fillsRef.current.set(loadoutTower.id, plan)
                advanceFill(st, plan, PARTS6)
                setSnap(makeSnapshot(st))
                return {ok:true,reason:''}
              }}
              fill={fillsRef.current.get(loadoutTower.id)}
              control={(action) => {
                const plan = fillsRef.current.get(loadoutTower.id)
                if (!plan) return
                if (action === 'cancel') fillsRef.current.delete(loadoutTower.id)
                else { plan.paused = action === 'pause'; plan.fingerprint = undefined }
                setSnap(makeSnapshot(gameRef.current!))
              }}
            />}
            onClose={closeLoadout}
          />
        ) : null}

        {result ? <ResultOverlay view={result} onRetry={onRetry} onLevelSelect={onExit} /> : null}

        {paused && !result && !editorUI && !pauseModal ? <div className="game-paused">已暂停</div> : null}

        <Toast key={toast?.id} message={toast?.text ?? null} />
      </div>

      {pauseModal && !overlayPaused && !result ? (
        <PauseOverlay
          exitLabel={pauseExitLabel(editorUI !== null)}
          onResume={closePause}
          onSettings={onOpenSettings}
          onExit={() => {
            play('back')
            closePause(false)
            if (editRef.current) finishEditor()
            else onExit()
          }}
        />
      ) : null}
    </div>
  )
}
