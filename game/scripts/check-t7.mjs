// T7 生长面板验收：HUD 不被糊 / 列表不顶头 / 点右侧不退出 / 0.1 倍速 / 连线不钻进框 / 音效在响
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let fails = 0
const ok = (name, pass, extra = '') => {
  if (!pass) fails++
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${extra ? ' · ' + extra : ''}`)
}

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})

// 数 AudioContext 的节点创建次数：音效真的被触发才会计数
await page.evaluateOnNewDocument(() => {
  window.__SFX__ = { osc: 0, noise: 0 }
  const o = AudioContext.prototype.createOscillator
  AudioContext.prototype.createOscillator = function (...a) {
    window.__SFX__.osc++
    return o.apply(this, a)
  }
  const n = AudioContext.prototype.createBufferSource
  AudioContext.prototype.createBufferSource = function (...a) {
    window.__SFX__.noise++
    return n.apply(this, a)
  }
})

const clickReal = async (text) => {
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

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(900)
await clickReal('关卡选择')
await clickReal('守序')
await clickReal('开始')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
// T10.2：进关默认冻结等部署，先按「部署完毕」世界才走
await sleep(600)
{
  const deployBtn = await page.$('.g-hud-deploy')
  if (deployBtn) { await deployBtn.click(); await sleep(400) }
  else { try { await clickText('部署完毕'); await sleep(400) } catch {} }
}
await sleep(800)

const sfxMenu = await page.evaluate(() => ({ ...window.__SFX__ }))
ok('界面点击有音效（创建了 Audio 节点）', sfxMenu.osc + sfxMenu.noise > 0, JSON.stringify(sfxMenu))

// 选中已有的塔，按 E 打开生长面板
const tower = await page.evaluate(() => {
  const t = window.__CX__.state.towers[0]
  return { cx: t.cx, cy: t.cy }
})
const cv = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
await page.mouse.click(cv.x + ((tower.cx + 0.5) / 24) * cv.w, cv.y + ((tower.cy + 0.5) / 16) * cv.h)
await sleep(300)
await page.keyboard.press('e')
await sleep(900)
ok('E 能打开生长面板', (await page.$('.lo4-layer')) !== null)

// 量 1 秒的时间推进
const t1 = await page.evaluate(() => window.__CX__.state.time)
await sleep(1000)
const t2 = await page.evaluate(() => window.__CX__.state.time)
const dt = t2 - t1
ok('面板开着时是 0.1 倍速（不是暂停）', dt > 0.05 && dt < 0.16, `1s → ${dt.toFixed(3)}s`)

const geo = await page.evaluate(() => {
  const r = (sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const b = el.getBoundingClientRect()
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }
  }
  return { layer: r('.lo4-layer'), hud: r('.game-hud'), list: r('.lo4-list') }
})
const vp = await page.evaluate(() => {
  const b = document.querySelector('.lo4-layer').getBoundingClientRect()
  return {
    vw: innerWidth,
    vh: innerHeight,
    x: Math.round(b.x),
    y: Math.round(b.y),
    w: Math.round(b.width),
    h: Math.round(b.height),
    close: document.querySelector('.lo4-close') !== null,
  }
})
ok(
  '升级页完全覆盖界面、且无 × 控件',
  vp.x <= 1 && vp.y <= 1 && vp.w >= vp.vw - 2 && vp.h >= vp.vh - 2 && !vp.close,
  `layer=${vp.x},${vp.y} ${vp.w}x${vp.h} vp=${vp.vw}x${vp.vh} close=${vp.close}`,
)

// 点右侧空白 / 底部：不该退出
for (const [x, y] of [
  [1250, 500],
  [1420, 700],
  [800, 970],
]) {
  await page.mouse.click(x, y)
  await sleep(180)
}
ok('点偏右/底部空白不会退出面板', (await page.$('.lo4-layer')) !== null)

// 点槽位叫出列表
const slot = await page.$eval('.lo4-slot', (el) => {
  const b = el.getBoundingClientRect()
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
})
await page.mouse.click(slot.x, slot.y)
await sleep(700)
const listBox = await page.$eval('.lo4-list', (el) => {
  const b = el.getBoundingClientRect()
  return { y: Math.round(b.y), h: Math.round(b.height) }
})
ok('物品列表不顶到最上（让出引导条）', listBox.y > geo.hud.y + geo.hud.h, `list.y=${listBox.y}`)

// 连线端点不许落在方框内部
const leaks = await page.evaluate(() => {
  const svg = document.querySelector('.lo4-svg')
  if (!svg) return null
  const ctm = svg.getScreenCTM()
  const pt = svg.createSVGPoint()
  const at = (x, y) => {
    pt.x = x
    pt.y = y
    const p = pt.matrixTransform(ctm)
    return { x: p.x, y: p.y }
  }
  const boxes = [...document.querySelectorAll('.lo4-slot, .lo4-tower')]
    .filter((el) => el.getBoundingClientRect().width > 0)
    .map((el) => {
      const b = el.getBoundingClientRect()
      return { name: (el.textContent ?? '').trim().slice(0, 6), x0: b.x, y0: b.y, x1: b.right, y1: b.bottom }
    })
  const bad = []
  for (const line of document.querySelectorAll('.lo4-link')) {
    const a = at(Number(line.getAttribute('x1')), Number(line.getAttribute('y1')))
    const b = at(Number(line.getAttribute('x2')), Number(line.getAttribute('y2')))
    for (const box of boxes) {
      const inside = (p) => p.x > box.x0 + 1.6 && p.x < box.x1 - 1.6 && p.y > box.y0 + 1.6 && p.y < box.y1 - 1.6
      if (inside(a)) bad.push(`起点钻进「${box.name}」`)
      if (inside(b)) bad.push(`终点钻进「${box.name}」`)
    }
  }
  return bad
})
ok('连线端点贴在框边、不钻进方框', leaks !== null && leaks.length === 0, leaks ? leaks.slice(0, 3).join(' / ') : '没找到连线')

// 音效：面板里换零件 / 生长也会响
const sfxPanel = await page.evaluate(() => ({ ...window.__SFX__ }))
ok('面板里继续有音效活动', sfxPanel.osc + sfxPanel.noise > sfxMenu.osc + sfxMenu.noise, `${sfxMenu.osc + sfxMenu.noise} → ${sfxPanel.osc + sfxPanel.noise}`)

await page.screenshot({ path: resolve(out, 't7-panel.png') })
// 第一下 ESC 只收物品列表，第二下才关树（层级顺序是有意的）
await page.keyboard.press('Escape')
await sleep(350)
const listGone = await page.evaluate(() => !document.querySelector('.lo4-list.is-open'))
ok('ESC 先收物品列表', listGone)
await page.keyboard.press('Escape')
await sleep(500)
ok('再按 ESC 关面板', (await page.$('.lo4-layer')) === null)
const speedBack = await page.evaluate(() => {
  const t = window.__CX__.state.time
  return t
})
await sleep(600)
const after = await page.evaluate(() => window.__CX__.state.time)
ok('关掉面板回到原倍速', after - speedBack > 0.3, `0.6s → ${(after - speedBack).toFixed(2)}s`)

if (errors.length) {
  console.log('--- 控制台 ---')
  console.log(errors.slice(0, 8).join('\n'))
}
console.log(fails === 0 ? '全部通过' : `${fails} 项失败`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
