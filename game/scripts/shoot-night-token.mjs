// N01 设计 token 验收截图：主菜单 / 对战 / 装配面板 / 暂停弹窗。
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
// 用法：node scripts/shoot-night-token.mjs [url]
// 默认打 dev server：http://127.0.0.1:5199/
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.argv[2] ?? 'http://127.0.0.1:5199/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})

const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[console] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
await sleep(800)

// 1) 主菜单
await page.screenshot({ path: resolve(out, 'night-n01-menu.png') })
console.log('menu ->', resolve(out, 'night-n01-menu.png'))

const clickText = async (text) => {
  const hit = await page.evaluate((t) => {
    const norm = (x) => (x ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
      norm(el.textContent).includes(norm(t)),
    )
    if (!b) return false
    b.click()
    return true
  }, text)
  await sleep(360)
  return hit
}

// 进关：关卡选择 → 守序 → 开始
if (!(await page.$('.game-canvas'))) {
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(1200)

// 关掉开场信息窗（如果有）
const closePop = await page.$('.g-popup-close')
if (closePop) {
  await closePop.click()
  await sleep(300)
}

// 2) 对战中：按 1 进放置态，连放两座塔，等第一波走起来
await page.keyboard.press('1')
await sleep(240)

const clickCell = async (gx, gy) => {
  const box = await page.$eval('.game-canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  const x = box.x + ((gx + 0.5) / 24) * box.w
  const y = box.y + ((gy + 0.5) / 16) * box.h
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  await sleep(220)
}
await clickCell(4, 0)
await clickCell(13, 5)
await page.keyboard.press('1') // 退出放置态
await sleep(4200)
await page.screenshot({ path: resolve(out, 'night-n01-game.png') })
console.log('game ->', resolve(out, 'night-n01-game.png'))

// 3) 装配面板：点第一座塔 → E
const towerCount = await page.evaluate(() => window.__CX__?.state?.towers?.length ?? 0)
console.log('towers', towerCount)
if (towerCount > 0) {
  const p = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })
  await page.mouse.click(p.x, p.y)
  await sleep(320)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel', { timeout: 8000 })
  await sleep(900)
  await page.screenshot({ path: resolve(out, 'night-n01-panel.png') })
  console.log('panel ->', resolve(out, 'night-n01-panel.png'))
  // 关面板
  await page.keyboard.press('Escape')
  await sleep(500)
} else {
  console.log('!! 没有塔，panel 截图跳过')
}

// 4) 暂停弹窗：ESC（放置态/面板若还开着，多按一次）
for (let i = 0; i < 4; i++) {
  if (await page.$('.g-pause')) break
  await page.keyboard.press('Escape')
  await sleep(420)
}
await page.waitForSelector('.g-pause', { timeout: 8000 })
await sleep(500)
await page.screenshot({ path: resolve(out, 'night-n01-settings.png') })
console.log('settings ->', resolve(out, 'night-n01-settings.png'))

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
