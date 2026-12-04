import { expect, it } from 'vitest'
import { applyRun, exportText, parseText } from '../src/save/save'
import { emptySave } from '../src/save/types'

it('失败不发奖励，通关发放并持久化，重打不重复解锁', () => {
  const start = emptySave('test')
  const run = {levelId:'0-1', won:false, phi:false, time:1, integrity:100, spawnedTypes:[], rewards:{towers:['ore'], parts:['part-a','part-b']}}
  const lost = applyRun(start,run)
  expect(lost.save.rewards).toEqual({towers:[], parts:[]})
  const win = applyRun(lost.save,{...run, won:true})
  expect(win.newRewards).toEqual(run.rewards)
  expect(parseText(exportText(win.save))?.rewards).toEqual(run.rewards)
  expect(applyRun(win.save,{...run, won:true}).newRewards).toEqual({towers:[],parts:[]})
})
