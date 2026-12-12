// 用无头 Edge 真跑一遍：截图 + 收集控制台错误
// 用法：node scripts/shoot.mjs <url> <prefix>
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const prefix = process.argv[3] ?? 'shot'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})

const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.board canvas', { timeout: 20000 })
await sleep(1200)
await page.screenshot({ path: resolve(out, `${prefix}-01-start.png`) })

async function clickCell(gx, gy) {
  const box = await page.$eval('.board canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  const x = box.x + ((gx + 0.5) / 24) * box.w
  const y = box.y + ((gy + 0.5) / 16) * box.h
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  await sleep(150)
}

const read = () =>
  page.evaluate(() => {
    const s = window.__XJ__?.state
    if (!s) return null
    return {
      phase: s.phase,
      wave: s.waveIndex,
      energy: Math.floor(s.energy),
      enemies: s.enemies.length,
      towers: s.towers.length,
      integrity: Math.round(s.integrity),
      purified: +s.stats.purified.toFixed(2),
      conc: +(s.wellEntropy / s.wellInitialEntropy).toFixed(3),
    }
  })

await clickCell(4, 0)
await clickCell(13, 5)
await page.screenshot({ path: resolve(out, `${prefix}-02-built.png`) })

// 等第一波打起来
await sleep(12000)
await page.screenshot({ path: resolve(out, `${prefix}-03-wave1.png`) })
console.log('wave1', await read())

// 攒够钱补第四座塔
await page.waitForFunction(() => (window.__XJ__?.state?.energy ?? 0) >= 60, { timeout: 40000 })
await clickCell(19, 6)
await page.waitForFunction(() => (window.__XJ__?.state?.energy ?? 0) >= 60, { timeout: 60000 })
await clickCell(16, 9)

// 3 倍速跑完；中途抓一张第三波有怪走在路中间的
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((el) => el.textContent?.includes('×'))
  b?.click()
  b?.click()
})
await page.waitForFunction(
  () =>
    (window.__XJ__?.state?.waveIndex ?? 0) >= 2 &&
    (window.__XJ__?.state?.enemies ?? []).some((e) => e.dist > 480),
  { timeout: 150000, polling: 200 },
)
await sleep(200)
await page.screenshot({ path: resolve(out, `${prefix}-04-action.png`) })
console.log('action', await read())

await page.waitForFunction(
  () => ['won', 'lost'].includes(window.__XJ__?.state?.phase ?? ''),
  { timeout: 150000, polling: 500 },
)
await sleep(900)
await page.screenshot({ path: resolve(out, `${prefix}-05-end.png`) })
console.log('end', await read())

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
