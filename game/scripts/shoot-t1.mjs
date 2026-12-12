// T1 全流程无头验收：开始 → 设置 → 关于 → 选关 → 详情卡 → 游戏 → 点选 → 建塔 → 打完 → 重载验证存档
// 用法：node scripts/shoot-t1.mjs <url> <prefix>
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const prefix = process.argv[3] ?? 't1'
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
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const shot = (name) => page.screenshot({ path: resolve(out, `${prefix}-${name}.png`) })

const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const els = [...document.querySelectorAll('button, [role="button"]')]
    const hit = els.find((el) => norm(el.textContent).includes(norm(t)))
    if (!hit) return false
    hit.click()
    return true
  }, text)
  if (!ok) throw new Error(`找不到可点击文本：${text}`)
  await sleep(350)
}

const read = () =>
  page.evaluate(() => {
    const s = window.__XJ__?.state
    return s
      ? {
          phase: s.phase,
          mode: s.mode,
          time: Math.round(s.time),
          energy: Math.floor(s.energy),
          towers: s.towers.length,
          enemies: s.enemies.length,
          integrity: Math.round(s.integrity),
          leaked: s.stats.leaked,
          kills: s.stats.kills,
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
await page.waitForSelector('body', { timeout: 20000 })
await sleep(900)
await shot('01-start')

// 设置
await clickText('设置')
await sleep(300)
await shot('01b-settings')
await clickText('关闭')
await sleep(300)

// 关于
await clickText('关于')
await sleep(300)
await shot('01c-about')
await clickText('关闭')
await sleep(300)

// 选关 → 详情卡
await clickText('关卡选择')
await shot('02-select')
await clickText('守序')
await sleep(400)
await shot('03-detail')

// 开局
await clickText('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(800)
await shot('04-game')

// 点两块地 → 弹窗 → 唤醒
for (const [x, y] of [
  [4, 1],
  [13, 5],
]) {
  const p = await cellPoint(x, y)
  await page.mouse.click(p.x, p.y)
  await sleep(350)
  if (x === 4) await shot('05-popup')
  await clickText('唤醒')
  await sleep(250)
}
await shot('06-built')

// 点塔 → 弹窗 → E 键入口
const tp = await cellPoint(4, 1)
await page.mouse.click(tp.x, tp.y)
await sleep(350)
await shot('07-tower')
await page.keyboard.press('e')
await sleep(350)
await shot('07b-toast')

// ESC 打开游戏内设置 → 关闭
await page.keyboard.press('Escape')
await sleep(400)
await shot('07c-ingame-settings')
await page.keyboard.press('Escape')
await sleep(300)

// 3 倍速
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(
    (el) => /×/.test(el.textContent ?? '') && el.getBoundingClientRect().width < 120,
  )
  b?.click()
  b?.click()
})

// 等第一波打起来
await page.waitForFunction(() => (window.__XJ__?.state?.enemies?.length ?? 0) >= 3, { timeout: 60000 })
await sleep(300)
await shot('08-action')
console.log('action', await read())

// 等结算
await page.waitForFunction(() => ['won', 'lost'].includes(window.__XJ__?.state?.phase ?? ''), {
  timeout: 180000,
  polling: 500,
})
await sleep(900)
await shot('09-result')
console.log('result', await read())

// 重载：存档应记住 lastLevel / 图鉴
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(1000)
await shot('10-after-reload')
await clickText('关卡选择')
await clickText('守序')
await sleep(500)
await shot('11-codex-known')
const save = await page.evaluate(() => localStorage.getItem('xujie.save.t1'))
console.log('save', save)

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
