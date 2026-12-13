import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { standaloneTarget } from './standalone-target.mjs'

const file = process.argv[2] ?? standaloneTarget(process.cwd()).file
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const browser = await launchBrowser({ args: ['--autoplay-policy=user-gesture-required'], defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(12000)
  const clickText = async label => {
    await page.waitForFunction(label => [...document.querySelectorAll('button')].some(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)), {}, label)
    const el = await page.evaluateHandle(label => [...document.querySelectorAll('button')].filter(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)).sort((a, b) => a.textContent.length - b.textContent.length)[0], label)
    await el.asElement().click()
    await sleep(420)
  }
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'load' })
  await clickText('关卡选择')
  await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].some(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
  await page.evaluate(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1').click())
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await sleep(350)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.waitForSelector('.g-hud-deploy', { hidden: true })
  const kinds = ['physical','energy','blast','frost','burn','arc','ion']
  const colors = ['#c6cbd2','#7fe6ff','#ff4141','#4678e4','#ff7837','#f8d34f','#c387ff']
  await page.evaluate(kinds => {
    const s = window.__CX__.state
    const proto = CanvasRenderingContext2D.prototype
    const fill = proto.fillText, stroke = proto.stroke, strokeText = proto.strokeText
    const letters = new Set(kinds.map((_, i) => String(601 + i)))
    window.damageProbe = { colors: {}, icons: 0, outline: 0 }
    // The previous damage glyphs were stroked Path2D paths with negative local x.
    const glyphs = new WeakSet()
    window.Path2D = new Proxy(window.Path2D, { construct(target,args) {
      const path = Reflect.construct(target,args)
      if (typeof args[0] === 'string' && /^M-/.test(args[0])) glyphs.add(path)
      return path
    } })
    proto.stroke = function(path) {
      if (this.canvas.classList.contains('game-canvas') && glyphs.has(path)) window.damageProbe.icons++
      return stroke.apply(this, arguments)
    }
    proto.strokeText = function(text) {
      if (this.canvas.classList.contains('game-canvas') && letters.has(String(text))) window.damageProbe.outline++
      return strokeText.apply(this, arguments)
    }
    proto.fillText = function(text) {
      if (this.canvas.classList.contains('game-canvas') && letters.has(String(text))) window.damageProbe.colors[text] = this.fillStyle
      return fill.apply(this, arguments)
    }
    s.damageNumbers = kinds.map((kind,i) => ({kind, damage: 601+i, targetId:i, x: s.cell*(5+i), y:s.cell*7}))
  }, kinds)
  await page.waitForFunction(() => Object.keys(window.damageProbe.colors).length === 7)
  const probe = await page.evaluate(() => window.damageProbe)
  assert.deepEqual(Object.values(probe.colors), colors, '七类数字及其颜色保留')
  assert.equal(probe.icons, 0, '跳字前不再画纹理图标')
  assert.equal(probe.outline, 0, '数字不加描边')
  console.log('PASS 017 七类测试跳字保留颜色，没有图标和数字描边')

  assert.deepEqual(errors, [])
} finally { await browser.close() }
