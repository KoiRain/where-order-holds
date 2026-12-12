// 只验证一件事：点 Q 升级之后，树上到底有没有多出节点。
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const file = resolve(process.cwd(), 'dist/存序无终.html')
if (!existsSync(file)) process.exit(1)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE, headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })

const clickText = async (t) => {
  await page.evaluate((x) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('button, [role="button"]')].find((el) => norm(el.textContent).includes(norm(x)))
    b?.click()
  }, t)
  await sleep(320)
}
if (!(await page.$('.game-canvas'))) {
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(900)

const closePop = await page.$('.g-popup-close')
if (closePop) { await closePop.click(); await sleep(250) }
const p = await page.evaluate(() => {
  const { state, camera } = window.__CX__
  const t = state.towers[0]
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  return { x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale, y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale }
})
await page.mouse.click(p.x, p.y)
await sleep(280)
await page.keyboard.press('e')
await sleep(900)

const snap = () =>
  page.evaluate(() => ({
    slots: [...document.querySelectorAll('.lo4-slot')].length,
    labels: [...document.querySelectorAll('.lo4-slot .lo4-label')].map((e) => e.textContent),
    links: [...document.querySelectorAll('.lo4-link')].length,
    depthText: [...document.querySelectorAll('.lo4-stats dd')].map((e) => e.textContent),
    level: window.__CX__.state.towers[0].level,
    energy: Math.round(window.__CX__.state.energy),
    events: window.__CX__.state.events.slice(-3).map((e) => e.text),
  }))

console.log('升级前', JSON.stringify(await snap(), null, 1))

// 给够序能（面板开着时直接改 state，snapshot 会跟着重算）
await page.evaluate(() => { window.__CX__.state.energy = 9999 })
await sleep(200)
await page.evaluate(() => document.activeElement?.blur?.())
await page.keyboard.press('q')
await sleep(700)
console.log('按一次 Q 后', JSON.stringify(await snap(), null, 1))

await page.evaluate(() => document.activeElement?.blur?.())
await page.keyboard.press('q')
await sleep(600)
await page.evaluate(() => document.activeElement?.blur?.())
await page.keyboard.press('q')
await sleep(600)
console.log('按三次 Q 后', JSON.stringify(await snap(), null, 1))

await page.screenshot({ path: resolve(process.cwd(), '.shots/panel-after-3-q.png') })
await browser.close()
