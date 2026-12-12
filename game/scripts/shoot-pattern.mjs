// 截图：纹样笔面板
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
await sleep(1000)
await page.keyboard.press('Escape')
await sleep(400)
// ESC 可能打开暂停窗，先继续游戏
if (await page.$('.g-pause')) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes('继续游戏'))
    if (b) b.click()
  })
  await sleep(400)
}

// 进纹样笔
await page.keyboard.press('p')
await sleep(400)

// 点一格矿产
const spot = await page.evaluate(() => {
  const { state, camera } = window.__CX__ ?? {}
  if (!state || !camera) return null
  const ore = []
  for (let i = 0; i < state.tiles.length; i++) if (state.tiles[i] === 7) ore.push(i)
  if (!ore.length) return null
  const i = ore[0]
  const cx = i % state.cols
  const cy = Math.floor(i / state.cols)
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  return {
    x: rect.left + camera.x + (cx + 0.5) * state.cell * camera.scale,
    y: rect.top + camera.y + (cy + 0.5) * state.cell * camera.scale,
  }
})
if (spot) {
  await page.mouse.click(spot.x, spot.y)
  await sleep(500)
}
await page.screenshot({ path: resolve(process.cwd(), '.shots/t11alpha-pattern.png') })
console.log('pattern', spot ? 'ok' : 'no ore cell')
await browser.close()
