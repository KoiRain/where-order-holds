// N24 · 等级外观分化 + 升级特效 —— 验收截图（T9.9.0-B）
//
// 用法：
//   node scripts/shoot-n24.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n24.mjs http://127.0.0.1:5199/        # dev server（改了源码还没构建时用）
//   node scripts/shoot-n24.mjs file:///D:/.../存序无终.html    # 任意 file:// URL
//
// 出四张：
//   n24-levels.png         —— Lv1/2/3/4 四座塔并排（白 / 绿环 / 蓝双环 / 紫双环+刻线+走点）
//   n24-up-anchor-t120.png —— 序锚升级后 120ms（等级色闪屏尾 + 双冲击环）
//   n24-up-anchor-t500.png —— 序锚升级后 500ms（径向薄雾 + 环收尾）
//   n24-up-tower.png       —— 塔升级的局部爆闪（不闪全屏）
//
// 关键：截图时把 requestAnimationFrame 接管成手动步进，时间才准（120ms 就是 120ms）。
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

const canvasClip = async () =>
  page.evaluate(() => {
    const r = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: Math.max(0, Math.round(r.x)),
      y: Math.max(0, Math.round(r.y)),
      width: Math.round(r.width),
      height: Math.round(r.height),
    }
  })

/** 世界坐标 → 当前页面的 clip（限制在画布内） */
const worldClip = async (x0, y0, x1, y1) =>
  page.evaluate(
    ({ x0, y0, x1, y1 }) => {
      const { camera } = window.__CX__
      const el = document.querySelector('.game-canvas')
      const r = el.getBoundingClientRect()
      const sx = (wx) => r.left + camera.x + wx * camera.scale
      const sy = (wy) => r.top + camera.y + wy * camera.scale
      const left = Math.max(r.left, sx(x0))
      const top = Math.max(r.top, sy(y0))
      const right = Math.min(r.right, sx(x1))
      const bottom = Math.min(r.bottom, sy(y1))
      return {
        x: Math.max(0, Math.round(left)),
        y: Math.max(0, Math.round(top)),
        width: Math.max(1, Math.round(right - left)),
        height: Math.max(1, Math.round(bottom - top)),
      }
    },
    { x0, y0, x1, y1 },
  )

await enterGame()

// ── 1. 四座塔并排：Lv1 / 2 / 3 / 4 ────────────────────────────────
const setup = await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  // 冻结模拟（渲染照常走）；升级演出时间由脚本手动步进
  state.hitStopT = 1e9
  if (Array.isArray(state.waves)) state.waves.length = 0
  if (Array.isArray(state.spawnQueue)) state.spawnQueue.length = 0
  if (Array.isArray(state.planWaves)) state.planWaves.length = 0
  if (Array.isArray(state.enemies)) state.enemies.length = 0
  if (Array.isArray(state.projectiles)) state.projectiles.length = 0
  if (Array.isArray(state.fx)) state.fx.length = 0

  const base = state.towers[0]
  state.towers.length = 0
  const CY = 4
  const CX0 = 3
  for (let i = 0; i < 4; i++) {
    const t = { ...base }
    t.id = 3000 + i
    t.cx = CX0 + i * 2
    t.cy = CY
    t.level = i + 1
    t.aim = -Math.PI / 2
    t.cooldown = 0
    t.burstLeft = 0
    t.burstT = 0
    t.windup = 0
    t.hitFlash = 0
    t.attackingCount = 0
    t.kills = 0
    t.structure = t.maxStructure
    if (base.loadout) t.loadout = { ...base.loadout }
    if (base.assemble) t.assemble = JSON.parse(JSON.stringify(base.assemble))
    if (base.mech) t.mech = JSON.parse(JSON.stringify(base.mech))
    state.towers.push(t)
  }

  const cell = state.cell
  const centerX = (CX0 + 3 + 0.5) * cell
  const centerY = (CY + 0.5) * cell
  const scale = Math.max(1.6, Math.min(2.6, viewport.w / (10.5 * cell)))
  camera.scale = scale
  camera.x = viewport.w / 2 - centerX * scale
  camera.y = viewport.h / 2 - centerY * scale
  return { cell, scale }
})
await sleep(420)
const levelsClip = await worldClip(2.1 * setup.cell, 3.4 * setup.cell, 11 * setup.cell, 5.8 * setup.cell)
await page.screenshot({ path: resolve(OUT, 'n24-levels.png'), clip: levelsClip })
console.log('shot: n24-levels.png', JSON.stringify(levelsClip), 'scale=', setup.scale.toFixed(2))

