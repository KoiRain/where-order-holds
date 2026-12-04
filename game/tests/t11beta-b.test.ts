import { asDeveloper } from './developer-fixture'
asDeveloper()
// T11β-b：选关页开发者模式的覆盖层。
//
// 守四件事：
//  1. 没有 `cunxu.levels.v1` 时行为与旧版完全一致；
//  2. 改名 / 排序 / 新增 / 删除都立即写盘，刷新（reloadLevels）后还在；
//  3. 写盘回读校验失败时状态必须是「未保存」，不许假报成功；
//  4. id / code 是地图与排程覆盖层的键，排序永远不改 id。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getRuntimeTunables, getTunablesRev, resetRuntimeTunables, setLevelOverride, setRuntimeTunables } from '../src/core/tunables'
import { LEVEL_BOOK, SECTORS, findLevel, findSector, makeConfig } from '../src/data'
import { LEVEL_BOOK as BASE_BOOK } from '../src/data/levels'
import {
  LEVELS_KEY,
  addLevel,
  copyLevel,
  deleteLevel,
  getEffectiveBook,
  getLevelsOverlay,
  getLevelsRev,
  getLevelsSaveStatus,
  moveLevel,
  moveSector,
  pasteLevel,
  reorderLevel,
  reloadLevels,
  renameLevel,
  renameSector,
  subscribeLevels,
} from '../src/save/levels'
import { loadTunables, persistTunables, TUNABLES_KEY } from '../src/ui/game/tunablesStore'

/** 内存版 localStorage：node 环境没有真的 Storage，行为对齐就行 */
function memStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => {
      m.delete(k)
    },
    setItem: (k: string, v: string) => {
      m.set(k, String(v))
    },
  } as Storage
}

function installStorage(store: Storage): void {
  ;(globalThis as unknown as { window: unknown }).window = { localStorage: store }
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = store
}

function uninstallStorage(): void {
  delete (globalThis as unknown as Record<string, unknown>).window
  delete (globalThis as unknown as Record<string, unknown>).localStorage
}

function raw(): string {
  return localStorage.getItem(LEVELS_KEY) ?? ''
}

function persisted(): Record<string, unknown> {
  return JSON.parse(raw()) as Record<string, unknown>
}

function levelIdsIn(sectorId: string): string[] {
  return (
    getEffectiveBook()
      .sectors.find((sector) => sector.id === sectorId)
      ?.levels.map((level) => level.id) ?? []
  )
}

beforeEach(() => {
  installStorage(memStorage())
  reloadLevels()
})

afterEach(() => {
  uninstallStorage()
  reloadLevels()
  resetRuntimeTunables()
})

describe('T11β-b · 旧存档（没有覆盖层）', () => {
  it('没有 cunxu.levels.v1 时，关卡书和底表逐项一致', () => {
    expect(getLevelsOverlay()).toEqual({ version: 1, sectors: [], levels: [], added: [] })
    expect(getEffectiveBook().sectors.map((s) => s.id)).toEqual(BASE_BOOK.sectors.map((s) => s.id))
    expect(findLevel('0-1')?.name).toBe('守序')
    expect(getLevelsSaveStatus().ok).toBe(true)
  })

  it('底表不被覆盖层改动（原表只读）', () => {
    renameLevel('0-1', '覆盖后的名字')
    expect(findLevel('0-1')?.name).toBe('覆盖后的名字')
    expect(BASE_BOOK.sectors[0].levels[0].name).toBe('守序')
  })
})

