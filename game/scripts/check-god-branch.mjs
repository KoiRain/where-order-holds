// 诊断：① god 模式下 Lv1 该不该看见枝  ② 多附槽到底渲染了几个格子
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const file = resolve(process.cwd(), 'dist/存序无终.html')
if (!existsSync(file)) process.exit(1)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE, headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })

const clickText = async (t) => {
  await page.evaluate((x) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('button, [role="button"]')].find((el) => norm(el.textContent).includes(norm(x)))
    b?.click()
  }, t)
  await sleep(320)
}
if (!(await page.$('.game-canvas'))) {
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(900)
const closePop = await page.$('.g-popup-close')
if (closePop) { await closePop.click(); await sleep(250) }

const openPanel = async () => {
  const p = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return { x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale, y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale }
  })
  await page.mouse.click(p.x, p.y)
  await sleep(280)
  await page.keyboard.press('e')
  await sleep(900)
}

// god 打开 + 强制重渲染
await page.evaluate(() => { window.__CX__.state.godLevelIgnore = true })
await openPanel()

const dump = () =>
  page.evaluate(() => {
    const t = window.__CX__.state.towers[0]
    const slots = [...document.querySelectorAll('.lo4-slot')].map((e) => ({
      cls: e.className.replace('lo4-slot ', ''),
      txt: e.textContent.trim(),
    }))
    return {
      level: t.level,
      god: window.__CX__.state.godLevelIgnore,
      roots: t.assemble?.roots,
      domSlots: slots.length,
      attachCells: document.querySelectorAll('.lo4-slot.lo4-attach').length,
      links: document.querySelectorAll('.lo4-link').length,
      mini: document.querySelector('.lo4-mini')?.textContent?.trim(),
      slots,
    }
  })

console.log('Lv1 + god：', JSON.stringify(await dump(), null, 1))

// 载体换序流（8 口 5 附槽）
const pickRoot = async (i) => { await page.evaluate((k) => document.querySelectorAll('.lo4-slot.lo4-d1')[k]?.click(), i); await sleep(400) }
const pickItem = async (name) => page.evaluate((t) => {
  const norm = (s) => (s ?? '').replace(/\s+/g, '')
  const b = [...document.querySelectorAll('.lo4-item')].find((el) => norm(el.textContent).includes(norm(t)))
  if (!b) return false
  b.click()
  return true
}, name)

await pickRoot(2)
console.log('  序流：', await pickItem('序流'))
await page.keyboard.press('Escape')
await sleep(600)
console.log('载体=序流 + god：', JSON.stringify(await dump(), null, 1))
await page.screenshot({ path: resolve(process.cwd(), '.shots/god-attach.png') })

// 往序流的一个口里塞「连发」（3 口）—— god 下第 3 层的口该不该出现？
const port = await page.evaluate(() => {
  const el = [...document.querySelectorAll('.lo4-slot.lo4-d2')][0]
  if (!el) return false
  el.click()
  return true
})
await sleep(450)
console.log('点第一个口：', port, JSON.stringify(await page.evaluate(() => document.querySelector('.lo4-side-head')?.textContent)))
console.log('  装连发：', await pickItem('连发'))
await page.keyboard.press('Escape')
await sleep(600)
const d3 = await dump()
console.log('  assemble：', JSON.stringify(await page.evaluate(() => {
  const t = window.__CX__.state.towers[0]
  return { god: window.__CX__.state.godLevelIgnore, tree: t.assemble?.tree, slots: t.assemble?.slots }
})))
console.log('口里装连发 + god：', JSON.stringify({ level: d3.level, domSlots: d3.domSlots, links: d3.links, mini: d3.mini, kinds: d3.slots.map((s) => s.cls.split(' ')[0]) }, null, 1))
await page.screenshot({ path: resolve(process.cwd(), '.shots/god-depth3.png') })


// 再往几个口里塞件，做「密」的样子
for (const [slotIdx, name] of [[1, '重石'], [2, '等离子体'], [3, '穿透']]) {
  await page.evaluate((k) => document.querySelectorAll('.lo4-slot.lo4-d2')[k]?.click(), slotIdx)
  await sleep(350)
  console.log(`  口${slotIdx} 装 ${name}：`, await pickItem(name))
  await sleep(350)
}
await page.keyboard.press('Escape')
await sleep(500)
const dense = await dump()
console.log('密：', JSON.stringify({ slots: dense.domSlots, links: dense.links }))
const box = await page.evaluate(() => {
  const e = document.querySelector('.lo4-canvas')
  const r = e.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
})
await page.screenshot({ path: resolve(process.cwd(), '.shots/panel-dense.png'), clip: box })
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 })
await sleep(700)
await page.screenshot({ path: resolve(process.cwd(), '.shots/panel-dense-2x.png'), clip: { x: box.x + 120, y: box.y + 80, width: 420, height: 400 } })

// 关掉 god：Lv1 下第 2/3 层应该收起来
await page.keyboard.press('Escape')
await sleep(500)
await page.evaluate(() => { window.__CX__.state.godLevelIgnore = false })
await openPanel()
const noGod = await dump()
console.log('关 god 后：', JSON.stringify({ level: noGod.level, god: noGod.god, domSlots: noGod.domSlots, mini: noGod.mini }))
await browser.close()
