// N06 · 弹道形态重构：五类弹体的放大对比图（箭 / 石 / 光 / 电 / 浆）。
//
// 用法：node scripts/shoot-night-forms.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 做法：
//   1. 起 Vite，进关，关掉开局弹窗。
//   2. 冻结模拟（hitStopT = 1e9），清空塔/敌人/弹丸/fx，镜头怼到地图中心的普通地块。
//   3. 直接往 state.projectiles 里塞一颗带 `form` 的弹丸 —— 渲染层是唯一数据源，
//      不需要真的开火（也不改 sim.ts）。
//   4. 每类截一张，镜头 scale = 8，裁 720×480。
//
// 形状全部由 `Projectile.form` 决定：
//   body=arrow            → 箭
//   body=stone            → 石
//   glow=pulse            → 光
//   glow=arc              → 电
//   glow=plasma           → 浆
import { launchBrowser } from './browser.mjs'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({
  server: { host: '127.0.0.1', port: 5211, strictPort: false },
  logLevel: 'error',
})
await server.listen()
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5211/'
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

// 冻结模拟、清场、把镜头怼到地图中心一块普通地块（深色底，轮廓最清楚）
const base = await page.evaluate(() => {
  const st = window.__CX__.state
  st.hitStopT = 1e9
  st.freezeT = 1e9
  st.integrity = 1e12
  st.maxIntegrity = -1
  if (Array.isArray(st.waves)) st.waves.length = 0
  if (Array.isArray(st.spawnQueue)) st.spawnQueue.length = 0
  if (Array.isArray(st.planWaves)) st.planWaves.length = 0
  st.towers.length = 0
  st.enemies.length = 0
  st.projectiles.length = 0
  st.decals.length = 0
  st.blasts.length = 0
  st.fx.length = 0
  st.spawns = []

  const { cols, rows, cell } = st
  // 普通地块 = 1；找离地图中心最近的一块
  let best = { x: Math.floor(cols / 2), y: Math.floor(rows / 2), score: 1e9 }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (st.tiles[y * cols + x] !== 1) continue
      const score = Math.hypot(x - cols / 2, y - rows / 2)
      if (score < best.score) best = { x, y, score }
    }
  }
  // 序锚挪远，别进裁切
  st.anchorCell = best.x < cols / 2 ? cols - 1 + (rows - 1) * cols : 0

  const cam = window.__CX__.camera
  const vp = window.__CX__.viewport
  const wx = (best.x + 0.5) * cell
  const wy = (best.y + 0.5) * cell
  cam.scale = 8
  cam.x = vp.w / 2 - wx * cam.scale
  cam.y = vp.h / 2 - wy * cam.scale
  return { wx, wy, cell }
})

const canvasBox = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
})
const cam = await page.evaluate(() => ({ ...window.__CX__.camera }))
const sceneX = canvasBox.x + cam.x + base.wx * cam.scale
const sceneY = canvasBox.y + cam.y + base.wy * cam.scale
const clip = {
  x: Math.max(0, Math.round(sceneX - 360)),
  y: Math.max(0, Math.round(sceneY - 240)),
  width: 720,
  height: 480,
}

const BASE_FORM = {
  track: 'line',
  glow: 'thin',
  body: 'arrow',
  speedMul: 1,
  widthMul: 1,
  trail: 0.25,
  explosive: false,
  shrapnel: 0,
  damageMul: 1,
  hitRadiusMul: 1,
  homing: 'none',
  arcHeight: 0.45,
  rail: false,
  spear: false,
  prism: false,
  jar: false,
  ice: false,
  net: false,
  ion: false,
  focus: false,
  breath: false,
  bounce: false,
  brake: false,
  armorCore: false,
}

const shot = async (name, form, layout) => {
  await page.evaluate(
    ({ form, layout, wx, wy }) => {
      const st = window.__CX__.state
      st.projectiles.length = 0
      st.fx.length = 0
      st.enemies.length = 0
      const len = st.cell * (0.35 + (form.trail ?? 0.25))
      // 每类摆法不同：光要一条从炮口到弹头的直线，电要把折线整条放进画面
      const x = wx + (layout.dx ?? 0)
      const y = wy + (layout.dy ?? 0)
      st.projectiles.push({
        id: 7001,
        x,
        y,
        px: x,
        py: y,
        vx: layout.vx ?? 1,
        vy: layout.vy ?? 0,
        targetId: -1,
        damage: 0,
        speed: 300,
        life: 30,
        towerId: 0,
        pierceLeft: 0,
        pierceFalloff: 1,
        pierceLastFalloff: 1,
        hitIds: [],
        free: true,
        splash: null,
        chain: null,
        slow: null,
        mark: null,
        knock: null,
        trial: false,
        visual: 'arrow',
        form,
        mx: x - (layout.mx ?? len) * (layout.vx ?? 1),
        my: y - (layout.my ?? 0),
        arcTotal: 1,
        arcT: 0.5,
      })
    },
    { form, layout, wx: base.wx, wy: base.wy },
  )
  await sleep(260)
  await page.screenshot({ path: resolve(OUT, name), clip })
  console.log('shot:', name)
}

// 箭：杆 12 + 箭头 5 + 尾羽 ±28°，朝右上方
await shot(
  'night-n06-arrow.png',
  { ...BASE_FORM },
  { vx: Math.cos(-0.28), vy: Math.sin(-0.28) },
)

// 石：厚重不规则多边形（6~7 边），缓慢自转；短、厚、偏暗的拖尾
await shot(
  'night-n06-stone.png',
  { ...BASE_FORM, body: 'stone', widthMul: 4, speedMul: 0.55, trail: 0.7 },
  { vx: Math.cos(0.35), vy: Math.sin(0.35) },
)

// 光：1px 直线 + 2px 亮头，无拖尾；从(x-30)指到(x+30)
await shot(
  'night-n06-beam.png',
  { ...BASE_FORM, glow: 'pulse', widthMul: 1.2, trail: 0 },
  { dx: 30, mx: 60, vx: 1, vy: 0 },
)

// 电：4~7px 一段的锯齿折线 + 断续残影；把整条摆在画面中心
await shot(
  'night-n06-zap.png',
  { ...BASE_FORM, glow: 'arc', widthMul: 1, trail: 0.12 },
  { dx: 9, vx: 1, vy: 0 },
)

// 浆：4px 团块 + 2~3 个伴随点，边缘呼吸；短、软、渐隐拖尾
await shot(
  'night-n06-plasma.png',
  { ...BASE_FORM, glow: 'plasma', widthMul: 3, trail: 0.3 },
  { vx: 1, vy: 0 },
)

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
