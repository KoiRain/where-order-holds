// N21 · 6★ 三正方环 + 四主题色流转 —— 验收截图。
//
// 用法：
//   node scripts/shoot-n21.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n21.mjs file:///D:/.../存序无终.html   # 直接给 file:// URL
//   node scripts/shoot-n21.mjs http://127.0.0.1:5199/        # dev server（改源码后没重新打包时用这个）
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出四张：
//   n21-t0/t1/t2.png —— 同一个 6★ 节点连拍三帧（间隔约 1.5s，不冻结动画）
//   n21-vs5.png      —— 5★（磁轨加速器）与 6★（维度坍缩奇点）并排
//
// 三帧的 --irid-angle / transform 会打印出来，PNG 字节也逐对比较：
//   角度和颜色位置都必须变，否则脚本直接报错。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 默认 file:// 指向单文件成品；也接受 file:// / http:// 参数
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

const ID = {
  platform: 'pmw7iglaf0iv',
  power5: 'pv2-03', // 磁轨加速器 5★
  carrier6: 'pmwdbsbs05ty', // 维度坍缩奇点 6★
}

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

const setTower = async ({ platform, power, carrier }) => {
  await page.evaluate(
    ({ platform, power, carrier }) => {
      const { state } = window.__CX__
      const t = state.towers[0]
      t.assemble = { roots: { platform, power, carrier }, tree: {}, slots: {} }
      t.level = 4 // 面板 Lv4：第 4 层口全开
      state.freezeT = 1e9
      if (Array.isArray(state.waves)) state.waves.length = 0
      if (Array.isArray(state.spawnQueue)) state.spawnQueue.length = 0
    },
    { platform, power, carrier },
  )
  await sleep(200)
}

const openPanel = async () => {
  const p = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })
  await page.mouse.click(p.x, p.y)
  await sleep(260)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel', { timeout: 8000 })
  await sleep(700)
}

const clipOf = async (sel, pad = 60) => {
  const b = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  }, sel)
  if (!b) throw new Error(`找不到节点：${sel}`)
  return {
    x: Math.max(0, Math.round(b.x - pad)),
    y: Math.max(0, Math.round(b.y - pad)),
    width: Math.round(b.width + pad * 2),
    height: Math.round(b.height + pad * 2),
  }
}

// 读三环的实时角度与旋转矩阵 —— 证明「环在转 + 颜色在流」
const ringState = async () =>
  page.evaluate(() => {
    const node = document.querySelector('.lo4-slot.is-star6')
    if (!node) return null
    return [...node.querySelectorAll('.lo4-irid')].map((el) => {
      const cs = getComputedStyle(el)
      return {
        cls: el.className,
        angle: cs.getPropertyValue('--irid-angle').trim(),
        transform: cs.transform,
        size: `${cs.width} x ${cs.height}`,
        inset: `${cs.left} / ${cs.top}`,
        pad: cs.paddingTop,
        opacity: cs.opacity,
        anim: cs.animationName,
        dur: cs.animationDuration,
      }
    })
  })

await enterGame()
await setTower({ platform: ID.platform, power: ID.power5, carrier: ID.carrier6 })
await openPanel()

const sixSel = '.lo4-slot.is-star6'
if (!(await page.$(sixSel))) throw new Error('面板里没有 6★ 节点')
const sixClip = await clipOf(sixSel)

// ── ① 同一节点连拍三帧（不冻结动画，间隔约 1.5s）─────────────────
const frames = []
for (let i = 0; i < 3; i++) {
  // 截图本身约 0.6s；sleep 900ms 让相邻两帧的实际间隔落在 ~1.5s
  if (i > 0) await sleep(900)
  const t = Date.now()
  const state = await ringState()
  const buf = await page.screenshot({ path: resolve(OUT, `n21-t${i}.png`), clip: sixClip })
  frames.push({ i, at: t, buf: Buffer.from(buf), state })
  console.log(
    `shot: n21-t${i}.png @${t}`,
    JSON.stringify(state?.map((s) => ({ cls: s.cls.split(' ').pop(), angle: s.angle, transform: s.transform, size: s.size, opacity: s.opacity }))),
  )
}

for (let i = 1; i < 3; i++) {
  if (frames[0].buf.equals(frames[i].buf)) throw new Error(`n21-t0 与 n21-t${i} 字节相同 —— 动画没跑`)
}
const angles = frames.map((f) => f.state?.[0]?.angle)
if (new Set(angles).size !== 3) throw new Error(`--irid-angle 三帧没有都在变：${angles.join(' / ')}`)

// ── ② 5★ / 6★ 并排 ────────────────────────────────────────────
const fiveClip = await clipOf('.lo4-slot.is-star5')
const fiveBuf = Buffer.from(await page.screenshot({ path: resolve(OUT, 'n21-five.png'), clip: fiveClip }))
const sixBuf = frames[0].buf

const b64 = (buf) => `data:image/png;base64,${Buffer.from(buf).toString('base64')}`
const compose = await browser.newPage()
await compose.setViewport({ width: 1200, height: 560, deviceScaleFactor: 1 })
await compose.setContent(
  `<html><body style="margin:0;background:#07090b;color:#c9d2da;font:15px system-ui,sans-serif">
    <div style="display:flex;gap:24px;padding:20px;align-items:flex-start">
      <div><div style="padding:6px 0">5★ 磁轨加速器（金 / 闪鳞）</div><img width="520" src="${b64(fiveBuf)}"></div>
      <div><div style="padding:6px 0">6★ 维度坍缩奇点（三正方环 / 四主题色流转）</div><img width="520" src="${b64(sixBuf)}"></div>
    </div>
  </body></html>`,
)
await sleep(300)
const vsPath = resolve(OUT, 'n21-vs5.png')
await compose.screenshot({ path: vsPath })
console.log('shot: n21-vs5.png', vsPath)
await compose.close()

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
