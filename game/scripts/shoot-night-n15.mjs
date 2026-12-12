// N15 · 星级系统还原并强化 —— 验收截图。
//
// 用法：
//   node scripts/shoot-night-n15.mjs                                   # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-night-n15.mjs file:///D:/.../存序无终.html      # 直接给 file:// URL
//   node scripts/shoot-night-n15.mjs http://127.0.0.1:5199/            # 也可以给 dev server
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出三张：
//   night-n15-cards.png   —— 动力根候选列表：同屏 1★ / 3★ / 5★ 的 ◆ 档位
//   night-n15-tree.png    —— 树上同时有 1★ / 3★ / 5★ 节点（左下角小方点 / 描边亮度 / 刻度环）
//   night-n15-install.png —— 5★ 装进动力根的瞬间（爆发半径 ×2.2）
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
    const roots = [...document.querySelectorAll('.lo4-slot.lo4-d1')]
    if (!roots[idx]) return false
    roots[idx].click()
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
      pips: el.querySelectorAll('.lo4-item-stars i').length,
      lit: el.querySelectorAll('.lo4-item-stars i.is-on').length,
    })),
  )
const readRoots = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.lo4-slot.lo4-d1')].map((el) => ({
      name: (el.querySelector('.lo4-label')?.textContent ?? '').trim(),
      star: Number([...el.classList].find((c) => /^is-star\d+$/.test(c))?.slice(7) ?? 0),
      dots: el.querySelectorAll('.lo4-node-stars i').length,
      rings: el.querySelectorAll('.lo4-ring').length,
      tip: el.querySelectorAll('.lo4-tip-mark').length,
    })),
  )

// ── 1) 候选卡片：动力根能同时看到 1★ / 3★ / 5★ ─────────────────
if (!(await clickRoot(1))) throw new Error('找不到动力根槽')
await page.waitForSelector('.lo4-item', { timeout: 5000 })
await sleep(450)
const items = await readItems()
console.log('cards:', JSON.stringify(items))
const stars = new Set(items.map((x) => x.star))
if (![1, 3, 5].every((s) => stars.has(s))) throw new Error('候选列表没同时露出 1★/3★/5★：' + JSON.stringify(items))
if (items.some((x) => x.pips !== 5 || x.lit !== x.star)) throw new Error('卡片星级点不是 5 格 / 实心数对不上：' + JSON.stringify(items))
await page.screenshot({ path: resolve(OUT, 'night-n15-cards.png') })
console.log('shot: night-n15-cards.png')

// ── 2) 树上放 5★ / 3★（平台根保持默认 1★）────────────────────
if (!(await clickItem('磁轨加速器'))) throw new Error('动力根候选里没有磁轨加速器')
await sleep(700)
if (!(await clickRoot(2))) throw new Error('找不到载体根槽')
if (!(await clickItem('燃油罐'))) throw new Error('载体根候选里没有燃油罐')
await sleep(700)
await page.keyboard.press('Escape') // 清掉选中，露出整棵树
await sleep(600)
const roots = await readRoots()
console.log('roots:', JSON.stringify(roots))
const rootStars = new Set(roots.map((x) => x.star))
if (![1, 3, 5].every((s) => rootStars.has(s))) throw new Error('树上没同时出现 1★/3★/5★：' + JSON.stringify(roots))
if (roots.some((x) => x.dots !== x.star)) throw new Error('节点小方点数量与星级对不上：' + JSON.stringify(roots))
const five = roots.find((x) => x.star === 5)
if (!five || five.rings !== 2 || five.tip !== 1) throw new Error('5★ 没有双刻度环 / 左上角标：' + JSON.stringify(roots))
await page.screenshot({ path: resolve(OUT, 'night-n15-tree.png') })
console.log('shot: night-n15-tree.png')

// ── 3) 安装瞬间：5★ 的爆发半径 ×2.2 ───────────────────────────
// 让 is-just 多留一会儿（只改这一跑浏览器里的计时器，不动成品），再把 5★ 重装一次。
await page.evaluate(() => {
  const orig = window.setTimeout
  window.setTimeout = function (fn, ms, ...rest) {
    return orig(fn, ms === 260 ? 4000 : ms, ...rest)
  }
})
if (!(await clickRoot(1))) throw new Error('复选动力根失败')
await page.waitForSelector('.lo4-item', { timeout: 5000 })
if (!(await clickItem('磁轨加速器'))) throw new Error('复装磁轨加速器失败')
await page.waitForFunction(() => !!document.querySelector('.lo4-slot.is-just'), { polling: 'raf', timeout: 2000 })
// 暂停 CSS 动画并把爆发定在中段：截图不靠运气抢 260ms。
const frozen = await page.evaluate(() => {
  const el = document.querySelector('.lo4-slot.is-just')
  if (!el) return 0
  let n = 0
  for (const a of el.getAnimations({ subtree: true })) {
    if (!/lo4-(burst|flash|just2)/.test(a.animationName ?? '')) continue
    try {
      a.pause()
      a.currentTime = a.animationName === 'lo4-burst' ? 130 : 150
      n++
    } catch {
      /* 某些浏览器不给改，忽略 */
    }
  }
  return n
})
console.log('frozen animations:', frozen)
if (frozen === 0) throw new Error('没抓到 is-just 的爆发动画')
await page.screenshot({ path: resolve(OUT, 'night-n15-install.png') })
console.log('shot: night-n15-install.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
