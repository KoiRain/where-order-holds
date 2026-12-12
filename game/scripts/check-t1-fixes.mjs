// 验证两处修复：导入空 unlockedLevels 不再锁死；塔弹窗贴左后能点序锚
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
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

// 1) 导入 unlockedLevels: [] 的存档
await clickText('设置')
await sleep(400)
const input = await page.$('input[type=file]')
if (!input) throw new Error('设置里没有 file input')
const bad = process.env.TEMP + '\\t1-bad-save.json'
await input.uploadFile(bad)
await sleep(700)
await clickText('关闭')
await sleep(300)
await clickText('关卡选择')
await sleep(400)
const levelState = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((el) =>
    (el.textContent ?? '').includes('守序'),
  )
  return {
    disabled: btn ? btn.disabled : null,
    text: (btn?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 40),
  }
})
console.log('导入空解锁后，0-1 =', levelState)
await page.screenshot({ path: resolve(out, 'fix-import.png') })

// 2) 图鉴数量不再泄露
await clickText('守序')
await sleep(400)
const codex = await page.evaluate(() => {
  const label = [...document.querySelectorAll('.sh-section-label')].find((el) =>
    (el.textContent ?? '').includes('图鉴'),
  )
  return {
    label: (label?.textContent ?? '').replace(/\s+/g, ' '),
    unknownCards: document.querySelectorAll('.is-unknown').length,
  }
})
console.log('图鉴 =', codex)
await page.screenshot({ path: resolve(out, 'fix-codex.png') })

// 3) 在右半边建塔 → 弹窗应贴左；随后点序锚能切到序锚弹窗
await clickText('开始')
await page.waitForSelector('.game-canvas')
await sleep(600)
const p = await cellPoint(19, 6)
await page.mouse.click(p.x, p.y)
await sleep(300)
await clickText('唤醒')
await sleep(400)
const popup1 = await page.evaluate(() => {
  const el = document.querySelector('.g-popup')
  const r = el?.getBoundingClientRect()
  return {
    side: el?.getAttribute('data-side'),
    x: r ? Math.round(r.x) : null,
    title: (el?.querySelector('.g-popup-title')?.textContent ?? '').trim(),
  }
})
console.log('建塔后弹窗 =', popup1)
await page.screenshot({ path: resolve(out, 'fix-popup-left.png') })

const a = await cellPoint(22, 7)
await page.mouse.click(a.x, a.y)
await sleep(400)
const popup2 = await page.evaluate(() =>
  (document.querySelector('.g-popup .g-popup-title')?.textContent ?? '').trim(),
)
console.log('点序锚后弹窗标题 =', popup2)
await page.screenshot({ path: resolve(out, 'fix-anchor-click.png') })

console.log('errors:', errors.length ? errors.join('\n') : '(none)')
await browser.close()
