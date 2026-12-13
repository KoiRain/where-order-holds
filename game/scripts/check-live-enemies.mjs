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
  await page.evaluate(() => {
    const s=window.__CX__.state
    s.spawnQueue.push({ at: s.time + 999, type: 'clot' })
  })
  const counter = () => page.evaluate(() => ({
    text: Number(document.querySelector('.g-hud-remaining b')?.textContent),
    live: window.__CX__.state.enemies.length, queued: window.__CX__.state.spawnQueue.length,
  }))
  await sleep(250)
  const empty = await counter()
  assert(empty.queued > 0 && empty.live === 0, JSON.stringify(empty))
  assert.equal(empty.text, empty.live, '未刷出的敌人不计入引导栏')
  const spot = await page.evaluate(() => {
    const { state: s, camera: c } = window.__CX__
    const canvas = document.querySelector('.game-canvas'), r = canvas.getBoundingClientRect()
    for (const i of s.spawns) {
      const x = r.left + c.x + (i % s.cols + .5) * s.cell * c.scale
      const y = r.top + c.y + (Math.floor(i / s.cols) + .5) * s.cell * c.scale
      if (document.elementFromPoint(x, y) === canvas) return [x, y]
    }
    return null
  })
  assert(spot, '刷怪点应在可操作的画布范围内')
  await page.mouse.move(...spot)
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.locator('.g-cmd-input').fill('spawn clot 1')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.state.enemies.length === 1)
  await sleep(240)
  assert.equal((await counter()).text, 1, '出生后显示场上数量')
  await page.evaluate(() => { window.__CX__.state.enemies[0].hp = 0 })
  await page.waitForFunction(() => window.__CX__.state.enemies.length === 0)
  await sleep(240)
  assert.equal((await counter()).text, 0, '离场后减去该敌人')
  console.log('PASS 016 场上熵体 0→1→0，排队敌人不计入')

  assert.deepEqual(errors, [])
} finally { await browser.close() }
