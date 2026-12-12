// N23 · 候选栏回归朴素 + 星点 6 颗 + 6★ 环改虚线 —— 验收截图。
//
// 用法：
//   node scripts/shoot-n23.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n23.mjs http://127.0.0.1:5199/        # dev server（改了源码还没构建时用这个）
//
// 出三张：
//   n23-list.png   —— 候选栏：全部行无特效、无灰罩、星点 6 格；1★ 与 2★ 同亮
//   n23-tree.png   —— 树上 4★/5★/6★：环都是虚线，只有数量/大小/颜色/透明度不同
//   n23-zoom6.png  —— 6★ 节点 3 倍放大，看清虚线环与四色
//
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

// 树上一次凑齐 1/4/5/6★：平台 1★、动力 4★、载体 6★ + 动力下挂一颗 5★
const ID = {
  platform1: 'pv2-01', // 三脚支架 1★
  power4: 'pmw7l65tfk5l', // 高压激光束 4★（self 场、base 3 口）
  carrier6: 'pmwdbsbs05ty', // 维度坍缩奇点 6★
  child5: 'pmw7ktxz4yzd', // 等离子体 5★（need 场，接在 4★ 的 self 场后面）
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

const setTower = async ({ platform, power, carrier, child }) => {
  await page.evaluate(
    ({ platform, power, carrier, child }) => {
      const { state } = window.__CX__
      const t = state.towers[0]
      t.assemble = {
        roots: { platform, power, carrier },
        tree: { 'w/0': child },
        slots: {},
      }
      t.level = 4
      state.freezeT = 1e9
      if (Array.isArray(state.waves)) state.waves.length = 0
      if (Array.isArray(state.spawnQueue)) state.spawnQueue.length = 0
    },
    { platform, power, carrier, child },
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

const clipOf = async (sel, pad = 0) => {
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

const clickSlotByText = async (text) => {
  const ok = await page.evaluate((text) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const el = [...document.querySelectorAll('.lo4-slot')].find((n) => norm(n.textContent).includes(norm(text)))
    if (!el) return false
    el.click()
    return true
  }, text)
  if (!ok) throw new Error(`找不到槽：${text}`)
  await sleep(500)
}

await enterGame()
await setTower({
  platform: ID.platform1,
  power: ID.power4,
  carrier: ID.carrier6,
  child: ID.child5,
})
await openPanel()

// ── 1. 树：4★ / 5★ / 6★ 都在，环全是虚线 ────────────────────────
for (const sel of ['.lo4-slot.is-star4', '.lo4-slot.is-star5', '.lo4-slot.is-star6']) {
  if (!(await page.$(sel))) throw new Error(`面板里没有 ${sel} 节点`)
}
const treeClip = await clipOf('.lo4-canvas', 0)
await page.screenshot({ path: resolve(OUT, 'n23-tree.png'), clip: treeClip })
console.log('shot: n23-tree.png', JSON.stringify(treeClip))

// 4★/5★ 环仍是虚线；6★ 三环是 SVG dashed mask
const ringInfo = await page.evaluate(() => {
  const pick = (sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const cs = getComputedStyle(el)
    return { style: cs.borderStyle, width: cs.borderTopWidth, opacity: cs.opacity }
  }
  const irid = [...document.querySelectorAll('.lo4-slot.is-star6 .lo4-irid')].map((el) => {
    const cs = getComputedStyle(el)
    return {
      cls: el.className.split(' ').pop(),
      opacity: cs.opacity,
      mask: (cs.maskImage || cs.webkitMaskImage || '').slice(0, 60),
      size: `${cs.width} x ${cs.height}`,
    }
  })
  return {
    star4: pick('.lo4-slot.is-star4 .lo4-ring'),
    star5: pick('.lo4-slot.is-star5 .lo4-ring'),
    irid,
  }
})
console.log('rings:', JSON.stringify(ringInfo))
for (const k of ['star4', 'star5']) {
  if (ringInfo[k]?.style !== 'dashed') throw new Error(`${k} 环不是虚线：${JSON.stringify(ringInfo[k])}`)
}
if (ringInfo.irid.length !== 3) throw new Error(`6★ 环数量 ${ringInfo.irid.length}，应为 3`)
for (const r of ringInfo.irid) {
  if (!/svg/i.test(r.mask)) throw new Error(`${r.cls} 没有 SVG 虚线 mask：${r.mask}`)
}

// ── 2. 6★ 节点 3 倍放大 ──────────────────────────────────────────
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 3 })
await sleep(300)
const zoomClip = await clipOf('.lo4-slot.is-star6', 50)
await page.screenshot({ path: resolve(OUT, 'n23-zoom6.png'), clip: zoomClip })
console.log('shot: n23-zoom6.png', JSON.stringify(zoomClip), 'dpr=3')
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 })
await sleep(300)

