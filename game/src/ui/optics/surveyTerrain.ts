import type { SectorView } from '../contracts'
import {
  hash, mix, projectSignalRelief, sampleSignalSurface, signalRelief,
  type SignalProject, type SignalSurvey,
} from './signalProjection'

const stationSpacing = .38
const stationDepths = [.48, .61, .43, .57, .39, .53]
const stationU = (index: number) => (index - 1) * stationSpacing
const stationV = (index: number) => stationDepths[index % stationDepths.length]
const columnWidth = 2.3 / 124
const orderColor = '127,230,255'

function sampleSurvey(sector: SectorView, tile: number, signature: string) {
  const seed = [...sector.id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) | 0, 0)
  const offset = sector.id === '0' ? 0 : (hash(seed) - .5) * 1.2
  const peaks = sector.levels.map((level, index) => {
    const rank = level.unlocked && level.cleared ? 1 + (level.clearRank ?? 0) : 0
    return { u: stationU(index), v: stationV(index), h: 1.03 + hash(seed + index * 13) * .11 + rank * .19, rank }
  })
  const heightAt = (u: number, v: number) => {
    const background = signalRelief(u + offset, v)
    const peak = peaks[Math.round(u / stationSpacing + 1)]
    if (!peak) return background
    // The compact footprint leaves the surrounding valleys and ridges intact.
    const falloff = Math.max(0, 1 - ((u - peak.u) / .19) ** 2 - ((v - peak.v) / (.17 + peak.rank * .008)) ** 2)
    return mix(background, peak.h, falloff ** 2)
  }
  // All slices share the same lattice. Overlapping samples stay fixed as the camera pans.
  const center = 62 + tile * 48
  const surface = sampleSignalSurface(heightAt, center - 92, center + 92, -36, 112)
  const contacts: SignalSurvey['contacts'] = []
  for (let column = Math.floor((center - 92) / 8); column <= Math.floor((center + 92) / 8); column++) {
    for (let j = 0; j < 28; j++) {
      const i = seed + column * 101 + j * 13
      const u = ((column + hash(i)) * 8 - 62) * columnWidth
      const v = -.26 + hash(i + 90) * 1.56
      contacts.push({ u, v, h: heightAt(u, v), phase: hash(i + 42) * Math.PI * 2, size: .65 + hash(i + 10) * 1.9 })
    }
  }
  return { tile, signature, peaks, heightAt, surface, contacts }
}

export function createSurveyCamera() {
  return {
    sector: null as SectorView | null,
    target: 0,
    pan: 0,
    targetLift: 0,
    lift: 0,
    dragging: false,
    spacing: 200,
    fronts: new Map<string, number>(),
    samples: null as ReturnType<typeof sampleSurvey> | null,
    place: null as ((index: number, x: number, y: number) => void) | null,
    repaint: null as (() => void) | null,
  }
}

export type SurveyCamera = ReturnType<typeof createSurveyCamera>

