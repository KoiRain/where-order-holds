import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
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
  await page.evaluateOnNewDocument(() => {
    window.gridMarks = 0
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.classList.contains('game-canvas') && /^-?\d+,-?\d+$/.test(text)) window.gridMarks++
      return original.call(this, text, ...args)
    }
  })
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
  const camera = () => page.evaluate(() => ({ ...window.__CX__.camera }))
  const checkWheel = async mode => {
    const [x, y, left, top] = await page.$eval('.game-canvas', canvas => {
      const { left, top, width, height } = canvas.getBoundingClientRect()
      for (const [fx, fy] of [[.5, .5], [.4, .45], [.6, .55]]) {
        const x = Math.round(left + width * fx), y = Math.round(top + height * fy)
        if (document.elementFromPoint(x, y) === canvas) return [x, y, left, top]
      }
      throw new Error('未找到可滚动的画布区域')
    })
    await page.mouse.move(x, y)
    const initial = await camera()
    const anchor = c => [(x - left - c.x) / c.scale, (y - top - c.y) / c.scale]
    for (const [deltaY, validScale] of [[-2400, s => s > 2.6], [4800, s => s < .5], [-2400, s => Math.abs(s - initial.scale) < 1e-8]]) {
      const before = await camera()
      await page.mouse.wheel({ deltaY })
      await sleep(100)
      const after = await camera()
      assert(deltaY < 0 ? after.scale > before.scale : after.scale < before.scale, `${mode}：普通滚轮没有按方向缩放`)
      assert(validScale(after.scale), `${mode}：未越过旧倍率限制或未回到起始倍率`)
      const expected = anchor(initial)
      assert(anchor(after).every((v, i) => Math.abs(v - expected[i]) < 1e-6), `${mode}：鼠标下的地图位置漂移`)
    }
    console.log(`PASS ${mode}：普通滚轮缩放，无需 Ctrl，保持鼠标锚点`)
  }
  await checkWheel('正常游玩')
  await toggle(true)
  await checkWheel('图编')
  await page.keyboard.down('Control')
  await page.waitForFunction(() => window.gridMarks > 0)
  await page.keyboard.up('Control')
  await sleep(60)
  const marks = await page.evaluate(() => window.gridMarks)
  await sleep(60)
  assert.equal(await page.evaluate(() => window.gridMarks), marks)
  console.log('Ctrl 松开即隐藏')
  // Pan the camera so Ctrl selection can reach outside the original left and top edges.
  await page.evaluate(() => {const c=window.__CX__.camera; c.x=440;c.y=340;c.scale=0.75})
  const point = (x, y) => page.evaluate(([x,y]) => {
    const {state:s,camera:c}=window.__CX__, canvas=document.querySelector('.game-canvas'), r=canvas.getBoundingClientRect();
    const px=r.left+c.x+(x+.5)*s.cell*c.scale,py=r.top+c.y+(y+.5)*s.cell*c.scale;
    return [px,py,document.elementFromPoint(px,py)===canvas];
  }, [x,y])
  await page.keyboard.down('Control')
  for (const cell of [[-10,-7],[-7,-4]]) {
    const [x,y,hit] = await point(...cell)
    assert(hit, `画布未命中: ${cell} at ${x},${y}`)
    await page.mouse.click(x,y)
  }
  await page.keyboard.up('Control')
  const read = () => page.evaluate(() => {
    const d=window.__CX__.draft, persisted=JSON.parse(localStorage.getItem('cunxu.map.0-1'))
    const sample = a => a && [a.ox, a.oy, ...Array.from({length:4}, (_,y)=>Array.from({length:4}, (_,x)=>a.tiles[y*a.cols+x])).flat()]
    return [sample(d),sample(persisted)]
  })
  const expected = [-10,-7,...Array(16).fill(2)]
  assert.deepEqual((await read())[0], expected, '图编立即显示新地块')
  await page.waitForFunction(expected => {
    const a = JSON.parse(localStorage.getItem('cunxu.map.0-1'))
    return a && a.ox === expected[0] && a.oy === expected[1] && expected.slice(2).every((t,i) => a.tiles[Math.floor(i/4)*a.cols+i%4] === t)
  }, {timeout: 1400}, expected)
  assert.deepEqual(await read(), [expected, expected])
  await toggle(false)
  await toggle(true)
  assert.deepEqual(await read(), [expected, expected])
  await page.reload({waitUntil:'load'})
  await clickText('关卡选择')
  await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].some(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
  await page.evaluate(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1').click())
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await toggle(true)
  assert.deepEqual(await read(), [expected, expected])
  assert.deepEqual(errors, [])
  console.log('PASS 普通滚轮缩放、Ctrl 按住网格、越界填充、每秒存盘、退出直进与刷新回读')
} finally { await browser.close() }
