// Run from any directory: node game/scripts/perf-placement.mjs T11.5.08 [T<version>]
// Options: --repeat 2 --popup both|native|off --enemies 240 --duration-ms 4000 --gpu [--large-map] [--uncapped] [--screenshots path]
// A version resolves to an archived standalone. An explicit HTML path also works.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { launchBrowser } from './browser.mjs'

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  repeat: { type: 'string', default: '1' },
  popup: { type: 'string', default: 'both' },
  enemies: { type: 'string', default: '240' },
  'duration-ms': { type: 'string', default: '4000' },
  gpu: { type: 'boolean', default: false },
  'large-map': { type: 'boolean', default: false },
  'cpu-profile': { type: 'boolean', default: false },
  uncapped: { type: 'boolean', default: false },
  screenshots: { type: 'string' },
} })
const integer = (value, min, max) => {
  const n = Number(value)
  assert(Number.isInteger(n) && n >= min && n <= max, `Expected integer ${min}..${max}, got ${value}`)
  return n
}
const repeat = integer(values.repeat, 1, 10)
const enemies = integer(values.enemies, 24, 6000)
const durationMs = integer(values['duration-ms'], 1000, 12000)
assert(['both', 'native', 'off'].includes(values.popup), 'Use --popup both|native|off')
const viewport = { width: 1600, height: 1000, deviceScaleFactor: 1 }
const browserArgs = ['--no-sandbox']
if (values.uncapped) browserArgs.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
if (values.screenshots) await mkdir(values.screenshots, { recursive: true })
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const artifacts = await Promise.all((positionals.length ? positionals : ['T11.5.08']).map(async input => {
  let path = resolve(input)
  if (/^T\d+(?:\.\d+)*$/.test(input)) {
    const group = join(dist, input.match(/^T\d+/)[0])
    const legacy = join(group, '旧单文件')
    const name = `存序无终-${input}.html`
    const current = await readdir(group)
    path = current.includes(name) ? join(group, name) : join(legacy, name)
  }
  const version = basename(path).match(/-(T\d+(?:\.\d+)*)\.html$/)?.[1]
  assert(version, `Pass a version or versioned standalone path: ${path}`)
  const data = await readFile(path)
  return { path, version, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
}))

function deadline(label, ms, operation) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} exceeded ${ms} ms`)), ms)
  })
  return Promise.race([Promise.resolve().then(operation), timeout]).finally(() => clearTimeout(timer))
}

async function closeOwnedBrowser(browser, profile) {
  try {
    if (!browser) throw new Error('Launch did not return a browser')
    await deadline('Browser close', 24000, () => browser.close())
  } catch (error) {
    console.error(`Cleanup for ${basename(profile)}: ${error.message}`)
    browser?.disconnect()
    // Exact temporary profile created by this run. Never stop a user's open Edge.
    const quoted = profile.replaceAll("'", "''")
    const command = `$profile = '${quoted}'; Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ` +
      'Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profile) } | ' +
      'ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop }'
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-Command', command], {
      timeout: 7000, windowsHide: true,
    })
  } finally {
    assert.equal(dirname(profile), resolve(tmpdir()))
    assert(basename(profile).startsWith('cunxu-perf-placement-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 })
  }
}

// Inject before the real app starts. Measure JS inside app rAF callbacks in addition
// to delivered rAF cadence. Compositor and browser work outside those callbacks is
// intentionally excluded from appRafMs. The observer uses the unwrapped API.
function installProbe(largeMap) {
  if (largeMap) {
    // Load through the real saved-map entry point, with a long lane and a bypass.
    const cols = 96, rows = 54
    const at = (x, y) => y * cols + x
    const tiles = Array(cols * rows).fill(1)
    for (let x = 10; x <= 82; x++) tiles[at(x, 24)] = 2
    for (let x = 16; x <= 66; x++) tiles[at(x, 19)] = 2
    for (let y = 19; y < 24; y++) for (const x of [16, 66]) tiles[at(x, y)] = 2
    tiles[at(10, 24)] = 4
    tiles[at(82, 24)] = 5
    localStorage.setItem('cunxu.map.0-1', JSON.stringify({ cols, rows, tiles, spawns: [at(10, 24)], anchorCell: at(82, 24) }))
  }
  const raf = window.requestAnimationFrame.bind(window)
  const appWork = new Map()
  const frames = []
  const inputs = []
  let observing = false
  let pending = null
  const draws = []
  // The terrain pass resets the visible canvas transform exactly once per frame.
  // Crowd batches also set transforms, which must not count as extra draws.
  const resetTransform = CanvasRenderingContext2D.prototype.resetTransform
  CanvasRenderingContext2D.prototype.resetTransform = function (...args) {
    if (observing && this.canvas.classList.contains('game-canvas')) draws.push(performance.now())
    return Reflect.apply(resetTransform, this, args)
  }
  window.requestAnimationFrame = callback => raf(timestamp => {
    if (!observing) return callback(timestamp)
    const start = performance.now()
    try {
      callback(timestamp)
    } finally {
      appWork.set(timestamp, (appWork.get(timestamp) ?? 0) + performance.now() - start)
    }
  })
  const stats = () => {
    const s = window.__CX__.state
    return {
      time: s.time, towers: s.towers.length, enemies: s.enemies.length,
      fired: s.stats.fired, built: s.stats.built, kills: s.stats.kills,
      queued: s.spawnQueue.length, projectiles: s.projectiles.length,
      phase: s.phase, deployPending: s.deployPending,
    }
  }
  const isPlacementInput = event => observing && event.isTrusted && event.button === 0 &&
    event.target instanceof Element && event.target.matches('.game-canvas')
  // React's delegated pointerup runs between the window capture and bubble listeners.
  window.addEventListener('pointerup', event => {
    if (!isPlacementInput(event)) return
    pending = { inputAt: performance.now(), ...stats(), trusted: event.isTrusted, handlerMs: null }
    inputs.push(pending)
  }, true)
  window.addEventListener('pointerup', event => {
    if (!isPlacementInput(event) || !pending) return
    pending.handlerMs = performance.now() - pending.inputAt
    pending.afterTowers = window.__CX__.state.towers.length
    pending = null
  })
  window.__placementPerf = {
    start() {
      observing = true
      const tick = timestamp => {
        if (!observing) return
        frames.push({ timestamp, observedAt: performance.now(), ...stats() })
        raf(tick)
      }
      raf(tick)
    },
    stop() {
      observing = false
      return { frames: frames.map(frame => ({ ...frame, appRafMs: appWork.get(frame.timestamp) ?? 0 })), inputs, draws }
    },
    stats,
  }
}

const wait = (page, predicate, ...args) => page.waitForFunction(predicate, { timeout: 5000, polling: 50 }, ...args)
const sleep = ms => new Promise(res => setTimeout(res, ms))
const selector = (page, value) => page.waitForSelector(value, { visible: true, timeout: 5000 })

async function enterLevel(page, artifact) {
  const url = pathToFileURL(artifact.path).href
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10000 })
  assert.equal(page.url(), url, 'Unexpected navigation')
  const title = await page.title()
  assert(title.endsWith(` ${artifact.version}`), `Standalone title/version mismatch: ${title}`)
  const menu = await wait(page, () => [...document.querySelectorAll('.sh-start button')]
    .find(el => el.textContent.replace(/\s/g, '').includes('\u5173\u5361\u9009\u62e9')))
  await menu.asElement().click()
  await wait(page, () => !document.querySelector('.fade-layer') && document.querySelector('.sh-select'))
  const level = await wait(page, () => [...document.querySelectorAll('.sh-level:not(:disabled)')]
    .find(el => el.querySelector('.sh-level-code')?.textContent.trim() === '0-1'))
  await level.asElement().click()
  await (await selector(page, '.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')).click()
  await selector(page, '.game-canvas')
  await wait(page, () => !document.querySelector('.fade-layer') && window.__CX__?.state)
  return title
}

async function candidateCells(page, largeMap) {
  return page.evaluate(largeMap => {
    const { state: s } = window.__CX__
    if (largeMap && (s.cols !== 96 || s.rows !== 54)) throw Error(`Saved large map did not load: ${s.cols}x${s.rows}`)
    if (!s.deployPending || s.towers.length !== 1) throw Error('Expected the stock deployment state in 0-1')
    s.energy = 10000 // Benchmark budget only. Every tower still pays the normal placement cost.
    const path = [s.spawns[0]]
    while (path.at(-1) !== s.anchorCell && path.length < s.tiles.length) {
      const next = s.baseField.next[path.at(-1)]
      if (!(next >= 0) || path.includes(next)) break
      path.push(next)
    }
    if (path.at(-1) !== s.anchorCell || path.length < 7) throw Error('Expected a traversable 0-1 route')
    const spawnCells = path.slice(0, 6)
    const cells = Array.from(s.tiles, (tile, index) => ({ tile, index, x: index % s.cols, y: Math.floor(index / s.cols) }))
      .filter(({ tile, index, x, y }) => (tile === 1 || (largeMap && tile === 2)) && s.dirt[index] <= 0.001 && !s.towers.some(t => t.cx === x && t.cy === y))
    const routeDistance = ({ x, y }) => Math.min(...spawnCells.map(i => (x - i % s.cols) ** 2 + (y - Math.floor(i / s.cols)) ** 2))
    cells.sort((a, b) => routeDistance(a) - routeDistance(b) || a.index - b.index)
    return { cells, spawnCells, cols: s.cols, rows: s.rows, cellSize: s.cell }
  }, largeMap)
}

async function clickBuildCell(page, cells) {
  const cell = await page.evaluate(candidates => {
    const { state: s, camera } = window.__CX__
    const canvas = document.querySelector('.game-canvas')
    const rect = canvas.getBoundingClientRect()
    for (const { x, y } of candidates) {
      if (s.towers.some(t => t.cx === x && t.cy === y)) continue
      if (s.enemies.some(e => Math.hypot(e.x / s.cell - x - 0.5, e.y / s.cell - y - 0.5) < 1)) continue
      const sx = rect.left + camera.x + (x + 0.5) * s.cell * camera.scale
      const sy = rect.top + camera.y + (y + 0.5) * s.cell * camera.scale
      if (document.elementFromPoint(sx, sy) === canvas) return { x, y, sx, sy, count: s.towers.length, built: s.stats.built }
    }
    throw Error('No unobstructed benchmark build cell')
  }, cells)
  await page.mouse.move(cell.sx, cell.sy)
  await sleep(70) // Let hover effects settle before the timed pointerup.
  await page.mouse.click(cell.sx, cell.sy)
  await wait(page, ({ x, y, count, built }) => {
    const s = window.__CX__.state
    return s.stats.built === built + 1 && s.towers.length === count + 1 && s.towers.some(t => t.cx === x && t.cy === y)
  }, cell)
  return [cell.x, cell.y]
}

async function runTrial(page, artifact, popupMode, setStage) {
  const largeMap = values['large-map']
  await page.evaluateOnNewDocument(installProbe, largeMap)
  setStage('open standalone and enter 0-1')
  const title = await enterLevel(page, artifact)
  const { cells, ...fixture } = await candidateCells(page, largeMap)
  const popupStyle = popupMode === 'off' ? '.g-popup { backdrop-filter: none !important; }' : null
  if (popupStyle) await page.addStyleTag({ content: popupStyle })
  await page.evaluate(() => window.__placementPerf.start())
  const sample = async ms => {
    const start = await page.evaluate(() => performance.now())
    await sleep(ms)
    return [start, await page.evaluate(() => performance.now())]
  }
  const idleRange = await sample(1200)
  setStage('deployment placement')
  await page.keyboard.press('1')
  await selector(page, '.tower-item.is-on')
  const deployment = []
  for (let i = 0; i < 8; i++) {
    deployment.push(await clickBuildCell(page, cells.filter(c => c.tile === 1)))
    await sleep(220) // Record several frames with the popup left open after each placement.
  }
  setStage('populate real combat via spawn queue')
  await page.evaluate(({ spawnCells, count }) => {
    const s = window.__CX__.state
    s.planWaves = []
    s.waves = []
    s.tide = null
    // These are requests to spawn actual mote enemies, not fabricated enemy/tower objects.
    s.spawnQueue = Array.from({ length: count }, (_, i) => ({
      at: 0.1 + Math.floor(i / 24) * 0.04, type: 'mote', spread: 0.6,
      hpMul: 8, speedMul: 0.25, cells: [spawnCells[i % spawnCells.length]],
    }))
  }, { spawnCells: fixture.spawnCells, count: enemies })
  await page.keyboard.press('Enter')
  await page.waitForFunction(count => {
    const s = window.__CX__.state
    return !s.deployPending && s.spawnQueue.length === 0 && s.enemies.length >= count * 0.9 && s.stats.fired > 0
  }, { timeout: 45000, polling: 50 }, enemies)
  await sleep(500)
  setStage('placement during combat')
  const combat = []
  for (let i = 0; i < 4; i++) {
    combat.push(await clickBuildCell(page, largeMap ? cells.filter(c => c.tile === 2) : cells))
    await sleep(220)
  }
  const popup = await page.evaluate(() => {
    const pane = document.querySelector('.g-popup')
    if (!pane) throw Error('Tower popup missing after real placement')
    const css = getComputedStyle(pane)
    const rect = pane.getBoundingClientRect()
    const canvas = document.querySelector('.game-canvas').getBoundingClientRect()
    const width = Math.max(0, Math.min(rect.right, canvas.right) - Math.max(rect.left, canvas.left))
    const height = Math.max(0, Math.min(rect.bottom, canvas.bottom) - Math.max(rect.top, canvas.top))
    if (css.visibility !== 'visible' || css.display === 'none' || width * height === 0) throw Error('Tower popup does not visibly overlap canvas')
    return { filter: css.backdropFilter, overlapPx2: Math.round(width * height), visibility: css.visibility, hidden: document.hidden }
  })
  if (popupMode === 'off') assert.equal(popup.filter, 'none', 'Popup CSS override ineffective')
  assert.equal(popup.hidden, false, 'Browser page is hidden')
  setStage('steady combat with popup open')
  const profiler = values['cpu-profile'] ? await page.createCDPSession() : null
  if (profiler) {
    await profiler.send('Profiler.enable')
    await profiler.send('Profiler.start')
  }
  const combatRange = await sample(durationMs)
  let cpuProfile
  if (profiler) {
    const { profile } = await profiler.send('Profiler.stop')
    const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]))
    const times = new Map()
    for (let i = 0; i < profile.samples.length; i++) {
      const frame = nodes.get(profile.samples[i])
      const key = `${frame.functionName || '(anonymous)'}:${frame.lineNumber + 1}:${frame.columnNumber + 1}`
      times.set(key, (times.get(key) ?? 0) + profile.timeDeltas[i] / 1000)
    }
    cpuProfile = [...times].sort((a, b) => b[1] - a[1]).slice(0, 30)
    await profiler.detach()
  }
  const stillOpen = await page.evaluate(() => document.querySelector('.g-popup')?.getBoundingClientRect().width > 0)
  assert(stillOpen, 'Popup closed during combat sample')
  const { frames, inputs, draws } = await page.evaluate(() => window.__placementPerf.stop())
  assert.equal(inputs.length, deployment.length + combat.length, 'Expected one trusted input for each placement')
  const placements = inputs.map((input, i) => {
    const index = frames.findIndex(frame => frame.observedAt >= input.inputAt)
    assert(index > 0 && frames.length >= index + 6, `Missing frames around placement #${i + 1}: index ${index}/${frames.length}, input ${input.inputAt.toFixed(1)} ms, sampled ${frames[0]?.observedAt.toFixed(1)}..${frames.at(-1)?.observedAt.toFixed(1)} ms`)
    assert(input.trusted && input.handlerMs !== null && input.afterTowers === input.towers + 1, 'Placement did not complete during the pointerup event')
    const around = frames.slice(index - 1, index + 6)
    const deltas = around.slice(1).map((frame, j) => frame.timestamp - around[j].timestamp)
    const drawIndex = draws.findIndex(at => at >= input.inputAt)
    assert(drawIndex > 0 && draws.length >= drawIndex + 6, 'Missing game draws around placement')
    const nearbyDraws = draws.slice(drawIndex - 1, drawIndex + 6)
    const drawIntervals = nearbyDraws.slice(1).map((draw, j) => draw - nearbyDraws[j])
    return {
      crossingDrawMs: drawIntervals[0], maxFollowing6DrawMs: Math.max(...drawIntervals),
      cell: [...deployment, ...combat][i], enemies: input.enemies, handlerMs: input.handlerMs,
      inputToNextRafMs: frames[index].observedAt - input.inputAt,
      crossingFrameMs: deltas[0], maxFollowing6FrameMs: Math.max(...deltas),
      maxFollowing6AppRafMs: Math.max(...around.slice(1).map(f => f.appRafMs)),
    }
  })
  const idle = frameMetrics(frames, draws, idleRange)
  const steadyCombat = frameMetrics(frames, draws, combatRange)
  assert(steadyCombat.firedDelta > 0 && steadyCombat.simSeconds > 0, 'No active combat in sample')
  assert(steadyCombat.enemies.min >= enemies * 0.75, `Combat lost too many enemies: ${JSON.stringify(steadyCombat.enemies)}, ${steadyCombat.killsDelta} kills, ${steadyCombat.simSeconds.toFixed(2)} sim seconds`)
  return {
    title, cpuProfile, fixture: { ...fixture, enemyCount: enemies, finalTowers: steadyCombat.finalTowers }, popup, idle,
    deployment: placementMetrics(placements.slice(0, deployment.length)),
    combatPlacement: placementMetrics(placements.slice(deployment.length)), steadyCombat,
  }
}