describe('T11β-b · 改名', () => {
  it('改名立即生效、写盘、重读仍在，且不改 id / code', () => {
    const status = renameLevel('0-1', '  沼泽入口  ')
    expect(status.ok).toBe(true)
    expect(status.error).toBeNull()
    expect(findLevel('0-1')?.name).toBe('沼泽入口')
    expect(findLevel('0-1')?.id).toBe('0-1')
    expect(findLevel('0-1')?.code).toBe('0-1')

    const saved = persisted()
    expect((saved.levels as { id: string; name: string }[])[0]).toMatchObject({
      id: '0-1',
      name: '沼泽入口',
    })

    reloadLevels()
    expect(findLevel('0-1')?.name).toBe('沼泽入口')
  })

  it('空名回填原名（不写空字符串）', () => {
    renameLevel('0-1', '临时名')
    renameLevel('0-1', '   ')
    expect(findLevel('0-1')?.name).toBe('临时名')
  })

  it('扇区改名同样持久化，扇区 id 不变', () => {
    expect(renameSector('sector-0', '零号试验区').ok).toBe(true)
    expect(getEffectiveBook().sectors[0]).toMatchObject({ id: 'sector-0', name: '零号试验区' })

    reloadLevels()
    expect(getEffectiveBook().sectors[0].name).toBe('零号试验区')
  })
})

describe('T11β-b · 排序', () => {
  it('关卡上移 / 下移换位，刷新后保持，id 一律不动', () => {
    const added = addLevel('sector-0')
    expect(added).toBe('0-2')
    expect(levelIdsIn('sector-0')).toEqual(['0-1', added])

    expect(moveLevel(added!, -1).ok).toBe(true)
    expect(levelIdsIn('sector-0')).toEqual([added, '0-1'])

    reloadLevels()
    expect(levelIdsIn('sector-0')).toEqual([added, '0-1'])

    // 已到顶：再上移是 no-op，不许把关卡弄丢
    moveLevel(added!, -1)
    expect(levelIdsIn('sector-0')).toEqual([added, '0-1'])
  })

  it('可拖过多关前移或后移，刷新保持，不改 id 或跨扇区移动', () => {
    addLevel('sector-0')
    addLevel('sector-0')
    const outside = addLevel('sector-1')!
    localStorage.setItem('cunxu.map.0-1', 'original')
    expect(reorderLevel('0-3', '0-1', false).ok).toBe(true)
    expect(levelIdsIn('sector-0')).toEqual(['0-3', '0-1', '0-2'])
    expect(reorderLevel('0-3', '0-2', true).ok).toBe(true)
    expect(reorderLevel('0-1', '0-2', true).ok).toBe(true)
    const before = raw()
    reorderLevel('0-1', outside, true)
    expect(raw()).toBe(before)
    reloadLevels()
    expect(levelIdsIn('sector-0')).toEqual(['0-2', '0-1', '0-3'])
    expect(localStorage.getItem('cunxu.map.0-1')).toBe('original')
  })

  it('扇区上移 / 下移换位，刷新后保持', () => {
    expect(moveSector('sector-0', 1).ok).toBe(true)
    expect(getEffectiveBook().sectors.map((s) => s.id).slice(0, 2)).toEqual(['sector-1', 'sector-0'])

    reloadLevels()
    expect(getEffectiveBook().sectors.map((s) => s.id).slice(0, 2)).toEqual(['sector-1', 'sector-0'])

    moveSector('sector-0', -1)
    expect(getEffectiveBook().sectors[0].id).toBe('sector-0')
  })
})

