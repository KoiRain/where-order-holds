// N04 装配面板验收截图：树展开 / 选中节点 / 附槽为空。
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
// 用法：node scripts/shoot-night-loadout.mjs [url]
// 默认打 dev server：http://127.0.0.1:5199/
//
// 说明：开局只有三根空槽，树展不开。脚本用调试口的 godLevelIgnore 放开
// 层数门槛（等价于游戏内 /god on），再按正常点击把零件装上去；不改任何数据。
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.argv[2] ?? 'http://127.0.0.1:5199/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})

const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[console] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const clickText = async (text) => {
  const hit = await page.evaluate((t) => {
    const norm = (x) => (x ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
      norm(el.textContent).includes(norm(t)),
    )
    if (!b) return false
    b.click()
    return true
  }, text)
  await sleep(360)
  return hit
}

const canvasBox = () =>
  page.$eval('.game-canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })

/** 面板里点第 i 个节点，再点候选列表第一件 */
const installFirst = async (selector, index = 0) => {
  const info = await page.evaluate(
    (sel, i) => {
      const el = document.querySelectorAll(sel)[i]
      if (!el) return null
      const rect = el.getBoundingClientRect()
      el.click()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    },
    selector,
    index,
  )
  if (!info) return null
  await sleep(260)
  const partName = await page.evaluate(() => {
    const b = document.querySelector('.lo4-items .lo4-item')
    if (!b) return null
    const name = b.querySelector('.lo4-name')?.textContent ?? ''
    b.click()
    return name
  })
  await sleep(320)
  return { point: info, partName }
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
  await sleep(800)

  // 进关：关卡选择 → 守序 → 开始
  if (!(await page.$('.game-canvas'))) {
    if (!(await page.$('.sh-select'))) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(1200)

  // 关掉开场信息窗（序锚读数）
  const closePop = await page.$('.g-popup-close')
  if (closePop) {
    await closePop.click()
    await sleep(300)
  }

  // 放一座塔（和 N03 的截图脚本同一套坐标）
  await page.keyboard.press('1')
  await sleep(240)
  const box = await canvasBox()
  const cell = (gx, gy) => ({
    x: box.x + ((gx + 0.5) / 24) * box.w,
    y: box.y + ((gy + 0.5) / 16) * box.h,
  })
  const p0 = cell(4, 6)
  await page.mouse.move(p0.x, p0.y)
  await page.mouse.click(p0.x, p0.y)
  await sleep(400)
  await page.keyboard.press('1') // 退出放置态
  await sleep(300)

  // god：放开等级层数门槛，让树能长到第 2 层
  await page.evaluate(() => {
    const cx = window.__CX__
    if (cx) cx.state.godLevelIgnore = true
  })

  // 选中塔 → E 开装配面板
  const towerPoint = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    if (!t) return null
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })
  if (!towerPoint) throw new Error('没放上塔，拿不到塔坐标')
  await page.mouse.click(towerPoint.x, towerPoint.y)
  await sleep(320)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel', { timeout: 10000 })
  await sleep(700)

  // 三根：平台 / 动力 / 载体
  const roots = []
  for (let i = 0; i < 3; i++) roots.push(await installFirst('.lo4-slot.lo4-d1:not(.lo4-attach)', i))
  console.log('根：', roots.map((r) => r?.partName ?? '(空)').join(' / '))

  // 再往一条支上装一层，树就有“父→子”两段可看
  const branch = await installFirst('.lo4-slot.lo4-d2:not(.lo4-attach):not(.is-filled)', 0)
  console.log('第二层：', branch?.partName ?? '(没有可装的)')

  const counts = await page.evaluate(() => ({
    filled: document.querySelectorAll('.lo4-slot.is-filled').length,
    empty: document.querySelectorAll('.lo4-slot.is-empty').length,
    attachEmpty: document.querySelectorAll('.lo4-attach.is-empty').length,
  }))
  console.log('节点：', JSON.stringify(counts))

  // 取消选中，露出完整树
  await page.keyboard.press('Escape')
  await sleep(400)
  await page.mouse.move(20, 20)
  await sleep(300)
  const treePath = resolve(out, 'night-n04-tree.png')
  await page.screenshot({ path: treePath })
  console.log('tree ->', treePath)

  // 选中一个已装节点
  const nodePoint = await page.evaluate(() => {
    const el = document.querySelector('.lo4-slot.is-filled')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  if (!nodePoint) throw new Error('树上一个已装节点都没有')
  await page.mouse.click(nodePoint.x, nodePoint.y)
  await sleep(500)
  await page.mouse.move(20, 20)
  await sleep(500)
  const nodePath = resolve(out, 'night-n04-node.png')
  await page.screenshot({ path: nodePath })
  console.log('node ->', nodePath)

  // 点一个空附槽：虚线框 + 中心小十字 + 编号
  const attachPoint = await page.evaluate(() => {
    const el = document.querySelector('.lo4-attach.is-empty')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  if (!attachPoint) throw new Error('没有空附槽可拍（选一个带 attachBy 的根）')
  await page.mouse.click(attachPoint.x, attachPoint.y)
  await sleep(600)
  await page.mouse.move(20, 20)
  await sleep(400)
  const slotPath = resolve(out, 'night-n04-slot.png')
  await page.screenshot({ path: slotPath })
  console.log('slot ->', slotPath)
} finally {
  console.log('--- errors ---')
  console.log(errors.length ? errors.join('\n') : '(none)')
  await browser.close()
}
