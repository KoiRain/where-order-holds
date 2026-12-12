// 打一局能赢的清场，用来截胜利画面（真实打法：按覆盖位置铺塔）
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = (name) => page.screenshot({ path: resolve(out, name) })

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

const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const els = [...document.querySelectorAll('button, [role="button"], [role="radio"]')]
    const hit = els.find((el) => norm(el.textContent).includes(norm(t)))
    if (!hit) return false
    hit.click()
    return true
  }, text)
  await sleep(300)
  return ok
}
const cellPoint = async (gx, gy) => {
  const box = await page.$eval('.game-canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  return { x: box.x + ((gx + 0.5) / 24) * box.w, y: box.y + ((gy + 0.5) / 16) * box.h }
}
const read = () =>
  page.evaluate(() => {
    const s = window.__XJ__?.state
    return s
      ? {
          phase: s.phase,
          energy: Math.floor(s.energy),
          towers: s.towers.map((t) => [t.cx, t.cy]),
          enemies: s.enemies.length,
          integrity: Math.round(s.integrity),
          leaked: s.stats.leaked,
          dirt: s.dirt.reduce((a, v) => a + (v > 0.001 ? 1 : 0), 0),
          time: Math.round(s.time),
        }
      : null
  })

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('body')
await sleep(800)
await clickText('关卡选择')
await clickText('守序')
await clickText('清场')
await clickText('开始')
await page.waitForSelector('.game-canvas')
await sleep(500)

// 3 倍速
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(
    (el) => /×/.test(el.textContent ?? '') && el.getBoundingClientRect().width < 120,
  )
  b?.click()
  b?.click()
})

const plan = [
  [15, 3],
  [7, 9],
  [12, 10],
  [17, 8],
  [6, 5],
  [11, 5],
]

for (const [x, y] of plan) {
  try {
    await page.waitForFunction(
      () => (window.__XJ__?.state?.energy ?? 0) >= (window.__XJ__?.state?.cfg?.region?.towerCost ?? 60),
      { timeout: 60000, polling: 300 },
    )
  } catch {
    console.log('等不到足够的序能，停止铺塔')
    break
  }
  const p = await cellPoint(x, y)
  await page.mouse.click(p.x, p.y)
  await sleep(250)
  const ok = await clickText('唤醒')
  if (!ok) console.log('唤醒按钮不可用', x, y)
  await sleep(200)
  console.log('建塔', x, y, JSON.stringify(await read()))
}

await page.waitForFunction(() => ['won', 'lost'].includes(window.__XJ__?.state?.phase ?? ''), {
  timeout: 240000,
  polling: 500,
})
await sleep(900)
await shot('win-09-result.png')
console.log('final', await read())
console.log('errors:', errors.length ? errors.join('\n') : '(none)')
await browser.close()
