/** Keep the contact print inside its control, even on tiny icon keys. */
export function contactWindow(box: Pick<DOMRect, 'left'|'top'|'width'|'height'>, point?: {x:number;y:number}) {
  if (!(box.width > 0 && box.height > 0)) return null
  const width = Math.min(64,box.width), height = Math.min(24,box.height)
  const pin = (v:number,lo:number,hi:number) => Math.max(lo,Math.min(v,hi))
  return {x:pin(point?.x ?? box.left+box.width/2,box.left+width/2,box.left+box.width-width/2),
    y:pin(point?.y ?? box.top+box.height/2,box.top+height/2,box.top+box.height-height/2),width,height}
}
