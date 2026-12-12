// T8.1 截图：模板套用 + 换件试射（重箭弹道）。
//
// 用法（不需要预览服务器）：
//   node scripts/shoot-t81.mjs file:///.../dist/存序无终.html
// 输出：screenshots/T8.1-模板套用.png、screenshots/T8.1-试射-重箭弹道.png

import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url =
  process.argv[2] ?? pathToFileURL(resolve(process.cwd(), 'dist/存序无终.html')).href
const out = resolve(process.cwd(), 'screenshots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(900)

const clickText = async (text) => {
  const r = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const hits = [...document.querySelectorAll('button')]
      .filter((e) => !e.disabled && norm(e.textContent).includes(norm(t)))
      .sort((a, b) => norm(a.textContent).length - norm(b.textContent).length)
    const b = hits[0]
    if (!b) return null
    const q = b.getBoundingClientRect()
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
  }, text)
  if (!r) return false
  await page.mouse.click(r.x, r.y)
  await sleep(700)
  return true
}

await clickText('关卡选择')
await clickText('守序')
await clickText('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(600)

const cv = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
const cellPoint = (cx, cy) => ({
  x: cv.x + ((cx + 0.5) / 24) * cv.w,
  y: cv.y + ((cy + 0.5) / 16) * cv.h,
})

// 把初始塔抬到 Lv3（模板要能长出枝槽），并给足库存
await page.evaluate(() => {
  const s = window.__CX__.state
  s.energy = 8000
  s.towers[0].level = 3
  for (const id of ['proj-pierce', 'launch-twin', 'base-stone', 'tip-pierce', 'shaft-pierce']) {
    s.upgrades.stock[id] = 3
  }
})

// 再放两座同类塔（数字键 1 进放置态，连点两格）
await page.keyboard.press('1')
let placed = 0
for (const [cx, cy] of [
  [4, 2],
  [10, 2],
  [16, 2],
  [6, 8],
  [12, 8],
]) {
  if (placed >= 2) break
  const before = await page.evaluate(() => window.__CX__.state.towers.length)
  const p = cellPoint(cx, cy)
  await page.mouse.click(p.x, p.y)
  await sleep(250)
  const after = await page.evaluate(() => window.__CX__.state.towers.length)
  if (after > before) {
    placed++
    await page.evaluate(() => {
      for (const t of window.__CX__.state.towers) t.level = 3
    })
  }
}
await page.keyboard.press('Escape')
await sleep(300)
// 放置态若已经被清掉，ESC 会打开暂停弹窗 —— 先继续游戏再选塔
if (await page.$('.g-pause')) {
  await clickText('继续游戏')
  await sleep(300)
}

// 选中初始塔 → E 打开升级树
const home = cellPoint(5, 2)
await page.mouse.click(home.x, home.y)
await sleep(300)
if (!(await page.$('.g-popup'))) {
  await page.mouse.click(home.x, home.y)
  await sleep(300)
}
if (await page.$('.g-pause')) {
  await clickText('继续游戏')
  await sleep(300)
}
console.log(
  '点击初始塔后：',
  JSON.stringify(
    await page.evaluate(() => ({
      towers: window.__CX__.state.towers.map((t) => [t.cx, t.cy, t.level]),
      phase: window.__CX__.state.phase,
      popup: document.querySelector('.g-popup')?.querySelector('.g-popup-title')?.textContent ?? null,
      pause: Boolean(document.querySelector('.g-pause')),
    })),
  ),
)
await page.keyboard.press('e')
await sleep(1000)
if (!(await page.$('.lo-layer'))) throw new Error('升级树没打开')

const clickSlot = async (prefix) => {
  const box = await page.evaluate((p) => {
    const el = [...document.querySelectorAll('.lo-slot')].find((e) =>
      (e.getAttribute('title') ?? '').startsWith(p),
    )
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, prefix)
  if (!box) throw new Error(`找不到槽：${prefix}`)
  await page.mouse.click(box.x, box.y)
  await sleep(500)
}

const clickItem = async (name) => {
  const box = await page.evaluate((n) => {
    const el = [...document.querySelectorAll('.lo-item')].find(
      (e) => (e.querySelector('.lo-item-name')?.textContent ?? '').trim() === n,
    )
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, name)
  if (!box) throw new Error(`找不到零件：${name}`)
  await page.mouse.click(box.x, box.y)
  await sleep(600)
}

// 装一条穿透线 + 通用改装（这样模板有内容和枝）
await clickSlot('弹射物')
await clickItem('重箭')
await clickSlot('箭头')
await clickItem('重箭头')
await clickSlot('箭身')
await clickItem('配重杆')
await clickSlot('发射机构')
await clickItem('双弦')
await clickSlot('基座')
await clickItem('石座')

// 存模板 → 套到同类全部
await page.type('.lo-tpl-input', '重箭套')
await clickText('存为模板')
await clickText('套到同类全部')
await sleep(800)

const applied = await page.evaluate(() => {
  const s = window.__CX__.state
  return s.towers.map((t) => t.loadout.projectile)
})
console.log('三座塔的弹射物：', applied.join(' / '))
if (applied.some((x) => x !== 'proj-pierce')) throw new Error('模板没有套到全部同类塔')

await page.screenshot({ path: resolve(out, 'T8.1-模板套用.png') })
console.log('已截图：T8.1-模板套用.png')

// 试射：模板套完会当场打一发（0.1 倍速）；直接取 canvas 像素，避开面板遮罩
await sleep(900)
const shot = await page.$eval('.game-canvas', (c) => c.toDataURL('image/png'))
const b64 = String(shot).split(',')[1]
if (!b64) throw new Error('canvas 截图为空')
writeFileSync(resolve(out, 'T8.1-试射-重箭弹道.png'), Buffer.from(b64, 'base64'))
console.log('已截图：T8.1-试射-重箭弹道.png')

const trial = await page.evaluate(() => {
  const s = window.__CX__.state
  return {
    试射弹: s.projectiles.filter((p) => p.trial).length,
    重箭外观: s.projectiles.filter((p) => p.trial).map((p) => p.visual),
  }
})
console.log('画面里的试射弹：', JSON.stringify(trial))

await browser.close()
