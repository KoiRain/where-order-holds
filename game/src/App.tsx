import { OrderField } from './ui/shell/OrderField'
import { FlightDeck } from './ui/optics/FlightDeck'
import { notifyOptical } from './ui/optics/opticalNotice'
import { SectorSurvey } from './ui/optics/SectorSurvey'
import { createSurveyCamera } from './ui/optics/surveyTerrain'
import { campaignFront, clearRank } from './save/campaign'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { availableUnlocks, catalogRewards, clearRewardsFor } from './game/clearRewards'
import { PARTS6 } from './data/parts6'
import { TOWERS, DIFFICULTIES, SECTORS, VERSION, effectiveEnemy, findEnemy, findLevel, findSector } from './data'
import { getRuntimeTunables, getTunablesRev, subscribeTunables } from './core/tunables'
import { getRole, projectStorage } from './save/fileStorage'
import { canEditLevel, canEditSave } from './save/permissions'
import { loadBalance } from './save/balance'
import {
  addLevel as addLevelToOverlay,
  copyLevel,
  deleteLevel as deleteLevelFromOverlay,
  getLevelsRev,
  getLevelsSaveStatus,
  moveLevel,
  moveSector,
  pasteLevel,
  renameLevel,
  reorderLevel,
  renameSector,
  subscribeLevels,
} from './save/levels'
import type { LevelClipboard, LevelDevActions } from './save/levels'
import type { DifficultyId, GameState } from './core/types'
import { emptyRecord, emptySave } from './save/types'
import type { SaveData, Settings } from './save/types'
import {
  applyRun,
  clearSave,
  exportText,
  loadSave,
  markLastRun,
  parseText,
  persistSave,
  updateSettings,
} from './save/save'
import { GameScreen } from './game/GameScreen'
import { TunablesProvider } from './ui/game/TunablesContext'
import { armAudio, play, setEnabled as setSfxEnabled, setVolume as setSfxVolume } from './audio/sfx'
import { armMusic, play as playBgm, setEnabled as setMusicEnabled, setVolume as setMusicVolume } from './audio/bgm'
import { StartScreen } from './ui/shell/StartScreen'
import { LevelSelect } from './ui/shell/LevelSelect'
import { LevelDetail } from './ui/shell/LevelDetail'
import { ShellCommandBar } from './ui/shell/ShellCommandBar'
import { SettingsModal } from './ui/shell/SettingsModal'
import { About } from './ui/shell/AboutModal'
import type {
  CodexEntryView,
  LevelDetailView,
  LevelEntryView,
  ResultView,
  SectorView,
} from './ui/contracts'

type Screen = 'start' | 'select' | 'game'

