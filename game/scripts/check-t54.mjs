// T5.4 的 UI 验收：放置态红色 / 输入框不自动补全 / 时间条无读秒 / 倍速 10x / 设置自动记忆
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
  await sleep(400)
  return true
}

const enterGame = async () => {
  await page.waitForSelector('.sh-start, .game-canvas', { timeout: 20000 })
  if (await page.$('.sh-start')) {
    await clickReal('关卡选择')
    await clickReal('守序未净')
    await clickReal('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(800)
}

/** 跑一条命令（先确保命令条是关着的） */
const runCmd = async (cmd) => {
  await page.keyboard.press('Escape')
  await sleep(200)
  await page.keyboard.press('/')
  await sleep(250)
  await page.keyboard.type(cmd)
  await page.keyboard.press('Enter')
  await sleep(400)
  return page.evaluate(() => document.querySelector('.g-cmd')?.textContent ?? '')
}

/** 进调试模式 */
const enterEditor = async () => {
  await runCmd('map')
  return !!(await page.$('.spawn-panel'))
}

const speedFieldValue = () =>
  page.evaluate(() => {
    const inputs = [...document.querySelectorAll('.spawn-panel input[type="text"]')]
    const t = inputs.find((i) => (i.title || '').includes('移速'))
    return t ? t.value : null
  })

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await enterGame()
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()

// ---------- 1. 时间条：没有读秒 + 播放头平滑 ----------
const clock = await page.evaluate(() => {
  const c = document.querySelector('.g-hud-clock')
  return c ? c.textContent : null
})
ok('时间条上没有读秒（mm:ss）', clock === null, String(clock))
const playhead = await page.evaluate(() => {
  const el = document.querySelector('.g-hud-playhead')
  if (!el) return null
  const cs = getComputedStyle(el)
  return { transition: cs.transitionProperty, dur: cs.transitionDuration }
})
ok('播放头有过渡（移动平滑）', !!playhead && playhead.transition.includes('left'), JSON.stringify(playhead))
const phaseNames = await page.evaluate(() =>
  [...document.querySelectorAll('.g-hud-tide-meta .g-hud-phase')].map((e) => e.textContent),
)
ok('时间条显示相位名（无"退潮"段）', phaseNames.length === 1 && phaseNames[0] !== '退潮', phaseNames.join('|'))

// ---------- 2. 倍速命令最高 10x ----------
const log1 = await runCmd('speed 10')
ok('/speed 10 被接受', /速度 ×10/.test(log1), log1.slice(-40))
const log2 = await runCmd('speed 99')
ok('/speed 99 被夹到 10', /速度 ×10/.test(log2), log2.slice(-40))
await runCmd('speed 1')

// ---------- 3. 调试中心：输入框不自动补全 / 无"已改"按钮 ----------
const inEditor = await enterEditor()
ok('进入调试模式', inEditor)
if (inEditor) {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.spawn-tabs button')].find((b) => b.textContent?.includes('属性'))
    btn?.click()
  })
  await sleep(400)
  const found = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('.spawn-panel input[type="text"]')]
    const el = inputs.find((i) => (i.title || '').includes('移速'))
    return el ? { title: el.title, value: el.value } : null
  })
  ok('找到移速输入框', !!found, found ? found.title : '没找到')
  if (found) {
    const handle = await page.evaluateHandle(() => {
      const inputs = [...document.querySelectorAll('.spawn-panel input[type="text"]')]
      return inputs.find((i) => (i.title || '').includes('移速'))
    })
    const el = handle.asElement()
    await el.click({ clickCount: 3 })
    await page.keyboard.type('0')
    await sleep(250)
    const v0 = await speedFieldValue()
    ok('输入 "0" 不会被自动补成 "0.1"', v0 === '0', String(v0))
    await page.keyboard.type('.')
    await sleep(200)
    const v1 = await speedFieldValue()
    ok('输入 "0." 保持原样（能接着打 0.5）', v1 === '0.', String(v1))
    await page.keyboard.type('5')
    await sleep(200)
    await page.keyboard.press('Enter')
    await sleep(500)
    const v2 = await speedFieldValue()
    ok('提交后显示 0.5', v2 === '0.5', String(v2))
    await page.screenshot({ path: '.shots/t54-numfield.png' })
  }
  const hasModified = await page.evaluate(() =>
    [...document.querySelectorAll('.spawn-panel button')].some((b) => b.textContent?.trim() === '已改'),
  )
  ok('调试中心没有"已改"按钮', !hasModified)

  // 设置条：透明度 / 缩放 → 记住
  const gear = await page.$('.spawn-head .spawn-icon')
  if (gear) {
    await gear.click()
    await sleep(300)
    const sliders = await page.$$('.spawn-settings input[type=range]')
    ok('设置条有两个滑块', sliders.length === 2, String(sliders.length))
    if (sliders[0]) {
      const r = await sliders[0].boundingBox()
      await page.mouse.click(r.x + 4, r.y + r.height / 2)
      await sleep(200)
    }
    if (sliders[1]) {
      const r = await sliders[1].boundingBox()
      await page.mouse.click(r.x + r.width - 4, r.y + r.height / 2)
      await sleep(500)
    }
  }
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.spawn.prefs') || 'null'))
  ok('透明度/缩放已记住', !!prefs && prefs.alpha < 1 && prefs.zoom > 1, JSON.stringify(prefs))
}

// ---------- 4. 刷新后自动导入 ----------
await page.reload({ waitUntil: 'domcontentloaded' })
await enterGame()
await enterEditor()
const restored = await page.evaluate(() => {
  const el = document.querySelector('.spawn-panel')
  if (!el) return null
  const cs = getComputedStyle(el)
  return { bg: cs.backgroundColor, transform: cs.transform }
})
ok('刷新后透明度自动导入', !!restored && restored.bg.includes('rgba'), restored ? restored.bg : 'no panel')
ok('刷新后缩放自动导入', !!restored && restored.transform !== 'none', restored ? restored.transform : '-')

// ---------- 5. 序能不足：不退出放置 + 红色 ----------
await runCmd('map') // 退出调试模式，回到对局
await sleep(300)
await runCmd('energy 0')
await page.keyboard.press('Escape')
await sleep(300)
await clickReal('弹射塔')
const isPlacing = await page.evaluate(() => !!document.querySelector('.tower-item.is-on'))
ok('进入放置态', isPlacing)
const poor = await page.evaluate(() => {
  const items = [...document.querySelectorAll('.tower-item')]
  const p = items.find((i) => i.classList.contains('is-poor'))
  if (!p) return null
  const svg = p.querySelector('svg')
  const stroke = svg ? svg.querySelector('path')?.getAttribute('stroke') : null
  return { stroke, cls: p.className }
})
ok('序能不足的塔显示为红色', !!poor && poor.stroke === '#c2415e', JSON.stringify(poor))
await page.screenshot({ path: '.shots/t54-poor-tower.png' })

const board = await page.$eval('.game-board', (el) => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
})
await page.mouse.click(board.x + board.w * 0.4, board.y + board.h * 0.5)
await sleep(500)
const stillPlacing = await page.evaluate(() => !!document.querySelector('.tower-item.is-on'))
ok('序能不足点下去仍然留在放置态', stillPlacing)

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'errors: (none)')
console.log(fails === 0 ? '\nALL OK' : `\n${fails} FAIL`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
