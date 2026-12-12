// A22–A24 自检：口数框「打字中不改字 / 非法不写库 / 清空回未填」
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const file = resolve(process.cwd(), '../工具/配件构造台.html')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 900 },
})
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.item', { timeout: 10000 })
await page.click('.item')
await page.waitForSelector('input[data-kind="ports"]', { timeout: 5000 })

const info = await page.evaluate(() => {
  const el = document.querySelector('input[data-kind="ports"]')
  return { role: el.dataset.role, value: el.value, id: curId, name: store.find((p) => p.id === curId)?.name }
})
console.log('测试件:', JSON.stringify(info))

const read = () => page.evaluate(() => {
  const el = document.querySelector('input[data-kind="ports"]')
  const p = store.find((x) => x.id === curId)
  return {
    value: el.value,
    bad: el.classList.contains('bad'),
    stored: p?.portsBy?.[el.dataset.role],
    hasKey: !!p?.portsBy && el.dataset.role in p.portsBy,
    mirror: p?.ports,
  }
})

const focusSelect = async () => {
  await page.evaluate(() => {
    const el = document.querySelector('input[data-kind="ports"]')
    el.focus()
    el.select()
  })
}
const blur = async () => {
  await page.evaluate(() => {
    const el = document.querySelector('input[data-kind="ports"]')
    el.focus()
    el.blur()
  })
  await sleep(120)
}

// 先写一个有效值 3
await focusSelect()
await page.keyboard.type('3')
await blur()
const seed = await read()
console.log('A23 前置（写入 3）:', JSON.stringify(seed))

// A22：连续输入「十二」，框里必须一直是「十二」
await focusSelect()
await page.keyboard.type('十二')
const typing = await page.evaluate(() => document.querySelector('input[data-kind="ports"]').value)
console.log('A22 打字中:', JSON.stringify(typing), typing === '十二' ? '✓' : '✗')

// A23：失焦 → 框里仍是「十二」、标红、数据不动
await blur()
const bad = await read()
console.log('A23 非法失焦:', JSON.stringify(bad), bad.value === '十二' && bad.bad && bad.stored === seed.stored ? '✓' : '✗')

// A24：改成 3 写回，再清空失焦 → 未填（键不存在），不是 0
await focusSelect()
await page.keyboard.type('3')
await blur()
await focusSelect()
await page.keyboard.press('Backspace')
await blur()
const empty = await read()
console.log('A24 清空失焦:', JSON.stringify(empty), !empty.hasKey && empty.value === '' ? '✓' : '✗')

console.log('页面错误:', errs.length ? errs : '无')
await browser.close()
if (!(typing === '十二' && bad.value === '十二' && bad.bad && bad.stored === seed.stored && !empty.hasKey && empty.value === '')) {
  process.exitCode = 1
}
