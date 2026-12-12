// N18 · 待选栏星级配色 + 1/2/3★ 拉差 —— 验收截图。
//
// 用法：
//   node scripts/shoot-n18.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n18.mjs file:///D:/.../存序无终.html   # 直接给 file:// URL
//   node scripts/shoot-n18.mjs http://127.0.0.1:5199/        # dev server（改源码后没重新打包时用这个）
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出两张（都在候选栏上，1★/2★/3★/4★/5★ 同屏；动力根的候选刚好五档齐全）：
//   n18-list.png —— 候选栏整条（2x 渲染）
//   n18-zoom.png —— 前几行局部放大（2x 渲染下再裁切，看竖杠/名称/说明的染色）
//
// 同时打印每档实际生效的变量（--star-aura / --star-op / --star-name-b / 描边解析色），
// 让「3★ 每项严格小于 4★」这条不等式可以核对。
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

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  // 2x 渲染：文字边缘更干净，局部裁切就是「2 倍放大」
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

// ── 进游戏 → 开面板 ────────────────────────────────────────────────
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

// 动力根（index 1）：候选里 1/2/3/4/5★ 刚好齐全
const opened = await page.evaluate(() => {
  const el = document.querySelectorAll('.lo4-slot.lo4-d1')[1]
  if (!el) return false
  el.click()
  return true
})
if (!opened) throw new Error('找不到动力根槽')
await page.waitForSelector('.lo4-item', { timeout: 5000 })
await sleep(500)

// 这个根上原本装着 1★「训练皮筋」：先拆掉，让 1★ 行回到未选中的基线（否则它一直走 is-cur 全亮）
const removed = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.lo4-btn')].find((b) => (b.textContent ?? '').includes('拆下这件'))
  if (!btn) return false
  btn.click()
  return true
})
console.log('uninstall power root:', removed)
await sleep(400)

// ── 读候选行：星级 / 竖杠色 / 名称色与滤镜 / 说明滤镜 ─────────────
const readItems = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.lo4-item')].map((el) => {
      const bar = el.querySelector('.lo4-bar')
      const name = el.querySelector('.lo4-name')
      const desc = el.querySelector('.lo4-desc')
      const cost = el.querySelector('.lo4-cost')
      const cs = (n) => (n ? getComputedStyle(n) : null)
      return {
        name: (name?.textContent ?? '').trim(),
        star: Number([...el.classList].find((c) => /^is-star\d+$/.test(c))?.slice(7) ?? 0),
        cur: el.classList.contains('is-cur'),
        barW: bar ? cs(bar).width : null,
        barBg: bar ? cs(bar).backgroundColor : null,
        barImg: bar ? cs(bar).backgroundImage.slice(0, 80) : null,
        nameColor: name ? cs(name).color : null,
        nameFilter: name ? cs(name).filter : null,
        nameClip: name ? cs(name).backgroundClip : null,
        descColor: desc ? cs(desc).color : null,
        descFilter: desc ? cs(desc).filter : null,
        costFilter: cost ? cs(cost).filter : null,
      }
    }),
  )

await page.mouse.move(8, 8) // 别让上一次点按留下的悬停影响基线读数
await sleep(200)
const items = await readItems()
console.log('items:', JSON.stringify(items, null, 1))

const stars = new Set(items.map((x) => x.star))
if (![1, 2, 3, 4, 5].every((s) => stars.has(s))) {
  throw new Error('候选列表没同时露出 1★/2★/3★/4★/5★：' + JSON.stringify(items.map((x) => [x.star, x.name])))
}
for (const it of items) {
  if (!it.cur && it.barW !== '2px') throw new Error(`「${it.name}」未选中时竖杠不是 2px：${it.barW}`)
  if (!it.barBg || it.barBg === 'rgba(0, 0, 0, 0)' || it.barBg === 'rgb(125, 134, 142)') {
    throw new Error(`${it.star}★「${it.name}」的竖杠没染色：${it.barBg}`)
  }
  if (!it.nameColor || it.nameColor === 'rgb(201, 210, 218)') {
    throw new Error(`${it.star}★「${it.name}」的名称没染色：${it.nameColor}`)
  }
  if (it.descColor && (!it.descFilter || it.descFilter === 'none')) {
    throw new Error(`${it.star}★「${it.name}」的说明没压暗：${it.descFilter}`)
  }
}
const four = items.find((x) => x.star === 4)
const five = items.find((x) => x.star === 5)
if (!/rgb\(180, 140, 240\)/.test(four?.barBg ?? '')) throw new Error('4★ 竖杠不是灰紫：' + four?.barBg)
if (!/rgb\(230, 201, 138\)/.test(five?.barBg ?? '')) throw new Error('5★ 竖杠不是淡金：' + five?.barBg)

// ── 星档变量：半径 / 透明度 / 描边亮度 / 名称亮度 ─────────────────
const vars = await page.evaluate(() => {
  const layer = document.querySelector('.lo4-layer')
  const out = {}
  const svg = (n) => {
    const d = document.createElement('i')
    d.className = `is-star${n}`
    d.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;border:1px solid var(--star-edge)'
    layer.appendChild(d)
    const cs = getComputedStyle(d)
    // 先把值读进局部变量再移除探针：getComputedStyle 是活对象，节点一走就读不到了
    const v = {
      aura: cs.getPropertyValue('--star-aura').trim(),
      op: Number(cs.getPropertyValue('--star-op')),
      nameB: Number(cs.getPropertyValue('--star-name-b')),
      edgeB: Number(cs.getPropertyValue('--star-edge-b')),
      edge: cs.borderTopColor,
    }
    d.remove()
    return v
  }
  for (let n = 1; n <= 6; n++) out[n] = svg(n)
  return out
})
console.log('star vars:', JSON.stringify(vars, null, 1))

