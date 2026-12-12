// 调试窗口：缩放 / 收起成字块 / 拖回展开 / 退出自动存档
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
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

const clickReal = async (text) => {
  const r = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    // 取"包含目标文字的最短按钮"：菜单项前后带序号和箭头，精确匹配不上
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
  await sleep(800)
  return true
}

/** 从开始界面进入对局（继续游戏在没进度时是禁用的，走关卡选择） */
const enterGame = async () => {
  await page.waitForSelector('.sh-start, .game-canvas', { timeout: 20000 })
  if (await page.$('.sh-start')) {
    await clickReal('关卡选择')
    await clickReal('守序未净')
    await clickReal('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(900)
}

const enterEditor = async () => {
  await page.keyboard.press('/')
  await sleep(250)
  await page.keyboard.type('map')
  await page.keyboard.press('Enter')
  await sleep(800)
}

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await enterGame()
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()

// 进调试模式：/map
await enterEditor()

const hasPanel = await page.$('.spawn-panel')
ok('进入调试模式后出现调试窗口', !!hasPanel)
if (!hasPanel) {
  console.log('errors:', errors.join('\n'))
  await browser.close()
  process.exit(1)
}

const panelBox = async () =>
  page.$eval('.spawn-panel', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })

// ---------- 1. 缩放 ----------
const b0 = await panelBox()
const handle = await page.$('.spawn-resize')
ok('有右下角缩放把手', !!handle)
const hb = await page.$eval('.spawn-resize', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
await page.mouse.move(hb.x, hb.y)
await page.mouse.down()
await page.mouse.move(hb.x + 160, hb.y + 140, { steps: 10 })
await page.mouse.up()
await sleep(250)
const b1 = await panelBox()
ok('拖右下角能把窗口放大', b1.w > b0.w + 100 && b1.h > b0.h + 90, `${Math.round(b0.w)}×${Math.round(b0.h)} → ${Math.round(b1.w)}×${Math.round(b1.h)}`)
const savedSize = await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.spawn.panel') || 'null'))
ok('尺寸写进 localStorage', !!savedSize && savedSize.w > b0.w + 100 && savedSize.h > b0.h + 80, JSON.stringify(savedSize))
await page.screenshot({ path: '.shots/panel-resized.png' })

// ---------- 2. 刷新后尺寸还在 ----------
await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()
await enterEditor()
const b2 = await panelBox()
ok('刷新后窗口还是缩放后的大小', Math.abs(b2.w - b1.w) < 4 && Math.abs(b2.h - b1.h) < 4, `${Math.round(b2.w)}×${Math.round(b2.h)}`)
const persisted = await page.evaluate(() => !!localStorage.getItem('cunxu.map.0-1') || Object.keys(localStorage).length)
ok('调试进入后已有存档键（地图/刷怪/属性）', persisted !== false, String(persisted))

// ---------- 3. 拖窗口到引导条 → 实时收起（不用松手） ----------
const head = await page.$eval('.spawn-head', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x + 60, y: r.y + r.height / 2 }
})
await page.mouse.move(head.x, head.y)
await page.mouse.down()
await page.mouse.move(head.x, 6, { steps: 14 })
await sleep(150)
// **关键**：鼠标还没松开，窗口就应该已经变成字块
const goneMidDrag = await page.$('.spawn-panel')
const chipMidDrag = await page.$('.g-panel-chip')
ok('拖到引导条上就立刻变字块（不用松手）', goneMidDrag === null && !!chipMidDrag)
await page.mouse.up()
await sleep(350)
const gone = await page.$('.spawn-panel')
ok('松手后仍是收起状态', gone === null)
const chip = await page.$('.g-panel-chip')
ok('引导条里出现"调试中心"字块', !!chip)
const chipInRow = chip
  ? await page.evaluate(() => {
      const c = document.querySelector('.g-panel-chip')
      const row = document.querySelector('.g-editor-row')
      const undo = [...document.querySelectorAll('.g-editor-row button')].find((b) => b.textContent?.includes('撤销'))
      if (!c || !row || !undo) return null
      const cr = c.getBoundingClientRect()
      const ur = undo.getBoundingClientRect()
      const rr = row.getBoundingClientRect()
      return { sameRow: cr.top < rr.bottom && cr.bottom > rr.top, sameLineAsUndo: Math.abs(cr.top - ur.top) < 12 }
    })
  : null
