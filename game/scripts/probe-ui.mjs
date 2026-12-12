// 探测：进图编后，把工具栏和面板上的可点元素文字全打出来
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'

const file = resolve(process.cwd(), 'dist/存序无终.html')
const browser = await launchBrowser()
const page = await browser.newPage()
await page.goto('file:///' + file.replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 1200))

async function clickText(t) {
  const r = await page.evaluate((txt) => {
    const els = [...document.querySelectorAll('button, a, .tower-item')]
    const hit = els.filter((e) => (e.textContent || '').includes(txt))
    const el = hit.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
    if (!el) return null
    const q = el.getBoundingClientRect()
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
  }, t)
  if (!r) return false
  await page.mouse.click(r.x, r.y)
  await new Promise((r2) => setTimeout(r2, 500))
  return true
}

console.log('关卡选择', await clickText('关卡选择'))
console.log('开始', await clickText('开始'))
await new Promise((r) => setTimeout(r, 800))
await page.keyboard.press('/')
await new Promise((r) => setTimeout(r, 200))
await page.keyboard.type('1')
await page.keyboard.press('Enter')
await new Promise((r) => setTimeout(r, 900))
await page.keyboard.press('Escape')
await new Promise((r) => setTimeout(r, 400))
const info = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean)
  const tabs = [...document.querySelectorAll('[role="tab"], .tab, [data-tab]')].map((b) => b.textContent.trim()).filter(Boolean)
  return { btns: [...new Set(btns)].slice(0, 60), tabs: [...new Set(tabs)].slice(0, 40) }
})
console.log(JSON.stringify(info, null, 1))
await browser.close()
