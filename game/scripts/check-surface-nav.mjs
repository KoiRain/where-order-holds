import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 1000 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  await page.evaluate(() => {
    const cols = 24, rows = 9
    const tiles = Array(cols * rows).fill(2)
    const spawn = 4 * cols, anchorCell = spawn + cols - 1
    tiles[spawn] = 4
    tiles[anchorCell] = 5
    localStorage.setItem('cunxu.map.0-1', JSON.stringify({ cols, rows, tiles, dirt: tiles.map(() => 0), spawns: [spawn], anchorCell }))
  })
  const menu = await page.waitForFunction(() => [...document.querySelectorAll('button')].find(el => el.textContent.replace(/\s/g, '').includes('关卡选择')))
  await menu.asElement().click()
  await page.waitForFunction(() => [...document.querySelectorAll('.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1')?.click() ?? !!document.querySelector('.sh-detail'))
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.g-hud-deploy', { visible: true })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.evaluate(() => {
    const { state } = window.__CX__
    for (let i = 0; i < 24; i++) state.spawnQueue.push({ at: state.time + 0.1, type: 'mote', cells: state.spawns })
    const first = state.nextId
    const crossings = window.navCrossings = { mid: {}, end: {} }
    function sample() {
      for (const e of state.enemies) {
        if (e.id < first || e.id >= first + 24) continue
        if (e.x / state.cell > 9) crossings.mid[e.id] ??= e.y / state.cell
        if (e.x / state.cell > 21) crossings.end[e.id] ??= e.y / state.cell
      }
      if (Object.keys(crossings.end).length < 24) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => Object.keys(window.navCrossings.end).length >= 20, { timeout: 22000 }).catch(async error => {
    console.log(await page.evaluate(() => { const s = window.__CX__.state; return { time: s.time, hits: s.stats.anchorHits, sample: s.enemies.slice(0, 5).map(e => [e.x/s.cell, e.y/s.cell, e.speed, e.age, e.path[e.pathIndex], e.attacking, e.stuckT]), mid: Object.keys(window.navCrossings.mid).length, end: Object.keys(window.navCrossings.end).length } }))
    throw error
  })
  const { mid, end } = await page.evaluate(() => window.navCrossings)
  const width = values => Math.max(...Object.values(values)) - Math.min(...Object.values(values))
  assert(width(mid) > 2, `中段仅铺开 ${width(mid)} 格`)
  assert(width(end) < width(mid), `末段未收束：${width(mid)} → ${width(end)} 格`)
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.locator('.g-cmd-input').fill('/game editor')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.editing)
  await page.click('[data-tab=fork]')
  await page.waitForFunction(() => [...document.querySelectorAll('.spawn-hint')].some(el => el.textContent.includes('权重为 0 时禁行') && el.checkVisibility()))
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] })
  assert.deepEqual(errors, [])
  console.log(`PASS plaza span ${width(mid).toFixed(2)} → ${width(end).toFixed(2)} cells; fork editor opened`)
} finally {
  await browser.close()
}
