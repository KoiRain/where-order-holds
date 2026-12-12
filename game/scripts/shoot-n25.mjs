// N25 · 放塔弱模式退出 + `/stop` —— 验收截图（T9.9.1）
//
// 用法：
//   node scripts/shoot-n25.mjs                                  # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n25.mjs http://127.0.0.1:5199/           # dev server（改了源码还没构建时用）
//   node scripts/shoot-n25.mjs file:///D:/.../存序无终.html      # 任意 file:// URL
//
// 出两张（.shots/）：
//   n25-stop.png        —— 开着 stop：HUD 有「▪ 停」、世界冻结、仍能进放置/放塔
//   n25-place-exit.png  —— 放塔中点序锚：放置预览消失、序锚详情打开
//
// 只复用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const raw = process.argv[2]
const url = raw
  ? /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : pathToFileURL(resolve(process.cwd(), raw)).href
  : pathToFileURL(resolve(process.cwd(), 'dist/存序无终.html')).href
if (url.startsWith('file:') && !existsSync(fileURLToPath(url))) {
  console.error('找不到单文件成品：', fileURLToPath(url))
  console.error('先跑构建，或者把 dev server 地址当参数传进来。')
  process.exit(1)
}
console.log('url:', url)

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--mute-audio'],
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
      const el = [...document.querySelectorAll(sel)].find((n) => norm(n.textContent).includes(norm(t)))
      if (!el) return false
      el.click()
      return true
    },
    text,
    scope,
  )
  await sleep(360)
  return ok
}

const enterGame = async () => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 30000 })
  if (!(await page.$('.game-canvas'))) {
    if (await page.$('.sh-start')) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 30000 })
  await page.waitForFunction(() => (window.__CX__?.state.towers?.length ?? 0) > 0, { timeout: 30000 })
  await sleep(900)
  const popup = await page.$('.g-popup-close')
  if (popup) await popup.click()
  await sleep(300)
}

/** 走命令条执行一条命令（/ 打开 → 输入 → Enter → Esc 关） */
const runCommand = async (cmd) => {
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input', { timeout: 5000 })
  await page.keyboard.type(cmd)
  await page.keyboard.press('Enter')
  await sleep(260)
  const log = await page.$eval('.g-cmd-log', (el) => el.textContent ?? '')
  await page.keyboard.press('Escape')
  await sleep(220)
  return log
}

/** 世界坐标 → 屏幕 CSS 坐标（与渲染器用同一份 camera） */
const worldPoint = async (wx, wy) =>
  page.evaluate(
    ({ wx, wy }) => {
      const { camera } = window.__CX__
      const r = document.querySelector('.game-canvas').getBoundingClientRect()
      return { x: r.left + camera.x + wx * camera.scale, y: r.top + camera.y + wy * camera.scale }
    },
    { wx, wy },
  )

/** 找一格可建空地（普通 / 路面，无塔、无污浊、非序锚） */
const findBuildable = async () =>
  page.evaluate(() => {
    const s = window.__CX__.state
    for (let y = 0; y < s.rows; y++) {
      for (let x = 0; x < s.cols; x++) {
        const i = y * s.cols + x
        const tile = s.tiles[i]
        if (tile !== 1 && tile !== 2) continue
        if (s.dirt?.[i] > 0.001) continue
        if (s.towers.some((t) => t.cx === x && t.cy === y)) continue
        if (s.enemies.some((e) => Math.floor(e.x / s.cell) === x && Math.floor(e.y / s.cell) === y)) continue
        return { x, y, cell: s.cell }
      }
    }
    throw new Error('找不到可建格')
  })

await enterGame()

// ── 1. /stop：世界冻结，仍可放塔 ──────────────────────────────────
const stopLog = await runCommand('stop')
console.log('command log:', stopLog.replace(/\s+/g, ' ').slice(-80))
const stopShown = await page.$('.g-stop-ind')
if (!stopShown) throw new Error('没有出现 stop 指示（.g-stop-ind）')

const t0 = await page.evaluate(() => window.__CX__.state.time)
await sleep(850)
const t1 = await page.evaluate(() => window.__CX__.state.time)
console.log('frozen time:', t0.toFixed(3), '→', t1.toFixed(3))
if (t1 !== t0) throw new Error(`stop 期间时间仍在走：${t0} → ${t1}`)

// 冻结期间放一座塔（数字键进放置态 → 点可建格）
const target = await findBuildable()
const before = await page.evaluate(() => window.__CX__.state.towers.length)
await page.keyboard.press('1')
await sleep(240)
const pt = await worldPoint((target.x + 0.5) * target.cell, (target.y + 0.5) * target.cell)
await page.mouse.click(pt.x, pt.y)
await sleep(420)
const after = await page.evaluate(() => window.__CX__.state.towers.length)
console.log('towers while stopped:', before, '→', after)
if (after !== before + 1) throw new Error('stop 期间放不了塔（应仍可建造）')
const t2 = await page.evaluate(() => window.__CX__.state.time)
if (t2 !== t0) throw new Error(`放塔把时间推动了：${t0} → ${t2}`)

await page.screenshot({ path: resolve(OUT, 'n25-stop.png') })
console.log('shot: n25-stop.png（停指示 + 塔栏高亮 + 冻结）')

// ── 2. 放塔中点序锚：退出放置 + 打开序锚详情 ─────────────────────
// 先退出当前放置态（再按一次同一个数字键 = 取消），并恢复世界
await page.keyboard.press('1')
await sleep(160)
await runCommand('stop off')

// 进入放置态，然后点序锚格
await page.keyboard.press('1')
await sleep(260)
const anchor = await page.evaluate(() => ({ x: window.__CX__.state.anchor.x, y: window.__CX__.state.anchor.y }))
const ap = await worldPoint(anchor.x, anchor.y)
await page.mouse.click(ap.x, ap.y)
await sleep(520)

const state = await page.evaluate(() => ({
  anchorPopup: !!document.querySelector('.g-popup[data-kind="anchor"]'),
  placingStillOn: !!document.querySelector('.tower-item.is-on'),
  stopStillOn: !!document.querySelector('.g-stop-ind'),
}))
console.log('place-exit state:', JSON.stringify(state))
if (!state.anchorPopup) throw new Error('点序锚后没有打开序锚详情')
if (state.placingStillOn) throw new Error('点序锚后放置态没退出（塔栏仍高亮）')

await page.screenshot({ path: resolve(OUT, 'n25-place-exit.png') })
console.log('shot: n25-place-exit.png（序锚详情打开、放置预览消失）')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
