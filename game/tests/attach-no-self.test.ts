// Terry 2026-11-13：「附槽件在只作为附槽时不需要填"我是什么"的类」
//
// 也就是说：一件只当附槽用的件，`self` 可以是空的；判它能不能贴到某个宿主身上，
// 看它声明的「能修饰什么类」(`need`) 就够了——附槽自己没有类。

import { describe, it, expect } from 'vitest'
import table from '../src/data/parts6.json'
import { canAttachClass } from '../src/core/part6'

const parts = (table as any).parts as any[]
const pick = (name: string) => parts.find((p) => p.name === name)

describe('附槽件不填「我是什么」也成立', () => {
  it('self 为空、need 命中的件，能贴进对应宿主的附槽', () => {
    const host = { ...pick('制式基座'), attachClasses: ['件'] }
    const bare = { ...pick('偏转镜'), self: [], need: ['件'] } as any
    expect(canAttachClass(bare, host as any)).toBe(true)
  })

  it('self 为空、need 不命中的件，仍然被拒', () => {
    const host = { ...pick('制式长弦'), attachClasses: ['力'] }
    const bare = { ...pick('偏转镜'), self: [], need: ['件'] } as any
    expect(canAttachClass(bare, host as any)).toBe(false)
  })

  it('宿主没有类约束（attachClasses 空）时谁都能贴', () => {
    const host = { ...pick('序流'), attachClasses: [] }
    const bare = { ...pick('偏转镜'), self: [] } as any
    expect(canAttachClass(bare, host as any)).toBe(true)
  })

  it('上树件（base/body）依然要有 self，不能靠这条放行', () => {
    const treeParts = parts.filter((p) => p.pos?.some((x: string) => x === 'base' || x === 'body'))
    const missing = treeParts.filter((p) => !(p.self || []).length).map((p) => p.name)
    expect(missing, '上树的件必须写自己是啥，别人要靠它接').toEqual([])
  })
})
