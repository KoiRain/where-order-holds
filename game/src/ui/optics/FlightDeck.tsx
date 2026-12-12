import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { SurveyCamera } from './surveyTerrain'
import { TideField } from './TideField'
import { contactWindow } from './contactWindow'

export function FlightDeck({
  scene,
  children,
  surveyCamera,
  listOpen = false,
  traveling = false,
  launch = null,
  arriving = null,
  warm = false,
}: {
  scene: 'start' | 'select' | 'game'
  children: ReactNode
  surveyCamera?: SurveyCamera
  traveling?: boolean
  listOpen?: boolean
  /** 选关 → 关卡：地图从这一点放大。 */
  launch?: { x: number; y: number } | null
  /** 关卡 → 选关：地图从这一点开始缩小。 */
  arriving?: { x: number; y: number } | null
  warm?: boolean
}) {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = frame.current!
    const lamp = host.querySelector<HTMLElement>('.deck-pointer')!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let x = 0,
      y = 0,
      request = 0
    let control: HTMLElement | null = null
    const paint = () => {
      request = 0
      if (motion.matches) return
      if (scene !== 'game') {
        host.style.setProperty('--yaw', `${(x / innerWidth - 0.5) * 7}deg`)
        host.style.setProperty('--pitch', `${(0.5 - y / innerHeight) * 5}deg`)
      }
      lamp.style.transform = `translate3d(${x}px,${y}px,0)`
      lamp.style.opacity = '1'
      if (control?.isConnected) {
        const box = control.getBoundingClientRect()
        control.style.setProperty('--light-x', `${x - box.left}px`)
        control.style.setProperty('--light-y', `${y - box.top}px`)
      }
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || motion.matches) return
      x = event.clientX
      y = event.clientY
      control = (event.target as Element).closest(
        'button, [role="button"], summary',
      )
      if (!request) request = requestAnimationFrame(paint)
    }
    const reset = () => {
      cancelAnimationFrame(request)
      request = 0
      lamp.style.opacity = '0'
      host.style.removeProperty('--pitch')
      host.style.removeProperty('--yaw')
    }
    const printContact = (target: EventTarget | null, point?: {x:number;y:number}) => {
      if (motion.matches || !(target instanceof Element)) return
      const control = target.closest<HTMLElement>('button, summary, select, [role="button"], [role="radio"], [role="switch"]')
      if (!control || control.matches(':disabled,[aria-disabled="true"]') || control.closest('[inert]')) return
      const frame = contactWindow(control.getBoundingClientRect(), point)
      if (!frame) return
      const pulse = document.createElement('i')
      pulse.className = 'contact-print'
      pulse.setAttribute('aria-hidden','true')
      Object.assign(pulse.style, {left:`${frame.x-frame.width/2}px`,top:`${frame.y-frame.height/2}px`,width:`${frame.width}px`,height:`${frame.height}px`})
      ;(control.closest('dialog:modal') ?? document.body).append(pulse)
      const fx = pulse.animate([{opacity:.95,transform:'scaleX(.45)'},{opacity:.66,offset:.36,transform:'scaleX(1)'},{opacity:0,transform:'scaleX(1)'}], {duration:300,easing:'ease-out'})
      fx.finished.then(()=>pulse.remove(),()=>pulse.remove())
    }
    const click = (e: PointerEvent) => { if (e.button===0) printContact(e.target,{x:e.clientX,y:e.clientY}) }
    const keyboardClick = (e: MouseEvent) => { if (e.detail===0) printContact(e.target) }
    host.addEventListener('pointermove', move, { passive: true })
    host.addEventListener('pointerleave', reset)
    host.addEventListener('pointerdown', click, true)
    host.addEventListener('click', keyboardClick, true)
    motion.addEventListener('change', reset)
    return () => {
      reset()
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerleave', reset)
      host.removeEventListener('pointerdown', click, true)
      host.removeEventListener('click', keyboardClick, true)
      motion.removeEventListener('change', reset)
    }
  }, [scene])
  return (
    <div ref={frame} className="flight-deck" data-scene={scene} data-passage={traveling || undefined}
          data-launch={launch ? '' : undefined}
          data-arrive={arriving ? '' : undefined}
          style={launch || arriving ? ({ '--launch-x': `${(launch ?? arriving)!.x}px`, '--launch-y': `${(launch ?? arriving)!.y}px` } as CSSProperties) : undefined}>
      {/* 首页就把潮面画好并停住：切到选关时只动相机，不在点击那一刻再初始化 */}
      {scene !== 'game' && <TideField scene={scene} surveyCamera={surveyCamera} paused={listOpen || scene === 'start'} snapCamera={traveling} warm={warm} />}
      {children}
      <i aria-hidden="true" className="deck-pointer" />
    </div>
  )
}
