// 点序锚 / 点熵体 的弹窗抽查
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const page = await (async () => {
  const browser = await launchBrowser({
    executablePath: EDGE,
    headless: true,
    args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
    defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
  })
  const p = await browser.newPage()
  p.__browser = browser
  return p
})()

const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const els = [...document.querySelectorAll('button, [role="button"], [role="radio"]')]
    const hit = els.find((el) => norm(el.textContent).includes(norm(t)))
    if (!hit) return false
    hit.click()
    return true
  }, text)
  await sleep(350)
  return ok
}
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
await clickText('开始')
await page.waitForSelector('.game-canvas')
await sleep(600)

// 点序锚
const a = await cellPoint(22, 7)
await page.mouse.click(a.x, a.y)
await sleep(400)
await page.screenshot({ path: resolve(out, 'anchor-popup.png') })
console.log('锚弹窗：', await page.$eval('.g-popup', (el) => el.innerText.replace(/\n/g, ' | ')).catch(() => '(没有弹窗)'))

// 等有熵体在场，点最近的一只
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(
    (el) => /×/.test(el.textContent ?? '') && el.getBoundingClientRect().width < 120,
  )
  b?.click()
  b?.click()
})
await page.waitForFunction(
  () =>
    (window.__XJ__?.state?.enemies ?? []).some(
      (e) => e.x > 120 && e.x < 740 && e.y > 60 && e.y < 520,
    ),
  { timeout: 90000, polling: 200 },
)
// 暂停后再点，避免熵体移动/死亡造成竞态
await page.keyboard.press('Space')
await sleep(400)
const enemy = await page.evaluate(() => {
  const s = window.__XJ__.state
  const e = s.enemies.find((x) => x.x > 120 && x.x < 740 && x.y > 60 && x.y < 520)
  if (!e) return null
  return { x: e.x, y: e.y, name: e.name }
})
if (!enemy) throw new Error('场上没有可点的熵体')
const box = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
const ex = box.x + (enemy.x / (24 * 36)) * box.w
const ey = box.y + (enemy.y / (16 * 36)) * box.h
await page.mouse.click(ex, ey)
await sleep(400)
await page.screenshot({ path: resolve(out, 'enemy-popup.png') })
console.log('熵体弹窗：', await page.$eval('.g-popup', (el) => el.innerText.replace(/\n/g, ' | ')).catch(() => '(没有弹窗)'))

await page.__browser.close()
