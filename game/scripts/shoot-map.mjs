// 截图：开局地图（看矿产/矿脉纹样与顶栏资源）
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
await sleep(1500)
await page.screenshot({ path: resolve(process.cwd(), '.shots/t11alpha-a-map.png') })
console.log('saved', resolve(process.cwd(), '.shots/t11alpha-a-map.png'))
await browser.close()
