// T1 交互验收：清场模式 / 路径格建塔 / 阻挡拆塔 / 设置开关 / 返回主菜单
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = (name) => page.screenshot({ path: resolve(out, `check-${name}.png`) })

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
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
  if (!ok) throw new Error(`找不到：${text}`)
  await sleep(300)
}
const state = () =>
  page.evaluate(() => {
    const s = window.__XJ__?.state
    return s
      ? {
          mode: s.mode,
          waves: s.waves.length,
          towers: s.towers.map((t) => [t.cx, t.cy]),
          attacking: s.enemies.filter((e) => e.attacking !== null).length,
          leaked: s.stats.leaked,
          time: Math.round(s.time),
        }
      : null
  })
const cellPoint = async (gx, gy) => {
  const box = await page.$eval('.game-canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  return { x: box.x + ((gx + 0.5) / 24) * box.w, y: box.y + ((gy + 0.5) / 16) * box.h }
}

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('body')
await sleep(800)

await clickText('关卡选择')
await clickText('守序')
await sleep(300)
await clickText('清场')
await shot('01-clear-detail')
await clickText('开始')
await page.waitForSelector('.game-canvas')
await sleep(600)
console.log('开局（清场）', await state())
await shot('02-clear-game')

// 路径格建塔（10,3）
const p = await cellPoint(10, 3)
await page.mouse.click(p.x, p.y)
await sleep(300)
await shot('03-path-cell-popup')
await clickText('唤醒')
await sleep(300)
console.log('路径格建塔后', await state())

// 3 倍速，等熵体撞上这座塔
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(
    (el) => /×/.test(el.textContent ?? '') && el.getBoundingClientRect().width < 120,
  )
  b?.click()
  b?.click()
})
await page.waitForFunction(
  () => (window.__XJ__?.state?.enemies ?? []).some((e) => e.attacking !== null),
  { timeout: 90000, polling: 300 },
)
await sleep(400)
await shot('04-blocking')
console.log('阻挡中', await state())

// 设置开关（格线）
await page.keyboard.press('Escape')
await sleep(500)
const switches = await page.$$('[role="switch"]')
console.log('开关数量', switches.length)
if (switches.length >= 1) await switches[0].click()
await sleep(300)
await shot('05-settings')
const save = await page.evaluate(() => {
  try {
    return JSON.parse(localStorage.getItem('xujie.save.t1') ?? 'null')
  } catch {
    return null
  }
})
console.log('settings.grid =', save?.settings?.grid)

await page.keyboard.press('Escape')
await sleep(500)
await shot('06-grid-off')

// 返回主菜单
await page.keyboard.press('Escape')
await sleep(500)
await clickText('返回主菜单')
await sleep(600)
await shot('07-main-menu')
const cont = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((el) =>
    (el.textContent ?? '').includes('继续游戏'),
  )
  return b ? !b.disabled : null
})
console.log('继续游戏可用 =', cont)

console.log('errors:', errors.length ? errors.join('\n') : '(none)')
await browser.close()
