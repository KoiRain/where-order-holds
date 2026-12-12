// N17 · 星级配色分层 + 整体压亮 —— 验收截图。
//
// 用法：
//   node scripts/shoot-night-n17.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-night-n17.mjs file:///D:/.../存序无终.html   # 直接给 file:// URL
//   node scripts/shoot-night-n17.mjs http://127.0.0.1:5199/        # 也接受 dev server
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出三张：
//   night-n17-cards.png —— 动力根候选列表：1★ / 3★ / 4★（紫）/ 5★（金）同屏
//   night-n17-tree.png  —— 树上 4★ 紫 / 5★ 金流动 / 6★ 四色炫彩同屏
//   night-n17-dim.png   —— 同一画面「压亮前（N15 亮度变量）/ 压亮后（N17）」左右对照
//
// 6★ 怎么进来：成品里 starOf() 只取 stars[0]，序流的 stars[0] 是 1，所以正常装配
// 走不到 6★。本脚本在页面里通过 React props 拿到配件表，把「序流」的内存 copies
// stars 临时改成 [6]（只动这一跑浏览器的内存，不碰 JSON / 源码），再走正常装配路径
// 装到二层节点上 —— 验的是 .is-star6 的真实渲染，不是手改 DOM。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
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
const popup = await page.$('.g-popup-close')
if (popup) await popup.click()
await sleep(300)

// 点第一座塔 + E 开生长面板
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
await sleep(280)
await page.keyboard.press('e')
await page.waitForSelector('.lo4-panel', { timeout: 8000 })
await sleep(700)

const clickRoot = (i) =>
  page.evaluate((idx) => {
    const el = document.querySelectorAll('.lo4-slot.lo4-d1')[idx]
    if (!el) return false
    el.click()
    return true
  }, i)
const clickItem = (name) =>
  page.evaluate((n) => {
    const el = [...document.querySelectorAll('.lo4-item')].find((x) => (x.textContent ?? '').includes(n))
    if (!el) return false
    el.click()
    return true
  }, name)
const readItems = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.lo4-item')].map((el) => ({
      name: (el.querySelector('.lo4-name')?.textContent ?? '').trim(),
      star: Number([...el.classList].find((c) => /^is-star\d+$/.test(c))?.slice(7) ?? 0),
      lit: el.querySelectorAll('.lo4-item-stars i.is-on').length,
      pipColor: el.querySelector('.lo4-item-stars i.is-on')
        ? getComputedStyle(el.querySelector('.lo4-item-stars i.is-on'), '::before').color
        : null,
    })),
  )

// ── 1) 候选卡片：动力根同时露出 1★ / 3★ / 4★ / 5★ ─────────────────
if (!(await clickRoot(1))) throw new Error('找不到动力根槽')
await page.waitForSelector('.lo4-item', { timeout: 5000 })
await sleep(450)
const items = await readItems()
console.log('cards:', JSON.stringify(items))
const stars = new Set(items.map((x) => x.star))
if (![1, 3, 4, 5].every((s) => stars.has(s))) throw new Error('候选列表没同时露出 1★/3★/4★/5★：' + JSON.stringify(items))
const four = items.find((x) => x.star === 4)
const five = items.find((x) => x.star === 5)
if (!four || !/purple|rgb\(180, 140, 240\)/i.test(four.pipColor ?? '')) throw new Error('4★ 的 ◆ 不是灰紫：' + JSON.stringify(four))
if (!five || !/rgb\(230, 201, 138\)/i.test(five.pipColor ?? '')) throw new Error('5★ 的 ◆ 不是淡金：' + JSON.stringify(five))
await page.screenshot({ path: resolve(OUT, 'night-n17-cards.png') })
console.log('shot: night-n17-cards.png')

// ── 2) 树：4★ 紫 / 5★ 金流动 / 6★ 四色炫彩 ────────────────────────
// 先装 5★ 与 4★ 到两根
if (!(await clickItem('磁轨加速器'))) throw new Error('动力根候选里没有磁轨加速器（5★）')
await sleep(700)
if (!(await clickRoot(2))) throw new Error('找不到载体根槽')
if (!(await clickItem('集束电流'))) throw new Error('载体根候选里没有集束电流（4★）')
await sleep(700)

