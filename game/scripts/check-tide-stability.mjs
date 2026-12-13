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
  const problems = []
  for (const width of [1440, 1280, 1100, 1024, 920, 901, 900, 861, 860, 768, 761, 760, 701, 700, 640, 561, 560, 420]) {
    await page.setViewport({ width, height: 900 })
    await page.evaluate(() => {
      const el = document.querySelector('.g-hud-remaining b')
      const track = document.querySelector('.g-hud-tide-track')
      const original = el.textContent
      const rects = []
      for (const n of ['0', '9', '10', '99', '100', '1000', '4294967295']) {
        el.textContent = n
        rects.push(JSON.stringify(track.getBoundingClientRect().toJSON()))
      }
      el.textContent = original
      if (new Set(rects).size !== 1) throw Error(`Timeline moves at ${innerWidth}: ${rects}`)
    })
    const result = await page.evaluate(() => {
      const hud = document.querySelector('.g-hud').getBoundingClientRect()
      const group = document.querySelector('.g-hud-left')
      const left = group.getBoundingClientRect()
      // Flex line boxes may be shorter than the glyph metrics without clipping any ink.
      const clip = getComputedStyle(group).overflowY !== 'visible' ? left : {left:left.left, right:left.right, top:hud.top, bottom:hud.bottom}
      const bounds = (selector, text = false) => {
        const el = document.querySelector(selector)
        if (!text) return el.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(el)
        return range.getBoundingClientRect()
      }
      const peers = ['.g-hud-wave', '.g-hud-energy', '.g-hud-stock', '.g-hud-actions'].map(s => bounds(s))
      const overlaps = (a,b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
      const inside = (a,b) => a.width > 0 && a.height > 0 && a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1
      const boxes = ['.g-hud-day', '.g-hud-phase', '.g-hud-tide-track'].map((selector, i) => ({ selector, rect: bounds(selector, i < 2) }))
      return boxes.map(({selector, rect}) => ({ selector,
        visible: inside(rect, clip) && inside(rect, hud) && !peers.some(peer => overlaps(rect, peer)),
        x: Math.round(rect.left), right: Math.round(rect.right), clipRight: Math.round(left.right),
      }))
    })
    problems.push(...result.filter(r => !r.visible).map(r => ({ width, ...r })))
    if (process.env.CX_HUD_SHOT && [1024, 640].includes(width)) {
      await page.screenshot({ path: `${process.env.CX_HUD_SHOT}-${width}.png`, clip: { x:0, y:0, width, height:92 } })
    }
  }
  assert.equal(problems.length, 0, `时间轴文字或轨道被裁切或盖住：${JSON.stringify(problems.slice(0, 8))}`)
  console.log('PASS 018 18 种窗口宽度：天数、相位、时间轴均在可见空间且不被顶栏控件覆盖')

  assert.deepEqual(errors, [])
} finally { await browser.close() }
