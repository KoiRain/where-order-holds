// 交互冒烟：暂停 / 继续 / 立即涌来 / 重开 / 建塔
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.board canvas', { timeout: 20000 })
await sleep(1000)

const state = () =>
  page.evaluate(() => {
    const s = window.__XJ__.state
    return { time: +s.time.toFixed(2), phase: s.phase, towers: s.towers.length, energy: Math.floor(s.energy) }
  })
const clickButton = (label) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((el) => el.textContent?.includes(t))
    if (!b) throw new Error(`找不到按钮：${t}`)
    b.click()
  }, label)

const t1 = await state()
await sleep(1200)
const t2 = await state()
console.log('运行中：', t1.time, '→', t2.time, t2.time > t1.time ? 'OK' : 'FAIL')

await clickButton('暂停')
await sleep(300)
const p1 = await state()
await sleep(1200)
const p2 = await state()
console.log('暂停：', p1.time, '→', p2.time, Math.abs(p2.time - p1.time) < 0.05 ? 'OK' : 'FAIL')

await clickButton('继续')
await sleep(800)
const p3 = await state()
console.log('继续：', p3.time > p2.time ? 'OK' : 'FAIL')

await clickButton('立即涌来')
await sleep(400)
const w = await state()
console.log('立即涌来：', w.phase, w.phase === 'wave' ? 'OK' : 'FAIL')

// 建塔
const box = await page.$eval('.board canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
await page.mouse.click(box.x + (4.5 / 24) * box.w, box.y + (1.5 / 16) * box.h)
await sleep(300)
const built = await state()
console.log('建塔：', built.towers, built.towers >= 2 ? 'OK' : 'FAIL')

// 重开
await clickButton('重开')
await sleep(500)
const r = await state()
console.log('重开：', r, r.towers === 1 && r.time < 1 && r.phase === 'prep' ? 'OK' : 'FAIL')

console.log('errors:', errors.length ? errors.join('\n') : '(none)')
await browser.close()
