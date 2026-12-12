interface BoardPointer {
  pointerId: number
  button: number
  clientX: number
  clientY: number
}

export interface BoardPress {
  pointerId: number
  button: number
  placing: boolean
  startX: number
  startY: number
  lastX: number
  lastY: number
  moved: boolean
}

export function beginBoardPress(e: BoardPointer, placing: boolean): BoardPress {
  return {
    pointerId: e.pointerId,
    button: e.button,
    placing,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    moved: false,
  }
}

function pastSlop(press: BoardPress, e: BoardPointer): boolean {
  // CSS 屏幕像素，不随地图缩放或设备像素比改变；衡量离起点多远，不累加抖动。
  return Math.hypot(e.clientX - press.startX, e.clientY - press.startY) >= (press.placing ? 10 : 4)
}

export function dragDelta(press: BoardPress, e: BoardPointer): { x: number; y: number } | null {
  if (e.pointerId !== press.pointerId || (!press.moved && !pastSlop(press, e))) return null
  press.moved = true
  const delta = { x: e.clientX - press.lastX, y: e.clientY - press.lastY }
  press.lastX = e.clientX
  press.lastY = e.clientY
  return delta
}

export function isBoardClick(press: BoardPress, e: BoardPointer): boolean {
  return press.pointerId === e.pointerId && press.button === 0 && e.button === 0 && !press.moved && !pastSlop(press, e)
}