describe('T11β-b · 新增关卡', () => {
  it('复制选中而非最后一关的地图定义、潮、波和天数，粘贴后能直接开局', () => {
    const template = findLevel('0-1')!
    expect(addLevel('sector-0')).toBe('0-2')
    const before = raw()
    const clipboard = copyLevel('0-1')!
    expect(raw()).toBe(before)
    const id = pasteLevel(clipboard)!
    expect(id).toBe('0-3')

    const level = findLevel(id)!
    expect(level).toEqual({ ...template, name: '新关卡 3', id, code: id })
    expect(level.tide).not.toBe(template.tide)
    expect(level.spawn[0]).not.toBe(template.spawn[0])
    expect(findSector(id)?.id).toBe('sector-0')

    const cfg = makeConfig(id, 'balanced')
    expect(cfg.level.id).toBe(id)
    expect(cfg.level.spawn).toEqual(template.spawn)
    expect(cfg.level.tide).toEqual(template.tide)

    reloadLevels()
    expect(findLevel(id)).toEqual(level)
  })

  it('复制项独立携带地图、排程、旧波方案和本关属性；删副本不伤来源或其它副本', () => {
    const overrides = [
      ['cunxu.map.', '{"custom":"map"}'],
      ['cunxu.schedule.v1.', '{"custom":"schedule"}'],
      ['cunxu.spawn.', '{"custom":"plan"}'],
    ] as const
    for (const [prefix, value] of overrides) localStorage.setItem(`${prefix}0-1`, value)
    const tuneKey = 'cunxu.tunables.v1'
    const tune = () => JSON.parse(localStorage.getItem(tuneKey)!)
    const baseTune = { version: 1, economy: { startEnergy: 200 }, levels: { '0-1': { maxLevel: 5 } } }
    localStorage.setItem(tuneKey, JSON.stringify(baseTune))
    const clip = copyLevel('0-1')!
    const id = pasteLevel(clip)!
    for (const [prefix] of overrides) localStorage.setItem(`${prefix}0-1`, 'changed after copy')
    expect(pasteLevel(clip)).toBe('0-3')
    reloadLevels()
    expect(levelIdsIn('sector-0')).toEqual(['0-1', '0-2', '0-3'])
    for (const [prefix, value] of overrides) {
      expect(localStorage.getItem(`${prefix}${id}`)).toBe(value)
      expect(localStorage.getItem(`${prefix}0-3`)).toBe(value)
    }
    expect(tune()).toEqual({ ...baseTune, levels: { ...baseTune.levels, '0-2': { maxLevel: 5 }, '0-3': { maxLevel: 5 } } })

    deleteLevel(id)
    for (const [prefix, value] of overrides) {
      expect(localStorage.getItem(`${prefix}${id}`)).toBeNull()
      expect(localStorage.getItem(`${prefix}0-1`)).toBe('changed after copy')
      expect(localStorage.getItem(`${prefix}0-3`)).toBe(value)
    }
    expect(tune()).toEqual({ ...baseTune, levels: { ...baseTune.levels, '0-3': { maxLevel: 5 } } })
  })

  it('只有旧名地图覆盖时也能复制到新关卡；新键存在时优先用新键', () => {
    localStorage.setItem('xujie.map.0-1', '{"legacy":"map"}')
    const id = pasteLevel(copyLevel('0-1')!)!
    expect(localStorage.getItem(`cunxu.map.${id}`)).toBe('{"legacy":"map"}')
    localStorage.setItem('cunxu.map.0-1', '{"current":"map"}')
    const next = pasteLevel(copyLevel('0-1')!)!
    expect(localStorage.getItem(`cunxu.map.${next}`)).toBe('{"current":"map"}')
  })

  it('复制空关不会补出地图、潮或波', () => {
    const source = addLevel('sector-0')!
    const id = pasteLevel(copyLevel(source)!)!
    expect(findLevel(id)).toMatchObject({ emptyMap: true, tide: { total: 0, phases: [] }, spawn: [] })
    expect(localStorage.getItem(`cunxu.schedule.v1.${id}`)).toBe(localStorage.getItem(`cunxu.schedule.v1.${source}`))
    expect(localStorage.getItem(`cunxu.map.${id}`)).toBeNull()
  })

  it('连续新增编号唯一，且与内置 id 不冲突', () => {
    const a = addLevel('sector-0')
    const b = addLevel('sector-0')
    expect(a).toBe('0-2')
    expect(b).toBe('0-3')
    expect(new Set([...levelIdsIn('sector-0')]).size).toBe(3)
  })

  it('扇区清空后仍可新建，也可粘贴此前明确复制的关卡，不会暗选模板', () => {
    const clipboard = copyLevel('0-1')!
    deleteLevel('0-1')
    expect(levelIdsIn('sector-0')).toEqual([])
    expect(copyLevel('0-1')).toBeNull()
    const id = pasteLevel(clipboard)!
    expect(id).toBe('0-2')
    expect(findLevel(id)!.spawn.length).toBeGreaterThan(0)
    expect(findLevel(addLevel('sector-0')!)?.spawn).toEqual([])
  })
})

