// 验证三根各自往下长：把载体换成 8 口的「序流」、动力换成 2 口的「投石机」，
// 看树上是不是真的从两条不同的支上分出叉来。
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

const roots = () => page.evaluate(() => [...document.querySelectorAll('.lo4-slot.lo4-d1')].map((e) => e.textContent.trim()))
const tree = () =>
  page.evaluate(() => {
    const t = window.__CX__.state.towers[0]
    return {
      roots: t.assemble?.roots,
      paths: Object.keys(t.assemble?.tree ?? {}),
      slots: Object.keys(t.assemble?.slots ?? {}),
      nodes: document.querySelectorAll('.lo4-slot').length,
      links: document.querySelectorAll('.lo4-link').length,
      tower: document.querySelectorAll('.lo4-tower').length,
    }
  })

const pickRoot = async (i) => {
  await page.evaluate((k) => document.querySelectorAll('.lo4-slot.lo4-d1')[k]?.click(), i)
  await sleep(400)
}
const pickItem = async (name) => {
  const hit = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('.lo4-item')].find((el) => norm(el.textContent).includes(norm(t)))
    if (!b) return false
    b.click()
    return true
  }, name)
  await sleep(500)
  return hit
}

console.log('根槽顺序：', JSON.stringify(await roots()))
console.log('换件前：', JSON.stringify(await tree()))

// 载体（第 3 个根）→ 序流（8 口）
await pickRoot(2)
console.log('  点载体后列表：', JSON.stringify(await page.evaluate(() => document.querySelector('.lo4-side-head')?.textContent)))
console.log('  换成序流：', await pickItem('序流'))
await page.keyboard.press('Escape')
await sleep(400)
console.log('换载体后：', JSON.stringify(await tree()))

// 动力（第 2 个根）→ 投石机（2 口）
await pickRoot(1)
console.log('  点动力后列表：', JSON.stringify(await page.evaluate(() => document.querySelector('.lo4-side-head')?.textContent)))
console.log('  换成投石机：', await pickItem('投石机'))
await page.keyboard.press('Escape')
await sleep(500)
console.log('换动力后：', JSON.stringify(await tree()))

// 升级：Lv1 只能看到第 1 层（口是第 2 层），升到 Lv2/Lv3 口应该真的长出来
await page.evaluate(() => { window.__CX__.state.energy = 9999 })
await sleep(200)
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.keyboard.press('q')
  await sleep(700)
  console.log(`  升到 Lv${(await page.evaluate(() => window.__CX__.state.towers[0].level))}：`, JSON.stringify(await tree()))
}

await page.screenshot({ path: resolve(process.cwd(), '.shots/tree-grown.png') })
// 1366 笔记本尺寸：整体缩放后附槽只剩 0.73 倍，专门拍一张看字还认不认得出
await page.setViewport({ width: 1366, height: 768 })
await sleep(600)
await page.screenshot({ path: resolve(process.cwd(), '.shots/tree-grown-1366.png') })
await browser.close()
