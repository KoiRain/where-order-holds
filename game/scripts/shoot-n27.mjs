// T9.9.6 · 待机特效收着点 + 塔/序锚升级演出"分家" —— 验收截图
//
// 用法：
//   node scripts/shoot-n27.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n27.mjs http://127.0.0.1:5199/        # dev server
//   node scripts/shoot-n27.mjs file:///D:/.../存序无终.html    # 任意 file:// URL
//
// 出四张：
//   n27-idle-lv4.png   —— Lv4 塔 + Lv4 序锚同屏（证明平时安静了）
//   n27-tower-lv2.png  —— 塔升 Lv2 瞬间（装甲片扣合 / 内收方框 / 螺栓跳点）
//   n27-tower-lv4.png  —— 塔升 Lv4 瞬间（8 块装甲 + 3 道内收框）
//   n27-anchor-lv4.png —— 序锚升 Lv4 瞬间（保持宏大：光柱 / 大框 / 电弧）
//
// 关键：接管 requestAnimationFrame 手动步进，截图才能卡在准确的毫秒。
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

// ── 1. 平时：Lv4 塔 + Lv4 序锚同屏 ────────────────────────────────
const idle = await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  state.hitStopT = 1e9
  if (Array.isArray(state.waves)) state.waves.length = 0
  if (Array.isArray(state.spawnQueue)) state.spawnQueue.length = 0
  if (Array.isArray(state.planWaves)) state.planWaves.length = 0
  if (Array.isArray(state.enemies)) state.enemies.length = 0
  if (Array.isArray(state.projectiles)) state.projectiles.length = 0
  if (Array.isArray(state.fx)) state.fx.length = 0

  const base = state.towers[0]
  state.towers.length = 0
  const acx = Math.floor(state.anchor.x / state.cell)
  const acy = Math.floor(state.anchor.y / state.cell)
  // 锚在 22,7（地图右缘），塔放它左下方 6 格，两张同屏且不叠在一起
  const cx = Math.max(2, acx - 6)
  const cy = Math.min(state.rows - 2, acy + 2)
  const t = { ...base }
  t.id = 9001
  t.cx = cx
  t.cy = cy
  t.level = 4
  t.aim = -Math.PI / 2
  t.cooldown = 0
  t.burstLeft = 0
  t.burstT = 0
  t.windup = 0
  t.hitFlash = 0
  t.attackingCount = 0
  t.structure = t.maxStructure
  if (base.loadout) t.loadout = { ...base.loadout }
  if (base.assemble) t.assemble = JSON.parse(JSON.stringify(base.assemble))
  if (base.mech) t.mech = JSON.parse(JSON.stringify(base.mech))
  state.towers.push(t)
  state.anchorLevel = 4

  const cell = state.cell
  const ax = state.anchor.x
  const ay = state.anchor.y
  const tx = (cx + 0.5) * cell
  const ty = (cy + 0.5) * cell
  const midX = (ax + tx) / 2
  const midY = (ay + ty) / 2
  const spanX = Math.abs(tx - ax) + cell * 4.4
  const spanY = Math.abs(ty - ay) + cell * 4.4
  const scale = Math.max(1.4, Math.min(2.8, Math.min(viewport.w / spanX, viewport.h / spanY)))
  camera.scale = scale
  camera.x = viewport.w / 2 - midX * scale
  camera.y = viewport.h / 2 - midY * scale
  return { cell, ax, ay, tx, ty, scale }
})
await sleep(420)
const idleClip = await worldClip(
  Math.min(idle.ax, idle.tx) - idle.cell * 2.2,
  Math.min(idle.ay, idle.ty) - idle.cell * 2.2,
  Math.max(idle.ax, idle.tx) + idle.cell * 2.2,
  Math.max(idle.ay, idle.ty) + idle.cell * 2.2,
)
await page.screenshot({ path: resolve(OUT, 'n27-idle-lv4.png'), clip: idleClip })
console.log('shot: n27-idle-lv4.png', JSON.stringify(idleClip), 'scale=', idle.scale.toFixed(2))

// ── 接管 RAF：之后每一帧都由脚本给时间戳 ─────────────────────────
await page.evaluate(() => {
  const st = window.__CX__.state
  st.hitStopT = 1e9
  st.fx.length = 0
  window.__n27 = {
    cbs: [],
    nextId: 1,
    t: performance.now(),
    orig: window.requestAnimationFrame.bind(window),
    origCancel: window.cancelAnimationFrame.bind(window),
  }
  // 队列而不是单个槽：主循环、音频等可能各排一个 RAF，
  // 只存最后一个会让"推进 150ms"实际只走了两三帧。
  window.requestAnimationFrame = (cb) => {
    const id = window.__n27.nextId++
    window.__n27.cbs.push({ id, cb })
    return id
  }
  window.cancelAnimationFrame = (id) => {
    const q = window.__n27.cbs
    const i = q.findIndex((x) => x.id === id)
    if (i >= 0) q.splice(i, 1)
  }
})
await sleep(90) // 让正在飞的那一帧跑完，并把下一帧交给我们

const pump = async (ms) =>
  page.evaluate((ms) => {
    const n = window.__n27
    const step = 1000 / 60
    const frames = Math.max(1, Math.round(ms / step))
    for (let i = 0; i < frames; i++) {
      n.t += step
      const q = n.cbs
      n.cbs = []
      if (q.length === 0) throw new Error('RAF 回调丢了，没法手动步进')
      for (const item of q) item.cb(n.t)
    }
  }, ms)