function percentiles(values) {
  assert(values.length > 0, 'No samples')
  const sorted = [...values].sort((a, b) => a - b)
  const pick = p => sorted[Math.ceil(p * sorted.length) - 1]
  return { n: values.length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: sorted.at(-1) }
}

function placementMetrics(placements) {
  return {
    handlerMs: percentiles(placements.map(p => p.handlerMs)),
    inputToNextRafMs: percentiles(placements.map(p => p.inputToNextRafMs)),
    crossingFrameMs: percentiles(placements.map(p => p.crossingFrameMs)),
    maxFollowing6FrameMs: percentiles(placements.map(p => p.maxFollowing6FrameMs)),
    crossingDrawMs: percentiles(placements.map(p => p.crossingDrawMs)),
    maxFollowing6DrawMs: percentiles(placements.map(p => p.maxFollowing6DrawMs)),
    maxFollowing6AppRafMs: percentiles(placements.map(p => p.maxFollowing6AppRafMs)),
    placements,
  }
}

function frameMetrics(frames, draws, [start, end]) {
  const sample = frames.filter(f => f.observedAt >= start && f.observedAt <= end)
  assert(sample.length >= 10, `Only ${sample.length} frames in ${Math.round(end - start)} ms`)
  const deltas = sample.slice(1).map((frame, i) => frame.timestamp - sample[i].timestamp)
  const first = sample[0]
  const last = sample.at(-1)
  const elapsedMs = last.timestamp - first.timestamp
  const gameDraws = draws.filter(at => at >= start && at <= end)
  assert(gameDraws.length >= 2, 'Missing actual game draws')
  const gameIntervals = gameDraws.slice(1).map((at, i) => at - gameDraws[i])
  return {
    gameDrawFps: gameIntervals.length * 1000 / (gameDraws.at(-1) - gameDraws[0]),
    gameDrawMs: percentiles(gameIntervals),
    fps: deltas.length * 1000 / elapsedMs, elapsedMs,
    frameMs: percentiles(deltas), appRafMs: percentiles(sample.map(f => f.appRafMs)),
    over8_33ms: deltas.filter(ms => ms > 1000 / 120).length,
    over20ms: deltas.filter(ms => ms > 20).length,
    simSeconds: last.time - first.time, firedDelta: last.fired - first.fired,
    killsDelta: last.kills - first.kills, finalTowers: last.towers,
    enemies: { start: first.enemies, end: last.enemies, min: Math.min(...sample.map(f => f.enemies)) },
    maxProjectiles: Math.max(...sample.map(f => f.projectiles)),
  }
}

