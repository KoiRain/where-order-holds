import { describe, expect, it } from 'vitest'
import { campaignFront } from '../src/save/campaign'
import { applyRun, exportText, parseText } from '../src/save/save'
import { emptyRecord, emptySave } from '../src/save/types'

const sector = (locked: boolean, ids: string[]) => ({ locked, levels: ids.map(id => ({ id })) })
const sectors = [sector(false, ['0-1', 'test-0-4', '0-2', '0-3']), sector(true, ['1-1']), sector(false, ['2-1'])]
const win = { ...emptyRecord(), wins: 1 }

describe('扇区前沿', () => {
  it('依次开启有效关卡，跳过测试关和封闭扇区', () => {
    expect(campaignFront(sectors, {})).toEqual({ frontier: '0-1', unlocked: new Set(['0-1']) })
    expect(campaignFront(sectors, { '0-1': win })).toEqual({ frontier: '0-2', unlocked: new Set(['0-1', '0-2']) })
    expect(campaignFront(sectors, { '0-1': win, '0-2': win, '0-3': win })).toEqual({
      frontier: '2-1', unlocked: new Set(['0-1', '0-2', '0-3', '2-1']),
    })
  })

  it('旧存档或开发者越级的记录不会跳过前面未通关的关卡', () => {
    expect(campaignFront(sectors, { '0-2': win })).toEqual({ frontier: '0-1', unlocked: new Set(['0-1']) })
    expect(campaignFront(sectors, { '0-1': win, '0-2': win }).frontier).toBe('0-3')
  })

  it('回写最高通关难度，降档重打和高难失败都不会覆盖它', () => {
    const outcome = { levelId: '0-1', won: true, phi: false, time: 100, integrity: 60, spawnedTypes: [] }
    const a = applyRun(emptySave('T1'), { ...outcome, difficulty: 'shifting', nextLevelId: '0-2' }).save
    expect(a.unlockedLevels).toContain('0-2')
    const b = applyRun(a, { ...outcome, difficulty: 'steadfast' }).save
    const c = applyRun(b, { ...outcome, won: false, difficulty: 'collapsing' }).save
    expect(parseText(exportText(c))?.records['0-1'].bestClearDifficulty).toBe('shifting')
    const d = applyRun(c, { ...outcome, difficulty: 'collapsing' }).save
    expect(parseText(exportText(d))?.records['0-1'].bestClearDifficulty).toBe('collapsing')
  })
})