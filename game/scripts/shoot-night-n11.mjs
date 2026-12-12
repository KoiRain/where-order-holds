// N11 · 暂停 / 结算 / 设置三面板统一 —— 验收截图。
//
// 用法：node scripts/shoot-night-n11.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出三张：
//   night-n11-pause.png    —— 暂停弹窗（游戏内 ESC）
//   night-n11-result.png   —— 结算弹窗（把 phase 推到 won，走真实 onRunEnd）
//   night-n11-settings.png —— 设置弹窗（从暂停里点「设置」）
import { launchBrowser } from './browser.mjs'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({
  server: { host: '127.0.0.1', port: 5199, strictPort: false },
  logLevel: 'error',
})
await server.listen()
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5199/'
console.log('dev server:', url)

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})

const clickText = async (text, scope = 'button, [role="button"], .sh-menu-item') => {
  const ok = await page.evaluate(
    (t, sel) => {
      const norm = (s) => (s ?? '').replace(/\s+/g, '')
      const el = [...document.querySelectorAll(sel)].find((n) =>
        norm(n.textContent).includes(norm(t)),
      )
      if (!el) return false
      el.click()
      return true
    },
    text,
    scope,
  )
  await sleep(400)
  return ok
}

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 30000 })
if (!(await page.$('.game-canvas'))) {
  if (await page.$('.sh-start')) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 30000 })
await page.waitForFunction(() => !!window.__CX__?.state, { timeout: 20000 })
await sleep(900)
const popup = await page.$('.g-popup-close')
if (popup) await popup.click()
await sleep(300)

// ── 1) 暂停 ──────────────────────────────────────────────────────
await page.keyboard.press('Escape')
await page.waitForSelector('.g-pause', { timeout: 8000 })
await sleep(400)
await page.screenshot({ path: resolve(OUT, 'night-n11-pause.png') })
console.log('shot: night-n11-pause.png')

// ── 2) 设置（从暂停里开，验证两种弹窗能叠） ──────────────────────
const settingsBtn = await page.evaluate(() => {
  const el = [...document.querySelectorAll('.g-pause button')].find((b) =>
    (b.textContent ?? '').includes('设置'),
  )
  el?.click()
  return Boolean(el)
})
if (!settingsBtn) throw new Error('暂停弹窗里找不到「设置」')
await page.waitForSelector('.sh-settings', { timeout: 8000 })
await sleep(600)
await page.screenshot({ path: resolve(OUT, 'night-n11-settings.png') })
console.log('shot: night-n11-settings.png')

// ESC 关设置 → 回到暂停；再 ESC 继续游戏
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('.sh-settings'), { timeout: 8000 })
await page.waitForSelector('.g-pause', { timeout: 8000 })
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('.g-pause'), { timeout: 8000 })
await sleep(400)

// ── 3) 结算：把 phase 推到 won，让真实 onRunEnd 生成 ResultView ──
await page.evaluate(() => {
  const st = window.__CX__.state
  st.maxIntegrity = st.maxIntegrity > 0 ? st.maxIntegrity : 100
  st.integrity = st.maxIntegrity
  st.stats.anchorHits = 0
  st.stats.kills = 128
  st.stats.towersLost = 2
  st.time = 754
  st.result = { won: true, phi: true }
  st.phase = 'won'
})
await page.waitForSelector('.g-result', { timeout: 12000 })
await sleep(800)
await page.screenshot({ path: resolve(OUT, 'night-n11-result.png') })
console.log('shot: night-n11-result.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