interface RunSpec {
  /** T11β-d：空关卡「进去布置」——进关后自动打开图编 */
  edit?: boolean
  levelId: string
  difficulty: DifficultyId
  key: number
}

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave())
  const [screen, setScreen] = useState<Screen>('start')
  const [traveling, setTraveling] = useState(false)
  const [launch, setLaunch] = useState<{ x: number; y: number } | null>(null)
  const [arriving, setArriving] = useState<{ x: number; y: number } | null>(null)
  const [veil, setVeil] = useState(0)
  const diveTimer = useRef(0)
  const lastPoint = useRef<{ x: number; y: number } | null>(null)
  const veilRef = useRef<HTMLDivElement | null>(null)
  const arrive = useCallback(() => setTraveling(false), [])
  const [detailLevel, setDetailLevel] = useState<string | null>(null)
  const [selectedLevel, setSelectedLevel] = useState<string | null>(null)
  const [renameOnOpen, setRenameOnOpen] = useState(false)
  const levelClipboard = useRef<LevelClipboard | null>(null)
  const [detailDifficulty, setDetailDifficulty] = useState<DifficultyId>('balanced')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [run, setRun] = useState<RunSpec | null>(null)
  const [result, setResult] = useState<ResultView | null>(null)

  // T11β-b：选关页开发者模式（在这个屏上按 / 调出命令条，输入 1 切换）
  const role = getRole()
  const [listOpen, setDevMode] = useState(false)
  const canManageLevels = role === 'developer' || role === 'tester'
  const devMode = canManageLevels && listOpen
  const [surveyCamera] = useState(createSurveyCamera)
  const [warmField, setWarmField] = useState(false)
  // T11β-c：命令条是可见的输入框，不再是"盲按 / 再按 1"
  const [cmdOpen, setCmdOpen] = useState(false)
  // 关卡覆盖层一动就重算选关列表；`levelsRev` 也负责让状态条刷新
  const levelsRev = useSyncExternalStore(subscribeLevels, getLevelsRev, getLevelsRev)
  const levelsStatus = getLevelsSaveStatus()

  // 存档：任何变化都落盘
  useEffect(() => {
    persistSave(save)
  }, [save])

  /**
   * 音效（T7）。
   *
   * 两个职责：
   *  · 第一次点击/按键时解锁 AudioContext（浏览器规定）；
   *  · 全局"点击音"——挂在捕获阶段，任何界面上的按钮都能响，不用逐个组件接线。
   *    面板里带 `data-sfx-skip` 的区域自己配音，免得和点击音叠在一起。
   */
  useEffect(() => {
    armAudio()
    armMusic()
    const onDown = (e: PointerEvent): void => {
      const el = e.target instanceof Element ? e.target.closest('button, [role="button"], [role="switch"], [role="radio"]') : null
      if (!el) return
      if (el.closest('[data-sfx-skip]')) return
      // 外壳组件还没有逐按钮的音效标记；本地动作的回退音需随组件迁移。
      if (el.closest('.sh-start, .sh-select, .sh-modal-layer')) return
      if (el instanceof HTMLButtonElement && el.disabled) return
      play('click')
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [])

  // 存档里的音量与开关是唯一真相；先同步音量，再同步开关，避免导入/重置后的反馈音沿用旧档位。
  useEffect(() => {
    setSfxVolume(save.settings.sfxVolume)
    setMusicVolume(save.settings.musicVolume)
    setSfxEnabled(save.settings.sfx)
    setMusicEnabled(save.settings.music)
  }, [save.settings.sfx, save.settings.sfxVolume, save.settings.music, save.settings.musicVolume])

  // 场景 → 曲目：菜单 / 对局 / 结算。切曲自带交叉淡化，重复调用会被忽略。
  useEffect(() => {
    if (screen === 'game' && run) playBgm(result ? 'finale' : 'tide')
    else playBgm('menu')
  }, [screen, run, result])

  /**
   * 键盘：选关页 / 关卡详情页按 `/` 浮出命令条。
   *
   * T11β-c 起，命令条是**看得见**的输入框：`1` 回车切换开发者模式，
   * 其它输入回车只回「未知命令」。命令条开着时页面的列表快捷键一律让位
   * （本函数直接 return，字符都交给输入框）。对局内的 `/1`（图编）完全不经过这里。
   * 输入框里按 `1` / `/` 必须当普通字符 —— 改名时不能误触。
   */
  useEffect(() => {
    const isTyping = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null
      return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || screen !== 'select' || settingsOpen || aboutOpen || isTyping(e.target) || cmdOpen) return
      if (devMode && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        const key = e.key.toLowerCase()
        if (key === 'c' && selectedLevel && !window.getSelection()?.toString()) {
          e.preventDefault()
          levelClipboard.current = copyLevel(selectedLevel)
          if (levelClipboard.current) play('select')
        } else if (key === 'v' && levelClipboard.current) {
          e.preventDefault()
          if (e.repeat) return
          const levelsRevBeforePaste = getLevelsRev()
          const id = pasteLevel(levelClipboard.current)
          if (id) {
            play('confirm')
            setSelectedLevel(id)
            if (detailLevel) {
              setRenameOnOpen(false)
              setDetailLevel(id)
            }
          } else if (getLevelsRev() !== levelsRevBeforePaste && !getLevelsSaveStatus().ok) {
            play('reject')
          }
        }
        return
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      play('uiOpen')
      setCmdOpen(true)
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, settingsOpen, aboutOpen, cmdOpen, devMode, selectedLevel, detailLevel])

  // 离开选关屏（开局 / 回主菜单）或打开设置 / 关于时，命令条不许残留
  useEffect(() => {
    if (screen !== 'select' || settingsOpen || aboutOpen) setCmdOpen(false)
  }, [screen, settingsOpen, aboutOpen])

  const closeCommandBar = useCallback(() => {
    setCmdOpen(false)
  }, [])

  const closeSettings = useCallback(() => {
    play('back')
    setSettingsOpen(false)
  }, [])

  const closeAbout = useCallback(() => {
    play('back')
    setAboutOpen(false)
  }, [])

  const closeDetail = useCallback(() => {
    play('back')
    window.clearTimeout(diveTimer.current)
    setDetailLevel(null)
  }, [])

  /** 出关：关卡界面淡出、屏幕略暗 → 选关页从刚才那一点开始缩小，同时淡入。 */
  const exitToSelect = useCallback(() => {
    const point = lastPoint.current
    window.clearTimeout(diveTimer.current)
    if (!point) {
      setResult(null)
      setRun(null)
      setScreen('select')
      return
    }
    rampVeil(.5, 300)
    diveTimer.current = window.setTimeout(() => {
      setVeil(.5)
      setResult(null)
      setRun(null)
      setScreen('select')
      setArriving(point)
      requestAnimationFrame(() => rampVeil(0, 780, () => setVeil(0)))
      diveTimer.current = window.setTimeout(() => setArriving(null), 840)
    }, 360)
  }, [])

  const closeLevelList = useCallback(() => {
    play('back')
    setDevMode(false)
  }, [])

  const backToStart = useCallback(() => {
    play('back')
    if (screen === 'select') {
      setDetailLevel(null)
      setCmdOpen(false)
      setScreen('start')
      return
    }
    exitToSelect()
  }, [exitToSelect, screen])

  // ESC：关命令条 / 关设置 / 关关于 / 关详情 / 关编辑列表 / 选关回主菜单
  // 局内的 ESC 已交给 GameScreen 的暂停弹窗（T5 A2），这里不再抢
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.order-travel-stop')) return
      // 就地改名时 Esc 只取消输入，不许顺手退出选关页
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return

      const close = cmdOpen ? closeCommandBar
        : settingsOpen ? closeSettings
        : aboutOpen ? closeAbout
        : detailLevel ? closeDetail
        : screen === 'select' && devMode ? closeLevelList
        : screen === 'select' ? backToStart
        : null
      if (!close) return
      e.preventDefault()
      if (cmdOpen) play('back')
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settingsOpen, aboutOpen, detailLevel, screen, cmdOpen, closeCommandBar, closeSettings, closeAbout, closeDetail, devMode, closeLevelList, backToStart])

  const campaign = useMemo(() => campaignFront(SECTORS, save.records), [levelsRev, save.records])
  const canPlay = useCallback((id: string) => Boolean(findLevel(id)) && (
    campaign.unlocked.has(id) || canEditLevel(role, id)
  ), [campaign, role])
  const continueLevel = save.lastRun?.levelId ?? save.lastLevel
  /**
   * 暗幕用 rAF 直接写内联透明度：比 CSS transition 更可控，
   * 也不会因为同一帧里塞进关卡渲染而被推迟。
   */
  const rampVeil = useCallback((to: number, ms: number, done?: () => void) => {
    const el = veilRef.current
    if (!el) { done?.(); return }
    const from = Number(getComputedStyle(el).opacity || 0)
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / Math.max(1, ms))
      el.style.opacity = String(from + (to - from) * k)
      if (k < 1) requestAnimationFrame(step)
      else done?.()
    }
    requestAnimationFrame(step)
  }, [])

  /** 图钉在屏幕上的“地图点”：旗面下沿（针尖），镜头就推到这里。 */
  const pinPoint = useCallback((levelId: string) => {
    const pin = document.querySelector<HTMLElement>(`.survey-pin[data-level="${CSS.escape(levelId)}"]`)
    const box = pin?.getBoundingClientRect()
    return box ? { x: box.x + box.width / 2, y: box.y + box.height } : null
  }, [])
  const canContinue = Boolean(continueLevel && canPlay(continueLevel))

  const openDetail = useCallback((levelId: string) => {
    if (!canPlay(levelId)) {
      play('reject')
      return
    }
    play('uiOpen')
    window.clearTimeout(diveTimer.current)
    setSelectedLevel(levelId)
    setRenameOnOpen(false)
    setDetailLevel(levelId)
  }, [canPlay])

  /** 进关：收简报 → 地图在原位放大并淡出、屏幕略暗 → 关卡界面淡入。 */
  const commitRun = useCallback((levelId: string, difficulty: DifficultyId, edit: boolean) => {
    play('confirm')
    setDetailLevel(null)
    setLaunch(null)
    setResult(null)
    setSave((prev) => markLastRun(prev, { levelId, difficulty }))
    setRun({ levelId, difficulty, key: Date.now(), edit })
    setScreen('game')
  }, [])

  /**
   * 进关：点开始 → 收简报 → 地图从图钉所指的位置放大并淡出、屏幕略暗 →
   * 关卡界面淡入。减弱动态、或不在选关页时，只做一次短压暗。
   */
  const startRun = useCallback(
    (levelId: string, difficulty: DifficultyId, edit = false) => {
      if (!canPlay(levelId) || (edit && !canEditLevel(role, levelId))) return
      const commit = () => commitRun(levelId, difficulty, edit)
      const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      const point = reduce || screen !== 'select' ? null : pinPoint(levelId)
      window.clearTimeout(diveTimer.current)
      if (!point) {
        rampVeil(.5, 140)
        diveTimer.current = window.setTimeout(() => {
          setVeil(.5)
          commit()
          requestAnimationFrame(() => rampVeil(0, 240, () => setVeil(0)))
        }, 150)
        return
      }
      lastPoint.current = point
      setDetailLevel(null)
      setLaunch(point)
      rampVeil(.5, 300)
      diveTimer.current = window.setTimeout(() => {
        // 新挂载的暗幕从同一档开始散开，关卡界面同时淡入
        setVeil(.5)
        commit()
        requestAnimationFrame(() => rampVeil(0, 320, () => setVeil(0)))
      }, 620)
    },
    [canPlay, commitRun, pinPoint, role, screen],
  )

  const handleRunEnd = useCallback(
    (state: GameState) => {
      const won = state.phase === 'won'
      const phi = state.result?.phi ?? false
      // T5：序锚血量上限不再是 100，记录与结算统一存「完整度百分比」
      const integrityPct =
        state.maxIntegrity > 0
          ? Math.round((state.integrity / state.maxIntegrity) * 100)
          : state.integrity > 0
            ? 100
            : 0
      const practice = role === 'tester' && canEditLevel(role, state.cfg.level.id)
      const owned = availableUnlocks(save.rewards)
      const rewards = catalogRewards(clearRewardsFor(getRuntimeTunables(), state.cfg.level.id))
      const levelId = state.cfg.level.id
      const advances = won && campaign.frontier === levelId
      const nextFrontier = advances ? campaignFront(SECTORS, {
        ...save.records,
        [levelId]: { ...emptyRecord(), wins: 1 },
      }).frontier : null
      const applied = applyRun(save, {
        difficulty: state.cfg.difficulty.id,
        nextLevelId: nextFrontier,
        rewards: { towers: rewards.towers.filter(id => !owned.towers.has(id)), parts: rewards.parts.filter(id => !owned.parts.has(id)) },
        levelId: state.cfg.level.id,
        won,
        phi,
        time: state.time,
        integrity: integrityPct,
        spawnedTypes: state.spawnedTypes,
      })
      if (!practice) setSave(applied.save)
      const newly = applied.newlyDiscovered.map((id) => findEnemy(id)?.name ?? id)
      setResult({
        won,
        phi,
        difficulty: state.cfg.difficulty.id,
        difficultyName: state.cfg.difficulty.name,
        integrity: integrityPct,
        anchorHits: state.stats.anchorHits,
        kills: state.stats.kills,
        towersLost: state.stats.towersLost,
        time: state.time,
        firstClear: !practice && applied.firstClear,
        newRecord: !practice && applied.newRecord,
        newlyDiscovered: practice ? [] : newly,
        newlyUnlocked: practice ? [] : [
          ...TOWERS.filter(t => applied.newRewards.towers.includes(t.id)).map(t => t.name),
          ...PARTS6.parts.filter(p => applied.newRewards.parts.includes(p.id)).map(p => p.name),
        ],
      })
    },
    [campaign, role, save],
  )

  const retry = useCallback(() => {
    setResult(null)
    setRun((r) => (r ? { ...r, key: r.key + 1 } : r))
  }, [])


  const openSettings = useCallback(() => {
    play('uiOpen')
    setSettingsOpen(true)
  }, [])

  const openAbout = useCallback(() => {
    play('uiOpen')
    setAboutOpen(true)
  }, [])

  const enterLevelSelect = useCallback(() => {
    setTraveling(true)
    play('uiOpen')
    setScreen('select')
  }, [])

  const changeDifficulty = useCallback((difficulty: DifficultyId) => {
    if (difficulty === detailDifficulty) return
    play('select')
    setDetailDifficulty(difficulty)
  }, [detailDifficulty])

  const changeSettings = useCallback((patch: Partial<Settings>) => {
    const changed = Object.keys(patch).filter((key) => patch[key as keyof Settings] !== save.settings[key as keyof Settings])
    if (changed.length === 0) return
    if (changed.some((key) => key !== 'sfx' && key !== 'sfxVolume' && key !== 'musicVolume')) play('select')
    setSave((prev) => updateSettings(prev, patch))
  }, [save.settings])

  const resetSave = useCallback(() => {
    if (!canEditSave(getRole())) return
    try {
      clearSave()
      setSave(emptySave(VERSION))
      setResult(null)
    } catch {
      play('reject')
      notifyOptical('重置存档失败')
    }
  }, [])

  const doExport = useCallback(() => {
    try {
      const text = exportText(save)
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `存序无终-${VERSION}-存档.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      play('confirm')
    } catch {
      play('reject')
      notifyOptical('导出失败')
    }
  }, [save])

  const doImport = useCallback((file: File) => {
    if (!canEditSave(getRole())) return
    file
      .text()
      .then((text) => {
        const parsed = parseText(text)
        if (!parsed) {
          play('reject')
          notifyOptical('存档解析失败：这不像是存序无终的存档')
          return
        }
        setSave(parsed)
        setResult(null)
        play('confirm')
      })
      .catch(() => {
        play('reject')
        notifyOptical('读取文件失败')
      })
  }, [])

  const devActions = useMemo<LevelDevActions>(
    () => {
      const reportWrite = (before: number, operation: () => void): boolean => {
        operation()
        const after = getLevelsRev()
        if (after !== before) {
          if (getLevelsSaveStatus().ok) play('confirm')
          else play('reject')
          return getLevelsSaveStatus().ok
        }
        return false
      }
      return {
        renameLevel: (levelId, name) => {
          if (!canEditLevel(getRole(), levelId)) return
          const before = getLevelsRev()
          reportWrite(before, () => renameLevel(levelId, name))
        },
        moveLevel: (levelId, direction) => {
          if (getRole() !== 'developer') return
          const before = getLevelsRev()
          reportWrite(before, () => moveLevel(levelId, direction))
        },
        reorderLevel: (levelId, targetId, after) => {
          if (getRole() !== 'developer') return
          const before = getLevelsRev()
          reportWrite(before, () => reorderLevel(levelId, targetId, after))
        },
        moveSector: (sectorId, direction) => {
          if (getRole() !== 'developer') return
          const before = getLevelsRev()
          reportWrite(before, () => moveSector(sectorId, direction))
        },
        renameSector: (sectorId, name) => {
          if (getRole() !== 'developer') return
          const before = getLevelsRev()
          reportWrite(before, () => renameSector(sectorId, name))
        },
        deleteLevel: (levelId) => {
          if (!canEditLevel(getRole(), levelId)) return
          const before = getLevelsRev()
          if (!reportWrite(before, () => deleteLevelFromOverlay(levelId))) return
          setDetailLevel((prev) => (prev === levelId ? null : prev))
          setSelectedLevel((prev) => (prev === levelId ? null : prev))
        },
        addLevel: (sectorId) => {
          if (!['developer', 'tester'].includes(getRole())) return
          const before = getLevelsRev()
          let id: string | null = null
          const changed = reportWrite(before, () => { id = addLevelToOverlay(sectorId) })
          if (!changed || !id) return
          setSelectedLevel(id)
          setRenameOnOpen(true)
          setDetailLevel(id)
        },
      }
    },
    [],
  )

  const sectors: SectorView[] = useMemo(
    () =>
      SECTORS.map((sector) => ({
        id: sector.id,
        name: sector.name,
        title: sector.title,
        locked: sector.locked,
        levels: sector.levels.map<LevelEntryView>((level) => {
          const record = save.records[level.id]
          return {
            id: level.id,
            code: level.code,
            name: level.name,
            unlocked: campaign.unlocked.has(level.id),
            clearRank: clearRank(record?.bestClearDifficulty),
            phi: record?.phi ?? false,
            cleared: (record?.wins ?? 0) > 0,
            bestIntegrity: record?.bestIntegrity ?? null,
          }
        }),
      })),
    [save.records, campaign, levelsRev],
  )

  // 首页把第一扇区的波面在后台画好（被首页盖住看不见）：点进选关只动相机，
  // 不会在点击那一刻才去采样地形、建浮雕，避免过场开头卡半秒。
  useEffect(() => {
    if (surveyCamera.sector) return
    const first = sectors[0]
    if (!first) return
    surveyCamera.sector = first
    setWarmField(true)
  }, [sectors, surveyCamera])

  // T11β：属性覆盖层一动就重算下面的视图，图鉴不再显示旧数值
  const tuneRev = useSyncExternalStore(subscribeTunables, getTunablesRev, getTunablesRev)

  const detailView: LevelDetailView | null = useMemo(() => {
    if (!detailLevel) return null
    const level = findLevel(detailLevel)
    const sector = findSector(detailLevel)
    if (!level || !sector) return null
    const record = save.records[level.id] ?? emptyRecord()
    // 属性页（cunxu.balance.v1）与游戏属性控制器两层覆盖都要算进来，
    // 否则这里会显示原始 64，和场上对不上。
    const bal = loadBalance()
    const codex: CodexEntryView[] = level.enemies.map((id) => {
      const def = effectiveEnemy(id, bal) ?? findEnemy(id)
      const known = save.codex.includes(id)
      return {
        id,
        known,
        name: def?.name ?? id,
        hp: def?.hp ?? 0,
        speed: def?.speed ?? 0,
        traits: def?.traits ?? '',
        color: def?.color ?? '#e2558c',
        core: def?.core ?? '#33091a',
        radius: def?.radius ?? 10,
      }
    })
    // 空关卡还没存过自定义地图 → 进不了对局，提示先进去布置
    let setupHint: string | null = null
    if (level.emptyMap === true) {
      let hasMap = false
      try {
        hasMap = !!projectStorage()?.getItem(`cunxu.map.${level.id}`)
      } catch {
        hasMap = false
      }
      if (!hasMap) setupHint = '这一关还是空的：先进去放序锚、铺路、加潮'
    }
    return {
      code: level.code,
      name: level.name,
      sectorName: sector.name,
      sectorTitle: sector.title,
      codex,
      setupHint,
      difficulties: DIFFICULTIES,
      difficulty: detailDifficulty,
      record,
    }
  }, [detailLevel, detailDifficulty, save.records, save.codex, tuneRev, levelsRev])

  const settingsModal = settingsOpen ? (
    <SettingsModal
      settings={save.settings}
      version={VERSION}
      inGame={screen === 'game'}
      onChange={changeSettings}
      onResetSave={resetSave}
      onExport={doExport}
      onImport={doImport}
      onClose={closeSettings}
      onMainMenu={() => {
        setSettingsOpen(false)
        backToStart()
      }}
    />
  ) : null

  const aboutModal = aboutOpen ? <About version={VERSION} onClose={closeAbout} /> : null

  if (screen === 'game' && run) {
    return (
      <FlightDeck scene="game">
        <div className="scene-veil" ref={veilRef} style={{ opacity: veil }} aria-hidden="true" />
        {/* T10.1：调参覆盖在进对局前读盘 → createGame / makeConfig 直接拿到 */}
        <TunablesProvider levelId={run.levelId}>
          <GameScreen
            key={run.key}
            levelId={run.levelId}
            difficulty={run.difficulty}
            settings={save.settings}
            unlocks={availableUnlocks(save.rewards, run.levelId)}
            result={result}
            overlayPaused={settingsOpen || aboutOpen}
            onRunEnd={handleRunEnd}
            onRetry={retry}
            onExit={exitToSelect}
            onOpenSettings={openSettings}
            startInEditor={run.edit === true}
          />
        </TunablesProvider>
        {settingsModal}
        {aboutModal}
      </FlightDeck>
    )
  }

  return (
    <FlightDeck scene={screen === 'select' ? 'select' : 'start'} surveyCamera={surveyCamera} listOpen={screen === 'select' && devMode} traveling={traveling} launch={launch} arriving={arriving} warm={warmField}>
      <div className="scene-veil" ref={veilRef} style={{ opacity: veil }} aria-hidden="true" />
      {(screen === 'start' || traveling) && <OrderField traveling={traveling} onArrival={arrive}/>}
      {traveling && <div className="order-travel-stop" data-transition="passage" aria-hidden="true"/>}
      {screen === 'select' ? <>
        {devMode ? <LevelSelect
          version={VERSION}
          sectors={sectors.map(sector => ({
            ...sector,
            levels: sector.levels.map(level => ({ ...level, unlocked: canPlay(level.id) })),
          }))}
          onBack={closeLevelList}
          onOpenLevel={openDetail}
          onSettings={openSettings}
          devMode={devMode}
          devStatus={levelsStatus}
          devActions={devActions}
          selectedLevel={selectedLevel}
          onSelectLevel={setSelectedLevel}
        /> : null}
        <SectorSurvey
          hidden={devMode}
          camera={surveyCamera}
          sectors={sectors}
          frontier={campaign.frontier}
          selectedLevel={selectedLevel}
          onSelectLevel={setSelectedLevel}
          onOpenLevel={openDetail}
          canPlay={canPlay}
          blocked={traveling || devMode || !!detailLevel || cmdOpen || settingsOpen || aboutOpen}
          canManage={canManageLevels}
          onCommand={() => setCmdOpen(true)}
          onBack={backToStart}
          onSettings={openSettings}
        />
        {/* T11β-c：选关 / 详情页共用的命令条；只有 `1` 一条命令 */}
        <ShellCommandBar
          open={cmdOpen}
          onClose={closeCommandBar}
          onToggleDev={canManageLevels ? () => {
            setDetailLevel(null)
            setDevMode(on => !on)
          } : undefined}
        />
      </> : null}
      {(screen === 'start' || traveling) && (
        <StartScreen
          version={VERSION}
          canContinue={canContinue}
          blocked={traveling || settingsOpen || aboutOpen}
          onContinue={() => {
            const last = save.lastRun
            if (last && canPlay(last.levelId)) {
              startRun(last.levelId, last.difficulty)
              return
            }
            if (save.lastLevel && canPlay(save.lastLevel)) {
              setScreen('select')
              openDetail(save.lastLevel)
              return
            }
            enterLevelSelect()
          }}
          onLevelSelect={enterLevelSelect}
          onSettings={openSettings}
          onAbout={openAbout}
        />
      )}
      {detailView && detailLevel && canPlay(detailLevel) ? (
          <LevelDetail
            key={detailLevel}
            view={detailView}
            renameOnOpen={renameOnOpen}
            onDifficulty={changeDifficulty}
            onStart={() => startRun(detailLevel, detailView.difficulty)}
            onStartEdit={canEditLevel(role, detailLevel) ? () => startRun(detailLevel, detailView.difficulty, true) : undefined}
            onClose={closeDetail}
            onRename={devMode && canEditLevel(role, detailLevel) ? (name) => devActions.renameLevel(detailLevel, name) : undefined}
          />
        ) : null}
      {settingsModal}
      {aboutModal}
    </FlightDeck>
  )
}
