import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { launchBrowser } from './browser.mjs'
import { createLocalServer } from './serve-local.mjs'
import { standaloneTarget } from './standalone-target.mjs'

// Run from game/ after building the personal directory edition. Use isolated data and browser storage.
const { folder, version } = standaloneTarget(process.cwd())
const release = resolve(process.argv[2] ?? join(folder, version))
mkdirSync('.tmp', { recursive: true })
const dataDir = mkdtempSync(resolve('.tmp/quick-placement-'))
copyFileSync(join(release, 'data/game-data.json'), join(dataDir, 'game-data.json'))
const token = randomBytes(24).toString('hex')
const proof = readFileSync(join(release, 'developer.local'), 'utf8').trim()
const server = createLocalServer(release, dataDir, { token, proof, connect: response => response.end() })
await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready))
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  const menu = async (selector, label) => {
    const node = await page.waitForFunction((selector, label) => [...document.querySelectorAll(selector)]
      .find(el => el.textContent.trim() === label), {}, selector, label)
    await node.asElement().evaluate(el => el.closest('button').click())
  }
  await page.goto(`http://127.0.0.1:${server.address().port}/?local-files&launcher=${token}`)
  await menu('.sh-menu-label', '关卡选择')
  await page.waitForSelector('.sector-survey', { visible: true }).catch(async error => { console.error(errors, await page.evaluate(() => document.body.innerText.slice(0, 1000))); throw error })
  await page.waitForFunction(() => [...document.querySelectorAll('.survey-pin')].find(el => el.querySelector('strong')?.textContent === '0-1')?.click() ?? !!document.querySelector('.sh-detail')).catch(async error => { console.error(errors, await page.evaluate(() => document.body.innerText.slice(0, 1000))); throw error })
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', { visible: true })
  await page.$eval('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', el => el.click())
  await page.waitForFunction(() => window.__CX__?.state?.deployPending && !document.querySelector('.fade-layer'))
  await page.evaluate(() => { window.__CX__.state.energy = 10000 })

  const status = () => page.evaluate(() => ({
    built: window.__CX__.state.stats.built,
    towers: window.__CX__.state.towers.map(t => [t.cx, t.cy]),
    placing: !!document.querySelector('.tower-item[aria-checked="true"]'),
    details: !!document.querySelector('.g-popup[data-kind="tower"]'),
    camera: { ...window.__CX__.camera },
  }))
  const point = (atEdge = false) => page.evaluate(atEdge => {
    const { state: s, camera } = window.__CX__
    const canvas = document.querySelector('.game-canvas')
    const rect = canvas.getBoundingClientRect()
    const size = s.cell * camera.scale
    for (let y = 2; y < s.rows - 2; y++) {
      for (let x = 2; x < s.cols - 2; x++) {
        if (s.tiles[y * s.cols + x] !== 1 || s.dirt[y * s.cols + x] > 0.001) continue
        if (s.towers.some(t => t.cx === x && t.cy === y)) continue
        const sx = Math.round(rect.left + camera.x + (x + (atEdge ? 1 : 0.5)) * size - (atEdge ? 2 : 0))
        const sy = Math.round(rect.top + camera.y + (y + 0.5) * size)
        // Stay away from HUD and from the tower details that open after each build.
        if (sx > rect.left + rect.width * 0.7 || sy > rect.top + rect.height * 0.75) continue
        if ([sx - 8, sx, sx + 36].every(px => document.elementFromPoint(px, sy) === canvas)) return { x, y, sx, sy }
      }
    }
    throw Error('No visible buildable cell')
  }, atEdge)
  const clickAt = ({ sx, sy }) => page.mouse.click(sx, sy)
  const before = await status()
  const edge = await point(true)
  await page.keyboard.press('1')
  await page.mouse.move(edge.sx, edge.sy)
  await page.mouse.down()
  await page.mouse.move(edge.sx - 6, edge.sy)
  await page.mouse.move(edge.sx + 7, edge.sy) // release over the adjacent cell
  await page.mouse.up()
  const landed = await status()
  assert.equal(landed.built, before.built + 1, 'Jitter swallowed the click')
  assert.deepEqual(landed.towers.at(-1), [edge.x, edge.y], 'Jitter changed the intended cell')
  assert.deepEqual(landed.camera, before.camera, 'Jitter moved the camera')
  assert.equal(landed.placing, false)
  assert.equal(landed.details, true)

  // Same choice remains armed on another fresh press (e.g. after a failed click).
  await page.keyboard.press('1')
  await page.keyboard.press('1')
  const armed = await status()
  assert.equal(armed.placing, true)
  assert.equal(armed.details, false)
  const next = await point()
  await page.mouse.move(next.sx, next.sy)
  await page.mouse.down()
  await page.mouse.move(next.sx + 30, next.sy)
  await page.mouse.move(next.sx, next.sy)
  await page.mouse.up()
  assert.equal((await status()).built, landed.built, 'A drag must not build')
  assert.equal((await status()).placing, true)
  const afterDrag = await point()
  await clickAt(afterDrag)
  assert.deepEqual((await status()).towers.at(-1), [afterDrag.x, afterDrag.y])

  // A real keydown and its auto-repeat after placement must not re-arm.
  const repeatTarget = await point()
  await page.keyboard.down('1')
  await clickAt(repeatTarget)
  await page.keyboard.down('1')
  await page.keyboard.up('1')
  assert.equal((await status()).placing, false, 'Key auto-repeat re-armed placement')

  const canceled = await point()
  await page.keyboard.press('1')
  await page.mouse.move(canceled.sx, canceled.sy)
  await page.$eval('.game-canvas', canvas => {
    canvas.addEventListener('pointerdown', e => {
      canvas.dataset.testPointerId = String(e.pointerId)
    }, { once: true })
  })
  await page.mouse.down()
  await page.$eval('.game-canvas', (canvas, { sx, sy }) => {
    if (canvas.dataset.testPointerId === undefined) throw Error('Pointerdown did not reach canvas')
    canvas.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true, clientX: sx, clientY: sy, pointerId: Number(canvas.dataset.testPointerId), button: 0,
    }))
    delete canvas.dataset.testPointerId
  }, canceled)
  await page.mouse.up()
  const afterCancel = await status()
  assert.equal(afterCancel.built, landed.built + 2, 'Canceled press built a tower')
  assert.equal(afterCancel.placing, true)
  await clickAt(canceled)
  assert.deepEqual((await status()).towers.at(-1), [canceled.x, canceled.y])

  const start = await status()
  for (let i = 0; i < 10; i++) {
    const target = await point()
    await page.keyboard.press('1')
    await clickAt(target)
  }
  const end = await status()
  assert.equal(end.built, start.built + 10, 'Rapid 1 → left click chain dropped a placement')
  assert.equal(end.placing, false)
  assert.equal(end.details, true)
  assert.deepEqual(errors, [])
  console.log('Quick placement: 10 consecutive builds, cell-edge jitter, drag, cancellation, repeat and details passed.')
} finally {
  try { await browser?.close() } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
}
