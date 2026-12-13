import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const sleep = ms => new Promise(r => setTimeout(r, ms))
const url = pathToFileURL(resolve(process.argv[2] ?? 'dist/存序无终-T11.1.0.html')).href
const browser = await launchBrowser({ args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  page.setDefaultTimeout(12000)
  await page.evaluateOnNewDocument(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText
    window.damageInk = []
    window.damageFrame = 0
    const frame = t => { window.damageFrame = t; requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.matches('.game-canvas') && this.font.includes('ui-monospace') && /^[\d.]+$/.test(text)) {
        const m = this.getTransform()
        window.damageInk.push({ text, color: this.fillStyle, size: parseFloat(this.font.match(/([\d.]+)px/)[1]),
          x: m.e, y: m.f, scale: m.a / devicePixelRatio, time: window.damageFrame })
      }
      return fillText.call(this, text, x, y, ...rest)
    }
  })
  const clickText = async label => {
    const find = text => [...document.querySelectorAll('button')].filter(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(text)).sort((a, b) => a.textContent.length - b.textContent.length)[0]
    await page.waitForFunction(find, {}, label)
    const handle = await page.evaluateHandle(find, label)
    await handle.asElement().click()
    await handle.dispose()
    await sleep(450)
  }
  await page.goto(url, { waitUntil: 'load' })
  assert.match(await page.title(), /T11\.1\.0$/)
  await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending && window.__CX__.state.time > 0)

  const point = await page.evaluate(() => {
    const {state: s, camera: c} = window.__CX__
    const canvas = document.querySelector('.game-canvas'), r = canvas.getBoundingClientRect()
    for (let i = 0; i < s.tiles.length; i++) {
      if (s.tiles[i] !== 2 && s.tiles[i] !== 4) continue
      const x = r.left + c.x + (i % s.cols + 0.5) * s.cell * c.scale
      const y = r.top + c.y + (Math.floor(i / s.cols) + 0.5) * s.cell * c.scale
      if (document.elementFromPoint(x, y) === canvas) return {x, y}
    }
    return null
  })
  assert(point, 'reachable path cell')
  await page.mouse.move(point.x, point.y)
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.focus('.g-cmd-input')
  await page.keyboard.type('spawn mote')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.state.enemies.some(e => e.typeId === 'mote')).catch(async error => {
    throw new Error(await page.$eval('.g-cmd-log', el => el.innerText), { cause: error })
  })
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const s = window.__CX__.state
    const t = s.towers[0], e = s.enemies.find(e => e.typeId === 'mote')
    s.freezeT = 999
    e.x = (t.cx + 0.5) * s.cell + 28
    e.y = (t.cy + 0.5) * s.cell
    e.hp = e.maxHp = 10000
    t.stats.damage = 900
    t.stats.interval = 999
    window.realTarget = e
  })
  await page.waitForFunction(() => window.realTarget.hp < 10000 && window.damageInk.some(s => +s.text > 500))
  const actual = await page.evaluate(() => ({ hp: window.realTarget.hp, drawn: window.damageInk.find(s => +s.text > 500).text }))
  assert(Math.abs(Number(actual.drawn) - (10000 - actual.hp)) <= 0.05, JSON.stringify(actual))
  console.log('PASS combat hit matches HP loss', JSON.stringify(actual))
  await sleep(800)
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__CX__.state.speedFactor === 2)
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__CX__.state.speedFactor === 3)

  // Repeatable render fixture, separate from the actual hit above. All positions are CSS-space targets mapped to the board.
  await page.evaluate(() => {
    const {state: s, camera: c, viewport: v} = window.__CX__
    const wx = px => (v.w * 0.5 + px - c.x) / c.scale
    const wy = py => (v.h * 0.5 + py - c.y) / c.scale
    window.damageInk.length = 0
    s.damageNumbers = [
      [1500, 'blast', -150, -45], [500, 'physical', -150, 45],
      [84, 'physical', 0, -45], [84, 'physical', 140, 45],
      [91, 'energy', 140, 45], [76, 'frost', 140, 45], [111, 'blast', 140, 45],
    ].map(([damage, kind, x, y], targetId) => ({damage, kind, x: wx(x), y: wy(y), targetId}))
  })
  await page.waitForFunction(() => window.damageInk.some(s => s.text === '1500'))
  await sleep(65)
  mkdirSync('.shots', { recursive: true })
  await page.screenshot({ path: '.shots/t1110-damage-numbers.png' })
  await sleep(320)
  const samples = await page.evaluate(() => window.damageInk)
  const frames = text => samples.filter(x => x.text === text)
  const big = frames('1500'), edge = frames('500'), equal = frames('84')
  assert(big.length > 3 && edge.length > 3 && equal.length > 3)
  assert(big[0].scale < 0.9 && big.some(x => x.scale > 1.25))
  const settled = big.find(x => x.time > big[0].time + 100 && Math.abs(x.scale - 1) < 0.0001)
  assert(settled && settled.time - big[0].time <= 200, '1500 settles within 200 ms at 3×')
  assert(edge.every(x => Math.abs(x.scale - 1) < 0.0001), '500 has no pulse')
  assert(equal[0].size > equal[1].size, 'equal damage shrinks in local crowd')
  const batch = ['84', '91', '76', '111'].map(text => frames(text).find(x => x.x > equal[0].x + 100))
  assert(batch.every(Boolean))
  assert.equal(new Set(batch.map(x => x.color)).size, 4)
  assert.equal(new Set(batch.map(x => `${x.x},${x.y}`)).size, 4)
  console.log('PASS canvas palette, crowded/sparse sizing, slot separation, 500 threshold and wall-clock pulse',
    JSON.stringify({ pulseMs: settled.time - big[0].time, sparse: equal[0].size, dense: equal[1].size, colors: batch.map(e => e.color) }))
  await sleep(800)
  const last = await page.evaluate(() => ({ sample: window.damageInk.at(-1)?.time, now: window.damageFrame }))
  assert(last.now - last.sample > 150, 'numbers fade out and expire')
  assert.deepEqual(errors, [])
  console.log('T11.1.0 browser assertions complete')
} finally {
  await browser.close()
}
console.log('T11.1.0 browser cleanup complete')
