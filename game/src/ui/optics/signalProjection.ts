import { flowSurvey, printSurvey } from './surveyPrint'

export const mix = (a: number, b: number, u: number) => a + (b - a) * u
const clamp = (u: number) => Math.max(0, Math.min(1, u))
export const smooth = (u: number) => {
  const x = clamp(u)
  return x * x * (3 - 2 * x)
}
export const hash = (i: number) => {
  const n = Math.sin(i * 83.19 + 21.1) * 19341.3
  return n - Math.floor(n)
}

const order = '127,230,255'
const entropy = '248,117,147'
const ink = (rgb: string, a: number) => `rgba(${rgb},${a})`
export const signalRelief = (u: number, v: number) =>
  0.29 * Math.sin(u * 8 - v * 9) * Math.cos(v * 12 + u * 4) +
  0.18 * Math.sin(u * 14 + v * 20) +
  0.68 * Math.sin(u * 3.3 + v * 5) * Math.cos(v * 8 - u * 5)
const breach = (v: number) => 0.18 + 0.27 * Math.sin(7 * v - 0.7) - 0.14 * Math.sin(v * 16)

type Point = { u: number; v: number; h: number }
export type SignalProject = (u: number, v: number, h: number) => { x: number; y: number }

export function sampleSignalSurface(
  heightAt: (u: number, v: number) => number,
  firstColumn = 0, lastColumn = 124, firstRow = 0, lastRow = 75,
) {
  const rows = lastRow - firstRow + 1
  const columns = lastColumn - firstColumn + 1
  const mesh = Array.from({ length: rows }, (_, row) => {
    const v = (firstRow + row) / 75
    return Array.from({ length: columns }, (_, column) => {
      const u = ((firstColumn + column) / 124 - 0.5) * 2.3
      return { u, v, h: heightAt(u, v) }
    })
  })
  const crossSections = Array.from({ length: Math.ceil(columns / 4) }, (_, i) => mesh.map(row => row[i * 4]))
  const contours: { a: Point; b: Point }[] = []
  for (const h of [-0.58, -0.32, -0.07, 0.16, 0.42, 0.67, 0.91, 1.14, 1.37, 1.6, 1.83]) {
    for (let row = 0; row < rows - 3; row += 3) {
      for (let col = 0; col < columns - 4; col += 4) {
        const corners = [mesh[row][col], mesh[row][col + 4], mesh[row + 3][col + 4], mesh[row + 3][col]]
        const cuts = corners.flatMap((a, i) => {
          const b = corners[(i + 1) % corners.length]
          if ((a.h < h) === (b.h < h)) return []
          const f = (h - a.h) / (b.h - a.h)
          return [{ u: mix(a.u, b.u, f), v: mix(a.v, b.v, f), h }]
        })
        if (cuts.length === 4) {
          // In saddle cells, connect around the corners opposite the center's sign.
          const centerBelow = corners.reduce((sum, p) => sum + p.h, 0) / 4 < h
          if (centerBelow !== (corners[0].h < h)) cuts.push(cuts.shift()!)
        }
        for (let i = 0; i < cuts.length; i += 2) contours.push({ a: cuts[i], b: cuts[i + 1] })
      }
    }
  }
  return { mesh, crossSections, contours }
}

export interface SignalSurvey {
  surface: ReturnType<typeof sampleSignalSurface>
  heightAt(u: number, v: number): number
  frontAt(v: number): number
  shiftX: number
  shiftY: number
  seaOrigin: number
  frontRevision: number
  contacts: (Point & { phase: number; size: number })[]
  decorate(project: SignalProject, opacity: number): void
}

const menuSurface = sampleSignalSurface(signalRelief)
const contacts = Array.from({ length: 520 }, (_, i) => {
  const v = 0.02 + hash(i + 280) * 0.98
  const u = i % 3 ? (hash(i + 91) - 0.5) * 2.14 : breach(v) + (hash(i + 890) - 0.49) * 0.42
  const h = signalRelief(u, v)
  return { u, v, h, phase: hash(i + 42) * 6.28, size: 0.65 + hash(i + 10) * 1.9 }
})
function spreadAt(v: number, compact: number) {
  return mix(765 + 140 * v, 447 + 130 * v, compact)
}

export function projectSignalRelief(u: number, v: number, h: number, aspect: number) {
  const compact = clamp((1.5 - aspect) / 0.72)
  return {
    x: 720 + u * spreadAt(v, compact) + (v - 0.5) * 220,
    y: mix(70, 909, v) - u * mix(110, 73, compact) - h * (56 + v * 42),
  }
}