// 6★：从 React props 拿配件表，只在这一跑浏览器里把「序流」的 stars 改成 [6]
const patched = await page.evaluate(() => {
  const panel = document.querySelector('.lo4-layer')
  if (!panel) return 'no-panel'
  const key = Object.keys(panel).find((k) => k.startsWith('__reactFiber$'))
  if (!key) return 'no-fiber'
  let f = panel[key]
  let table = null
  while (f) {
    if (f.memoizedProps && Array.isArray(f.memoizedProps.table?.parts)) {
      table = f.memoizedProps.table
      break
    }
    f = f.return
  }
  if (!table) return 'no-table'
  const part = table.parts.find((x) => x.name === '序流')
  if (!part) return 'no-part'
  const orig = part.stars
  part.stars = [6]
  return `序流 stars=[6]（内存原值 ${JSON.stringify(orig)}）`
})
console.log('6★ patch:', patched)
if (!patched.startsWith('序流')) throw new Error('没能把序流临时改成 6★：' + patched)

// 升到 Lv2 才有二层节点；序能直接给足（只动这一跑内存）
await page.evaluate(() => {
  window.__CX__.state.energy = 9999
})
await page.keyboard.press('q')
await sleep(700)
const lv = await page.evaluate(() => document.querySelector('.lo4-status')?.textContent ?? '')
console.log('status:', lv.trim())
if (!/Lv2/.test(lv)) throw new Error('没升到 Lv2，二层点不出来：' + lv)

// 逐个数二层空槽，找到能让「序流」当候选的槽
const d2count = await page.evaluate(() => document.querySelectorAll('.lo4-slot.lo4-d2').length)
console.log('d2 slots:', d2count)
let installed6 = false
for (let i = 0; i < d2count && !installed6; i++) {
  const opened = await page.evaluate((idx) => {
    const el = document.querySelectorAll('.lo4-slot.lo4-d2')[idx]
    if (!el || el.classList.contains('is-filled')) return false
    el.click()
    return true
  }, i)
  if (!opened) continue
  await sleep(350)
  const names = await page.evaluate(() =>
    [...document.querySelectorAll('.lo4-item .lo4-name')].map((x) => (x.textContent ?? '').trim()),
  )
  if (names.includes('序流')) {
    if (!(await clickItem('序流'))) throw new Error('点不到序流')
    await sleep(800)
    installed6 = true
  }
}
if (!installed6) throw new Error('二层空槽里没找到能装「序流」的槽')

// 清掉选中，露出整棵树
await page.keyboard.press('Escape')
await sleep(700)

const tree = await page.evaluate(() =>
  [...document.querySelectorAll('.lo4-slot')].map((el) => ({
    label: (el.querySelector('.lo4-label')?.textContent ?? '').trim(),
    star: Number([...el.classList].find((c) => /^is-star\d+$/.test(c))?.slice(7) ?? 0),
  })),
)
console.log('tree:', JSON.stringify(tree))
const treeStars = new Set(tree.map((x) => x.star))
if (![4, 5, 6].every((s) => treeStars.has(s))) throw new Error('树上没同时出现 4★/5★/6★：' + JSON.stringify(tree))

// 6★ / 5★ 的边确实由 conic-gradient 画出来（不是只加了 class）
const ringProof = await page.evaluate(() => {
  const out = {}
  for (const [n, sel] of [
    [5, '.lo4-slot.is-star5'],
    [6, '.lo4-slot.is-star6'],
  ]) {
    const el = document.querySelector(sel)
    if (!el) continue
    const cs = getComputedStyle(el, '::before')
    out[n] = {
      backgroundImage: cs.backgroundImage.slice(0, 90),
      animationName: cs.animationName,
      animationDuration: cs.animationDuration,
      opacity: cs.opacity,
    }
  }
  return out
})
console.log('ring proof:', JSON.stringify(ringProof))
if (!ringProof[5]?.backgroundImage.includes('conic-gradient')) throw new Error('5★ 没有金色流动边')
if (!ringProof[6]?.backgroundImage.includes('conic-gradient')) throw new Error('6★ 没有四色炫彩边')
if (ringProof[5].animationDuration !== '8s' || ringProof[6].animationDuration !== '12s') throw new Error('流动周期不是 8s / 12s')

