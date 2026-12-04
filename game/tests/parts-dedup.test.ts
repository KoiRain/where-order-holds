// Terry 2026-11-13 反馈：
//   「光是两连发三连发的配件你就写了五六条，加速装填的也有三个，
//     像增加附槽和枝数量、效果一点没变的配件又有三四个…」
//
// 这条测试把"别写重复件"落成闸门：
//   1. 已被合并/删除的 7 件不许再回来（磨石/拉弦器/粗绳/皮垫/三脚支架/铆接桁架/导轨座）。
//   2. 同一星级 + 同一位置 + 同一套机制键 = 重复件，不许同时存在
//      （跨星级的"低配版"允许，那是梯度，不是重复）。
//   3. 加速装填必须按星级递增：低星的不能比高星的还快。

import { describe, it, expect } from 'vitest'
import table from '../src/data/parts6.json'
import { MECH6_BY_NAME } from '../src/core/sim'

const MERGED = ['磨石', '粗绳', '皮垫', '铆接桁架', '导轨座']   // 2026-11-13 去重实际删掉的 5 件

describe('配件不许重复（Terry 2026-11-13）', () => {
  const parts = (table as any).parts as any[]
  const byName = new Map(parts.map((p) => [p.name, p]))
  // 用"机制值"当签名：同名键但数值不同（穿透 1 个 vs 2 个）算两件，不算重复
  const mechKeys = (name: string) => {
    const m = (MECH6_BY_NAME as any)[name]
    return m ? JSON.stringify(m) : ''
  }

  it('被合并掉的件不许再回来', () => {
    const back = MERGED.filter((n) => byName.has(n))
    expect(back, '这些件已经合并/删除，别再悄悄加回来').toEqual([])
  })

  it('同星级 + 同位置 + 同机制 = 重复件', () => {
    const seen = new Map<string, string[]>()
    for (const p of parts) {
      const k = mechKeys(p.name)
      if (!k) continue
      const key = `${p.star}|${p.kind}|${k}`
      seen.set(key, [...(seen.get(key) ?? []), p.name])
    }
    const dup = [...seen.entries()].filter(([, names]) => names.length > 1)
    expect(dup.map(([k, names]) => `${k} → ${names.join(' / ')}`), '同档同位置的重复件，留一件就够').toEqual([])
  })

  it('加速装填按星级递增（低星不许比高星更快）', () => {
    const haste = parts
      .filter((p) => Object.keys((MECH6_BY_NAME as any)[p.name] ?? {}).join() === 'haste')
      .map((p) => ({ name: p.name, star: p.star, mul: (MECH6_BY_NAME as any)[p.name].haste.mul }))
      .sort((a, b) => a.star - b.star)
    for (let i = 1; i < haste.length; i++) {
      // mul 越小越快；星级升高时不许变慢
      expect(haste[i].mul, `${haste[i].star}★ ${haste[i].name} 比 ${haste[i - 1].star}★ ${haste[i - 1].name} 还慢`).toBeLessThanOrEqual(haste[i - 1].mul)
    }
  })
})
