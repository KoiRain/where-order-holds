// N03 对战 HUD 验收截图：默认态 / 放置态（命令条可见）。
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
// 用法：node scripts/shoot-night-hud.mjs [url]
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

const canvasBox = () =>
  page.$eval('.game-canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
  await sleep(800)

  // 进关：关卡选择 → 守序 → 开始
  if (!(await page.$('.game-canvas'))) {
    if (!(await page.$('.sh-select'))) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(1200)

  // 关掉开场信息窗（序锚读数）
  const closePop = await page.$('.g-popup-close')
  if (closePop) {
    await closePop.click()
    await sleep(300)
  }

  // ---- 1) 默认态：放一座塔、选中它（右侧信息栏 + 塔栏选中态都能看到），等第一波走起来
  await page.keyboard.press('1')
  await sleep(240)

  const box = await canvasBox()
  const clickCell = async (gx, gy) => {
    const x = box.x + ((gx + 0.5) / 24) * box.w
    const y = box.y + ((gy + 0.5) / 16) * box.h
    await page.mouse.move(x, y)
    await page.mouse.click(x, y)
    await sleep(240)
  }
  await clickCell(4, 6)
  await page.keyboard.press('1') // 退出放置态
  await sleep(1600)

  // 点选刚放的塔：右侧信息栏出现，塔栏回到未选中态
  const towerPoint = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    if (!t) return null
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })
  if (towerPoint) {
    await page.mouse.click(towerPoint.x, towerPoint.y)
    await sleep(400)
  }
  await sleep(2800)

  const gamePath = resolve(out, 'night-n03-game.png')
  await page.screenshot({ path: gamePath })
  console.log('game ->', gamePath)

  // ---- 2) 放置态 + 命令条：按 1 高亮塔卡（会顺手清掉选中，别按 ESC —— 选中时 ESC 是暂停）
  await page.keyboard.press('1')
  await sleep(300)

  const hover = { x: box.x + (12.5 / 24) * box.w, y: box.y + (8.5 / 16) * box.h }
  await page.mouse.move(hover.x, hover.y)
  await sleep(300)

  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd', { timeout: 8000 })
  await sleep(600)
  await page.mouse.move(hover.x + 8, hover.y + 4)
  await sleep(400)

  const placingPath = resolve(out, 'night-n03-placing.png')
  await page.screenshot({ path: placingPath })
  console.log('placing ->', placingPath)
} finally {
  console.log('--- errors ---')
  console.log(errors.length ? errors.join('\n') : '(none)')
  await browser.close()
}
