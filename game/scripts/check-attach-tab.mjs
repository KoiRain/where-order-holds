// 实测附槽：5 格全画出来；Tab 进附槽、Tab+D 左移、Tab+A 右移、单按 A 回宿主、单按 W/S/D 正常走位。
// 序流 = 8 口 + 5 附槽，拿它当样本。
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
  return {
    x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
    y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
  }
})
await page.mouse.click(p.x, p.y)
await sleep(280)
await page.keyboard.press('e')
await sleep(900)
console.log('面板打开 =', !!(await page.$('.lo4-panel')))

const state = () =>
  page.evaluate(() => {
    const sel = document.querySelector('.lo4-slot.is-sel')
    const head = document.querySelector('.lo4-side-head')
    return {
      选中: sel ? (sel.querySelector('.lo4-label') || {}).textContent ?? '(空槽)' : null,
      选中标题: sel ? sel.getAttribute('title') : null,
      右栏: head ? head.textContent : null,
      附槽格数: document.querySelectorAll('.lo4-slot.lo4-attach').length,
      总格数: document.querySelectorAll('.lo4-slot').length,
    }
  })

// 载体根 → 换序流
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.lo4-slot')).find((x) => (x.textContent || '').includes('训练箭矢'))
  b?.click()
})
await sleep(400)
const picked = await page.evaluate(() => {
  const seq = Array.from(document.querySelectorAll('.lo4-item')).find((b) => (b.textContent || '').trim().startsWith('序流'))
  if (seq) { seq.click(); return true }
  return false
})
console.log('换成序流 =', picked)
await sleep(600)
console.log('换完：', JSON.stringify(await state()))

// 点序流节点（选着它）→ Tab 直接进附槽
await page.evaluate(() => {
  const seq = Array.from(document.querySelectorAll('.lo4-slot')).find((b) => (b.textContent || '').trim() === '序流')
  seq?.click()
})
await sleep(350)
console.log('选中序流：', JSON.stringify(await state()))

await page.keyboard.press('Tab')
await sleep(350)
console.log('Tab 进附槽：', JSON.stringify(await state()))

await page.keyboard.down('Tab')
await page.keyboard.press('d')
await page.keyboard.up('Tab')
await sleep(300)
console.log('Tab+D 左移：', JSON.stringify(await state()))

await page.keyboard.down('Tab')
await page.keyboard.press('d')
await page.keyboard.up('Tab')
await sleep(300)
console.log('Tab+D 再左移：', JSON.stringify(await state()))

await page.keyboard.down('Tab')
await page.keyboard.press('a')
await page.keyboard.up('Tab')
await sleep(300)
console.log('Tab+A 右移：', JSON.stringify(await state()))

await page.keyboard.press('a')
await sleep(300)
console.log('单按 A 回宿主：', JSON.stringify(await state()))

await page.keyboard.press('d')
await sleep(400)
console.log('单按 D 走位：', JSON.stringify(await state()))


// 往两个附槽里各装一件（3~4 个字的名字），看 40px 的格子里字会不会溢出
await page.evaluate(() => {
  const seq = Array.from(document.querySelectorAll('.lo4-slot')).find((b) => (b.textContent || '').trim() === '序流')
  seq?.click()
})
await sleep(300)
await page.keyboard.press('Tab')
await sleep(300)
const pickFirst = async () => page.evaluate(() => {
  const b = document.querySelector('.lo4-item')
  if (!b) return null
  const n = (b.textContent || '').trim().slice(0, 12)
  b.click()
  return n
})
console.log('附槽1 装：', await pickFirst())
await sleep(500)
await page.keyboard.down('Tab'); await page.keyboard.press('a'); await page.keyboard.up('Tab')
await sleep(300)
console.log('附槽2 装：', await pickFirst())
await sleep(600)
const fit = await page.evaluate(() => [...document.querySelectorAll('.lo4-slot.lo4-attach')].map((e) => {
  const l = e.querySelector('.lo4-label')
  return { txt: (e.textContent || '').trim(), w: Math.round(e.getBoundingClientRect().width), sw: l ? l.scrollWidth : 0, sh: l ? l.scrollHeight : 0, ch: l ? l.clientHeight : 0 }
}))
console.log('附槽格子：', JSON.stringify(fit))
await page.screenshot({ path: resolve(process.cwd(), '.shots/attach-filled.png') })
await page.screenshot({ path: resolve(process.cwd(), '.shots/attach-tab.png') })
console.log('截图 attach-tab.png')
await browser.close()