const results = []
for (let i = 0; i < repeat; i++) {
  const modes = values.popup === 'both' ? (i % 2 ? ['off', 'native'] : ['native', 'off']) : [values.popup]
  // Alternate which artifact runs first, as well as the popup setting order.
  for (const artifact of i % 2 ? [...artifacts].reverse() : artifacts) {
    for (const popupMode of modes) {
      const profile = await mkdtemp(join(tmpdir(), 'cunxu-perf-placement-'))
      const trial = { artifact, popupMode, repeat: i + 1, errors: [] }
      let browser
      let stage = 'launch Edge'
      console.error(`${artifact.version} ${popupMode} ${i + 1}/${repeat}: ${stage}`)
      try {
        browser = await deadline(stage, 30000, () => launchBrowser({
          userDataDir: profile, connectTimeout: 8000, disableGpu: !values.gpu,
          args: browserArgs, defaultViewport: viewport,
        }))
        const data = await deadline('Browser trial', durationMs + 30000, async () => {
          trial.browser = await browser.version()
          const page = await browser.newPage()
          page.setDefaultTimeout(5000)
          page.on('pageerror', error => trial.errors.push(String(error)))
          page.on('requestfailed', request => trial.errors.push(`${request.url()}: ${request.failure()?.errorText}`))
          trial.browser = await browser.version()
          const session = await browser.target().createCDPSession()
          try {
            const { gpu } = await session.send('SystemInfo.getInfo')
            trial.gpu = {
              devices: gpu.devices.map(device => device.deviceString),
              renderer: gpu.auxAttributes?.glRenderer,
              featureStatus: gpu.featureStatus,
            }
          } finally {
            await session.detach()
          }
          const data = await runTrial(page, artifact, popupMode, next => { stage = next })
          if (values.screenshots) {
            stage = 'combat screenshot'
            const name = `${artifact.version}-${popupMode}-${enemies}-${trial.repeat}.png`
            await page.screenshot({ path: join(values.screenshots, name) })
          }
          return data
        })
        Object.assign(trial, data)
        console.error(`${artifact.version} ${popupMode}: ${data.steadyCombat.fps.toFixed(1)} rAF FPS, ` +
          `combat p95 ${data.steadyCombat.frameMs.p95.toFixed(2)} ms, ` +
          `placement p50 ${data.combatPlacement.handlerMs.p50.toFixed(2)} ms, ` +
          `${data.steadyCombat.enemies.end} live enemies, ${data.steadyCombat.firedDelta} shots`)
      } catch (error) {
        trial.errors.push(`${stage}: ${error.message}`)
      } finally {
        try {
          await closeOwnedBrowser(browser, profile)
        } catch (error) {
          trial.errors.push(`Cleanup: ${error.message}`)
        }
        results.push(trial)
        if (trial.errors.length) console.error(trial.errors.join('\n'))
      }
    }
  }
}
console.log(JSON.stringify({
  environment: { node: process.version, platform: process.platform, cpu: cpus()[0]?.model, viewport, gpuRequested: values.gpu, browserArgs },
  durationMs, results,
}, null, 2))
if (results.some(trial => trial.errors.length > 0)) process.exitCode = 1
