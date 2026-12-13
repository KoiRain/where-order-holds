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
  const toggle = async editing => {
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input')
    await page.locator('.g-cmd-input').fill('1')
    await page.keyboard.press('Enter')
    await page.waitForFunction(editing => window.__CX__?.editing === editing, {}, editing)
    await sleep(260)
  }
  const initial = await page.evaluate(() => window.__CX__.state.towers.length)
  assert(initial > 0, '普通进关保留原有关卡初始塔')
  await toggle(true)
  await page.click('.g-editor-done:not(:disabled)')
  await page.waitForFunction(() => window.__CX__?.editing === false && window.__CX__.state.deployPending)
  assert.equal(await page.evaluate(() => window.__CX__.state.towers.length), 0, '图编完成后不自动建塔')
  await sleep(350)
  await page.keyboard.press('1')
  const points = await page.evaluate(() => {
    const {state:s,camera:c}=window.__CX__, canvas=document.querySelector('.game-canvas'), r=canvas.getBoundingClientRect()
    return [...s.tiles].flatMap((tile,i) => {
      if (tile !== 1) return []
      const x=r.left+c.x+(i%s.cols+.5)*s.cell*c.scale, y=r.top+c.y+(Math.floor(i/s.cols)+.5)*s.cell*c.scale
      return document.elementFromPoint(x,y) === canvas ? [[x,y]] : []
    })
  })
  assert(points.length > 0)
  await page.mouse.click(...points[0])
  await page.waitForFunction(() => window.__CX__.state.towers.length === 1)
  console.log('PASS 015 普通关卡保留初始塔，图编完成不自动放，手动放塔仍可用')

  assert.deepEqual(errors, [])
} finally { await browser.close() }
