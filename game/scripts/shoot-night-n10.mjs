// N10 · 三件创意配件（回响 / 守夜灯 / 哨戒）的验收截图。
//
// 用法：node scripts/shoot-night-n10.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出两张：
//   night-n10-echo.png —— 回响的第二段补刀：轻档白点 + 上浮的 1.5px 小方框
//   night-n10-lamp.png —— 守夜灯的减速青雾（35% / 2s）+ 哨戒的射程圈
//
// 两张都是「推状态 → 让 renderer 消费 → 钉住 rAF 时间 → 截图」，
// 冻结的是**表现**，不是改 sim：雾和圈读的就是真实字段（slowT/slowPct / assemble.slots）。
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

// 冻结模拟、清场；镜头先怼到地图中央一条路上（回响的落点）
const base = await page.evaluate(() => {
  const st = window.__CX__.state
  st.hitStopT = 1e9
  st.freezeT = 1e9
  st.integrity = 1e12
  st.maxIntegrity = -1
  if (Array.isArray(st.waves)) st.waves.length = 0
  if (Array.isArray(st.spawnQueue)) st.spawnQueue.length = 0
  if (Array.isArray(st.planWaves)) st.planWaves.length = 0
  st.enemies.length = 0
  st.projectiles.length = 0
  st.decals.length = 0
  st.blasts.length = 0
  st.fx.length = 0

  const { cols, rows, cell, anchorCell: ac } = st
  const ax = ac % cols
  const ay = Math.floor(ac / cols)
  let best = { x: Math.floor(cols / 2), y: Math.floor(rows / 2), score: -1e9 }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (st.tiles[y * cols + x] !== 2) continue
      const score = Math.hypot(x - ax, y - ay) * 2 - Math.hypot(x - cols / 2, y - rows / 2)
      if (score > best.score) best = { x, y, score }
    }
  }
  st.spawns = []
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

// 冻结 rAF：推完 fx 等几帧，再把时间轴钉住；否则 0.25s 的小方框在截图往返里就飘没了
await page.evaluate(() => {
  if (window.__N10_FREEZE__) return
  const orig = window.requestAnimationFrame.bind(window)
  let lastReal = 0
  window.__N10_FREEZE__ = { freeze: null, arm: false }
  window.requestAnimationFrame = (cb) =>
    orig((ts) => {
      const f = window.__N10_FREEZE__
      if (f.arm) {
        f.arm = false
        f.freeze = lastReal
      }
      if (f.freeze !== null) cb(f.freeze)
      else {
        lastReal = ts
        cb(ts)
      }
    })
})

// 在页面里造一个静止靶（字段齐就行；不参与模拟，只给 renderer 读）
await page.evaluate(() => {
  window.__N10_ENEMY__ = (id, x, y) => ({
  id,
  typeId: 'shot',
  name: '熵体',
  hp: 1e9,
  maxHp: 1e9,
  speed: 0,
  radius: 13,
  bounty: 0,
  dps: 0,
  attackInterval: 1,
  defense: 0,
  traits: '',
  color: '#c2415e',
  core: '#6b2f42',
  cell: 0,
  path: [],
  pathIndex: 0,
  vx: 0,
  vy: 0,
  lane: 0,
  entropy: 0,
  memory: new Map(),
  recent: [],
  lockUntil: 0,
  fails: 0,
  x,
  y,
  wobble: 0.5,
  hitFlash: 0,
  age: 0,
  attacking: null,
  attackFlash: 0,
  bumpPhase: 0,
  bumpT: 0,
  bumpAng: 0,
  bumpK: 0,
  hitAt: 0,
  stuckT: 0,
  slowT: 0,
  slowPct: 0,
  markT: 0,
  markBonus: 0,
  hitBy: 0,
  squashT: 0,
  squashAng: 0,
    netT: 0,
    netMax: 0,
  })
})

const canvasBox = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
})
const cam0 = await page.evaluate(() => ({ ...window.__CX__.camera }))
const sceneX = canvasBox.x + cam0.x + base.wx * cam0.scale
const sceneY = canvasBox.y + cam0.y + base.wy * cam0.scale
const echoClip = {
  x: Math.max(0, Math.round(sceneX - 360)),
  y: Math.max(0, Math.round(sceneY - 240)),
  width: 720,
  height: 480,
}

// ── 第一张：回响的第二段命中 ─────────────────────────────────────
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    st.fx.length = 0
    st.enemies.length = 0
    st.enemies.push(window.__N10_ENEMY__(910, wx, wy))
    // 先让小方框飘起来，再补一条轻档白点 —— 两拍要同时留在画面里
    st.fx.push({ kind: 'echo', x: wx, y: wy })
    let n = 0
    const tick = () => {
      n += 1
      if (n === 4) st.fx.push({ kind: 'flash', x: wx, y: wy, value: 0 })
      if (n >= 6) {
        window.__N10_FREEZE__.arm = true
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  },
  { wx: base.wx, wy: base.wy },
)
await sleep(260)
await page.screenshot({ path: resolve(OUT, 'night-n10-echo.png'), clip: echoClip })
console.log('shot: night-n10-echo.png')

// ── 第二张：守夜灯的减速青雾 + 哨戒的射程圈 ──────────────────────
await page.evaluate(() => {
  window.__N10_FREEZE__.freeze = null
})
await sleep(600)

const lamp = await page.evaluate(() => {
  const st = window.__CX__.state
  st.fx.length = 0
  st.enemies.length = 0
  const t = st.towers[0]
  // 给塔装上哨戒：附槽里有 pv2-23 才画射程圈；射程 +1.2 格写进 stats
  const roots = t.assemble?.roots ?? {
    platform: 'pmw7iglaf0iv',
    power: 'pmw7ifa76li8',
    carrier: 'pmw7iduhgj9q',
  }
  t.assemble = { roots, tree: {}, slots: { c: ['pv2-23'] } }
  t.mech = { ...(t.mech ?? {}), charge: { range: 1.2 }, haste: { mul: 1.15 } }
  t.stats = { ...t.stats, range: 3.6 }

  const cx = (t.cx + 0.5) * st.cell
  const cy = (t.cy + 0.5) * st.cell
  // 目标站在塔右下方 1.6 格：雾在身体上，圈从塔外扫过去
  const target = window.__N10_ENEMY__(920, cx + st.cell * 1.6, cy + st.cell * 0.7)
  target.slowT = 2
  target.slowPct = 0.35
  st.enemies.push(target)

  const cam = window.__CX__.camera
  const vp = window.__CX__.viewport
  // 2.0 倍：3.6 格的射程圈整圈（半径 ≈259px）刚好落进 960×640 的裁切
  cam.scale = 2.0
  cam.x = vp.w / 2 - cx * cam.scale
  cam.y = vp.h / 2 - cy * cam.scale
  return { cx, cy }
})
await sleep(500)

const cam2 = await page.evaluate(() => ({ ...window.__CX__.camera }))
const box2 = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
})
const px2 = box2.x + cam2.x + lamp.cx * cam2.scale
const py2 = box2.y + cam2.y + lamp.cy * cam2.scale
const lampClip = {
  x: Math.max(0, Math.round(px2 - 480)),
  y: Math.max(0, Math.round(py2 - 320)),
  width: 960,
  height: 640,
}
await page.screenshot({ path: resolve(OUT, 'night-n10-lamp.png'), clip: lampClip })
console.log('shot: night-n10-lamp.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
