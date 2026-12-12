// N02 外壳验收截图：标题页 / 关卡总览（主菜单）/ 设置弹窗。
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
// 用法：node scripts/shoot-night-shell.mjs [url]
// 默认打 dev server：http://127.0.0.1:5199/
//
// 说明：本作的「标题页」与「主菜单」同属 StartScreen，
// 为避免出两张一样的图，menu 这一张拍的是选关总览（第二层外壳）。
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.argv[2] ?? 'http://127.0.0.1:5199/'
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

const clickText = async (text, scope = 'button, [role="button"]') => {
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
  await sleep(360)
  return hit
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.waitForSelector('.sh-start', { timeout: 20000 })
  await sleep(800)

  // 1) 标题页（StartScreen 默认态）
  const titlePath = resolve(out, 'night-n02-title.png')
  await page.screenshot({ path: titlePath })
  console.log('title ->', titlePath)

  // 2) 设置弹窗（标题页上开，保留外壳底衬）
  if (!(await clickText('设置'))) throw new Error('找不到「设置」按钮')
  await page.waitForSelector('.sh-settings', { timeout: 8000 })
  await sleep(800)

  const closeBtn = await page.$('.sh-modal-foot .sh-btn-primary')
  if (closeBtn) {
    await closeBtn.hover()
    await sleep(180)
  }
  const settingsPath = resolve(out, 'night-n02-settings.png')
  await page.screenshot({ path: settingsPath })
  console.log('settings ->', settingsPath)

  await page.keyboard.press('Escape')
  await sleep(300)
  await page.waitForSelector('.sh-start', { timeout: 8000 })

  // 3) 主菜单 / 选关总览（第二层外壳）
  if (!(await clickText('关卡选择'))) throw new Error('找不到「关卡选择」按钮')
  await page.waitForSelector('.sh-select', { timeout: 8000 })
  await sleep(800)

  const levelCard = await page.$('.sh-level:not(:disabled)')
  if (levelCard) {
    await levelCard.hover()
    await sleep(180)
  }
  const menuPath = resolve(out, 'night-n02-menu.png')
  await page.screenshot({ path: menuPath })
  console.log('menu ->', menuPath)
} finally {
  console.log('--- errors ---')
  console.log(errors.length ? errors.join('\n') : '(none)')
  await browser.close()
}
