// 基线截图：换新前现状留档（标题 / 选关 / 关卡详情 / 对局 HUD / 装配面板）。
// 只用 browser.mjs 的 launchBrowser()，禁止 puppeteer.launch()。
// 用法：node scripts/shoot-baseline.mjs [url] [前缀]
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.argv[2] ?? 'http://127.0.0.1:5199/'
const prefix = process.argv[3] ?? 'base'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[console] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const clickText = async (text, scope = 'button, [role="button"], a') => {
  const hit = await page.evaluate(
    (t, sel) => {
      const norm = (x) => (x ?? '').replace(/\s+/g, '')
      const el = [...document.querySelectorAll(sel)].find((node) =>
        norm(node.textContent).includes(norm(t)),
      )
      if (!el) return false
      el.click()
      return true
    },
    text,
    scope,
  )
  await sleep(400)
  return hit
}

const shot = async (name) => {
  const p = resolve(out, `${prefix}-${name}.png`)
  await page.screenshot({ path: p })
  console.log(`${name} -> ${p}`)
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.waitForSelector('.sh-start', { timeout: 20000 })
  await sleep(900)
  await shot('01-title')

  // 选关
  if (!(await clickText('关卡选择'))) throw new Error('找不到「关卡选择」')
  await sleep(900)
  await shot('02-select')

  // 第一张可点卡片 → 详情
  const card = await page.$('.sh-level-card:not([disabled])')
  if (card) {
    await card.hover()
    await sleep(200)
    await card.click()
    await sleep(900)
    await shot('03-detail')
  } else {
    console.log('!! 没有 .sh-level-card，当前选关卡片类名：')
    console.log(
      await page.evaluate(() =>
        [...new Set([...document.querySelectorAll('[class*="sh-"]')].flatMap((e) =>
          [...e.classList].filter((c) => c.startsWith('sh-')),
        ))].join(' '),
      ),
    )
  }

  // 详情页开局
  if (await clickText('开始')) {
    await sleep(2600)
    await shot('04-game')
  } else {
    console.log('!! 详情页没找到「开始」')
  }
} finally {
  console.log('--- errors ---')
  console.log(errors.length ? errors.join('\n') : '(none)')
  await browser.close()
}