/** 推一条升级事件（`lv` 决定演出档位） */
const pushLevelUp = async (kind, level) =>
  page.evaluate(
    ({ kind, level }) => {
      const st = window.__CX__.state
      if (kind === 'anchor') {
        st.anchorLevel = level
        st.fx.push({ kind: 'levelUp', x: st.anchor.x, y: st.anchor.y, lv: level })
      } else {
        const t = st.towers[0]
        t.level = level
        const c = st.cell
        st.fx.push({
          kind: 'levelUp',
          x: (t.cx + 0.5) * c,
          y: (t.cy + 0.5) * c,
          lv: level,
        })
      }
    },
    { kind, level },
  )

/** 把镜头对准塔，并返回塔心的世界坐标 */
const focusTower = async (scaleWanted) => {
  return page.evaluate((scaleWanted) => {
    const { state, camera, viewport } = window.__CX__
    const t = state.towers[0]
    const c = state.cell
    const x = (t.cx + 0.5) * c
    const y = (t.cy + 0.5) * c
    camera.scale = scaleWanted
    camera.x = viewport.w / 2 - x * camera.scale
    camera.y = viewport.h / 2 - y * camera.scale
    return { x, y, cell: c }
  }, scaleWanted)
}

// ── 2. 塔升 Lv2：t≈150ms（装甲片在飞、内收框还没贴到塔身） ─────────
const tower2 = await focusTower(3.2)
await sleep(60)
await pushLevelUp('tower', 2)
await pump(150)
// 临时探针：读一下装甲片落点附近的画布像素，确认新语法真的画出来了
const probe = await page.evaluate(() => {
  const { state, camera } = window.__CX__
  const canvas = document.querySelector('.game-canvas')
  const ctx = canvas.getContext('2d')
  const dpr = canvas.width / canvas.getBoundingClientRect().width
  const t = state.towers[0]
  const s = state.cell * 0.34
  const cx = (t.cx + 0.5) * state.cell
  const cy = (t.cy + 0.5) * state.cell
  const sample = (wx, wy) => {
    const px = Math.round((camera.x + wx * camera.scale) * dpr)
    const py = Math.round((camera.y + wy * camera.scale) * dpr)
    const d = ctx.getImageData(px - 3, py - 3, 7, 7).data
    let maxG = 0
    let sum = 0
    for (let i = 0; i < d.length; i += 4) {
      maxG = Math.max(maxG, d[i + 1])
      sum += d[i] + d[i + 1] + d[i + 2]
    }
    return { px, py, maxG, avg: Math.round(sum / (d.length / 4) / 3) }
  }
  return {
    plateRight: sample(cx + s * 1.62, cy),
    plateBottom: sample(cx, cy + s * 1.62),
    bodyEdge: sample(cx + s, cy),
  }
})
console.log('probe', JSON.stringify(probe))
const tower2Clip = await worldClip(
  tower2.x - tower2.cell * 2.3,
  tower2.y - tower2.cell * 2.3,
  tower2.x + tower2.cell * 2.3,
  tower2.y + tower2.cell * 2.3,
)
await page.screenshot({ path: resolve(OUT, 'n27-tower-lv2.png'), clip: tower2Clip })
console.log('shot: n27-tower-lv2.png', JSON.stringify(tower2Clip))

// ── 3. 塔升 Lv4：t≈340ms（8 块装甲 + 3 道内收框 + 螺栓跳点） ──────
await pump(900) // 让 Lv2 演出走完（420ms）
await pushLevelUp('tower', 4)
await pump(340)
const tower4Clip = await worldClip(
  tower2.x - tower2.cell * 2.5,
  tower2.y - tower2.cell * 2.5,
  tower2.x + tower2.cell * 2.5,
  tower2.y + tower2.cell * 2.5,
)
await page.screenshot({ path: resolve(OUT, 'n27-tower-lv4.png'), clip: tower4Clip })
console.log('shot: n27-tower-lv4.png', JSON.stringify(tower4Clip))

// ── 4. 序锚升 Lv4：t≈150ms（保持宏大） ───────────────────────────
await pump(900) // 让塔的 Lv4 演出走完（700ms）
await page.evaluate(() => {
  const { state, camera, viewport } = window.__CX__
  camera.scale = Math.max(0.9, Math.min(1.5, viewport.w / (state.cols * state.cell)))
  camera.x = viewport.w / 2 - state.anchor.x * camera.scale
  camera.y = viewport.h / 2 - state.anchor.y * camera.scale
})
await sleep(60)
await pushLevelUp('anchor', 4)
await pump(150)
const fullClip = await canvasClip()
const anchorClip = {
  x: fullClip.x,
  y: fullClip.y + 80,
  width: fullClip.width,
  height: fullClip.height - 80,
}
await page.screenshot({ path: resolve(OUT, 'n27-anchor-lv4.png'), clip: anchorClip })
console.log('shot: n27-anchor-lv4.png', JSON.stringify(anchorClip))

// 收尾：还原 RAF，别把页面留在手动步进状态
await page.evaluate(() => {
  if (window.__n27?.orig) window.requestAnimationFrame = window.__n27.orig
  if (window.__n27?.origCancel) window.cancelAnimationFrame = window.__n27.origCancel
})

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