// ── 接管 RAF：之后每一帧都由脚本给时间戳，截图才能卡在准确的毫秒 ──
await page.evaluate(() => {
  const st = window.__CX__.state
  st.hitStopT = 1e9
  st.fx.length = 0
  window.__n24 = { cb: null, t: performance.now(), orig: window.requestAnimationFrame.bind(window) }
  window.requestAnimationFrame = (cb) => {
    window.__n24.cb = cb
    return 1
  }
})
await sleep(90) // 让正在飞的那一帧跑完，并把下一帧交给我们

const pump = async (ms) =>
  page.evaluate((ms) => {
    const n = window.__n24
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

const pushLevelUp = async (kind) =>
  page.evaluate((kind) => {
    const st = window.__CX__.state
    if (kind === 'anchor') {
      st.anchorLevel = 4
      st.fx.push({ kind: 'levelUp', x: st.anchor.x, y: st.anchor.y })
    } else {
      const t = st.towers[1]
      t.level = 4
      const c = st.cell
      st.fx.push({
        kind: 'levelUp',
        x: (t.cx + 0.5) * c,
        y: (t.cy + 0.5) * c,
      })
    }
  }, kind)

// ── 2/3. 序锚升级：t=120ms / t=500ms ─────────────────────────────
await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  camera.scale = Math.max(0.9, Math.min(1.5, viewport.w / (state.cols * state.cell)))
  camera.x = viewport.w / 2 - state.anchor.x * camera.scale
  camera.y = viewport.h / 2 - state.anchor.y * camera.scale
})
await sleep(60)
await pushLevelUp('anchor')
await pump(120)
const anchorClip = await canvasClip()
await page.screenshot({ path: resolve(OUT, 'n24-up-anchor-t120.png'), clip: anchorClip })
console.log('shot: n24-up-anchor-t120.png', JSON.stringify(anchorClip))

await pump(380) // → 500ms
await page.screenshot({ path: resolve(OUT, 'n24-up-anchor-t500.png'), clip: anchorClip })
console.log('shot: n24-up-anchor-t500.png')

// ── 4. 塔升级：局部爆闪（不闪全屏） ──────────────────────────────
await pump(560) // 让序锚演出（900ms）走完
await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  const t = state.towers[1]
  const c = state.cell
  const cx = (t.cx + 0.5) * c
  const cy = (t.cy + 0.5) * c
  camera.scale = Math.max(2.2, Math.min(3.4, viewport.w / (9 * c)))
  camera.x = viewport.w / 2 - cx * camera.scale
  camera.y = viewport.h / 2 - cy * camera.scale
})
await sleep(60)
await pushLevelUp('tower')
await pump(90)
const towerClip = await worldClip(
  (setup.cell * 3.2),
  (setup.cell * 2.9),
  (setup.cell * 7.3),
  (setup.cell * 5.1),
)
await page.screenshot({ path: resolve(OUT, 'n24-up-tower.png'), clip: towerClip })
console.log('shot: n24-up-tower.png', JSON.stringify(towerClip))

// 收尾：还原 RAF，别把页面留在手动步进状态
await page.evaluate(() => {
  if (window.__n24?.orig) window.requestAnimationFrame = window.__n24.orig
})

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
