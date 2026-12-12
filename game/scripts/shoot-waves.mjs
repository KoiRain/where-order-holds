// 截图：图编 → 调试中心 → 刷怪控制 → 波次（T10.3 新界面）
// 用法：node scripts/shoot-waves.mjs
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'

const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const file = resolve(process.cwd(), 'dist/存序无终.html')
const browser = await launchBrowser()
const page = await browser.newPage()

async function clickText(t) {
  const r = await page.evaluate((txt) => {
    const els = [...document.querySelectorAll('button, a, .tower-item')]
    const hit = els.filter((e) => (e.textContent || '').includes(txt))
    // 取文字最短的那个，避免点到包着一堆子元素的大容器
    const el = hit.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
    if (!el) return null
    const q = el.getBoundingClientRect()
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
  }, t)
  if (!r) return false
  await page.mouse.click(r.x, r.y)
  await new Promise((r2) => setTimeout(r2, 600))
  return true
}

await page.goto('file:///' + file.replace(/\\/g, '/'), { waitUntil: 'domcontentloaded', timeout: 30000 })
await new Promise((r) => setTimeout(r, 1200))
await clickText('关卡选择')
await clickText('守序')
await clickText('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await new Promise((r) => setTimeout(r, 800))

// 进图编：/1
// 进关默认冻结等部署，先点「部署完毕」
for (let i = 0; i < 10; i++) {
  const b = await page.$('.g-hud-deploy')
  if (b) { await b.click(); await new Promise((r) => setTimeout(r, 400)); break }
  await new Promise((r) => setTimeout(r, 200))
}

// 先拍对局 HUD 的潮汐带
await page.screenshot({ path: resolve(out, 't1008-hud.png'), clip: { x: 0, y: 0, width: 1600, height: 140 } })

await page.keyboard.press('/')
await new Promise((r) => setTimeout(r, 300))
await page.keyboard.type('1')
await page.keyboard.press('Enter')
await new Promise((r) => setTimeout(r, 900))

// 关掉 /help，点「波次」页签（不要用文字模糊点，容易点到别处）
await page.keyboard.press('Escape')
await new Promise((r) => setTimeout(r, 400))
if (await page.$('.g-pause')) { await clickText('继续游戏'); await new Promise((r) => setTimeout(r, 400)) }
const ok = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.spawn-tabs-sub button')].find((x) => (x.textContent ?? '').includes('波次'))
  if (!b) return false
  b.click()
  return true
})
await new Promise((r) => setTimeout(r, 700))
await page.screenshot({ path: resolve(out, 't1006-waves.png') })
console.log('tab', ok, 'saved', resolve(out, 't1006-waves.png'))
await browser.close()