// ── 3. 候选栏：选动力根（4★ 高压激光束）→ 动力根候选含 5★/4★/3★/2★/1★ ──
await clickSlotByText('高压激光束')
await page.waitForSelector('.lo4-items', { timeout: 8000 })
await sleep(500)

const listInfo = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.lo4-item')]
  const nameOf = (sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const cs = getComputedStyle(el)
    return { color: cs.color, filter: cs.filter }
  }
  const barOf = (sel) => {
    const el = document.querySelector(sel)
    return el ? getComputedStyle(el).backgroundColor : null
  }
  return {
    rows: rows.length,
    stars: rows.map((r) => r.className.match(/is-star(\d)/)?.[1]).filter(Boolean),
    pips: rows.map((r) => r.querySelectorAll('.lo4-item-stars i').length),
    poor: document.querySelectorAll('.lo4-item.is-poor').length,
    reason: document.querySelectorAll('.lo4-reason').length,
    fx: rows.map((r) => {
      const cs = getComputedStyle(r)
      return { bg: cs.backgroundImage, anim: cs.animationName }
    }),
    star1Name: nameOf('.lo4-item.is-star1 .lo4-name'),
    star2Name: nameOf('.lo4-item.is-star2 .lo4-name'),
    star1Bar: barOf('.lo4-item.is-star1 .lo4-bar'),
    star2Bar: barOf('.lo4-item.is-star2 .lo4-bar'),
    star5Bg: document.querySelector('.lo4-item.is-star5') ? getComputedStyle(document.querySelector('.lo4-item.is-star5')).backgroundImage : null,
  }
})
console.log('list:', JSON.stringify(listInfo, null, 1))
if (listInfo.rows === 0) throw new Error('候选列表为空')
if (listInfo.poor !== 0) throw new Error(`候选行仍有灰罩：${listInfo.poor}`)
if (listInfo.reason !== 0) throw new Error(`候选行仍有 lo4-reason：${listInfo.reason}`)
if (listInfo.pips.some((n) => n !== 6)) throw new Error(`星点不是 6 格：${listInfo.pips}`)
for (const f of listInfo.fx) {
  // 允许 is-cur 的序青浅底（选中态，所有星级同构）；星级专属的金色扫光 / 四色 conic 一律不许有
  if (/conic|100deg/.test(f.bg)) throw new Error(`候选行还有星级背景特效：${f.bg.slice(0, 60)}`)
  if (/sheen|star6|n20/.test(f.anim)) throw new Error(`候选行还有星级动画特效：${f.anim}`)
}
if (!listInfo.star1Name || !listInfo.star2Name) throw new Error('候选里缺 1★ 或 2★ 行，没法比较亮度')
if (listInfo.star1Name.color !== listInfo.star2Name.color) throw new Error(`1★/2★ 名称颜色不同：${listInfo.star1Name.color} / ${listInfo.star2Name.color}`)
if (listInfo.star1Name.filter !== listInfo.star2Name.filter) throw new Error(`1★/2★ 名称亮度不同：${listInfo.star1Name.filter} / ${listInfo.star2Name.filter}`)
if (listInfo.star1Bar !== listInfo.star2Bar) throw new Error(`1★/2★ 竖杠颜色不同：${listInfo.star1Bar} / ${listInfo.star2Bar}`)

const listClip = await clipOf('.lo4-list', 0)
await page.screenshot({ path: resolve(OUT, 'n23-list.png'), clip: listClip })
console.log('shot: n23-list.png', JSON.stringify(listClip))

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
