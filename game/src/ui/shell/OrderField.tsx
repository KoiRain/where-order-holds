import { useEffect, useLayoutEffect, useRef } from 'react'
import { fieldBackdrop, paintOrderFieldArt, paintOrderSpans } from './orderFieldDrawing'
import { fieldLayout } from './orderFieldLayout'
import { passageFrame, PASSAGE_MS } from './orderPassage'

/**
 * The title field is decoration, so it renders below native density and its dense
 * vector composition is authored into a plate that is reused for a few frames.
 * Only dust moves every frame; the travel moves one bitmap. Everything the loop
 * needs lives in refs so re-rendering never reallocates the canvas mid-move.
 */
const FIELD_DPR = 1.25
const PLATE_MS = 72

export function OrderField({ traveling, onArrival }: { traveling: boolean; onArrival: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const travelingRef = useRef(traveling)
  const arrivalRef = useRef(onArrival)
  const startRef = useRef<(() => void) | null>(null)
  arrivalRef.current = onArrival

  useEffect(() => {
    travelingRef.current = traveling
    startRef.current?.()
  }, [traveling])

  useLayoutEffect(() => {
    const canvas = canvasRef.current!
    const host = canvas.parentElement!
    const pen = canvas.getContext('2d')!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, elapsed = 0, previous = performance.now(), lastPlate = -1e9, clock = 0
    let width = 0, height = 0, dpr = 0
    let back: HTMLCanvasElement | null = null
    let plate: HTMLCanvasElement | null = null
    let art: HTMLCanvasElement | null = null
    let artPen: CanvasRenderingContext2D | null = null
    const copy = (source: HTMLCanvasElement) => {
      const next = document.createElement('canvas')
      next.width = source.width; next.height = source.height
      next.getContext('2d')!.drawImage(source, 0, 0)
      return next
    }
    const paint = (now: number) => {
      cancelAnimationFrame(frame)
      const delta = Math.max(0, Math.min(64, now - previous))
      previous = now
      if (document.hidden) return
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      const density = Math.min(devicePixelRatio, FIELD_DPR)
      if (width !== w || height !== h || dpr !== density) {
        width = w; height = h; dpr = density
        canvas.width = Math.ceil(w*dpr); canvas.height = Math.ceil(h*dpr)
        back = fieldBackdrop(w,h,dpr)
        art = null; lastPlate = -1e9
      }
      if (travelingRef.current) {
        // Captured from the frame already on screen: the canvas is never cleared here.
        if (!plate) plate = copy(canvas)
        elapsed += delta
        const progress = Math.min(1, elapsed / (motion.matches ? 180 : PASSAGE_MS))
        const focus = fieldLayout(w,h), camera = passageFrame(progress,focus,{width:w,height:h})
        pen.setTransform(dpr,0,0,dpr,0,0)
        pen.clearRect(0,0,w,h)
        pen.save()
        pen.translate(focus.x + camera.dx, focus.y + camera.dy)
        pen.scale(camera.scale, camera.scale)
        pen.drawImage(plate, -focus.x, -focus.y, w, h)
        pen.restore()
        host.style.setProperty('--passage-progress',String(progress))
        host.style.setProperty('--passage-ink',String(motion.matches ? 1-progress : camera.ink))
        host.style.setProperty('--passage-type',String(1-progress))
        host.style.setProperty('--survey-print',String(Math.min(1,progress*1.6)))
        if (progress >= 1) { arrivalRef.current(); return }
      } else {
        if (!motion.matches) clock += delta / 1000
        if (!art) {
          art = document.createElement('canvas')
          art.width = canvas.width; art.height = canvas.height
          artPen = art.getContext('2d')
        }
        if (now - lastPlate > PLATE_MS || motion.matches) {
          paintOrderFieldArt(artPen!, back!, w, h, dpr, clock)
          lastPlate = now
        }
        pen.setTransform(dpr,0,0,dpr,0,0)
        pen.drawImage(art, 0, 0, w, h)
        paintOrderSpans(pen, w, h, dpr, clock)
      }
      if (travelingRef.current || !motion.matches) frame = requestAnimationFrame(paint)
    }
    startRef.current = () => {
      cancelAnimationFrame(frame)
      elapsed = 0
      plate = null
      previous = performance.now()
      if (!document.hidden) paint(performance.now())
    }
    const refresh = () => paint(performance.now())
    const observer = new ResizeObserver(refresh)
    observer.observe(canvas); motion.addEventListener('change',refresh)
    document.addEventListener('visibilitychange',refresh); refresh()
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame); motion.removeEventListener('change',refresh)
      document.removeEventListener('visibilitychange',refresh)
      for (const name of ['passage-progress','passage-ink','passage-type','survey-print']) host.style.removeProperty(`--${name}`)
    }
  },[])
  return <canvas className="order-field" ref={canvasRef} aria-hidden="true"/>
}
