// 验证 T9.6 模板：点塔心 → 存整棵树 → 换件 → 点模板套回来。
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
  executablePath: EDGE,
  headless: true,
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
if (closePop) {
  await closePop.click()
  await sleep(250)
}

// 打开升级面板：点塔 → E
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

const stateOf = () =>
  page.evaluate(() => {
    const s = window.__CX__.state
    return {
      carrier: s.towers[0].assemble?.roots?.carrier,
      power: s.towers[0].assemble?.roots?.power,
      trees: s.towers.length,
      templates: (s.upgrades.templates6 ?? []).map((t) => t.name),
      side: document.querySelector('.lo4-side-head')?.textContent?.trim() ?? null,
      rows: [...document.querySelectorAll('.lo4-tpl-row')].map((e) => e.textContent.trim()),
    }
  })

console.log('开面板：', JSON.stringify(await stateOf()))

// 1) 点塔心进模板
await page.evaluate(() => document.querySelector('.lo4-tower')?.click())
await sleep(400)
console.log('点塔心后右栏：', JSON.stringify(await stateOf()))

// 2) 存当前这棵树
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.lo4-save-open')][0]
  b?.click()
})
await sleep(350)
const typed = await page.evaluate((v) => {
  const el = document.querySelector('.lo4-input')
  if (!el) return false
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}, '序流火力')
console.log('  输入框出现：', typed)
await sleep(250)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.lo4-save-btns .lo4-btn')].find((e) => e.textContent.trim() === '保存')
  b?.click()
})
await sleep(500)
console.log('保存后：', JSON.stringify(await stateOf()))
await page.screenshot({ path: resolve(process.cwd(), '.shots/template6-list.png') })
await page.setViewport({ width: 1366, height: 768 })
await sleep(600)
await page.screenshot({ path: resolve(process.cwd(), '.shots/template6-list-1366.png') })
await page.setViewport({ width: 1600, height: 1000 })
await sleep(600)

// 3) 返回属性，把载体换成别的件（破坏当前树）
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.lo4-back')][0]
  b?.click()
})
await sleep(350)
await page.evaluate(() => document.querySelectorAll('.lo4-slot.lo4-d1')[2]?.click())
await sleep(400)
const swapped = await page.evaluate(() => {
  const norm = (s) => (s ?? '').replace(/\s+/g, '')
  const b = [...document.querySelectorAll('.lo4-item')].find((el) => norm(el.textContent).includes('序流'))
  if (!b) return false
  b.click()
  return true
})
await page.keyboard.press('Escape')
await sleep(400)
console.log('换成序流：', swapped, JSON.stringify(await stateOf()))

// 4) 点塔心 → 点模板，套回来
await page.evaluate(() => document.querySelector('.lo4-tower')?.click())
await sleep(400)
await page.evaluate(() => document.querySelector('.lo4-tpl-row')?.click())
await sleep(700)
console.log('套用后：', JSON.stringify(await stateOf()))

await page.screenshot({ path: resolve(process.cwd(), '.shots/template6.png') })
await browser.close()
