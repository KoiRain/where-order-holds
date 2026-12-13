import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const sleep = ms => new Promise(r => setTimeout(r, ms))
const browser = await launchBrowser({ args: ['--no-sandbox'], defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.evaluateOnNewDocument(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText
    window.saleInk = []
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (text === '$' && window.saleInk.length < 10000) window.saleInk.push({ x, y, color: this.fillStyle })
      return draw.call(this, text, x, y, ...rest)
    }
  })
  const shot = name => page.screenshot({ path: `.shots/t1101-${name}.png` })
  mkdirSync('.shots', { recursive: true })
  const clickText = async label => {
    await page.waitForFunction(label => [...document.querySelectorAll('button')].some(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)), {}, label)
    const el = await page.evaluateHandle(label => [...document.querySelectorAll('button')].filter(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)).sort((a, b) => a.textContent.length - b.textContent.length)[0], label)
    await el.asElement().click()
    await sleep(420)
  }
  await page.goto(pathToFileURL(resolve('dist/存序无终-T11.0.1.html')).href, { waitUntil: 'load' })
  assert.match(await page.title(), /T11\.0\.1/)
  await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await sleep(350)
  const state = () => page.evaluate(() => {
    const s = window.__CX__.state
    return { time: s.time, pending: s.deployPending, speed: s.speedFactor, energy: s.energy,
      ids: s.towers.map(t => t.id), stock: Object.values(s.upgrades.stock6).reduce((n, entries) => n + entries.length, 0), ink: window.saleInk.length }
  })
  const button = await page.$eval('.g-hud-deploy', el => {
    const box = el.getBoundingClientRect(), stage = el.parentElement.getBoundingClientRect()
    return { opacity: +getComputedStyle(el).opacity, right: stage.right - box.right, bottom: stage.bottom - box.bottom }
  })
  assert(button.opacity > 0 && button.opacity < 1 && button.right < 28 && button.bottom < 28, JSON.stringify(button))
  assert.equal((await state()).time, 0)
  await shot('deploy')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending && window.__CX__.state.time > 0)
  await page.waitForSelector('.g-hud-deploy', { hidden: true })
  assert.equal((await state()).pending, false)
  for (const speed of [2, 3, 1]) {
    await page.keyboard.press('Space')
    await page.waitForFunction(speed => window.__CX__.state.speedFactor === speed, {}, speed)
  }
  console.log('PASS deploy position, Enter, and speed cycle')

  const cell = (tower = false) => page.evaluate(tower => {
    const { state: s, camera: c } = window.__CX__
    const canvas = document.querySelector('.game-canvas'), box = canvas.getBoundingClientRect()
    for (let i = 0; i < s.tiles.length; i++) {
      const cx = i % s.cols, cy = Math.floor(i / s.cols)
      const t = s.towers.find(t => t.cx === cx && t.cy === cy)
      if (tower ? !t?.buildPaid : !!t || s.tiles[i] !== 1 || s.dirt[i] > 0.001) continue
      const x = box.left + c.x + (cx + 0.5) * c.scale * s.cell
      const y = box.top + c.y + (cy + 0.5) * c.scale * s.cell
      if (document.elementFromPoint(x, y) === canvas) return { x, y, id: t?.id }
    }
    return null
  }, tower)
  const place = async () => {
    const before = (await state()).ids.length
    await page.evaluate(() => { window.__CX__.state.energy = 1000 })
    await page.keyboard.press('1')
    const spot = await cell()
    assert(spot, 'no visible build spot')
    await page.mouse.click(spot.x, spot.y)
    await page.waitForFunction(n => window.__CX__.state.towers.length === n, {}, before + 1)
    await page.keyboard.press('1')
    const built = await cell(true)
    assert(built, 'no visible paid tower')
    // Building selects the tower; click twice to verify deselect and reselect.
    await page.waitForSelector('.g-popup[data-kind="tower"]')
    await page.mouse.click(built.x, built.y)
    await page.waitForSelector('.g-popup[data-kind="tower"]', { hidden: true })
    await page.mouse.click(built.x, built.y)
    await page.waitForSelector('.g-popup[data-kind="tower"]')
    return built
  }
  const first = await place()
  const before = await state()
  await page.keyboard.press('s')
  await sleep(560)
  assert((await state()).ids.includes(first.id), 'short press sold a tower')
  await page.keyboard.down('s')
  await page.waitForFunction(id => !window.__CX__.state.towers.some(t => t.id === id), {}, first.id)
  await page.keyboard.up('s')
  const sold = await state()
  assert.equal(sold.stock, before.stock + 3)
  assert.equal(sold.energy, before.energy + 20)
  await page.waitForFunction(() => window.saleInk.length >= 4)
  await shot('sell')
  const second = await place()
  const beforeAll = await state()
  await page.evaluate(() => { window.saleInk = [] })
  await page.keyboard.down('Shift')
  await page.keyboard.press('S')
  await page.keyboard.up('Shift')
  const soldAll = await state()
  assert(!soldAll.ids.includes(second.id))
  assert.equal(soldAll.stock, beforeAll.stock)
  assert.equal(soldAll.energy, beforeAll.energy + 20)
  await page.waitForFunction(() => window.saleInk.length >= 4)
  await shot('sell-all')
  console.log('PASS short-S cancel, held-S, Shift+S, both sale effects and refunds')

  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.type('.g-cmd-input', '1')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.editing)
  if (await page.$('.g-panel-chip-tune')) await page.click('.g-panel-chip-tune')
  await page.waitForSelector('.tune-panel [data-page-id="build"]')
  await page.click('.tune-panel [data-page-id="build"]')
  const inputFor = async label => {
    const handle = await page.evaluateHandle(label => [...document.querySelectorAll('.tune-panel .tune-field')].find(el => el.querySelector('.tune-lbl')?.textContent.includes(label))?.querySelector('input'), label)
    const input = handle.asElement()
    assert(input, `missing field: ${label}`)
    return input
  }
  const edit = async (label, number) => {
    await (await inputFor(label)).click({ clickCount: 3 })
    await page.keyboard.type(String(number))
    await page.keyboard.press('Enter')
    await sleep(180)
  }
  await edit('基础破甲', 9)
  assert.equal(await page.evaluate(() => window.__CX__.state.towers[0].stats.armorPen), 9)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).upgrades['towerStat.bolt.armorPen']), 9)
  await shot('tower-controller')
  await page.click('.tune-panel [data-page-id="parts"]')
  await page.waitForSelector('.tune-panel .tune-card')
  await page.click('.tune-panel .tune-card')
  await edit('购买消耗 · 序流', 17)
  assert.equal(await page.$eval('.tune-panel .tune-field input', el => el.value), '17')
  assert(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('cunxu.tunables.v1')).parts).some(p => p['price.energy'] === 17)))
  console.log('PASS live tower tuning, per-part price controls and storage readback')
  assert.deepEqual(errors, [])
  console.log('T11.0.1 browser assertions complete')
} finally {
  await browser.close()
  console.log('Browser cleanup returned')
}
