// @ts-ignore The project omits Node typings. Vitest runs this test in Node.
import { createHash } from 'node:crypto'
// @ts-ignore The project omits Node typings. Vitest runs this test in Node.
import { readFileSync, writeFileSync } from 'node:fs'
// @ts-ignore The project omits Node typings. Vitest runs this test in Node.
import { env } from 'node:process'
import { expect, it } from 'vitest'
import { openTerrain } from '../src/core/navigation'
import { createGame, mapValidation, spawnEnemiesAt, stepGame, TICK } from '../src/core/sim'
import { makeConfig } from '../src/data'
import { draftToMap, parseDraft } from '../src/game/editor'

const fixture = (name: string) => new URL(`./fixtures/map-0-3-${name}.json`, import.meta.url)
const round = (n: number) => Number(n.toFixed(4))
const mean = (values: number[]) => round(values.reduce((a, b) => a + b, 0) / values.length)
const span = (values: number[]) => Math.max(...values) - Math.min(...values)
const count = 16

function measure(diagonal: boolean) {
  const draft = parseDraft(readFileSync(fixture('export'), 'utf8'))
  if (!draft) throw new Error('Invalid 0-3 map fixture')
  expect([draft.cols, draft.rows, draft.ox, draft.oy, draft.spawns.length]).toEqual([135, 80, -50, -30, 45])
  const cfg = makeConfig('0-1', 'balanced')
  const state = createGame({ ...cfg, level: { ...cfg.level, spawn: [] } }, draftToMap(draft), [],
    { enemies: [], globals: { anchorMax: -1 } }, { seed: 303 })
  expect(mapValidation(state).ok).toBe(true)
  expect(state.towers).toHaveLength(0)
  const cell = (x: number, y: number) => (y - (draft.oy ?? 0)) * draft.cols + x - (draft.ox ?? 0)
  expect(state.spawns).toContain(cell(-49, 9))
  const start = diagonal ? cell(35, 25) : cell(-49, 9)
  expect(spawnEnemiesAt(state, 'mote', count, start)).toBe(count)

  // World positions in cells, with integer coordinates at cell centres.
  const origin = diagonal ? [35, 25] : [-22, 9]
  const dx = diagonal ? 47 : 51
  const dy = diagonal ? -16 : 0
  const length = Math.hypot(dx, dy)
  const gates = Array.from({ length: 51 }, (_, i) => length * i / 50)
  function position(e: (typeof state.enemies)[number]) {
    const x = e.x / state.cell - 0.5 + (draft!.ox ?? 0) - origin[0]
    const y = e.y / state.cell - 0.5 + (draft!.oy ?? 0) - origin[1]
    return { along: (dx * x + dy * y) / length, lateral: (dx * y - dy * x) / length }
  }
  const traces = state.enemies.map(enemy => ({ enemy, prev: position(enemy), samples: [] as number[],
    arrival: 0, travelled: 0, backwards: 0 }))
  // The diagonal cohort starts inside the lane. Gate zero is its actual spawn position.
  if (diagonal) for (const t of traces) t.samples.push(t.prev.lateral)
  let blockedSamples = 0
  let firstBite = 0
  for (let tick = 1; tick <= Math.round(150 / TICK); tick++) {
    stepGame(state, TICK)
    if (!firstBite && state.stats.anchorHits) firstBite = tick * TICK
    for (const t of traces) {
      const e = t.enemy
      const p = position(e)
      if (!Number.isFinite(p.along) || !Number.isFinite(p.lateral)) throw new Error(`Non-finite position at tick ${tick}`)
      const x = Math.floor(e.x / state.cell)
      const y = Math.floor(e.y / state.cell)
      const i = y * state.cols + x
      if (x < 0 || y < 0 || x >= state.cols || y >= state.rows || !openTerrain(state.tiles[i], state.dirt[i])) blockedSamples++
      while (t.samples.length < gates.length && p.along >= gates[t.samples.length] && t.prev.along <= gates[t.samples.length] && p.along > t.prev.along) {
        const f = (gates[t.samples.length] - t.prev.along) / (p.along - t.prev.along)
        t.samples.push(t.prev.lateral + f * (p.lateral - t.prev.lateral))
      }
      if (!t.arrival) {
        t.travelled += Math.hypot(p.along - t.prev.along, p.lateral - t.prev.lateral)
        t.backwards += Math.max(0, t.prev.along - p.along)
        if (e.attacking === -1) t.arrival = tick * TICK
      }
      t.prev = p
    }
    if (firstBite && traces.every(t => t.arrival)) break
  }
  const crossed = traces.filter(t => t.samples.length === gates.length)
  const widths = gates.map((_, i) => crossed.length ? round(span(crossed.map(t => t.samples[i]))) : null)
  const arrivals = traces.map(t => t.arrival).filter(Boolean)
  return {
    crossed: crossed.length,
    arrived: arrivals.length,
    firstBiteSeconds: round(firstBite),
    lastArrivalSeconds: arrivals.length ? round(Math.max(...arrivals)) : null,
    blockedSamples,
    meanTravelCells: mean(traces.map(t => t.travelled)),
    meanBackwardCells: mean(traces.map(t => t.backwards)),
    meanIndividualBowCells: crossed.length ? mean(crossed.map(({ samples }) => Math.sqrt(
      samples.filter((_, i) => i % 5 === 0).reduce((sum, v, i) => sum + (v - (samples[0] + (samples.at(-1)! - samples[0]) * i / 10)) ** 2, 0) / 11,
    ))) : null,
    widthAtGatesCells: widths.filter((_, i) => i % 5 === 0),
    meanInteriorWidthCells: crossed.length ? mean(widths.filter((_, i) => i > 0 && i < 50 && i % 5 === 0) as number[]) : null,
    gateMedianLateral: gates.filter((_, i) => i % 5 === 0).map((_, i) => crossed.length ? round(crossed.map(t => t.samples[i * 5]).sort((a, b) => a - b)[Math.floor(crossed.length / 2)]) : null),
    localBowCells: crossed.length ? gates.filter((_, i) => i <= 40 && i % 5 === 0).map((_, i) => mean(crossed.map(t => {
      const k = i * 5
      return Math.max(...t.samples.slice(k, k + 11).map((v, j) => Math.abs(v - (t.samples[k] + (t.samples[k + 10] - t.samples[k]) * j / 10))))
    }))) : [],
  }
}

