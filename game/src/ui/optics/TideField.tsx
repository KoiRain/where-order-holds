import { useEffect, useLayoutEffect, useRef } from 'react'
import { surveyProjection, type SurveyCamera } from './surveyTerrain'
import { createReliefCache, drawSignalProjection, hash, mix, smooth } from './signalProjection'

// Draw in a 1440 × 900 composition. The lens, the suspended anchor and the water
// each have their own depth; the UI is painted separately at native resolution.
export function TideField({ scene, surveyCamera, paused = false, snapCamera = false, warm = false }: {
  scene: 'start' | 'select'
  surveyCamera?: SurveyCamera
  paused?: boolean
  /** 过场时直接落到目标机位：中间态的海面混合每帧要一百多毫秒，看不见又拖慢运镜 */
  snapCamera?: boolean
  /** 翻一次就让暂停中的画布补画一帧（首页预热选关波面用） */
  warm?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  // 首页也先把选关的波面画好（被首页盖住看不见）：点进选关时不再现建，运镜才连得上
  const destination = useRef(1)
  const repaintStatic = useRef<() => void>(undefined)
  const pausedRef = useRef(paused)
  const snapRef = useRef(snapCamera)
  const syncLoop = useRef<() => void>(undefined)
  const refreshRef = useRef<() => void>(undefined)
  useLayoutEffect(() => {
    repaintStatic.current?.()
  }, [scene])
  useLayoutEffect(() => {
    pausedRef.current = paused
    syncLoop.current?.()
  }, [paused])
  useLayoutEffect(() => {
    snapRef.current = snapCamera
    syncLoop.current?.()
  }, [snapCamera])
  useLayoutEffect(() => {
    if (warm) syncLoop.current?.()
  }, [warm])
  useEffect(() => {
    const canvas = ref.current!
    const c = canvas.getContext('2d', { alpha: false })
    if (!c) return
    const ctx = c
    const reliefCache = createReliefCache()
    const atmosphere = document.createElement('canvas').getContext('2d', { alpha: false })
    let atmosphereAt = -1
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let request = 0,
      last = 0,
      elapsed = 0,
      width = 1,
      height = 1,
      cssWidth = 1,
      cssHeight = 1
    let aimX = 0,
      aimY = 0,
      px = 0,
      py = 0
    let camera = destination.current
    const dust = Array.from({ length: 105 }, (_, i) => ({
      x: hash(i) * 1500,
      y: hash(i + 310) * 960,
      speed: 0.4 + hash(i + 200) * 1.8,
    }))
    function glow(x: number, y: number, radius: number, light: string, layer = ctx) {
      const fill = layer.createRadialGradient(x, y, 0, x, y, radius)
      fill.addColorStop(0, light)
      fill.addColorStop(1, 'transparent')
      layer.fillStyle = fill
      layer.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    function paintAtmosphere(layer: CanvasRenderingContext2D, map: number, scale: number, left: number, top: number) {
      layer.setTransform(1, 0, 0, 1, 0, 0)
      layer.fillStyle = '#080e14'
      layer.fillRect(0, 0, width, height)
      layer.setTransform(scale, 0, 0, scale, left, top)
      glow(mix(1010, 477, map), mix(360, 445, map), 680, 'rgba(70,137,160,.38)', layer)
      glow(mix(1370, 1090, map), 486, 620, 'rgba(153,32,57,.45)', layer)
      glow(mix(1445, 1050, map), 715, 485, 'rgba(194,65,94,.26)', layer)
      if (map > 0) {
        layer.globalAlpha = map
        glow(314, 703, 330, 'rgba(76,168,197,.22)', layer)
        layer.globalAlpha = 1
      }
    }
    // Exploded axial section: two banks of machined jaws constrain a luminous core.
    function anchor(t: number) {
      ctx.save()
      ctx.translate(965 + px * 13 + camera * 55, 390 + py * 7 - camera * 155)
      ctx.rotate(-.43)
      ctx.fillStyle = '#091317'
      ctx.fillRect(-18, -232, 36, 466)
      ctx.fillStyle = '#b7eee8'
      ctx.fillRect(-4, -218, 8, 427)
      const separation = 10 + Math.sin(t * .58) * 5
      for (let j = 0; j < 11; j++) {
        const y = j * 36 - 191
        const width = 52 + Math.sin((j + .5) / 11 * Math.PI) * 83
        for (const side of [-1, 1]) {
          ctx.save(); ctx.scale(side, 1); ctx.translate(separation, y)
          ctx.beginPath(); ctx.moveTo(8,-12); ctx.lineTo(width-22,-12); ctx.lineTo(width,-3); ctx.lineTo(width-9,15); ctx.lineTo(22,18); ctx.lineTo(8,8); ctx.closePath()
          ctx.fillStyle = side < 0 ? '#637875' : '#34484b'; ctx.fill()
          ctx.beginPath(); ctx.moveTo(8,-12); ctx.lineTo(width-22,-12); ctx.lineTo(width,-3); ctx.lineTo(31,-3); ctx.closePath()
          ctx.fillStyle = side < 0 ? '#dae5db' : '#99afac'; ctx.fill()
          ctx.fillStyle = '#102024'; ctx.fillRect(32,2,width-59,4)
          ctx.fillStyle = j === 5 ? '#e5fdf1' : '#6abfba'; ctx.fillRect(13,-6,5,13)
          ctx.restore()
        }
      }
      ctx.restore()
    }
    function draw() {
      const t = elapsed / 1000
      px += (aimX - px) * 0.13
      py += (aimY - py) * 0.13
      const aspect = width / height
      const map = smooth(camera)
      const seaLight = 1 - smooth(camera / 0.72)
      const scale = Math.max(width / 1440, height / 900)
      const framing = mix(aspect < 1.1 ? 0.73 : 0.5, 0.5, map)
      const left = (width - 1440 * scale) * framing
      const top = (height - 900 * scale) * 0.5
      if (atmosphere && (camera === 0 || camera === 1)) {
        if (atmosphereAt !== camera) {
          atmosphere.canvas.width = width
          atmosphere.canvas.height = height
          paintAtmosphere(atmosphere, map, scale, left, top)
          atmosphereAt = camera
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.drawImage(atmosphere.canvas, 0, 0)
        ctx.setTransform(scale, 0, 0, scale, left, top)
      } else {
        paintAtmosphere(ctx, map, scale, left, top)
      }
      if (seaLight > 0) {
        ctx.globalAlpha = seaLight
        // Long oblique shafts cross the atmospheric haze, converging above the sea.
        ctx.save()
        ctx.transform(1, 0, 0.45, 1, 0, 0)
        for (let i = 0; i < 6; i++) {
          const x = 533 + i * 87 + Math.sin(t * 0.16 + i) * 24 + px * 8
          const width = 32 + hash(i + 24) * 90
          const beam = ctx.createLinearGradient(x, 0, x + width, 0)
          beam.addColorStop(0, 'transparent')
          beam.addColorStop(
            0.58,
            `rgba(174,227,233,${0.025 + hash(i + 18) * 0.046})`,
          )
          beam.addColorStop(1, 'transparent')
          ctx.fillStyle = beam
          ctx.fillRect(x, 0, width, 900)
        }
        ctx.restore()
        ctx.save()
        ctx.translate(992 + px * 4 + camera * 65, 361 + py * 3 - camera * 170)
        ctx.rotate(-0.29)
        ctx.strokeStyle = 'rgba(170,211,213,.21)'
        ctx.lineWidth = 0.85
        ctx.beginPath()
        ctx.arc(0, 0, 240, -2.62, 1.93)
        ctx.stroke()
        for (let i = 0; i < 92; i++) {
          const a = i * 0.049 - 2.59
          const r = i % 5 ? 244 : 249
          ctx.beginPath()
          ctx.moveTo(Math.cos(a) * 240, Math.sin(a) * 240)
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
          ctx.stroke()
        }
        ctx.restore()
        anchor(t)
        // The anchor sweeps across the water. Echoes retain their position as the lens dives.
        ctx.save()
        ctx.translate(995 + px * 8 + camera * 65, 595 + py * 6 + camera * 120)
        for (let ring = 0; ring < 7; ring++) {
          const phase = (t * .37 + ring / 7) % 1
          const radius = 28 + phase * 510
          ctx.beginPath()
          ctx.ellipse(0, 0, radius, radius * .23, -.09, .2, Math.PI * 1.88)
          ctx.lineWidth = 1.15 - phase * .63
          ctx.strokeStyle = `rgba(127,230,255,${.38 * (1 - phase)})`
          ctx.stroke()
        }
        for (let signal = 0; signal < 46; signal++) {
          const advance = (hash(signal + 308) + t * .19) % 1
          const side = signal % 3 === 0 ? -1 : 1
          const x = side * (53 + hash(signal * 37) * 420) + 24 * Math.sin(t * .65 + signal)
          const y = (hash(signal * 51) - .45) * 190 - advance * 17
          const flash = Math.sin(advance * Math.PI) ** 6
          ctx.strokeStyle = side > 0 ? `rgba(238,105,134,${flash * .58})` : `rgba(127,230,255,${flash * .49})`
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(x, y - 11 - hash(signal * 15) * 30)
          ctx.lineTo(x, y)
          ctx.lineTo(x + 7, y + 2)
          ctx.stroke()
          ctx.fillStyle = ctx.strokeStyle
          ctx.fillRect(x - 1, y - 1, 3, 3)
        }
        ctx.restore()
        glow(1075, 601 + Math.sin(t * 0.8) * 9, 145, 'rgba(236,72,105,.26)')
        ctx.globalAlpha = 1
      }
      const survey = camera > 0 && surveyCamera
        ? surveyProjection(ctx, surveyCamera, aspect, cssWidth, cssHeight, t, motion.matches)
        : undefined
      drawSignalProjection(ctx, t, camera, px, py, aspect, survey, reliefCache, motion.matches)
      if (seaLight > 0) {
        ctx.globalAlpha = seaLight
        // Broken reflections belong to the wave surface. They recede below the lens.
        for (let i = 0; i < 112; i++) {
          const depth = hash(i + 731)
          const phase = t * (0.45 + depth) + i
          const x = 1002 + px * 12 + (hash(i + 103) - 0.5) * (38 + depth * 385) + 13 * Math.sin(phase)
          const y = 588 + depth * depth * 327 + 4 * Math.sin(phase) + camera * 120
          ctx.fillStyle = `rgba(164,231,237,${(0.06 + 0.1 * Math.sin(phase) ** 2) * (1 - depth * 0.68)})`
          ctx.fillRect(x, y, 2 + hash(i + 918) * 19, 0.8 + depth * 0.6)
        }
        glow(997, 590 + Math.sin(t * 0.55) * 7, 105, 'rgba(123,231,232,.16)')
        ctx.globalAlpha = 1
      }
      if (survey && map === 1) return
      for (const p of dust) {
        const x = ((p.x + t * p.speed * 4) % 1500) + px * p.speed * 3
        const y = 920 - ((p.y + t * p.speed * 6) % 960)
        const color = x > mix(1210, 1010, map) ? '244,115,144' : '190,237,239'
        ctx.fillStyle = `rgba(${color},${0.16 + p.speed * 0.19})`
        ctx.fillRect(x, y, p.speed, p.speed)
      }
    }
    const tick = (now: number) => {
      request = 0
      if (document.hidden) return
      const approaching = camera !== destination.current
      if (!last || now - last >= (approaching ? 15 : 32)) {
        const delta = last ? Math.min(now - last, 160) : 0
        elapsed += delta
        last = now
        if (motion.matches || snapRef.current) camera = destination.current
        else {
          const remaining = destination.current - camera
          camera += Math.sign(remaining) * Math.min(Math.abs(remaining), delta / 1250)
        }
        draw()
      }
      if (!motion.matches && !pausedRef.current) request = requestAnimationFrame(tick)
    }
    syncLoop.current = () => {
      cancelAnimationFrame(request)
      last = 0
      if (pausedRef.current) camera = destination.current
      if (!document.hidden) tick(performance.now())
    }
    const refresh = () => {
      cssWidth = Math.max(1, canvas.clientWidth)
      cssHeight = Math.max(1, canvas.clientHeight)
      // The glass and labels stay at native resolution. Soft lighting and terrain
      // share a bounded raster budget even on high-DPI or ultrawide displays.
      // 固定 0.8 密度：收尾时不再改画布尺寸，避免进入选关那一瞬重建整张浮雕
      const ratio = Math.min(devicePixelRatio, 1, Math.sqrt(1_360_000 / (cssWidth * cssHeight))) * .72
      const nextWidth = Math.max(1, Math.round(cssWidth * ratio))
      const nextHeight = Math.max(1, Math.round(cssHeight * ratio))
      if (nextWidth !== width || nextHeight !== height || atmosphereAt < 0) {
        width = canvas.width = nextWidth
        height = canvas.height = nextHeight
        atmosphereAt = -1
      }
      if (motion.matches) {
        aimX = px = aimY = py = 0
      }
      syncLoop.current?.()
    }
    refreshRef.current = refresh
    repaintStatic.current = () => {
      if (motion.matches && !pausedRef.current && !document.hidden) {
        camera = destination.current
        draw()
      }
    }
    if (surveyCamera) surveyCamera.repaint = repaintStatic.current
    const point = (e: PointerEvent) => {
      if (!motion.matches && !pausedRef.current && e.pointerType !== 'touch') {
        aimX = (e.clientX / innerWidth) * 2 - 1
        aimY = (e.clientY / innerHeight) * 2 - 1
      }
    }
    const recenter = () => {
      aimX = aimY = 0
    }
    document.documentElement.addEventListener('pointerleave', recenter)
    const observer = new ResizeObserver(refresh)
    observer.observe(canvas)
    window.addEventListener('pointermove', point, { passive: true })
    document.addEventListener('visibilitychange', refresh)
    motion.addEventListener('change', refresh)
    refresh()
    return () => {
      syncLoop.current = undefined
      repaintStatic.current = undefined
      if (surveyCamera) surveyCamera.repaint = null
      document.documentElement.removeEventListener('pointerleave', recenter)
      observer.disconnect()
      cancelAnimationFrame(request)
      window.removeEventListener('pointermove', point)
      document.removeEventListener('visibilitychange', refresh)
      motion.removeEventListener('change', refresh)
    }
  }, [surveyCamera])
  return <canvas className="tide-field" ref={ref} aria-hidden="true" />
}
