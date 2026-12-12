// 快速看几个窗口尺寸下的排版
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const url = process.argv[2] ?? 'http://127.0.0.1:5198/'
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
})
const page = await browser.newPage()
for (const [w, h, name] of [
  [1280, 800, 'laptop'],
  [1024, 768, 'small'],
  [720, 1000, 'narrow'],
]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.board canvas', { timeout: 20000 })
  await sleep(1500)
  const box = await page.$eval('.board canvas', (el) => {
    const r = el.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height) }
  })
  await page.screenshot({ path: resolve(out, `layout-${name}.png`) })
  console.log(name, `${w}x${h}`, 'canvas', box)
}
await browser.close()
