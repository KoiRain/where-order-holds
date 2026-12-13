import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { standaloneTarget } from './standalone-target.mjs'

const file = process.argv[2] ?? standaloneTarget(process.cwd()).file
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const browser = await launchBrowser({ args: ['--autoplay-policy=user-gesture-required'], defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(12000)
  const clickText = async label => {
    await page.waitForFunction(label => [...document.querySelectorAll('button')].some(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)), {}, label)
    const el = await page.evaluateHandle(label => [...document.querySelectorAll('button')].filter(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)).sort((a, b) => a.textContent.length - b.textContent.length)[0], label)
    await el.asElement().click()
    await sleep(420)
  }
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'load' })
  await clickText('关卡选择')
  await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].some(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
  await page.evaluate(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1').click())
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await sleep(350)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.waitForSelector('.g-hud-deploy', { hidden: true })
  const toggle = async editing => {
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input')
    await page.locator('.g-cmd-input').fill('1')
    await page.keyboard.press('Enter')
    await page.waitForFunction(editing => window.__CX__?.editing === editing, {}, editing)
    await sleep(260)
  }
  const initial = await page.evaluate(() => window.__CX__.state.towers.length)
  assert(initial > 0, '普通进关保留原有关卡初始塔')
  const originalTiles = await page.evaluate(() => [...window.__CX__.state.tiles])
  await toggle(true)
  const tile = await page.evaluate(() => {
    const {state:s,camera:c,draft:d}=window.__CX__, canvas=document.querySelector('.game-canvas'), r=canvas.getBoundingClientRect()
    for (let i=0;i<d.tiles.length;i++) {
      const cx=i%d.cols,cy=Math.floor(i/d.cols)
      if (d.tiles[i]!==1 || s.towers.some(t=>t.cx===cx && t.cy===cy)) continue
      const x=r.left+c.x+(cx+.5)*s.cell*c.scale,y=r.top+c.y+(cy+.5)*s.cell*c.scale
      if (document.elementFromPoint(x,y)===canvas) return [x,y,i]
    }
    return null
  })
  assert(tile, '找得到可绘制处')
  await page.mouse.click(tile[0],tile[1])
  assert.notEqual(await page.evaluate(i=>window.__CX__.draft.tiles[i],tile[2]),originalTiles[tile[2]],'真实绘图动作须修改地图')
  const towerCell = await page.evaluate(() => {
    const {state:s,camera:c} = window.__CX__
    const r = document.querySelector('.game-canvas').getBoundingClientRect()
    const {cx,cy} = s.towers[0]
    return [r.left+c.x+(cx+.5)*s.cell*c.scale,r.top+c.y+(cy+.5)*s.cell*c.scale]
  })
  await page.keyboard.down('x')
  await page.mouse.click(...towerCell, {button:'right'})
  await page.keyboard.up('x')
  assert.equal(await page.evaluate(() => window.__CX__.state.towers.length), 0, '图编中已删塔')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.map.0-1')))
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.map.0-1'))?.noInitialTower === true, {timeout: 1800})
  assert.equal((await saved()).noInitialTower, true, '删除已写进地图')
  const tiles = (await saved()).tiles
  assert.notDeepEqual(tiles, originalTiles, '自动保存的地图必须含有新绘制的格子')
  await toggle(false)
  assert.equal(await page.evaluate(() => window.__CX__.state.towers.length), 0, '/1 不得恢复旧塔')
  assert.deepEqual(await page.evaluate(() => [...window.__CX__.state.tiles]), tiles, '/1 应用刚保存的地图')
  assert.equal(await page.evaluate(() => window.__CX__.state.deployPending), true)
  await page.reload({waitUntil:'load'})
  await clickText('关卡选择')
  await page.waitForSelector('button.sh-level:not(:disabled)')
  await page.evaluate(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1').click())
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  assert.equal(await page.evaluate(() => window.__CX__.state.towers.length), 0, '刷新进关不能重建删掉的塔')
  assert.deepEqual(await page.evaluate(() => [...window.__CX__.state.tiles]), tiles, '刷新读取最新地图')
  console.log('PASS /1 和刷新进关均应用地图，删塔不回滚')
  assert.deepEqual(errors, [])
} finally { await browser.close() }