// 把 5/6★ 的流动停在能看清的一段（只动这一跑浏览器）
await page.evaluate(() => {
  for (const a of document.getAnimations()) {
    try {
      if (a.animationName === 'n17-star-flow') {
        a.pause()
        a.currentTime = 1200
      }
    } catch {
      /* 忽略 */
    }
  }
})
const sixBox = await page.evaluate(() => {
  const el = document.querySelector('.lo4-slot.is-star6')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
const treeShot = await page.screenshot({ encoding: 'base64' })
writeFileSync(resolve(OUT, 'night-n17-tree.png'), Buffer.from(treeShot, 'base64'))
console.log('shot: night-n17-tree.png')

// 6★ 局部放大（4x），证明四色边真的画出来了
if (!sixBox) throw new Error('截图上找不到 6★ 节点')
const zoom = await browser.newPage()
const pad = 60
const clip = {
  x: Math.max(0, (sixBox.x - pad) * 4),
  y: Math.max(0, (sixBox.y - pad) * 4),
  width: (sixBox.w + pad * 2) * 4,
  height: (sixBox.h + pad * 2) * 4,
}
await zoom.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 })
await zoom.setContent(
  `<style>html,body{margin:0;background:#000}img{display:block;width:6400px;image-rendering:pixelated}</style>
   <img src="data:image/png;base64,${treeShot}">`,
  { waitUntil: 'load' },
)
await sleep(150)
await zoom.screenshot({ path: resolve(OUT, 'night-n17-tree-zoom.png'), clip })
await zoom.close()
console.log('shot: night-n17-tree-zoom.png（6★ 局部 ×4）')

// prefers-reduced-motion：5/6★ 的流动/旋转必须停
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
const rm = await page.evaluate(() => {
  const out = {}
  for (const [n, sel] of [
    [5, '.lo4-slot.is-star5'],
    [6, '.lo4-slot.is-star6'],
  ]) {
    const el = document.querySelector(sel)
    out[n] = el ? getComputedStyle(el, '::before').animationName : null
  }
  return out
})
console.log('reduced-motion ring animation:', JSON.stringify(rm))
if (rm[5] !== 'none' || rm[6] !== 'none') throw new Error('prefers-reduced-motion 下 5/6★ 还在转：' + JSON.stringify(rm))
await page.emulateMediaFeatures([])
await sleep(200)

// ── 3) 压亮前后对照：同一画面，只回滚亮度变量 ─────────────────────
// 先全部暂停，保证两帧的呼吸相位一致，只差亮度变量
await page.evaluate(() => {
  for (const a of document.getAnimations()) {
    try {
      a.pause()
    } catch {
      /* 忽略 */
    }
  }
})
await sleep(150)
const afterShot = await page.screenshot({ encoding: 'base64' })

await page.addStyleTag({
  content: `
    html.n17-old .lo4-layer .is-star1 { --star-aura: 4px; --star-op: .22; --star-burst: 1; --star-burst-op: .62; }
    html.n17-old .lo4-layer .is-star2 { --star-aura: 6px; --star-op: .34; --star-burst: 1.3; --star-burst-op: .7; }
    html.n17-old .lo4-layer .is-star3 { --star-aura: 8px; --star-op: .48; --star-burst: 1.6; --star-burst-op: .8; }
    html.n17-old .lo4-layer .is-star4 { --star-aura: 10px; --star-op: .62; --star-burst: 1.9; --star-burst-op: .9; }
    html.n17-old .lo4-layer .is-star5 { --star-aura: 12px; --star-op: .82; --star-burst: 2.2; --star-burst-op: 1; }
    html.n17-old .lo4-layer .is-star6 { --star-aura: 12px; --star-op: .9; --star-burst: 2.2; --star-burst-op: 1; }
  `,
})
await page.evaluate(() => document.documentElement.classList.add('n17-old'))
await sleep(250)
const beforeShot = await page.screenshot({ encoding: 'base64' })
console.log('dim frames captured')

// 左右拼一张：左 = 压亮前（N15 变量），右 = 压亮后（N17）
const sheet = await browser.newPage()
await sheet.setViewport({ width: 1636, height: 582, deviceScaleFactor: 1 })
await sheet.setContent(
  `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#0b0f12;color:#8a97a3;font:13px/1.4 ui-monospace,Consolas,monospace}
    .wrap{display:flex;gap:12px;padding:8px}
    figure{margin:0}
    img{display:block;width:800px;height:auto;outline:1px solid #2a3036}
    figcaption{padding-top:4px;letter-spacing:.08em}
  </style><div class="wrap">
    <figure><img src="data:image/png;base64,${beforeShot}"><figcaption>压亮前 · N15 亮度变量（星色仍是旧刻度）</figcaption></figure>
    <figure><img src="data:image/png;base64,${afterShot}"><figcaption>压亮后 · N17（光晕 ×0.55 / 爆发 ×0.8）</figcaption></figure>
  </div>`,
  { waitUntil: 'load' },
)
await sleep(200)
await sheet.screenshot({ path: resolve(OUT, 'night-n17-dim.png') })
console.log('shot: night-n17-dim.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
