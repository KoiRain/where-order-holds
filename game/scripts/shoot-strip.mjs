// 截图：图编底部地块引导条（两段）
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'

const browser = await launchBrowser()
const page = await browser.newPage()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function clickText(t) {
  const r = await page.evaluate((txt) => {
    const els = [...document.querySelectorAll('button, a')]
    const hit = els.filter((e) => (e.textContent || '').includes(txt))
    const el = hit.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
    if (!el) return null
    const q = el.getBoundingClientRect()
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
  }, t)
  if (!r) return false
  await page.mouse.click(r.x, r.y)
  await sleep(450)
  return true
}

const file = resolve(process.cwd(), 'dist/存序无终.html')
await page.goto('file:///' + file.replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' })
await sleep(1200)
await clickText('关卡选择')
await sleep(300)
await clickText('守序')
await sleep(300)
await clickText('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(800)
for (let i = 0; i < 10; i++) {
  const b = await page.$('.g-hud-deploy')
  if (b) { await b.click(); await sleep(400); break }
  await sleep(200)
}
await page.keyboard.press('/')
await sleep(200)
await page.keyboard.type('1')
await page.keyboard.press('Enter')
await sleep(900)
await page.keyboard.press('Escape')
await sleep(400)
const box = await page.evaluate(() => {
  const el = document.querySelector('.tile-strip')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: Math.min(1600, r.width + 16), height: r.height + 16 }
})
if (box) await page.screenshot({ path: resolve(process.cwd(), '.shots/t11alpha-strip.png'), clip: box })
console.log('strip', box ? 'ok' : 'missing')
await browser.close()