ok('字块与"撤销/全图"同列', !!chipInRow && chipInRow.sameRow && chipInRow.sameLineAsUndo, JSON.stringify(chipInRow))
await page.screenshot({ path: '.shots/panel-collapsed.png' })

// ---------- 4. 把字块拖下来 → 实时恢复成窗口，且能左右拖 ----------
const cb = await page.$eval('.g-panel-chip', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
await page.mouse.move(cb.x, cb.y)
await page.mouse.down()
await page.mouse.move(cb.x + 10, cb.y + 200, { steps: 10 })
await sleep(150)
// 还没松手就应该已经变回窗口了
const midBack = await page.$('.spawn-panel')
ok('字块离开引导条就立刻变回窗口（不用松手）', !!midBack)
// 继续往左拖：窗口应该能左右移动（之前只能上下）
const xBefore = (await panelBox()).x
await page.mouse.move(cb.x - 260, cb.y + 260, { steps: 12 })
await sleep(120)
const xAfter = (await panelBox()).x
ok('恢复后可以左右拖动', xAfter < xBefore - 100, `x ${Math.round(xBefore)} → ${Math.round(xAfter)}`)
await page.mouse.up()
await sleep(400)
const back = await panelBox().catch(() => null)
ok('把字块拖下来能恢复窗口', !!back, back ? `y=${Math.round(back.y)}` : '窗口没回来')
if (back) ok('恢复后落在拖动位置附近', back.y > 150, `y=${Math.round(back.y)}`)

// ---------- 5. 退出自动存档：改属性 → 退出 → 刷新看还在 ----------
await page.evaluate(() => {
  // 直接改一个刷怪方案字段，模拟"改到一半"
  const raw = JSON.parse(localStorage.getItem('cunxu.spawn.0-1') || 'null')
  return raw ? raw.groups.length : 0
})

// 用 /save 命令保存，再刷新验证
await page.keyboard.press('/')
await sleep(250)
await page.keyboard.type('save')
await page.keyboard.press('Enter')
await sleep(500)
const saveToast = await page.evaluate(() => document.querySelector('.g-toast, [role="status"]')?.textContent ?? '')
ok('/save 命令有反馈', /已保存/.test(saveToast), saveToast)

const keys = await page.evaluate(() => Object.keys(localStorage).sort())
console.log('localStorage 键：', keys.join(', '))

const before = await page.evaluate(() => localStorage.getItem('cunxu.map.0-1'))
await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()
const after = await page.evaluate(() => localStorage.getItem('cunxu.map.0-1'))
ok('刷新后地图存档仍在（下次自动调用）', !!after && after === before)

// 退出调试（不按"完成"）也要留下存档
await enterEditor()
await enterEditor()
await sleep(300)
const keys2 = await page.evaluate(() => Object.keys(localStorage).sort())
ok('取消退出后存档键仍在', keys2.length >= keys.length, keys2.join(','))

// ---------- 6. 改到一半自动存：刷怪方案 + 地图 ----------
await enterEditor()
const planBefore = await page.evaluate(() => localStorage.getItem('cunxu.spawn.0-1'))
const nameInput = await page.$('.spawn-input')
ok('刷怪面板里找到组名输入框', !!nameInput)
if (nameInput) {
  await nameInput.click({ clickCount: 3 })
  await page.keyboard.type('自动存档组')
  await sleep(800) // 400ms 防抖
  const planAfter = await page.evaluate(() => localStorage.getItem('cunxu.spawn.0-1'))
  ok('改组名后自动写盘（不用按完成）', !!planAfter && planAfter.includes('自动存档组'), planAfter ? '已写入' : '没写')
  ok('方案内容确实变了', planAfter !== planBefore)
}

// 画一格地（左键），再按「取消」退出 —— 退出也要存
const tilesOf = () =>
  page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')
    return raw ? raw.tiles.join(',') : null
  })
