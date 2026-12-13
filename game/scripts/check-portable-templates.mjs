import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { standaloneTarget } from './standalone-target.mjs'

const file = process.argv[2] ?? standaloneTarget(process.cwd()).file
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const browser = await launchBrowser({ args: ['--autoplay-policy=user-gesture-required'], defaultViewport: { width: 1440, height: 900 } })
try {
  let page = await browser.newPage()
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
  const openLibrary = async () => {
    await sleep(400)
    const point = await page.evaluate(() => {
      const {state:s,camera:c} = window.__CX__, r = document.querySelector('.game-canvas').getBoundingClientRect(), t=s.towers[0]
      return [r.left+c.x+(t.cx+.5)*s.cell*c.scale,r.top+c.y+(t.cy+.5)*s.cell*c.scale]
    })
    await page.mouse.click(...point)
    await page.keyboard.press('e')
    await page.waitForSelector('.lo4-tower')
    await page.click('.lo4-tower')
    await page.waitForSelector('[data-cx-library]')
  }
  const button = label => page.evaluate(label => {
    const b=[...document.querySelectorAll('.cx-panel button')].find(x=>x.textContent.trim()===label && !x.disabled)
    if (!b) throw new Error(`找不到按钮 ${label}`)
    b.click()
  },label)
  const field = label => `.cx-panel [aria-label="${label}"]`
  const pasteCodes = value => page.$eval(field('粘贴模板码'), (el,value) => {Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value); el.dispatchEvent(new Event('input',{bubbles:true}))},value)
  const boot = async (target = file) => {
    await page.goto(pathToFileURL(resolve(target)).href,{waitUntil:'load'})
    await clickText('关卡选择')
    await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].some(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
    await page.evaluate(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1').click())
    await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
    await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
    await page.waitForSelector('.game-stage > .g-hud-deploy')
    await sleep(350)
    await page.keyboard.press('Enter')
    await page.waitForSelector('.g-hud-deploy',{hidden:true})
    await openLibrary()
  }
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.templates.v1'))?.entries.length ?? 0)
  const assembly = () => page.evaluate(() => JSON.stringify(window.__CX__.state.towers[0].assemble))
  await openLibrary()
  const stored = await assembly()
  await page.locator(field('模板名称')).fill('中文 · 兼容快照')
  const codes = {}
  for (const format of ['CX2','CX1','CX3']) {
    await page.select(field('模板码格式'),format)
    if (format === 'CX2') {
      await button('存当前升级树')
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.templates.v1'))?.entries.length === 1)
    }
    await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(){return Promise.reject(new Error('test'))}}}))
    await button('复制模板码')
    await page.waitForFunction(format=>document.querySelector('[aria-label="导出的模板码"]')?.value.startsWith(format+':'),{},format)
    codes[format] = await page.$eval(field('导出的模板码'),e=>e.value)
  }
  assert(codes.CX2.length <= codes.CX1.length)
  await boot()
  assert.equal(await count(),1,'刷新后保留本机模板库')
  await pasteCodes(Object.values(codes).join('\n'))
  await button('预览导入')
  await page.waitForFunction(() => document.querySelectorAll('.cx-preview .cx-tree').length===3).catch(async e=>{throw new Error(await page.$eval('.cx-panel [role=status]',el=>el.textContent),{cause:e})})
  assert.equal(await count(),1)
  assert.equal(await assembly(),stored)
  await button('取消导入')
  assert.equal(await count(),1)
  await button('预览导入')
  await page.waitForFunction(() => document.querySelectorAll('.cx-preview .cx-tree').length===3).catch(async e=>{throw new Error(await page.$eval('.cx-panel [role=status]',el=>el.textContent),{cause:e})})
  await button('确认导入')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.templates.v1'))?.entries.length===3)
  assert.equal(await assembly(),stored)
  await button('预览自动补齐')
  await page.waitForFunction(() => [...document.querySelectorAll('.cx-preview p')].some(p => p.textContent.startsWith('待补资源：')))
  await button('确认启用')
  await button('取消计划')
  assert.equal(await count(),3)
  if (process.argv[3]) {
    const isolated = await browser.createBrowserContext()
    page = await isolated.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', err => errors.push(err.message))
    await boot(process.argv[3])
    await pasteCodes(codes.CX1)
    await button('预览导入')
    await page.waitForSelector('.cx-preview .cx-tree')
    await page.evaluate(() => { Storage.prototype.setItem = () => {throw new DOMException('test','QuotaExceededError')} })
    const before = await count()
    await button('确认导入')
    await page.waitForFunction(() => document.querySelector('.cx-panel [role="status"]')?.textContent.includes('test'))
    assert.equal(await count(),before,'写入失败保留原库')
    await boot(process.argv[3])
    await pasteCodes(codes.CX1)
    await button('预览导入')
    await page.waitForSelector('.cx-preview .cx-tree')
    await button('确认导入')
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.templates.v1'))?.entries.some(x=>x.format==='CX1'))
  }
  assert.deepEqual(errors,[])
  if (process.env.CX_SCREENSHOT) await page.screenshot({path:process.env.CX_SCREENSHOT})
  console.log('PASS 三档码、剪贴板回退、刷新保留、预览取消、合并去重、CX3 启用取消、跨文件导入及写入失败')
} finally { await browser.close() }