type TerrainSurface = SignalSurvey['surface']

export function createReliefCache() {
  const canvas = document.createElement('canvas')
  const layer = canvas.getContext('2d')
  let surface: TerrainSurface | undefined
  let frontRevision = 0, width = 0, height = 0, anchorX = 0, anchorY = 0
  return {
    draw(ctx: CanvasRenderingContext2D, survey: SignalSurvey, shiftX: number, shiftY: number,
      paint: (layer: CanvasRenderingContext2D, visible: VisibleArea) => void) {
      if (!layer) return false
      const { a: scale, e: left, f: top } = ctx.getTransform()
      const { width: w, height: h } = ctx.canvas
      const padX = Math.ceil(Math.min(w * .42, 420 * scale))
      const padY = Math.ceil(Math.min(h * .24, 200 * scale))
      let offsetX = (shiftX - anchorX) * scale
      let offsetY = (shiftY - anchorY) * scale
      if (w !== width || h !== height || surface !== survey.surface || frontRevision !== survey.frontRevision ||
          Math.abs(offsetX) > padX - 2 || Math.abs(offsetY) > padY - 2) {
        const cacheWidth = w + padX * 2
        const cacheHeight = h + padY * 2
        if (canvas.width !== cacheWidth) canvas.width = cacheWidth
        if (canvas.height !== cacheHeight) canvas.height = cacheHeight
        layer.setTransform(1, 0, 0, 1, 0, 0)
        layer.clearRect(0, 0, cacheWidth, cacheHeight)
        const translateX = left + padX, translateY = top + padY
        layer.setTransform(scale, 0, 0, scale, translateX, translateY)
        paint(layer, {
          left: -translateX / scale, right: (cacheWidth - translateX) / scale,
          top: -translateY / scale, bottom: (cacheHeight - translateY) / scale,
        })
        surface = survey.surface
        width = w
        height = h
        frontRevision = survey.frontRevision
        anchorX = shiftX
        anchorY = shiftY
        offsetX = offsetY = 0
      }
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(canvas, padX - offsetX, padY - offsetY, w, h, 0, 0, w, h)
      ctx.restore()
      return true
    },
  }
}

type VisibleArea = { left: number; right: number; top: number; bottom: number }

