// 验收：箭矢形态 / 穿透贯穿孔 / 分裂炸开
// 用法：node scripts/shoot-箭形.mjs
//
// 自己起 Vite（改的是 src，不能用旧成品），再按 browser.mjs 的约定连无头 Edge。
// 场景全部冻结模拟后直接构造 state.projectiles / state.fx，只截画布中央一块。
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
  await clickText('守序未净')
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
  // hitStopT 让 stepGame 每帧早退：弹丸/敌人/标记的模拟全停，渲染照常。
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

  // 选一条离序锚够远、又靠近地图中心的路面：背景比空地亮，箭形看得清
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
  // 截图里不要刷怪点标记和序锚图标：只留地块，箭形才看得清
  st.spawns = []
  const cam = window.__CX__.camera
  const vp = window.__CX__.viewport
  const wx = (best.x + 0.5) * cell
  const wy = (best.y + 0.5) * cell
  // 把序锚挪到离镜头最远的一角，别出现在 720×480 的裁切里
  st.anchorCell = best.x < cols / 2 ? cols - 1 + (rows - 1) * cols : 0
  cam.scale = 6
  cam.x = vp.w / 2 - wx * cam.scale
  cam.y = vp.h / 2 - wy * cam.scale
  return { wx, wy }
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

const shot = async (name, delay = 60) => {
  await sleep(delay)
  await page.screenshot({ path: resolve(OUT, name), clip })
  console.log('shot:', name)
}

// 每个场景都重算一次相机（React 重渲染不会动 cam，但保险）
const focus = async () => {
  await page.evaluate(
    ({ wx, wy }) => {
      const cam = window.__CX__.camera
      const vp = window.__CX__.viewport
      cam.scale = 6
      cam.x = vp.w / 2 - wx * 6
      cam.y = vp.h / 2 - wy * 6
    },
    base,
  )
}

const ARROW_FORM = {
  track: 'line', glow: 'thin', body: 'arrow', speedMul: 1, widthMul: 1, trail: 0.25,
  explosive: false, shrapnel: 0, damageMul: 1, hitRadiusMul: 1, homing: 'none',
  arcHeight: 0.45, rail: false, spear: false, prism: false, jar: false, ice: false,
  net: false, ion: false, focus: false, breath: false, bounce: false, brake: false,
  armorCore: false,
}

// 页面里装两个造场景的小工具（函数不能跨 evaluate 传）
await page.evaluate((form) => {
  window.__ARROW_FORM = form
  window.__mkProj = (id, x, y, vx, vy, f, over = {}) => ({
    id, x, y, px: x, py: y, vx, vy, targetId: -1, damage: 0, speed: 0, life: 999,
    towerId: 0, pierceLeft: 0, pierceFalloff: 0, pierceLastFalloff: 0, hitIds: [],
    free: true, snap: true, splash: null, split: null, splitDepth: 0, chain: null,
    slow: null, mark: null, knock: null, trial: true, visual: 'arrow', form: f,
    mx: x, my: y, arcTotal: 0, arcT: 0, pierceTotal: 0, ...over,
  })
  window.__mkEnemy = (id, x, y, radius = 13) => ({
    id, typeId: 'shot', name: '熵体', hp: 100, maxHp: 100, speed: 0, radius, bounty: 0,
    dps: 0, attackInterval: 1, defense: 0, traits: '', color: '#c2415e', core: '#6b2f42',
    cell: 0, path: [], pathIndex: 0, vx: 0, vy: 0, lane: 0, entropy: 0, memory: new Map(),
    recent: [], lockUntil: 0, fails: 0, x, y, wobble: 0.5, hitFlash: 0, age: 0,
    attacking: null, attackFlash: 0, bumpPhase: 0, bumpT: 0, bumpAng: 0, bumpK: 0,
    hitAt: 0, stuckT: 0, slowT: 0, slowPct: 0, markT: 0, markBonus: 0, hitBy: 0,
    squashT: 0, squashAng: 0, netT: 0, netMax: 0,
  })
}, ARROW_FORM)

// ---------------------------------------------------------------- 1. 静止的箭
await focus()
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    st.projectiles.length = 0
    st.fx.length = 0
    st.enemies.length = 0
    st.projectiles.push(window.__mkProj(101, wx, wy, 1, 0, window.__ARROW_FORM))
  },
  base,
)
await shot('arrow-idle.png')

// ---------------------------------------------------------------- 2. 飞行中（旋转 + 短拖尾）
await focus()
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    const ang = -0.38
    st.projectiles.length = 0
    st.fx.length = 0
    st.enemies.length = 0
    st.projectiles.push(
      window.__mkProj(201, wx, wy, Math.cos(ang), Math.sin(ang), window.__ARROW_FORM),
    )
  },
  base,
)
await shot('arrow-fly.png')

// ---------------------------------------------------------------- 3. 穿透命中（两只目标身上的贯穿孔）
await focus()
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    st.projectiles.length = 0
    st.fx.length = 0
    st.enemies.length = 0
    const e1x = wx - 32
    const e2x = wx + 28
    st.enemies.push(window.__mkEnemy(301, e1x, wy), window.__mkEnemy(302, e2x, wy))
    st.fx.push(
      { kind: 'pierceLine', x: e1x - 13, y: wy, x2: e1x + 13, y2: wy, value: 1 },
      { kind: 'pierceLine', x: e2x - 13, y: wy, x2: e2x + 13, y2: wy, value: 0.85 },
    )
    // 箭已经从第二只身上穿出来，继续向右飞
    st.projectiles.push(
      window.__mkProj(311, e2x + 18, wy, 1, 0, window.__ARROW_FORM, {
        pierceLeft: 1,
        pierceTotal: 3,
        pierceFalloff: 0.15,
        hitIds: [301, 302],
      }),
    )
  },
  base,
)
await shot('pierce-hit.png')

// ---------------------------------------------------------------- 4. 分裂炸开（两支完整小箭 + 方向指示）
await focus()
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    st.projectiles.length = 0
    st.fx.length = 0
    st.enemies.length = 0
    // 默认分裂 N=2，朝主弹方向 ±35° 散开；小箭尺寸 ×0.72
    const mk = (id, ang) =>
      window.__mkProj(
        id,
        wx + Math.cos(ang) * 18,
        wy + Math.sin(ang) * 18,
        Math.cos(ang),
        Math.sin(ang),
        window.__ARROW_FORM,
        { splitDepth: 1, mx: wx, my: wy, hitIds: [999] },
      )
    st.projectiles.push(mk(401, -0.61), mk(402, 0.61))
  },
  base,
)
await shot('split-burst.png', 30)

// ---------------------------------------------------------------- 5. 附检：抛物线箭（投石机）也要是箭形、按切线旋转
await focus()
await page.evaluate(
  ({ wx, wy }) => {
    const st = window.__CX__.state
    const f = { ...window.__ARROW_FORM, track: 'arc' }
    st.projectiles.length = 0
    st.fx.length = 0
    st.enemies.length = 0
    const tgt = window.__mkEnemy(901, wx + 70, wy - 26)
    tgt.hp = 1e9
    tgt.maxHp = 1e9
    st.enemies.push(tgt)
    st.projectiles.push(
      window.__mkProj(501, wx, wy, 1, 0, f, {
        track: 'arc',
        mx: wx - 90,
        my: wy + 34,
        targetId: 901,
        free: false,
        homing: 'continuous',
        arcTotal: 120,
        arcT: 0.4,
      }),
    )
  },
  base,
)
await shot('arrow-arc.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
await server.close()
