// N26 · T9.9.5 序锚按等级变样 + 升级演出递进 —— 验收截图
//
// 用法：
//   node scripts/shoot-n26.mjs                                  # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n26.mjs http://127.0.0.1:5199/           # dev server（改了源码还没构建时用）
//   node scripts/shoot-n26.mjs file:///D:/.../存序无终.html      # 任意 file:// URL
//
// 出 6 张（.shots/）：
//   n26-anchor-lv1.png ~ n26-anchor-lv4.png —— 同一位置的四档序锚
//   n26-up-anchor-lv4-t150.png —— 序锚升到 Lv4 后 150ms（全屏色洗 + 三段方框 + 光柱）
//   n26-up-tower-lv4.png       —— 4 级塔升级瞬间（三层方框 + 光柱 + 塔心爆闪）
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
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 2 },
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

await enterGame()

// ── 清场 + 冻结：只留序锚和塔，画面里不要多餘的弹丸/熵体 ─────────
await page.evaluate(() => {
  const st = window.__CX__.state
  st.phase = 'running'
  st.freezeT = 1e9
  st.breathDone = true
  if (Array.isArray(st.waves)) st.waves.length = 0
  if (Array.isArray(st.spawnQueue)) st.spawnQueue.length = 0
  if (Array.isArray(st.planWaves)) st.planWaves.length = 0
  if (Array.isArray(st.enemies)) st.enemies.length = 0
  if (Array.isArray(st.projectiles)) st.projectiles.length = 0
  if (Array.isArray(st.fx)) st.fx.length = 0
})

// ── 1–4. 同一位置的四档序锚 ──────────────────────────────────────
const anchorCam = await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  const scale = Math.max(2.6, Math.min(4.2, viewport.w / (5.2 * state.cell)))
  camera.scale = scale
  camera.x = viewport.w / 2 - state.anchor.x * scale
  camera.y = viewport.h / 2 - state.anchor.y * scale
  return { scale, cell: state.cell, cols: state.cols }
})
console.log('anchor camera scale:', anchorCam.scale.toFixed(2))

const anchorClip = async () =>
  page.evaluate(() => {
    const { state, camera } = window.__CX__
    const r = document.querySelector('.game-canvas').getBoundingClientRect()
    const sx = r.left + camera.x + state.anchor.x * camera.scale
    const sy = r.top + camera.y + state.anchor.y * camera.scale
    const half = Math.min(r.width, r.height) * 0.34
    return {
      x: Math.max(0, Math.round(sx - half)),
      y: Math.max(0, Math.round(sy - half)),
      width: Math.round(half * 2),
      height: Math.round(half * 2),
    }
  })

const clip = await anchorClip()
for (let lv = 1; lv <= 4; lv++) {
  await page.evaluate((lv) => {
    window.__CX__.state.anchorLevel = lv
  }, lv)
  await sleep(220) // 让呼吸/自转相位走过几帧
  await page.screenshot({ path: resolve(OUT, `n26-anchor-lv${lv}.png`), clip })
  console.log(`shot: n26-anchor-lv${lv}.png`, JSON.stringify(clip))
}

// ── 接管 RAF：升级演出按毫秒精确步进（与 n24 同一套做法） ────────
await page.evaluate(() => {
  const st = window.__CX__.state
  st.fx.length = 0
  window.__n26 = { cb: null, t: performance.now(), orig: window.requestAnimationFrame.bind(window) }
  window.requestAnimationFrame = (cb) => {
    window.__n26.cb = cb
    return 1
  }
})
await sleep(90)

const pump = async (ms) =>
  page.evaluate((ms) => {
    const n = window.__n26
    const step = 1000 / 60
    const frames = Math.max(1, Math.round(ms / step))
    for (let i = 0; i < frames; i++) {
      n.t += step
      const cb = n.cb
      n.cb = null
      if (!cb) throw new Error('RAF 回调丢了，没法手动步进')
      cb(n.t)
    }
  }, ms)

// ── 5. 序锚升到 Lv4：t = 150ms ──────────────────────────────────
await page.evaluate(() => {
  const st = window.__CX__.state
  st.anchorLevel = 4
  st.fx.push({ kind: 'levelUp', x: st.anchor.x, y: st.anchor.y, lv: 4 })
})
await pump(150)
const full = await page.evaluate(() => {
  const r = document.querySelector('.game-canvas').getBoundingClientRect()
  return {
    x: Math.max(0, Math.round(r.left)),
    y: Math.max(0, Math.round(r.top)),
    width: Math.round(r.width),
    height: Math.round(r.height),
  }
})
await page.screenshot({ path: resolve(OUT, 'n26-up-anchor-lv4-t150.png'), clip: full })
console.log('shot: n26-up-anchor-lv4-t150.png')

// 让序锚演出走完（Lv4 1200ms + 慢镜拉伸，多等一点）
await pump(1700)

// ── 6. 4 级塔升级瞬间 ───────────────────────────────────────────
const towerInfo = await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  const t = state.towers[0]
  const cx = (t.cx + 0.5) * state.cell
  const cy = (t.cy + 0.5) * state.cell
  const scale = Math.max(2.4, Math.min(3.6, viewport.w / (7.5 * state.cell)))
  camera.scale = scale
  camera.x = viewport.w / 2 - cx * scale
  camera.y = viewport.h / 2 - cy * scale
  return { cx, cy, scale, cell: state.cell }
})
await sleep(80)
await page.evaluate(() => {
  const st = window.__CX__.state
  const t = st.towers[0]
  t.level = 4
  const c = st.cell
  st.fx.push({
    kind: 'levelUp',
    x: (t.cx + 0.5) * c,
    y: (t.cy + 0.5) * c,
    lv: 4,
  })
})
await pump(130)
const towerClip = await page.evaluate(
  ({ cx, cy, cell, scale }) => {
    const { camera } = window.__CX__
    const r = document.querySelector('.game-canvas').getBoundingClientRect()
    const sx = r.left + camera.x + cx * camera.scale
    const sy = r.top + camera.y + cy * camera.scale
    const w = Math.min(r.width, cell * 6.5 * camera.scale)
    const h = Math.min(r.height, cell * 6 * camera.scale)
    return {
      x: Math.max(0, Math.round(sx - w / 2)),
      y: Math.max(0, Math.round(sy - h / 2)),
      width: Math.round(w),
      height: Math.round(h),
    }
  },
  towerInfo,
)
await page.screenshot({ path: resolve(OUT, 'n26-up-tower-lv4.png'), clip: towerClip })
console.log('shot: n26-up-tower-lv4.png', JSON.stringify(towerClip))

// 收尾：还原 RAF
await page.evaluate(() => {
  if (window.__n26?.orig) window.requestAnimationFrame = window.__n26.orig
})

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