describe('T11β-b · 删除', () => {
  it('内置关卡只记 hidden，列表消失、刷新不回来，存档记录不动', () => {
    const saveText = JSON.stringify({ records: { '0-1': { plays: 3, wins: 1 } } })
    localStorage.setItem('cunxu.save', saveText)

    expect(deleteLevel('0-1').ok).toBe(true)
    expect(findLevel('0-1')).toBeNull()
    expect(getLevelsOverlay().levels.find((row) => row.id === '0-1')?.hidden).toBe(true)
    // 只动关卡覆盖层，绝不碰玩家战绩
    expect(localStorage.getItem('cunxu.save')).toBe(saveText)

    reloadLevels()
    expect(findLevel('0-1')).toBeNull()
  })

  it('新增关卡真删：added 与元数据都清掉', () => {
    const id = addLevel('sector-0')!
    expect(deleteLevel(id).ok).toBe(true)
    expect(findLevel(id)).toBeNull()
    expect(getLevelsOverlay().added.some((level) => level.id === id)).toBe(false)
    expect(getLevelsOverlay().levels.some((row) => row.id === id)).toBe(false)
  })
})

describe('T126 · 关卡属性运行时同步', () => {
  const sourceRow = { maxLevel: 5, 'tide.days': 2, boss: false }

  beforeEach(() => {
    localStorage.setItem(TUNABLES_KEY, JSON.stringify({
      version: 1,
      economy: { startEnergy: 200 },
      levels: { '0-1': sourceRow, '1-1': { startEnergy: 300 } },
    }))
    loadTunables()
  })

  it('粘贴后不重载就能用副本属性，之后从运行时修改其它关也不会冲掉副本', () => {
    setRuntimeTunables(setLevelOverride(getRuntimeTunables(), '1-1', 'maxLevel', 6))
    const id = pasteLevel(copyLevel('0-1')!)!
    expect(id).toBe('0-2')
    expect(makeConfig(id, 'balanced')).toMatchObject({ level: { days: 2 }, upgrades: { maxLevel: 5 } })
    expect(getRuntimeTunables().levels[id]).toEqual(sourceRow)

    persistTunables(setLevelOverride(getRuntimeTunables(), '1-1', 'startEnergy', 400))
    expect(JSON.parse(localStorage.getItem(TUNABLES_KEY)!)).toMatchObject({
      economy: { startEnergy: 200 },
      levels: { '0-1': sourceRow, '1-1': { startEnergy: 400, maxLevel: 6 }, [id]: sourceRow },
    })
  })

  it('成功删除副本后，运行时删掉对应 code 的属性，其它属性不变', () => {
    const id = addLevel('sector-0')!
    const saved = JSON.parse(localStorage.getItem(TUNABLES_KEY)!)
    const code = 'copy-code'
    saved.levels[code] = sourceRow
    saved.levels[id] = { maxLevel: 3 }
    localStorage.setItem(TUNABLES_KEY, JSON.stringify(saved))
    const overlay = getLevelsOverlay()
    overlay.levels.find((row) => row.id === id)!.code = code
    localStorage.setItem(LEVELS_KEY, JSON.stringify(overlay))
    reloadLevels()
    loadTunables()
    const before = getRuntimeTunables()

    expect(deleteLevel(id).ok).toBe(true)
    const levels = { ...before.levels }
    delete levels[code]
    expect(getRuntimeTunables()).toEqual({ ...before, levels })
    expect(JSON.parse(localStorage.getItem(TUNABLES_KEY)!)).toEqual({ ...saved, levels })
  })

  it.each([LEVELS_KEY, TUNABLES_KEY])('删除时 %s 回读不一致，不发布属性变更', (badKey) => {
    const id = pasteLevel(copyLevel('0-1')!)!
    loadTunables()
    const before = getRuntimeTunables()
    const rev = getTunablesRev()
    const set = localStorage.setItem.bind(localStorage)
    localStorage.setItem = (key, value) => {
      if (key !== badKey) set(key, value)
    }

    expect(deleteLevel(id).ok).toBe(badKey !== LEVELS_KEY)
    expect(getRuntimeTunables()).toBe(before)
    expect(getTunablesRev()).toBe(rev)
    expect(JSON.parse(localStorage.getItem(TUNABLES_KEY)!).levels[id]).toEqual(sourceRow)
  })
})

