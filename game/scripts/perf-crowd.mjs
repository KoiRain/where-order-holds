import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const artifact = resolve(process.argv[2] ?? 'dist/存序无终-T11.5.02.html')
const version = artifact.match(/-(T\d+\.\d+\.\d+)\.html$/)?.[1]
const profileCpu = process.argv.includes('--profile')
const enableGpu = process.argv.includes('--gpu')
assert(version, `Pass a versioned standalone HTML path: ${artifact}`)
const browser = await launchBrowser({
  disableGpu: !enableGpu,
  args: ['--disable-frame-rate-limit', '--disable-gpu-compositing'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.goto(pathToFileURL(artifact).href, { waitUntil: 'domcontentloaded' })
assert((await page.title()).includes(version), `Standalone version mismatch: ${await page.title()}`)
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
const clickText = async text => {
  const button = await page.waitForFunction(value => {
    const norm = s => (s ?? '').replace(/\s+/g, '')
    return [...document.querySelectorAll('button,[role="button"]')]
      .find(el => norm(el.textContent).includes(norm(value))) ?? null
  }, {}, text)
  await button.asElement().click()
}
if (!(await page.$('.game-canvas'))) {
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await page.waitForSelector('.sh-level:not(:disabled)')
  await page.$$eval('.sh-level:not(:disabled)', els => els.find(el => el.querySelector('.sh-level-code')?.textContent === '0-1')?.click())
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
}
await page.waitForSelector('.game-canvas')
const close = await page.$('.g-popup-close')
if (close) await close.click()
await page.waitForFunction(() => window.__CX__?.state)
const setup = await page.evaluate(() => {
  const s = window.__CX__.state
  s.planWaves = []
  s.waves = []
  s.spawnQueue = []
  s.tide = null
  s.maxIntegrity = -1
  s.integrity = -1
  s.deployPending = false
  s.phase = 'running'
  s.time = 1
  const base = {
    id: 1, typeId: 'mote', name: 'mote', hp: 1, maxHp: 1, speed: 0.1, radius: 4,
    bounty: 0, dps: 0, attackInterval: 1, defense: 0, traits: '', color: '#fff', core: '#888',
    cell: s.spawns[0], path: [], pathIndex: 1, vx: 1, vy: 0, lane: 0, entropy: 0.1,
    memory: new Map(), routeIndex: -1, recent: [s.spawns[0]], lockUntil: 0, fails: 0,
    x: 0, y: 0, wobble: 0, hitFlash: 0, age: 0, attacking: null, attackFlash: 0,
    bumpPhase: 0, bumpT: 0, bumpAng: NaN, bumpK: 0, hitAt: 0, stuckT: 0, slowT: 0,
    slowPct: 0, markT: 0, markBonus: 0, hitBy: -1, squashT: 0, squashAng: 0, netT: 0,
    netMax: 0, behavior: 'normal', huntRadius: 4, huntTower: -1, returnCell: -1,
  }
  const path = [s.spawns[0]]
  while (path.at(-1) !== s.anchorCell && path.length < s.tiles.length) {
    const next = s.baseField.next[path.at(-1)]
    if (next < 0 || path.includes(next)) break
    path.push(next)
  }
  if (path.at(-1) !== s.anchorCell) throw Error('Fixture spawn has no route to anchor')
  const first = path[0]
  const next = path[1]
  if (first == null || next == null) throw Error('Enemy fixture has no route')
  const ax = (first % s.cols + 0.5) * s.cell
  const ay = (Math.floor(first / s.cols) + 0.5) * s.cell
  const bx = (next % s.cols + 0.5) * s.cell
  const by = (Math.floor(next / s.cols) + 0.5) * s.cell
  s.enemies = Array.from({ length: 800 }, (_, i) => {
    const e = { ...base, id: 5000 + i, x: ax + (bx - ax) * ((i % 40) / 40),
      y: ay + (by - ay) * ((i % 40) / 40), path, memory: new Map(), recent: [],
      hp: 1e9, maxHp: 1e9, dps: 0, freezeT: 0 }
    return e
  })
  const tower = s.towers[0]
  if (!tower) throw Error('No initialized tower fixture')
  s.towers = Array.from({ length: 20 }, (_, i) => ({ ...tower, id: 9000 + i,
    cx: (tower.cx + i + 2) % s.cols, cy: (tower.cy + Math.floor(i / s.cols) + 2) % s.rows,
    parts: { ...tower.parts }, loadout: { ...tower.loadout }, stats: { ...tower.stats },
    mech: { ...tower.mech }, cooldown: 999, burstLeft: 0, burstT: 0 }))
  return { enemies: s.enemies.length, towers: s.towers.length, cell: s.cell,
    columns: s.cols, rows: s.rows, routeCells: path.length }
})
await new Promise(r => setTimeout(r, 1500))
const title = await page.title()
const profiler = await page.createCDPSession()
if (profileCpu) {
  await profiler.send('Profiler.enable')
  await profiler.send('Profiler.start')
}
const result = await page.evaluate(() => new Promise(resolve => {
  const s = window.__CX__.state
  const frames = []
  let prev = performance.now()
  const start = prev
  let last = prev
  let simStart = s.time
  const tick = now => {
    frames.push(now - prev)
    prev = now
    if (now - start >= 6000) {
      const sorted = frames.slice().sort((a, b) => a - b)
      resolve({ frames: frames.length, elapsedMs: now - start,
        fps: frames.length * 1000 / (now - start), p50: sorted[Math.floor(sorted.length * .5)],
        p95: sorted[Math.floor(sorted.length * .95)], p99: sorted[Math.floor(sorted.length * .99)],
        max: sorted.at(-1), simDelta: s.time - simStart,
        enemies: s.enemies.length, towers: s.towers.length })
    } else requestAnimationFrame(tick)
    last = now
  }
  requestAnimationFrame(tick)
}))
let profile = null
if (profileCpu) {
  const { profile: cpu } = await profiler.send('Profiler.stop')
  const nodes = new Map(cpu.nodes.map(node => [node.id, node]))
  const parents = new Map()
  for (const node of cpu.nodes) for (const child of node.children ?? []) parents.set(child, node.id)
  const self = new Map()
  const inclusive = new Map()
  for (const id of cpu.samples ?? []) {
    self.set(id, (self.get(id) ?? 0) + 1)
    for (let current = id; current != null; current = parents.get(current)) {
      inclusive.set(current, (inclusive.get(current) ?? 0) + 1)
    }
  }
  profile = [...inclusive].map(([id, total]) => ({
    fn: nodes.get(id)?.callFrame.functionName || '(anonymous)',
    url: nodes.get(id)?.callFrame.url || '',
    total,
    self: self.get(id) ?? 0,
  })).sort((a, b) => b.total - a.total).slice(0, 25)
  await profiler.detach()
}
await browser.close()
console.log(JSON.stringify({ artifact, version, setup, title, result, profile, errors }, null, 2))
assert.equal(errors.length, 0, errors.join('\n'))
