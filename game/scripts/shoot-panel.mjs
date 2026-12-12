// 只截图：打开升级面板，按几种窗口尺寸各拍一张，供人眼判断。
// 不动 verify，不改成品。
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
// 可以指定版本：node scripts/shoot-panel.mjs dist/存序无终-T9.5.5.html
const file = resolve(process.cwd(), process.argv[2] ?? 'dist/存序无终.html')
if (!existsSync(file)) {
  console.error('找不到单文件版，先跑构建')
  process.exit(1)
}
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const sizes = [
  { w: 1600, h: 1000, tag: '1600x1000' },
  { w: 1366, h: 768, tag: '1366x768' },
]

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
})

for (const s of sizes) {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await page.setViewport({ width: s.w, height: s.h, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })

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
    await sleep(320)
    return hit
  }

  if (!(await page.$('.game-canvas'))) {
    if (!(await page.$('.sh-select'))) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(900)

  // 点塔 + E 开面板
  const closePop = await page.$('.g-popup-close')
  if (closePop) {
    await closePop.click()
    await sleep(250)
  }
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
  const has = (await page.$('.lo4-panel')) !== null
  console.log(`${s.tag} 面板打开 = ${has}`)

  await page.screenshot({ path: resolve(out, `panel-${s.tag}.png`) })

  if (has) {
    const box = await page.evaluate(() => {
      const el = document.querySelector('.lo4-panel')
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    await page.screenshot({ path: resolve(out, `panel-${s.tag}-crop.png`), clip: box })

    // 点载体根（第三个），看候选列表长什么样
    await page.evaluate(() => {
      const roots = [...document.querySelectorAll('.lo4-slot.lo4-d1')]
      roots[2]?.click()
    })
    await sleep(500)
    await page.screenshot({ path: resolve(out, `panel-${s.tag}-list.png`) })
    const listInfo = await page.evaluate(() => ({
      head: document.querySelector('.lo4-side-head')?.textContent ?? null,
      items: [...document.querySelectorAll('.lo4-item')].map((el) =>
        (el.textContent || '').replace(/\s+/g, ' ').trim(),
      ),
    }))
    console.log(`${s.tag} 候选：`, listInfo.head, JSON.stringify(listInfo.items))

    // 面板内部几何体检
    const geo = await page.evaluate(() => {
      const canvas = document.querySelector('.lo4-canvas')
      const cr = canvas?.getBoundingClientRect()
      const slots = [...document.querySelectorAll('.lo4-slot')].map((el) => {
        const r = el.getBoundingClientRect()
        return {
          text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 20),
          x: Math.round(r.x), y: Math.round(r.y),
          w: Math.round(r.width), h: Math.round(r.height),
          outL: cr ? Math.round(cr.left - r.left) : null,
          outR: cr ? Math.round(r.right - cr.right) : null,
          outT: cr ? Math.round(cr.top - r.top) : null,
          outB: cr ? Math.round(r.bottom - cr.bottom) : null,
        }
      })
      const links = [...document.querySelectorAll('.lo4-link')].map((el) => {
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
      })
      const items = [...document.querySelectorAll('.lo4-item')].map((el) =>
        (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30),
      )
      return { canvas: cr ? { w: Math.round(cr.width), h: Math.round(cr.height), x: Math.round(cr.x), y: Math.round(cr.y) } : null, slots, links, items }
    })
    console.log(`${s.tag} canvas=`, JSON.stringify(geo.canvas))
    console.log(`${s.tag} slots=` + geo.slots.length + ' items=' + geo.items.length)
    for (const sl of geo.slots) console.log('   ', JSON.stringify(sl))
    console.log(`${s.tag} items:`, JSON.stringify(geo.items))
  }
  await page.close()
}
await browser.close()
console.log('shots ->', out)