describe('T11β-b · 写盘回读校验', () => {
  it('写入被篡改时状态是「未保存」，恢复后下一次操作重新变绿', () => {
    const store = localStorage
    const original = store.setItem.bind(store)
    let sabotage = true
    store.setItem = (key: string, value: string) => {
      if (key === LEVELS_KEY && sabotage) {
        original(key, value.slice(0, 20))
        return
      }
      original(key, value)
    }

    const bad = renameLevel('0-1', '写到一半的名字')
    expect(bad.ok).toBe(false)
    expect(bad.error).toContain('未保存')
    expect(getLevelsSaveStatus().ok).toBe(false)
    // 内存里保留用户刚做的改动，只是明确标成未保存
    expect(findLevel('0-1')?.name).toBe('写到一半的名字')

    sabotage = false
    const good = renameLevel('0-1', '存下去的名字')
    expect(good.ok).toBe(true)
    expect(getLevelsSaveStatus().ok).toBe(true)
    expect(getLevelsSaveStatus().error).toBeNull()

    reloadLevels()
    expect(findLevel('0-1')?.name).toBe('存下去的名字')
  })

  it.each(['cunxu.schedule.v1.0-2', TUNABLES_KEY, LEVELS_KEY])('粘贴写坏 %s 时回滚副本和附加覆盖', (badKey) => {
    const store = localStorage
    const set = store.setItem.bind(store)
    set('cunxu.map.0-1', 'map')
    set('cunxu.schedule.v1.0-1', 'schedule')
    set(TUNABLES_KEY, JSON.stringify({ version: 1, levels: { '0-1': { maxLevel: 5 } } }))
    loadTunables()
    const runtimeBefore = getRuntimeTunables()
    const tuneRev = getTunablesRev()
    renameLevel('0-1', '原关')
    const originalBook = raw()
    const originalTunables = store.getItem(TUNABLES_KEY)
    const clipboard = copyLevel('0-1')!
    let failedOnce = false
    store.setItem = (key, value) => {
      if (key === badKey && !failedOnce) {
        failedOnce = true
        set(key, 'truncated')
      } else {
        set(key, value)
      }
    }
    expect(pasteLevel(clipboard)).toBeNull()
    expect(getLevelsSaveStatus().error).toContain('未保存')
    expect(raw()).toBe(originalBook)
    expect(store.getItem(TUNABLES_KEY)).toBe(originalTunables)
    expect(getRuntimeTunables()).toBe(runtimeBefore)
    expect(getTunablesRev()).toBe(tuneRev)
    expect(store.getItem('cunxu.map.0-2')).toBeNull()
    expect(store.getItem('cunxu.schedule.v1.0-2')).toBeNull()
    expect(findLevel('0-2')).toBeNull()
    reloadLevels()
    expect(levelIdsIn('sector-0')).toEqual(['0-1'])
    expect(pasteLevel(clipboard)).toBe('0-2')
  })

  it('读到损坏的覆盖层时退回底表，并明确报「未保存」', () => {
    localStorage.setItem(LEVELS_KEY, '{"version":1,"sectors":oops')
    reloadLevels()
    expect(findLevel('0-1')?.name).toBe('守序')
    expect(getLevelsSaveStatus().ok).toBe(false)
    expect(getLevelsSaveStatus().error).toContain('未保存')
  })
})

describe('T11β-b · 订阅', () => {
  it('覆盖层变化会通知订阅者，供选关列表实时重排', () => {
    let hits = 0
    const stop = subscribeLevels(() => {
      hits += 1
    })
    const before = getLevelsRev()
    renameLevel('0-1', '订阅测试')
    expect(hits).toBeGreaterThan(0)
    expect(getLevelsRev()).toBeGreaterThan(before)

    stop()
    const frozen = hits
    renameLevel('0-1', '订阅测试 2')
    expect(hits).toBe(frozen)
  })

  it('SECTORS / LEVEL_BOOK 是合并后的活视图', () => {
    renameLevel('0-1', '活视图')
    expect(LEVEL_BOOK.sectors[0].levels[0].name).toBe('活视图')
    expect(SECTORS[0].levels[0].name).toBe('活视图')
  })
})