it('tracks actual 0-3 movement through both sections and up to the anchor', () => {
  const sections = { horizontal: measure(false), diagonal: measure(true) }
  const runtime = Object.fromEntries(['sim', 'navigation'].map(name => [name, createHash('sha256')
    .update(readFileSync(new URL(`../src/core/${name}.ts`, import.meta.url))).digest('hex')]))
  const report = { runtime, sections }
  if (env.MAP_03_CAPTURE_BASELINE === '1') {
    writeFileSync(fixture('baseline'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  }
  const baseline: typeof report = JSON.parse(readFileSync(fixture('baseline'), 'utf8'))
  console.log('Runtime SHA-256', JSON.stringify({ before: baseline.runtime, current: runtime }))
  for (const name of ['horizontal', 'diagonal'] as const) {
    console.log(name, JSON.stringify({ before: baseline.sections[name], current: sections[name] }))
    const current = sections[name]
    expect(current.crossed, `${name} section crossings`).toBe(count)
    expect(current.arrived, `${name} anchor arrivals`).toBe(count)
    expect(current.firstBiteSeconds, `${name} anchor bite`).toBeGreaterThan(0)
    expect(current.blockedSamples, `${name} blocked centre samples`).toBe(0)
  }
  expect(sections.horizontal.meanInteriorWidthCells).toBeGreaterThan(2.5)
  expect(sections.diagonal.meanInteriorWidthCells).toBeGreaterThan(6.5)
  for (const name of ['horizontal', 'diagonal'] as const) {
    expect(sections[name].meanIndividualBowCells).toBeGreaterThan(baseline.sections[name].meanIndividualBowCells! * 1.25)
    expect(sections[name].meanBackwardCells).toBeLessThan(baseline.sections[name].meanBackwardCells)
  }
}, 60_000)
