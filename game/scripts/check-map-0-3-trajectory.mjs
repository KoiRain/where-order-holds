import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const file = resolve(process.argv[2])
const map = JSON.parse(readFileSync(new URL('../tests/fixtures/map-0-3-export.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''))
const browser = await launchBrowser({ defaultViewport: { width: 1280, height: 800 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(pathToFileURL(file).href)
  const version = file.match(/-(T\d+\.\d+\.\d+)\.html$/)?.[1]
  assert(version && (await page.title()).includes(version), 'Standalone version mismatch')
  await page.evaluate(map => localStorage.setItem('cunxu.map.0-1', JSON.stringify(map)), map)
  const menu = await page.waitForFunction(() => [...document.querySelectorAll('button')].find(el => el.textContent.replace(/\s/g, '').includes('关卡选择')))
  await menu.asElement().click()
  const level = await page.waitForFunction(() => [...document.querySelectorAll('.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
  await level.asElement().click()
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.g-hud-deploy', { visible: true })
  await page.evaluate(({ cols, rows, spawns, anchorCell, ox, oy }) => {
    const s = window.__CX__.state
    if (s.cols !== cols || s.rows !== rows || s.anchorCell !== anchorCell || s.spawns.join() !== spawns.join() || s.towers.length) throw new Error('0-3 did not load intact')
    // Isolate the two cohorts from the entry level's tides and waves.
    s.tide = undefined
    s.schedule = undefined
    s.planWaves = []
    s.waves = []
    s.maxIntegrity = -1
    s.integrity = -1
    s.spawnQueue.length = 0
    const cell = (x, y) => (y - oy) * cols + x - ox
    const count = 16
    const cohorts = [
      { start: cell(-49, 9), x: -22, y: 9, dx: 51, dy: 0 },
      { start: cell(35, 25), x: 35, y: 25, dx: 47, dy: -16 },
    ].map(c => ({ ...c, length: Math.hypot(c.dx, c.dy), ids: [], tracks: {} }))
    for (const c of cohorts) for (let i = 0; i < count; i++) s.spawnQueue.push({ at: s.time + 1, type: 'mote', cells: [c.start] })
    window.navProbe = { cohorts, done: false }
    function sample() {
      // Deployment allocates an event ID before spawning. Read the cohort IDs
      // from the actual batch, which is queued in one tick and in spawn order.
      if (!cohorts[0].ids.length && s.enemies.length === cohorts.length * count) {
        cohorts.forEach((c, i) => { c.ids = s.enemies.slice(i * count, (i + 1) * count).map(e => e.id) })
      }
      for (const e of s.enemies) {
        const c = cohorts.find(c => c.ids.includes(e.id))
        if (!c) continue
        const x = e.x / s.cell - 0.5 + ox - c.x
        const y = e.y / s.cell - 0.5 + oy - c.y
        const a = (x * c.dx + y * c.dy) / c.length
        const b = (y * c.dx - x * c.dy) / c.length
        const t = c.tracks[e.id] ??= { prev: { a, b }, gates: [], arrived: false }
        // Spawn scatter can put an enemy on either side of the first diagonal gate.
        if (t.gates.length === 0 && c === cohorts[1]) t.gates.push(b)
        let next = c.length * t.gates.length / 10
        while (t.gates.length < 11 && a >= next && a > t.prev.a && t.prev.a <= next) {
          t.gates.push(t.prev.b + (b - t.prev.b) * (next - t.prev.a) / (a - t.prev.a))
          next = c.length * t.gates.length / 10
        }
        if (e.attacking === -1) t.arrived = true
        t.prev = { a, b }
      }
      window.navProbe.done = cohorts.every(c => Object.values(c.tracks).filter(t => t.gates.length === 11 && t.arrived).length === count)
      if (!window.navProbe.done) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }, map)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.locator('.g-cmd-input').fill('/speed 10')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.state.speedFactor === 10)
  await page.waitForFunction(() => window.navProbe.done || window.__CX__.state.time > 150, { timeout: 24000 })
  const result = await page.evaluate(() => ({ done: window.navProbe.done, time: window.__CX__.state.time,
    phase: window.__CX__.state.phase, anchorHits: window.__CX__.state.stats.anchorHits,
    counts: window.navProbe.cohorts.map(c => c.ids.length),
    incomplete: window.navProbe.cohorts.map(c => Object.entries(c.tracks)
      .filter(([, t]) => t.gates.length !== 11 || !t.arrived)
      .map(([id, t]) => [id, t.gates.length, t.arrived, t.prev])) }))
  assert(result.done, JSON.stringify(result))
  const tracks = await page.evaluate(() => window.navProbe.cohorts.map(c => Object.values(c.tracks).map(t => t.gates)))
  const stats = tracks.map(ys => {
    const widths = Array.from({ length: 9 }, (_, i) => Math.max(...ys.map(y => y[i + 1])) - Math.min(...ys.map(y => y[i + 1])))
    const width = widths.reduce((a, b) => a + b, 0) / widths.length
    const bow = ys.reduce((total, y) => total + Math.sqrt(y.reduce((sum, v, i) => sum + (v - (y[0] + (y[10] - y[0]) * i / 10)) ** 2, 0) / y.length), 0) / ys.length
    return { width, bow }
  })
  assert.deepEqual(errors, [])
  console.log(version, '32 crossed and reached anchor', JSON.stringify(stats))
  if (!process.argv.includes('--baseline')) {
    assert(stats[0].width > 2.5 && stats[0].bow > 4, JSON.stringify(stats[0]))
    assert(stats[1].width > 6.5 && stats[1].bow > 2.2, JSON.stringify(stats[1]))
  }
} finally {
  await browser.close()
}