const lum = (col) => {
  // Chromium 把 color-mix 解析成 color(srgb 0..1 ...) 或 rgb(0..255 ...)
  const norm = col.startsWith('color(srgb')
    ? (col.match(/\d*\.?\d+/g) ?? []).slice(0, 3).map(Number)
    : (col.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => Number(v) / 255)
  const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(norm[0]) + 0.7152 * f(norm[1]) + 0.0722 * f(norm[2])
}
const three = vars[3]
const fourV = vars[4]
const cmp = {
  aura3: parseFloat(three.aura),
  aura4: parseFloat(fourV.aura),
  op3: three.op,
  op4: fourV.op,
  edge3: three.edgeB,
  edge4: fourV.edgeB,
  name3: three.nameB,
  name4: fourV.nameB,
}
console.log('edge resolved:', JSON.stringify({
  l3: lum(three.edge).toFixed(3),
  l4: lum(fourV.edge).toFixed(3),
  c3: three.edge,
  c4: fourV.edge,
}))
console.log('3★ vs 4★:', JSON.stringify(cmp, null, 1))
for (const k of ['aura', 'op', 'edge', 'name']) {
  if (!(cmp[k + '3'] < cmp[k + '4'])) throw new Error(`不等式不成立：3★ ${k}=${cmp[k + '3']} 不小于 4★ ${cmp[k + '4']}`)
}

// 6★ 渐变（候选里没有 6★ 件，放一个隐藏探针验 CSS 真的接上了；验完就删）
const six = await page.evaluate(() => {
  const ul = document.querySelector('.lo4-items')
  if (!ul) return null
  const li = document.createElement('li')
  const row = document.createElement('div')
  row.className = 'lo4-item is-star6'
  row.innerHTML = '<span class="lo4-row"><i class="lo4-bar"></i><span class="lo4-name">探针</span></span>'
  li.appendChild(row)
  ul.appendChild(li)
  const bar = row.querySelector('.lo4-bar')
  const name = row.querySelector('.lo4-name')
  const out = {
    barImg: getComputedStyle(bar).backgroundImage,
    nameImg: getComputedStyle(name).backgroundImage,
    nameClip: getComputedStyle(name).backgroundClip,
    nameColor: getComputedStyle(name).color,
    nameAnim: getComputedStyle(name).animationName,
  }
  li.remove()
  return out
})
console.log('6★ probe:', JSON.stringify(six))
if (!six?.barImg.includes('linear-gradient')) throw new Error('6★ 竖杠不是渐变：' + six?.barImg)
if (!six?.nameImg.includes('linear-gradient')) throw new Error('6★ 名称不是渐变：' + six?.nameImg)
if (six?.nameClip !== 'text') throw new Error('6★ 名称没有 background-clip:text：' + six?.nameClip)
if (six?.nameAnim !== 'none') throw new Error('6★ 渐变文字不该滚动：' + six?.nameAnim)

// 悬停：竖杠 3px + 名称全亮
const rowBox = await page.evaluate(() => {
  const el = document.querySelector('.lo4-item.is-star3')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
if (!rowBox) throw new Error('找不到 3★ 行做悬停验证')
await page.mouse.move(rowBox.x, rowBox.y)
await sleep(220)
const hover = await page.evaluate(() => {
  const el = document.querySelector('.lo4-item.is-star3')
  const bar = el?.querySelector('.lo4-bar')
  const name = el?.querySelector('.lo4-name')
  return {
    barW: bar ? getComputedStyle(bar).width : null,
    nameFilter: name ? getComputedStyle(name).filter : null,
  }
})
console.log('hover(3★):', JSON.stringify(hover))
if (hover.barW !== '3px') throw new Error('悬停时竖杠没加粗到 3px：' + hover.barW)
if (!/saturate\(1\)/.test(hover.nameFilter ?? '')) throw new Error('悬停时名称没提到全亮：' + hover.nameFilter)
await page.mouse.move(8, 8)
await sleep(200)

// ── 截图 ───────────────────────────────────────────────────────────
const listBox = await page.evaluate(() => {
  const el = document.querySelector('.lo4-list')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
})
if (!listBox) throw new Error('找不到候选栏')
await page.screenshot({ path: resolve(OUT, 'n18-list.png'), clip: listBox })
console.log('shot: n18-list.png', JSON.stringify(listBox))

// 局部放大：从 4★ 行顶到 1★ 行底（含 3★/2★），专看 1/2/3 的拉开程度与整行染色
const span = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.lo4-item')]
  const four = rows.find((el) => el.classList.contains('is-star4'))
  const one = rows.find((el) => el.classList.contains('is-star1'))
  if (!four || !one) return null
  const a = four.getBoundingClientRect()
  const b = one.getBoundingClientRect()
  return { top: a.top, bottom: b.bottom }
})
if (!span) throw new Error('找不到 4★ 或 1★ 行做局部放大')
const pad = 8
const zoom = {
  x: Math.round(listBox.x),
  y: Math.floor(span.top - pad),
  width: Math.round(listBox.width),
  height: Math.ceil(span.bottom - span.top + pad * 2),
}
await page.screenshot({ path: resolve(OUT, 'n18-zoom.png'), clip: zoom })
console.log('shot: n18-zoom.png', JSON.stringify(zoom))

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
