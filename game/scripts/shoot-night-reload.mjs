// N07 · 装填节奏可视化：同一排塔在三种冷却状态下的放大对比。
//
// 用法：node scripts/shoot-night-reload.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 做法：
//   1. 起 Vite，进关，关掉开局弹窗。
//   2. 把模拟停住（phase='ready'），清空塔/敌人/弹丸，找一排普通地块。
//   3. 放 5 座塔，动力根件分别是：弦 / 风箱 / 磁轨 / 绞盘 / 塔心（未装配）。
//   4. 三张图只改 cooldown：满冷却 / 半冷却 / 冷却结束。
//      同一个塔、同一个位置，只有状态不同。
//   5. 镜头放大到 6 倍，裁塔身那一排。
import { launchBrowser } from './browser.mjs'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({
  server: { host: '127.0.0.1', port: 5213, strictPort: false },
  logLevel: 'error',
})
await server.listen()
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5213/'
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

// 五个动力根件：弦 / 风箱 / 磁轨 / 绞盘 / 无（塔心）
const POWER = {
  string: 'pmw7ifu1x8zc', // 制式长弦
  bellows: 'pv2-02', // 气压风箱
  rail: 'pv2-03', // 磁轨加速器
  winch: 'pv2-04', // 扭力绞盘
  heart: null,
}

const setup = await page.evaluate((POWER) => {
  const st = window.__CX__.state
  const { cols, rows, cell } = st
  // 停表：phase 不是 running 时 planFrame 不推进；渲染仍每帧照常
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
  st.blasts.length = 0
  st.fx.length = 0

  const baseT = st.towers[0]
  const roots = baseT?.assemble?.roots ?? {
    platform: 'pmw7ihbbxve2',
    power: 'pv2-04',
    carrier: 'pmw7iehb6gty',
  }
  st.towers.length = 0

  // 找连续 5 格普通地块（tile 1），优先靠近地图中心
  let spot = null
  let bestScore = 1e9
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x <= cols - 5; x++) {
      let ok = true
      for (let i = 0; i < 5; i++) {
        if (st.tiles[y * cols + x + i] !== 1) {
          ok = false
          break
        }
      }
      if (!ok) continue
      const score = Math.hypot(x + 2 - cols / 2, y - rows / 2)
      if (score < bestScore) {
        bestScore = score
        spot = { x, y }
      }
    }
  }
  if (!spot) spot = { x: Math.max(1, Math.floor(cols / 2) - 2), y: Math.max(1, Math.floor(rows / 2)) }

  const kinds = ['string', 'bellows', 'rail', 'winch', 'heart']
  for (let i = 0; i < kinds.length; i++) {
    const t = { ...baseT }
    t.id = 8000 + i
    t.cx = spot.x + i
    t.cy = spot.y
    t.aim = 0
    t.cooldown = 0
    t.burstLeft = 0
    t.burstT = 0
    t.windup = 0
    t.attackingCount = 0
    t.flash = 0
    t.hitFlash = 0
    t.structure = t.maxStructure
    t.stats = { ...baseT.stats, interval: 1, turn: 999 }
    // 只留装填相关字段：不装连发/蓄力，cooldownMax 就正好 = interval
    t.mech = {}
    t.mech6 = {}
    if (POWER[kinds[i]]) {
      t.assemble = {
        roots: { platform: roots.platform, power: POWER[kinds[i]], carrier: roots.carrier },
        tree: {},
        slots: {},
      }
    } else {
      delete t.assemble
    }
    st.towers.push(t)
  }

  // 镜头怼到这一排中间，放大 6 倍
  const cam = window.__CX__.camera
  const vp = window.__CX__.viewport
  const wx = (spot.x + 2 + 0.5) * cell
  const wy = (spot.y + 0.5) * cell
  cam.scale = 6
  cam.x = vp.w / 2 - wx * cam.scale
  cam.y = vp.h / 2 - wy * cam.scale

  return { wx, wy, cell, spot, kinds }
}, POWER)

const canvasBox = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y }
})
const cam = await page.evaluate(() => ({ ...window.__CX__.camera }))
const sceneX = canvasBox.x + cam.x + setup.wx * cam.scale
const sceneY = canvasBox.y + cam.y + setup.wy * cam.scale
const clip = {
  x: Math.max(0, Math.round(sceneX - 590)),
  y: Math.max(0, Math.round(sceneY - 165)),
  width: 1180,
  height: 330,
}

const setCooldown = async (ratio) => {
  await page.evaluate((r) => {
    const st = window.__CX__.state
    for (const t of st.towers) t.cooldown = r
  }, ratio)
  await sleep(320)
}

// k = 1 - cooldown/interval；interval = 1
await setCooldown(1)
await page.screenshot({ path: resolve(OUT, 'night-n07-empty.png'), clip })
console.log('shot: night-n07-empty.png  (cooldown=1.0 → k=0)')

await setCooldown(0.5)
await page.screenshot({ path: resolve(OUT, 'night-n07-half.png'), clip })
console.log('shot: night-n07-half.png   (cooldown=0.5 → k=0.5)')

await setCooldown(0)
await page.screenshot({ path: resolve(OUT, 'night-n07-ready.png'), clip })
console.log('shot: night-n07-ready.png  (cooldown=0   → k=1)')

console.log('towers:', JSON.stringify(setup.spot), setup.kinds.join(' / '))
console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
