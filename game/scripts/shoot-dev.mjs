// 截图：选关页开发者模式
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'

const browser = await launchBrowser()
const page = await browser.newPage()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function clickText(t) {
  const r = await page.evaluate((txt) => {
    const els = [...document.querySelectorAll('button, a')]
    const hit = els.filter((e) => (e.textContent || '').includes(txt))
    const el = hit.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
    if (!el) return null
    const q = el.getBoundingClientRect()
    return { x: q.x + q.width / 2, y: q.y + q.height / 2 }
  }, t)
  if (!r) return false
  await page.mouse.click(r.x, r.y)
  await sleep(450)
  return true
}

const file = resolve(process.cwd(), 'dist/存序无终.html')
await page.goto('file:///' + file.replace(/\\/g, '/'), { waitUntil: 'domcontentloaded' })
await sleep(1200)
await clickText('关卡选择')
await sleep(500)
await page.keyboard.press('/')
await sleep(250)
await page.keyboard.press('1')
await sleep(600)
await page.screenshot({ path: resolve(process.cwd(), '.shots/t11beta-dev.png') })
const info = await page.evaluate(() => ({
  bar: !!document.querySelector('[data-role="dev-bar"], .sh-dev-bar'),
  buttons: document.body.innerText.includes('改名'),
}))
console.log('dev', JSON.stringify(info))
await browser.close()
