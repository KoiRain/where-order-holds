// 截图：HUD 关卡身份 + 窄窗口设置页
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
await sleep(400)
await clickText('守序')
await sleep(400)
await clickText('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(1200)
await page.screenshot({ path: resolve(process.cwd(), '.shots/t11beta-d-hud.png'), clip: { x: 0, y: 0, width: 1600, height: 90 } })

// 窄窗口下的设置页
await page.setViewport({ width: 460, height: 900 })
await sleep(400)
await page.keyboard.press('Escape')
await sleep(500)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim() === '设置')
  b?.click()
})
await sleep(800)
await page.screenshot({ path: resolve(process.cwd(), '.shots/t11beta-d-settings460.png') })
const clipped = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.sh-row-name')]
  const cut = rows.filter((el) => el.getBoundingClientRect().left < 0).length
  return { rows: rows.length, cut, scrollW: document.documentElement.scrollWidth, vw: window.innerWidth }
})
console.log('460px', JSON.stringify(clipped))
await browser.close()
