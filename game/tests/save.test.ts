import { describe, expect, it } from 'vitest'
import { applyRun, exportText, markLastRun, parseText } from '../src/save/save'
import { emptySave } from '../src/save/types'

describe('存档与图鉴', () => {
  it('完成一局（即使失败）→ 本局出现的熵体入档', () => {
    const r1 = applyRun(emptySave('T1'), {
      levelId: '0-1',
      won: false,
      phi: false,
      time: 30,
      integrity: 40,
      spawnedTypes: ['mote'],
    })
    expect(r1.save.codex).toEqual(['mote'])
    expect(r1.newlyDiscovered).toEqual(['mote'])
    expect(r1.firstClear).toBe(false)

    const r2 = applyRun(r1.save, {
      levelId: '0-1',
      won: true,
      phi: true,
      time: 120,
      integrity: 100,
      spawnedTypes: ['mote', 'clot'],
    })
    expect(r2.save.codex.sort()).toEqual(['clot', 'mote'])
    expect(r2.newlyDiscovered).toEqual(['clot'])
    expect(r2.firstClear).toBe(true)
    expect(r2.save.records['0-1'].phi).toBe(true)
    expect(r2.save.records['0-1'].bestIntegrity).toBe(100)
    expect(r2.save.records['0-1'].wins).toBe(1)
  })

  it('更好的成绩算新纪录', () => {
    const first = applyRun(emptySave('T1'), {
      levelId: '0-1',
      won: true,
      phi: false,
      time: 100,
      integrity: 80,
      spawnedTypes: [],
    })
    const better = applyRun(first.save, {
      levelId: '0-1',
      won: true,
      phi: true,
      time: 90,
      integrity: 100,
      spawnedTypes: [],
    })
    expect(better.newRecord).toBe(true)
    expect(better.save.records['0-1'].bestTime).toBe(90)
    expect(better.save.records['0-1'].bestIntegrity).toBe(100)
    expect(better.firstClear).toBe(false)
  })

  it('导出 / 导入 往返不丢档', () => {
    const save = applyRun(emptySave('T1'), {
      levelId: '0-1',
      won: true,
      phi: true,
      time: 143.2,
      integrity: 100,
      spawnedTypes: ['mote', 'clot'],
    }).save
    const round = parseText(exportText(save))
    expect(round).not.toBeNull()
    expect(round!.codex.sort()).toEqual(['clot', 'mote'])
    expect(round!.records['0-1'].bestTime).toBe(143.2)
    expect(round!.records['0-1'].phi).toBe(true)
    expect(round!.settings.grid).toBe(true)
  })

  it('坏 JSON 不会把存档弄坏', () => {
    expect(parseText('{oops')).toBeNull()
    expect(parseText('{}')?.codex).toEqual([])
    expect(parseText('{"codex": "not-array"}')?.codex).toEqual([])
  })

  // T7.1：声音开关加进 settings 之后，老存档（没有这两个字段）要默认打开，
  // 而不是被读成 false —— 否则升级一次所有人的声音就静音了
  it('老存档读进来，音效与音乐默认都是开', () => {
    const old = parseText(JSON.stringify({ version: 'T6.4.1', codex: [], records: {} }))
    expect(old?.settings.sfx).toBe(true)
    expect(old?.settings.music).toBe(true)
    // 用户主动关掉的要留住
    const off = parseText(JSON.stringify({ settings: { sfx: false, music: false } }))
    expect(off?.settings.sfx).toBe(false)
    expect(off?.settings.music).toBe(false)
  })

  it('帧率上限有默认值，旧档兼容且保留有效选项', () => {
    expect(parseText('{}')?.settings.fpsLimit).toBe(120)
    expect(parseText('{"settings":{"fpsLimit":0}}')?.settings.fpsLimit).toBe(0)
    expect(parseText('{"settings":{"fpsLimit":60}}')?.settings.fpsLimit).toBe(60)
    expect(parseText('{"settings":{"fpsLimit":75}}')?.settings.fpsLimit).toBe(120)
  })

  it('T5 迁移：旧 lastRun 里的 mode 读取时忽略、写回时不再写', () => {
    const legacy = parseText(
      JSON.stringify({
        lastLevel: '0-1',
        lastRun: { levelId: '0-1', mode: 'clear', difficulty: 'balanced' },
      }),
    )
    expect(legacy).not.toBeNull()
    expect(legacy!.lastRun).toEqual({ levelId: '0-1', difficulty: 'balanced' })

    const written = markLastRun(legacy!, { levelId: '0-1', difficulty: 'shifting' })
    expect(JSON.stringify(written)).not.toContain('mode')
    expect(written.lastRun).toEqual({ levelId: '0-1', difficulty: 'shifting' })

    // 只有 mode 没有 difficulty 的旧记录：整条丢弃，退回选关详情（不许白屏）
    const broken = parseText(JSON.stringify({ lastRun: { levelId: '0-1', mode: 'tide' } }))
    expect(broken?.lastRun ?? null).toBeNull()
  })
})