export function surveyProjection(
  ctx: CanvasRenderingContext2D,
  camera: SurveyCamera,
  aspect: number,
  canvasWidth: number,
  canvasHeight: number,
  time: number,
  instantly: boolean,
): SignalSurvey | undefined {
  const { sector } = camera
  if (!sector || !canvasWidth || !canvasHeight) return
  const approach = (value: number, target: number, speed: number) =>
    instantly || Math.abs(value - target) < .002 ? target : mix(value, target, speed)
  camera.pan = camera.dragging ? camera.target : approach(camera.pan, camera.target, .2)
  camera.lift = camera.dragging ? camera.targetLift : approach(camera.lift, camera.targetLift, .2)

  const origin = stationU(camera.pan)
  const tile = Math.round(origin / (48 * columnWidth))
  const signature = JSON.stringify([sector.id, sector.levels.map(level => [level.id, level.unlocked, level.cleared, level.clearRank])])
  if (camera.samples?.tile !== tile || camera.samples.signature !== signature) {
    camera.samples = sampleSurvey(sector, tile, signature)
  }
  const { peaks, heightAt, surface, contacts } = camera.samples
  const firstRed = sector.levels.findIndex(level => !level.unlocked)
  const firstOpen = sector.levels.findIndex(level => level.unlocked && !level.cleared)
  const goal = firstOpen >= 0 ? firstOpen : firstRed >= 0 ? firstRed - .5 : peaks.length ? peaks.length + .65 : -2.5
  const front = approach(camera.fronts.get(sector.id) ?? goal, goal, .09)
  camera.fronts.set(sector.id, front)
  const frontStation = Math.max(0, Math.min(peaks.length - 1, front))
  const frontIndex = Math.floor(frontStation)
  const frontV = mix(stationV(frontIndex), stationV(frontIndex + 1), frontStation - frontIndex)
  const meander = (v: number) => .085 * Math.sin(v * 8 + .6) + .038 * Math.sin(v * 17 - .4)
  const frontAt = (v: number) => stationU(front) + meander(v) - meander(frontV)

  const before = Math.max(0, Math.min(peaks.length - 1, Math.floor(camera.pan)))
  const after = Math.min(peaks.length - 1, before + 1)
  const a = peaks[before]
  const b = peaks[after] ?? a
  const f = Math.max(0, Math.min(1, camera.pan - before))
  const flat = projectSignalRelief(origin, .5, 0, aspect)
  const near = a ? projectSignalRelief(a.u, a.v, a.h, aspect) : flat
  const far = b ? projectSignalRelief(b.u, b.v, b.h, aspect) : flat
  const transform = ctx.getTransform()
  const scaleX = canvasWidth / ctx.canvas.width
  const scaleY = canvasHeight / ctx.canvas.height
  const nextStation = projectSignalRelief(origin + stationSpacing, .5, 0, aspect)
  camera.spacing = (nextStation.x - flat.x) * transform.a * scaleX
  const shiftX = (ctx.canvas.width * .45 - transform.e) / transform.a - mix(near.x, far.x, f)
  const shiftY = (ctx.canvas.height * .54 - transform.f) / transform.d - mix(near.y, far.y, f) + camera.lift / (transform.d * scaleY)

  function decorate(project: SignalProject, opacity: number) {
    ctx.save()
    ctx.globalAlpha = opacity
    peaks.forEach(({ u, v, h, rank }, index) => {
      const { x, y } = project(u, v, h)
      const cssX = (transform.a * x + transform.e) * scaleX
      const cssY = (transform.d * y + transform.f) * scaleY
      camera.place?.(index, cssX, cssY)
      if (cssX < -100 || cssX > canvasWidth + 100 || cssY < -100 || cssY > canvasHeight + 100) return
      const isFront = Math.abs(frontAt(v) - u) < .045
      const rgb = isFront ? '235,218,228' : u < frontAt(v) ? orderColor : '248,117,147'
      const radius = 20 + rank * 12
      const halo = ctx.createRadialGradient(x, y, 0, x, y, radius)
      halo.addColorStop(0, `rgba(${rgb},${.19 + rank * .13})`)
      halo.addColorStop(.35, `rgba(${rgb},${.06 + rank * .046})`)
      halo.addColorStop(1, `rgba(${rgb},0)`)
      ctx.fillStyle = halo
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      ctx.strokeStyle = `rgba(${rgb},${.53 + rank * .08})`
      ctx.lineWidth = 1
      for (let ring = 0; ring < 1 + Math.floor(rank / 2); ring++) {
        const r = 10 + ring * 8 + Math.sin(time * 2) * rank
        ctx.beginPath()
        ctx.ellipse(x, y, r, r * .39, -.12, .16, 6.14)
        ctx.stroke()
      }
      for (let i = 0; i < rank * 5; i++) {
        const phase = (hash(i + index * 31) + time * (.14 + hash(i + 70) * .23)) % 1
        const px = x + (hash(i * 71) - .5) * radius * phase
        const py = y - phase * radius
        ctx.fillStyle = `rgba(${orderColor},${Math.sin(phase * Math.PI) * .86})`
        ctx.fillRect(px, py, rank > 3 ? 2 : 1, 2 + rank)
      }
    })
    ctx.restore()
  }

  return { surface, heightAt, frontAt, shiftX, shiftY, seaOrigin: origin, frontRevision: Math.round(front * 8), contacts, decorate }
}
