import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 900 } })
try {
 const page = await browser.newPage(); page.setDefaultTimeout(6500)
 const errs = []; page.on('pageerror', e => errs.push(e.message))
 await page.evaluateOnNewDocument(() => {
   window.partTones = []
   const proto = AudioContext.prototype, orig = proto.createOscillator
   proto.createOscillator = function () {
     const o = orig.call(this), start = o.start, ctx = this, param = o.frequency
     const set = param.setValueAtTime; let hz
     param.setValueAtTime = function (value, at) { hz = value; return set.call(this, value, at) }
     o.start = function (...args) { window.partTones.push([hz, ctx.state]); return start.apply(this, args) }
     return o
   }
 })
 await page.goto(pathToFileURL(resolve(process.argv[2])).href)
 const clickText = async text => {
  const el = await page.waitForFunction(text => [...document.querySelectorAll('button')].find(e => e.offsetWidth && e.textContent.includes(text)), {}, text)
  await el.asElement().click(); await el.dispose()
 }
 await clickText('关卡选择')
 const lv = await page.waitForFunction(() => [...document.querySelectorAll('.sh-level')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
 await lv.asElement().click(); await lv.dispose()
 await page.locator('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)').click()
 await page.waitForSelector('.game-stage > .g-hud-deploy', { visible: true })
 await page.keyboard.press('Enter')
 await page.waitForFunction(() => window.__CX__?.state && !window.__CX__.state.deployPending)
 await page.evaluate(() => { window.__CX__.state.freezeT = 100 })
 const pt = await page.evaluate(() => {
   const { state: s, camera: c } = window.__CX__; const t = s.towers[0], r = document.querySelector('.game-canvas').getBoundingClientRect()
   return [r.left + c.x + (t.cx + .5) * s.cell * c.scale, r.top + c.y + (t.cy + .5) * s.cell * c.scale]
 })
 await page.mouse.click(...pt)
 const popup = await page.waitForSelector('.g-popup', { visible: true })
 const summary = await page.$eval('.g-hud-remaining b', el => {
   const r = document.createRange(); el.textContent = '1234'; r.selectNodeContents(el)
   const rect = r.getBoundingClientRect(), hud = el.closest('.g-hud').getBoundingClientRect()
   return { fits: el.scrollWidth <= el.clientWidth && rect.right <= hud.right, size: parseFloat(getComputedStyle(el).fontSize) }
 })
 assert(summary.fits && summary.size < 18, JSON.stringify(summary))
 const bg = await popup.evaluate(el => getComputedStyle(el).backgroundColor)
 assert.match(bg, /, 0\.3\)$/)
 await page.keyboard.press('e')
 await page.waitForSelector('.lo4-slot[data-slot-path="c"]')
 if (process.argv.includes('--hud-only')) process.exitCode = 0
 else {
  const slot = path => page.locator(`.lo4-slot[data-slot-path="${path}"]`).click()
  const mutate = (level, energy, stock = {}) => page.evaluate(({level,energy,stock}) => {
   const s = window.__CX__.state; s.towers[0].level = level; s.energy = energy; s.stock.ore = s.stock.rare = energy; s.upgrades.stock6 = stock
  }, {level,energy,stock})
  const rows = () => page.$$eval('.lo4-candidate .lo4-item', els => els.map(el => ({ id: el.dataset.partId, mark: el.querySelector('kbd')?.textContent, h: el.offsetHeight, y: el.getBoundingClientRect().bottom, w: el.offsetWidth, state: el.dataset.availability, star: Number(/is-star(\d+)/.exec(el.className)?.[1]), lines: el.children.length, title: el.querySelector('.lo4-row')?.textContent })))
  await mutate(1, 0); await slot('c'); const low = await rows(); assert(low.length && low.every(x => x.star === 1), JSON.stringify(low))
  await page.keyboard.press('Escape'); await mutate(8, 0); await slot('c')
  const dry = await rows(); assert.equal(dry.length, 9); assert.equal(new Set(dry.map(x => `${x.w}x${x.h}`)).size, 1)
  assert(dry.some(x => x.state === 'poor')); assert(dry.every((x,i) => x.mark === String(i+1) && x.title?.startsWith(x.mark) && x.lines === 2))
  const layout = await page.$eval('.lo4-candidate', el => {
    const panel = el.closest('.lo4-panel').getBoundingClientRect()
    const canvas = el.closest('.lo4-panel').querySelector('.lo4-canvas').getBoundingClientRect()
    const list = el.getBoundingClientRect()
    return { panelLeft: panel.left, panelRight: panel.right, canvasLeft: canvas.left, canvasRight: canvas.right, listLeft: list.left, listRight: list.right }
  })
  assert(Math.abs(layout.listRight - layout.panelRight) < 2 && Math.abs(layout.canvasLeft - layout.panelLeft) < 2 && Math.abs(layout.listLeft - layout.canvasRight) < 2,
    `候选栏应贴右，树画布在左且不重叠：${JSON.stringify(layout)}`)
  assert(await page.$('.lo4-selection-halo'))
  await page.keyboard.press('1'); await page.waitForSelector('.lo4-item.is-preview')
  await page.keyboard.press('Backquote'); await page.waitForFunction(id => document.querySelector('.lo4-item')?.dataset.partId !== id, {}, dry[0].id)
  assert.equal(await page.$('.lo4-item.is-preview'), null)
  await page.keyboard.down('Shift'); await page.keyboard.press('Backquote'); await page.keyboard.up('Shift'); await page.waitForFunction(id => document.querySelector('.lo4-item')?.dataset.partId === id, {}, dry[0].id)
  await page.keyboard.press('Escape'); await mutate(8, 100, { [low.find(x => x.id !== 'pmw7iduhgj9q').id]: [{energy:0,ore:0,rare:0}] }); await slot('c')
  const stocked = await rows(); assert.equal(stocked[0].state, 'stock'); assert(stocked.some(x => x.state === 'buy'))
  const rank = {stock:0,buy:1,poor:2}; for(let i=1;i<stocked.length;i++) if (stocked[i-1].state === stocked[i].state) assert(stocked[i-1].star >= stocked[i].star); else assert(rank[stocked[i-1].state] <= rank[stocked[i].state])
  const read = () => page.evaluate(() => ({root:window.__CX__.state.towers[0].assemble.roots, energy:window.__CX__.state.energy, tones:window.partTones.filter(([hz, status]) => hz === 1320 && status === 'running').length}))
  const best = stocked.find(x => x.state === 'buy' && x.id === 'pv2-08') ?? stocked.find(x => x.state === 'buy' && x.id === 'pmw7l65tfk5l')
  assert(best, JSON.stringify(stocked))
  const before = await read(); await page.keyboard.press(best.mark); assert.deepEqual(await read(), before)
  await page.keyboard.press('Space'); await page.waitForFunction(id => window.__CX__.state.towers[0].assemble.roots.carrier === id, {}, best.id)
  await page.waitForFunction(n => window.partTones.filter(([hz, status]) => hz === 1320 && status === 'running').length > n, {}, before.tones)
  const after = await read(); assert(after.energy < before.energy)
  const stockRow = (await rows()).find(x => x.state === 'stock' && x.id === 'pmw7iduhgj9q')
  assert(stockRow)
  await page.keyboard.press(stockRow.mark); await page.keyboard.press('Enter')
  await page.waitForFunction(id => window.__CX__.state.towers[0].assemble.roots.carrier === id, {}, stockRow.id)
  const usedStock = await read()
  assert.equal(usedStock.energy, after.energy)
  assert.equal(usedStock.tones, after.tones)
  if (process.argv[3]) await page.screenshot({path: resolve(process.argv[3], 't11306-candidates.png')})
  await page.keyboard.press('Escape'); await page.waitForSelector('.lo4-slot.is-sel',{hidden:true}); await page.keyboard.press('Escape')
  await page.waitForSelector('.lo4-layer',{hidden:true}); await page.waitForSelector('.g-popup',{hidden:true})
  await page.keyboard.press('e'); assert.equal(await page.$('.lo4-layer'), null)
  assert.deepEqual(errs, [])
 }
 console.log('PASS HUD; details; 9 cards; level gate; purchase states and sort; paging; numbers; halo; Space and purchase audio; exit clears tower')
} finally { await browser.close() }