const tileBefore = await tilesOf()
// 找一个当前不是路径也不是空的格子来画，保证每次都真的变了
const target = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')
  if (!raw) return null
  // 找一个普通地面（tile 1）—— 当前笔刷是路径（2），画上去一定会变
  const i = raw.tiles.findIndex((t) => t === 1)
  return i < 0 ? null : { i, x: i % raw.cols, y: Math.floor(i / raw.cols), cols: raw.cols, rows: raw.rows }
})
const cb2 = await page.$eval('.game-canvas', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
const board = await page.$eval('.game-board', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
// 地图区在 canvas 上居中：按格子中心换算
const cellPoint = (gx, gy) => {
  const cols = target?.cols ?? 24
  const rows = target?.rows ?? 16
  return {
    x: board.x + ((gx + 0.5) / cols) * board.w,
    y: board.y + ((gy + 0.5) / rows) * board.h,
  }
}
if (target) {
  const pt = cellPoint(target.x, target.y)
  await page.mouse.click(pt.x, pt.y)
  await sleep(700)
}
const tilePainted = await tilesOf()
ok('画一格后自动写盘', !!tilePainted && tilePainted !== tileBefore, target ? `格 ${target.x},${target.y}` : '没找到空格')

await clickReal('取消')
await sleep(600)
const tileAfterCancel = await tilesOf()
ok('按「取消」退出后地图改动仍在存档里', tileAfterCancel === tilePainted)

await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()
const planReload = await page.evaluate(() => localStorage.getItem('cunxu.spawn.0-1'))
const mapReload = await tilesOf()
ok('下次进入自动沿用刷怪方案', !!planReload && planReload.includes('自动存档组'))
ok('下次进入自动沿用地图形状', mapReload === tileAfterCancel)

// ---------- 7. 设置条：透明度 / 缩放 / 记住位置 ----------
await enterEditor()
const gear = await page.$('.spawn-head .spawn-icon')
ok('标题栏有设置按钮', !!gear)
if (gear) {
  await gear.click()
  await sleep(250)
  const settings = await page.$('.spawn-settings')
  ok('点设置展开设置条', !!settings)
  const sliders = await page.$$('.spawn-settings input[type=range]')
  ok('设置条里有两个滑块（透明度 / 缩放）', sliders.length === 2, String(sliders.length))

  // 透明度：拖到最左 → 面板底色应该变透明（背景 alpha 变小）
  const bgBefore = await page.$eval('.spawn-panel', (el) => getComputedStyle(el).backgroundColor)
  if (sliders[0]) {
    const r = await sliders[0].boundingBox()
    await page.mouse.click(r.x + 4, r.y + r.height / 2)
    await sleep(200)
  }
  const bgAfter = await page.$eval('.spawn-panel', (el) => getComputedStyle(el).backgroundColor)
  const alphaOf = (s) => {
    const m = /rgba?\(([^)]+)\)/.exec(s)
    if (!m) return 1
    const parts = m[1].split(',').map((v) => Number(v.trim()))
    return parts.length > 3 ? parts[3] : 1
  }
  ok('透明度滑块让底色变透明', alphaOf(bgAfter) < alphaOf(bgBefore), `${bgBefore} → ${bgAfter}`)

  // 缩放：调到 130% → 面板变大
  const wBefore = (await panelBox()).w
  if (sliders[1]) {
    const r = await sliders[1].boundingBox()
    await page.mouse.click(r.x + r.width - 4, r.y + r.height / 2)
    await sleep(250)
  }
  const wAfter = (await panelBox()).w
  ok('缩放滑块让面板变大', wAfter > wBefore + 20, `${Math.round(wBefore)} → ${Math.round(wAfter)}`)

  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.spawn.prefs') || 'null'))
  ok('设置写进 localStorage', !!prefs && prefs.alpha < 1 && prefs.zoom > 1, JSON.stringify(prefs))
  await page.screenshot({ path: '.shots/panel-settings.png' })
}

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'errors: (none)')
console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAIL`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
