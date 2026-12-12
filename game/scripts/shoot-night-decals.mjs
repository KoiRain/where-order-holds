// N08 · 留痕与地面反馈：四张放大图（贯穿孔 / 焦痕 / 霜痕 / 落点尘环）。
//
// 用法：node scripts/shoot-night-decals.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 做法：
//   1. 起 Vite，进关，关掉开局弹窗。
//   2. 停表（phase='ready'），清空塔/敌人/弹丸/留痕/fx，镜头放大 8 倍对准地图中心。
//   3. 每种留痕单独一轮：清场 → 直接往 state.decals / state.fx 里塞事件 →
//      等一帧让渲染层消费 → 截图。焦痕/霜痕是 decal，贯穿孔/尘环走 fx。
//   4. 四张图裁同一块画布中心，方便对比。
import { launchBrowser } from './browser.mjs'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({
  server: { host: '127.0.0.1', port: 5218, strictPort: false },
  logLevel: 'error',
})
await server.listen()
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5218/'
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

const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const el = [...document.querySelectorAll('button,[role="button"],.sh-menu-item')].find((n) =>
      norm(n.textContent).includes(norm(t)),
    )
    if (!el) return false
    el.click()
    return true
  }, text)
  await sleep(500)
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
const close = await page.$('.g-popup-close')
if (close) await close.click()
await sleep(300)

// 停表 + 找地图中心附近的一格普通地块作为舞台
const setup = await page.evaluate(() => {
  const st = window.__CX__.state
  const { cols, rows, cell } = st
  st.phase = 'ready'
  st.freezeT = 1e9
  st.integrity = 1e12
  st.maxIntegrity = -1
  if (Array.isArray(st.waves)) st.waves.length = 0
  if (Array.isArray(st.spawnQueue)) st.spawnQueue.length = 0
  if (Array.isArray(st.planWaves)) st.planWaves.length = 0
  st.enemies.length = 0
  st.projectiles.length = 0
  st.decals.length = 0
  st.fx.length = 0
  if (Array.isArray(st.blasts)) st.blasts.length = 0

  let spot = { x: Math.floor(cols / 2), y: Math.floor(rows / 2) }
  let best = 1e9
  for (let y = 2; y < rows - 2; y++) {
    for (let x = 2; x < cols - 2; x++) {
      if (st.tiles[y * cols + x] !== 1) continue
      const score = Math.hypot(x - cols / 2, y - rows / 2)
      if (score < best) {
        best = score
        spot = { x, y }
      }
    }
  }

  const cam = window.__CX__.camera
  const vp = window.__CX__.viewport
  const wx = (spot.x + 0.5) * cell
  const wy = (spot.y + 0.5) * cell
  cam.scale = 8
  cam.x = vp.w / 2 - wx * cam.scale
  cam.y = vp.h / 2 - wy * cam.scale
  return { wx, wy, cell, spot, vp: { w: vp.w, h: vp.h } }
})

const canvasBox = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
})

// 960×440 的裁切：8 倍下约 120×55 世界 px（3 格多）。
// 上边只留 150px，避开地图上方那排刷怪地块，画面里只剩普通地块与留痕。
const clip = {
  x: Math.max(0, Math.round(canvasBox.x + setup.vp.w / 2 - 480)),
  y: Math.max(0, Math.round(canvasBox.y + setup.vp.h / 2 - 150)),
  width: 960,
  height: 440,
}

/** 清场 + 等一帧，确保上一张图的东西不串场 */
const resetStage = async () => {
  await page.evaluate(() => {
    const st = window.__CX__.state
    st.decals.length = 0
    st.fx.length = 0
  })
  await sleep(320)
}

/** 塞入事件后等 1 帧让 consumeFx 生成 marks，然后立刻截图 */
const shoot = async (name, inject) => {
  await resetStage()
  await page.evaluate(inject, setup)
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  )
  await page.screenshot({ path: resolve(OUT, name), clip })
  console.log('shot:', name)
}

const { wx, wy, cell } = setup

// 1. 贯穿孔：三枚沿同一弹道方向（向右）的裂口，宽度按连穿逐段衰减
await shoot('night-n08-pierce.png', (s) => {
  const st = window.__CX__.state
  const steps = [
    { dx: -26, v: 1.0 },
    { dx: 0, v: 0.8 },
    { dx: 26, v: 0.64 },
  ]
  for (const k of steps) {
    const cx = s.wx + k.dx
    const r = s.cell * 0.26
    st.fx.push({
      kind: 'pierceLine',
      x: cx - r,
      y: s.wy,
      x2: cx + r,
      y2: s.wy,
      value: k.v,
    })
  }
})

// 2. 焦痕：三枚不同大小的不规则焦斑（8s，最后 1.5s 淡出）
await shoot('night-n08-burn.png', (s) => {
  const st = window.__CX__.state
  const spots = [
    { dx: -26, r: 8 },
    { dx: 0, r: 7 },
    { dx: 26, r: 6 },
  ]
  for (const k of spots) {
    st.decals.push({
      kind: 'burn',
      x: s.wx + k.dx,
      y: s.wy,
      r: k.r,
      life: 8,
      maxLife: 8,
    })
  }
})

// 3. 霜痕：三枚裂纹状霜痕（最后 2s 淡出）
await shoot('night-n08-frost.png', (s) => {
  const st = window.__CX__.state
  const spots = [
    { dx: -26, r: s.cell * 0.22, dy: 4 },
    { dx: 0, r: s.cell * 0.24, dy: -3 },
    { dx: 26, r: s.cell * 0.2, dy: 3 },
  ]
  for (const k of spots) {
    st.decals.push({
      kind: 'frost',
      x: s.wx + k.dx,
      y: s.wy + k.dy,
      r: k.r,
      life: 6,
      maxLife: 6,
    })
  }
})

// 4. 落点尘环：三处石/抛物线落地，环由外向内收缩 + 尘粒上飘
await shoot('night-n08-dust.png', (s) => {
  const st = window.__CX__.state
  for (const dx of [-30, 0, 30]) {
    st.fx.push({ kind: 'dust', x: s.wx + dx, y: s.wy, r: 0.5 })
  }
})

console.log('stage:', JSON.stringify(setup.spot), 'cell', cell, 'scale 8')
console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
