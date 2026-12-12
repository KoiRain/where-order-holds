import { describe, expect, it } from 'vitest'
import { beginBoardPress, dragDelta, isBoardClick } from '../src/game/boardPress'

const pointer = (clientX: number, clientY: number, button = 0, pointerId = 1) => ({
  clientX, clientY, button, pointerId,
})

describe('战场点击与镜头拖动', () => {
  it('放塔时多次小幅抖动不累计为拖动', () => {
    const press = beginBoardPress(pointer(100, 100), true)
    for (const [x, y] of [[106, 105], [94, 95], [107, 103]]) {
      expect(dragDelta(press, pointer(x, y, -1))).toBeNull()
    }
    expect(isBoardClick(press, pointer(107, 103))).toBe(true)
  })

  it('越过拖动阈值才移动镜头，拖回起点也不落塔；下一次按下独立判定', () => {
    const press = beginBoardPress(pointer(100, 100), true)
    expect(dragDelta(press, pointer(109, 100, -1))).toBeNull()
    expect(dragDelta(press, pointer(110, 100, -1))).toEqual({ x: 10, y: 0 })
    expect(dragDelta(press, pointer(100, 100, -1))).toEqual({ x: -10, y: 0 })
    expect(isBoardClick(press, pointer(100, 100))).toBe(false)
    expect(isBoardClick(beginBoardPress(pointer(100, 100), true), pointer(100, 100))).toBe(true)
  })

  it('没有收到中间的移动事件时也检查抬起坐标，其他指针不能触发点击', () => {
    const press = beginBoardPress(pointer(100, 100), true)
    expect(isBoardClick(press, pointer(110, 100))).toBe(false)
    expect(isBoardClick(press, pointer(100, 100, 0, 2))).toBe(false)
    expect(dragDelta(press, pointer(200, 200, -1, 2))).toBeNull()
    expect(isBoardClick(press, pointer(100, 100))).toBe(true)
  })

  it('普通镜头操作仍用原来的 4 像素阈值，中键不能触发点击', () => {
    const press = beginBoardPress(pointer(100, 100, 1), false)
    expect(dragDelta(press, pointer(103, 100, -1))).toBeNull()
    expect(dragDelta(press, pointer(104, 100, -1))).toEqual({ x: 4, y: 0 })
    expect(isBoardClick(beginBoardPress(pointer(100, 100, 1), false), pointer(100, 100, 1))).toBe(false)
  })
})
