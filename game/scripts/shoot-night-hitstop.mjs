// N05 · 打击反馈三档：轻 / 中 / 重命中瞬间的放大图。
//
// 用法：node scripts/shoot-night-hitstop.mjs
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 做法：
//   1. 起 Vite（截的是 src，不是旧成品）。
//   2. 进关后冻结模拟（hitStopT / freezeT = 1e9），清场、把镜头怼到地图中央一条路上。
//   3. 往 state.fx 里推一条 { kind:'flash', value: 0|1|2 }，让 renderer 按表画出：
//      过曝白点 + 碎屑 + 冲击波 + 屏震 + 顿帧。
//   4. 推完等一帧（让 renderer 消费 fx 并推进一帧），然后把 rAF 时间冻住 ——
//      否则 60ms 的轻档白点在截图往返里就褪没了。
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

// 冻结模拟、清场、把镜头怼到地图中央的一条路上
const base = await page.evaluate(() => {
  const st = window.__CX__.state
  // hitStopT 让 stepGame 每帧早退：弹丸/敌人/所有模拟全停，渲染照常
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

  // 选一条离序锚够远、又靠近地图中心的路面：背景比空地亮，白点看得清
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
  // 把序锚挪到离镜头最远的一角，别出现在 720×480 的裁切里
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

// 冻结 rAF 时间：推完 fx 等一帧，再把时间轴钉住，轻档 60ms 的白点才留得住
await page.evaluate(() => {
  if (window.__N05_FREEZE__) return
  const orig = window.requestAnimationFrame.bind(window)
  let lastReal = 0
  window.__N05_FREEZE__ = { freeze: null, arm: false }
  window.requestAnimationFrame = (cb) =>
    orig((ts) => {
      const f = window.__N05_FREEZE__
      if (f.arm) {
        f.arm = false
        // 钉在上一帧的时间戳上 → GameScreen / Renderer 的 dt 都变成 0
        f.freeze = lastReal
      }
      if (f.freeze !== null) cb(f.freeze)
      else {
        lastReal = ts
        cb(ts)
      }
    })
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

/**
 * 造一个静止靶 + 推一条 flash。
 * frames = 冻结前让特效推进几帧：轻档 1 帧就够（总寿命只有 60ms），
 * 中/重档多等几帧，冲击波才会从白点里扩出来。
 */
const shoot = async (tier, name, frames) => {
  // 解冻，等上一轮的 mark 全部褪完
  await page.evaluate(() => {
    window.__N05_FREEZE__.freeze = null
  })
  await sleep(700)

  await page.evaluate(
    ({ wx, wy, tier, frames }) => {
      const st = window.__CX__.state
      st.fx.length = 0
      st.enemies.length = 0
      st.projectiles.length = 0
      // 一个静止靶：沿弹道方向的挤压（判拍）看得见
      st.enemies.push({
        id: 900 + tier,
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
        x: wx,
        y: wy,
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
        squashT: 0.06,
        squashAng: -0.25,
        netT: 0,
        netMax: 0,
      })
      st.fx.push({ kind: 'flash', x: wx, y: wy, value: tier })
      // 让 renderer 消费 fx 并画 frames 帧，然后钉住时间
      let left = frames
      const tick = () => {
        left -= 1
        if (left <= 0) {
          window.__N05_FREEZE__.arm = true
          return
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
    { wx: base.wx, wy: base.wy, tier, frames },
  )
  await sleep(180)
  await page.screenshot({ path: resolve(OUT, name), clip })
  console.log('shot:', name)
}

await shoot(0, 'night-n05-light.png', 1)
await shoot(1, 'night-n05-mid.png', 2)
await shoot(2, 'night-n05-heavy.png', 3)

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