export function drawSignalProjection(
  ctx: CanvasRenderingContext2D,
  t: number,
  camera: number,
  pointerX: number,
  pointerY: number,
  aspect: number,
  survey?: SignalSurvey,
  cache?: ReturnType<typeof createReliefCache>,
  still = false,
) {
  const map = smooth(camera)
  const detail = smooth((camera - 0.22) / 0.62)
  const zoom = 1 + 0.92 * Math.sin(Math.PI * camera) ** 2
  const compact = clamp((1.5 - aspect) / 0.72)
  const { mesh, crossSections, contours } = survey?.surface ?? menuSurface
  const frontAt = survey?.frontAt ?? breach
  const heightAt = survey?.heightAt ?? signalRelief
  const colorAt = (u: number, v: number): typeof order | typeof entropy => u > frontAt(v) ? entropy : order
  const shiftX = ((survey?.shiftX ?? 0) + (survey ? pointerX * 18 * map : 0)) * map
  const shiftY = ((survey?.shiftY ?? 0) + (survey ? pointerY * 14 * map : 0)) * map
  const pointerDepth = survey ? 1 - map : 1
  const seaOrigin = survey?.seaOrigin ?? 0
  const tilt = mix(110, 73, compact)
  // The wave vertices stay on screen while the horizon rises and the survey
  // plane rotates into view. The relief and contacts share those coordinates.
  function project(u: number, v: number, h: number, spread = spreadAt(v, compact)) {
    if (map === 1) {
      return {
        x: 720 + u * spread + (v - .5) * 220 + shiftX,
        y: 70 + 839 * v - u * tilt - h * (56 + v * 42) + shiftY,
      }
    }
    const seaX = 720 + (u - seaOrigin) * 735
    const swell = Math.sin(seaX * 0.006 + t * 0.63 + v * 7) * 22 +
      Math.sin(seaX * 0.013 - t * 0.41 + v * 6) * 10 +
      Math.sin(seaX * 0.003 - t * 0.23) * 31
    const seaY = 561 + v * v * 384 + swell * (0.6 + v) +
      Math.sin(seaX * 0.018 + v * 18 + t * 0.66) * 5 + pointerY * v * 9
    const surveyX = 720 + u * spread + (v - 0.5) * 220 + pointerX * pointerDepth * (9 + v * 19)
    const surveyY = mix(70, 909, v) - u * tilt - h * (56 + v * 42) + pointerY * pointerDepth * (8 + v * 12)
    return {
      x: 870 + (mix(seaX, surveyX, map) + shiftX - 870) * zoom,
      y: 608 + (mix(seaY, surveyY, map) + shiftY - 608) * zoom,
    }
  }

  const transform = ctx.getTransform()
  const area = {
    left: -transform.e / transform.a, right: (ctx.canvas.width - transform.e) / transform.a,
    top: -transform.f / transform.d, bottom: (ctx.canvas.height - transform.f) / transform.d,
  }
  if (survey && map === 1) {
    const paint = (layer: CanvasRenderingContext2D, bounds: VisibleArea) => printSurvey(layer, survey, project, bounds)
    if (!cache?.draw(ctx, survey, shiftX, shiftY, paint)) paint(ctx, area)
    flowSurvey(ctx, survey, project, area, t, still)
    survey.decorate(project, 1)
    return
  }
  function traceLine(layer: CanvasRenderingContext2D, points: Point[], offset = 0, spread?: number, start = 0, end = points.length - 1, stride = 1) {
    layer.beginPath()
    for (let i = start; i < end; i += stride) {
      const { u, v, h } = points[i]
      const { x, y } = project(u, v, h, spread)
      if (i === start) layer.moveTo(x, y + offset)
      else layer.lineTo(x, y + offset)
    }
    const { u, v, h } = points[end]
    const { x, y } = project(u, v, h, spread)
    layer.lineTo(x, y + offset)
    layer.stroke()
  }
  function paintRow(layer: CanvasRenderingContext2D, points: Point[], visible: VisibleArea, scan = 0) {
    const { u: first, v } = points[0]
    const last = points[points.length - 1].u
    const depth = clamp(v)
    const fade = v < 0 || v > 1 ? detail : 1
    if (!fade) return
    const crest = Math.round(v * 75) % 6 === 0
    const spread = spreadAt(v, compact)
    const start = project(first, v, 0, spread)
    const end = project(last, v, 0, spread)
    const reliefMargin = map * zoom * Math.abs(56 + v * 42) * 2
    if (end.x < visible.left || start.x > visible.right) return
    if (map === 1 && (Math.min(start.y, end.y) - reliefMargin > visible.bottom ||
        Math.max(start.y, end.y) + reliefMargin + 25 < visible.top)) return
    const alpha = scan || mix(0.07 + 0.20 * depth + (crest ? 0.13 : 0),
      0.085 + 0.17 * depth + (crest ? 0.21 : 0), map) * fade
    const seaFront = seaOrigin + (0.78 - v * v * 0.115 + Math.sin(t * 0.7 + v * 8) * 0.027) * 2.3 - 1.15
    const center = (mix(seaFront, frontAt(v), map) - first) / (last - first)
    const band = 2.3 / (last - first)
    if (center < -0.13 * band || center > 1 + 0.075 * band) {
      layer.strokeStyle = ink(center < 0 ? entropy : order, alpha * 0.7)
    } else {
      const light = layer.createLinearGradient(start.x, 0, end.x, 0)
      light.addColorStop(0, ink(order, alpha * 0.6))
      light.addColorStop(clamp(center - 0.075 * band), ink(order, alpha))
      light.addColorStop(clamp(center), ink(entropy, Math.min(0.91, alpha * 2.45)))
      light.addColorStop(clamp(center + 0.13 * band), ink(entropy, alpha * 1.55))
      light.addColorStop(1, ink(entropy, alpha * 0.62))
      layer.strokeStyle = light
    }
    const count = points.length - 1
    const low = Math.max(0, Math.floor((visible.left - start.x - 4) / (end.x - start.x) * count))
    const high = Math.min(count, Math.ceil((visible.right - start.x + 4) / (end.x - start.x) * count))
    const stride = map === 1 ? 1 : 2
    layer.lineWidth = crest || scan ? 1.55 : 0.8
    traceLine(layer, points, 0, spread, low, high, stride)
    if (crest && detail > 0 && !scan) {
      layer.globalAlpha = detail * 0.21
      layer.lineWidth = 3
      traceLine(layer, points, 10 + depth * 13, spread, low, high, stride)
      layer.globalAlpha = 1
    }
  }
  function paintRelief(layer: CanvasRenderingContext2D, visible: VisibleArea) {
    // Give each survey transect a cut face. Build the shaded strata in the relief cache;
    // marker positions and picked coordinates still use the same projected surface.
    if (detail > 0) {
      for (let row = 0; row < mesh.length; row += 6) {
        const line = mesh[row]
        const face = new Path2D()
        for (let col = 0; col < line.length; col += 2) {
          const p = line[col], q = project(p.u, p.v, p.h)
          if (col === 0) face.moveTo(q.x, q.y); else face.lineTo(q.x, q.y)
        }
        for (let col = 2 * Math.floor((line.length - 1) / 2); col >= 0; col -= 2) {
          const p = line[col], q = project(p.u, p.v, p.h)
          face.lineTo(q.x, q.y + (7 + 7 * clamp(p.v)) * detail)
        }
        face.closePath()
        layer.fillStyle = `rgba(150,174,166,${detail * .105})`
        layer.fill(face)
      }
    }
    for (const points of mesh) paintRow(layer, points, visible)
    if (!detail) return

    layer.lineWidth = 0.75
    crossSections.forEach((points, i) => {
      layer.strokeStyle = ink(colorAt(points[0].u, 0.5), (i % 3 ? 0.115 : 0.24) * detail)
      traceLine(layer, points)
    })
    const paths = { [order]: new Path2D(), [entropy]: new Path2D() }
    for (const { a, b } of contours) {
      const start = project(a.u, a.v, a.h)
      const end = project(b.u, b.v, b.h)
      if (Math.max(start.x, end.x) < visible.left - 5 || Math.min(start.x, end.x) > visible.right + 5 ||
          Math.max(start.y, end.y) < visible.top - 5 || Math.min(start.y, end.y) > visible.bottom + 5) continue
      const path = paths[colorAt((a.u + b.u) * .5, (a.v + b.v) * .5)]
      path.moveTo(start.x, start.y)
      path.lineTo(end.x, end.y)
    }
    for (const hue of [order, entropy] as const) {
      layer.lineWidth = 5
      layer.strokeStyle = ink(hue, 0.083 * detail)
      layer.stroke(paths[hue])
      layer.lineWidth = 1.25
      layer.strokeStyle = ink(hue, 0.34 * detail)
      layer.stroke(paths[hue])
    }
  }
  const reused = survey && map === 1 && cache?.draw(ctx, survey, shiftX, shiftY, paintRelief)
  if (!reused) paintRelief(ctx, area)
  if (!detail) return

  const sweep = (t * .12) % 1
  const sweepRow = Math.round(sweep * 75 - mesh[0][0].v * 75)
  for (let i = Math.max(0, sweepRow - 2); i <= Math.min(mesh.length - 1, sweepRow + 2); i++) {
    const strength = Math.max(0, 1 - Math.abs(mesh[i][0].v - sweep) * 26)
    if (strength) paintRow(ctx, mesh[i], area, strength * .19 * detail)
  }

  ctx.strokeStyle = ink(survey ? '251,192,208' : entropy, 0.52 * detail)
  ctx.lineWidth = 1.15
  ctx.setLineDash([8, 4, 2, 7])
  ctx.lineDashOffset = survey ? -t * 9 : 0
  traceLine(ctx, mesh.map(row => {
    const { v } = row[0]
    const u = frontAt(v)
    return { u, v, h: heightAt(u, v) }
  }))
  ctx.lineDashOffset = 0
  ctx.setLineDash([])

  for (const { u, v, h, phase, size } of survey?.contacts ?? contacts) {
    const { x, y } = project(u, v, h)
    if (x < area.left - 10 || x > area.right + 10 || y < area.top - 10 || y > area.bottom + 22) continue
    const color = colorAt(u, v)
    const lift = (2 + size * 5) * detail
    const echo = 0.33 + 0.55 * Math.sin(t * 1.65 + phase) ** 2
    ctx.fillStyle = ink(color, echo * detail * 0.32)
    ctx.fillRect(x - 2, y - lift - 2, size + 4, size + 4)
    ctx.fillStyle = ink(color, echo * detail)
    ctx.fillRect(x, y - lift, size, size)
    if (size > 2.22) ctx.fillRect(x, y - lift + 4, 0.8, lift - 1)
  }

  survey?.decorate(project, detail)
}
