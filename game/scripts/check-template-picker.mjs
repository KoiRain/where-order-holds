import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { standaloneTarget } from './standalone-target.mjs'

const file = process.argv[2] ?? standaloneTarget(process.cwd()).file
const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(8000)
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'domcontentloaded' })
  const click = async (selector, label) => {
    const button = await page.waitForFunction((selector, label) =>
      [...document.querySelectorAll(selector)].find(el => el.getClientRects().length && el.textContent.trim() === label), {}, selector, label)
    await button.asElement().click()
  }
  await click('.sh-menu-label', '关卡选择')
  const command = '.g-cmd-input'
  await page.waitForSelector('button.sh-level:not(:disabled)', {visible:true})
  await page.keyboard.press('/')
  await page.waitForSelector(command + ':focus')
  await page.keyboard.press('2')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.g-cmd-log .is-err')?.textContent === '未知命令')
  await page.keyboard.press('Escape')
  await page.waitForSelector(command, {hidden: true})
  await click('button.sh-level:not(:disabled) .sh-level-code', '0-1')
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', { visible: true })
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForFunction(() => window.__CX__?.state?.deployPending)

  const [point, secondPoint] = await page.evaluate(() => {
    const {state, camera} = window.__CX__
    const canvas = document.querySelector('.game-canvas')
    const rect = canvas.getBoundingClientRect()
    const spots = []
    for (let i = 0; i < state.tiles.length; i++) {
      const x = i % state.cols, y = Math.floor(i / state.cols)
      if (state.tiles[i] !== 1 || state.dirt[i] > .001 || state.towers.some(t => t.cx === x && t.cy === y)) continue
      const left = rect.left + camera.x + (x + .5) * state.cell * camera.scale
      const top = rect.top + camera.y + (y + .5) * state.cell * camera.scale
      if (document.elementFromPoint(left, top) === canvas) spots.push({ x, y, left, top })
    }
    return [spots[0], spots.find(p => spots[0] && Math.abs(p.top - spots[0].top) > 48)]
  })
  assert.ok(point && secondPoint, '关卡准备区至少有两个可建格')
  await page.keyboard.press('1')
  await page.mouse.click(point.left, point.top)
  await page.waitForFunction(({x,y}) => window.__CX__.state.towers.some(t => t.cx === x && t.cy === y), {}, point)
  await page.mouse.click(secondPoint.left, secondPoint.top)
  await page.waitForFunction(({x,y}) => window.__CX__.state.towers.some(t => t.cx === x && t.cy === y), {}, secondPoint)
  await page.mouse.click(point.left, point.top)

  const modal = 'dialog.cx-apply-dialog:modal'
  const list = '[aria-label="选择模板"]'
  const name = '[aria-label="模板名称"]'
  const storageKey = 'cunxu.templates.v1'
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-tower', {visible: true})
  await page.keyboard.down('Control')
  await page.keyboard.press('s')
  await page.keyboard.up('Control')
  await page.waitForSelector(`${modal} ${name}:focus`)
  await page.keyboard.type('Default build')
  await page.keyboard.press('Enter')
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.entries.length === 1, {}, storageKey)

  // Save through the UI first, then seed one distinct assembly in this isolated browser.
  await page.evaluate(key => {
    const library = JSON.parse(localStorage.getItem(key))
    const snapshot = structuredClone(library.entries[0].snapshot)
    snapshot.name = 'Empty build'
    snapshot.asm = { roots: { platform:null, power:null, carrier:null }, tree:{}, slots:{} }
    snapshot.parts = {}
    snapshot.nodes = []
    library.entries.push({id:'test-empty-build',format:'CX2',snapshot})
    library.entries.push({id:'test-auto-build',format:'CX3',snapshot:{...snapshot,name:'Auto build'}})
    localStorage.setItem(key, JSON.stringify(library))
  }, storageKey)
  const readTower = (position = point) => page.evaluate(({x,y}) => {
    const state = window.__CX__.state
    return {assembly:state.towers.find(t => t.cx === x && t.cy === y).assemble, energy:state.energy, deployPending:state.deployPending}
  }, position)
  const original = await readTower()
  const originalSecond = await readTower(secondPoint)
  assert.ok(Object.values(original.assembly.roots).some(Boolean), '初始装配包含配件')
  await page.keyboard.press('Escape')
  await page.waitForSelector(modal, {hidden: true})
  await page.waitForSelector('.lo4-tower', {visible: true})
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lo4-tower', {hidden: true})
  await page.mouse.click(point.left, point.top)
  await page.keyboard.press('t')
  await page.waitForSelector(`${modal} ${list}:focus`)
  await page.waitForSelector(`${modal} .cx-tree-graphic[aria-label="Default build的装配树预览"] line`)
  assert.equal(await page.$eval(modal, el => {
    const r = el.getBoundingClientRect()
    return r.width < innerWidth && r.height < innerHeight && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2
      && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 2
  }), true, '半覆盖窗口居中')
  await page.keyboard.press('ArrowDown')
  await page.waitForSelector(`${modal} .cx-tree-graphic[aria-label="Empty build的装配树预览"]`)
  assert.deepEqual(await readTower(), original, '切换模板只更新预览')
  const batch = modal + ' .cx-batch-toggle input'
  const isBatch = () => page.$eval(batch, input => input.checked)
  const waitForPreview = name => page.waitForSelector(modal + ' .cx-tree-graphic[aria-label="' + name + '的装配树预览"]')
  await page.keyboard.press('Space')
  assert.equal(await isBatch(), true, '空格勾选批量')
  await page.keyboard.press('w')
  await waitForPreview('Default build')
  assert.equal(await isBatch(), true, '在 CX2 模板间切换时保留批量选择')
  await page.keyboard.press('Space')
  assert.equal(await isBatch(), false, '再按空格关闭批量')
  await page.keyboard.press('s')
  await waitForPreview('Empty build')
  await page.keyboard.press('Space')
  await page.keyboard.press('s')
  await waitForPreview('Auto build')
  await page.keyboard.press('Space')
  assert.equal(await page.$(batch), null, 'CX3 仅作用于当前塔')
  await page.keyboard.press('w')
  await page.waitForSelector(batch)
  assert.equal(await isBatch(), false, '离开 CX3 后从当前塔范围开始')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lo4-tower', {hidden: true})
  assert.deepEqual(await readTower(), original, '退出预览不改塔或资源')

  await page.mouse.click(point.left, point.top)
  await page.keyboard.press('t')
  await page.waitForSelector(`${modal} ${list}:focus`)
  await page.keyboard.press('ArrowDown')
  await page.waitForSelector(`${modal} .cx-apply-button:not(:disabled)`)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.lo4-tower', {hidden: true})
  const applied = await readTower()
  assert.deepEqual(applied.assembly.roots, {platform:null, power:null, carrier:null})
  assert.equal(applied.deployPending, true, '回车套用没有误触发出击')
  assert.deepEqual((await readTower(secondPoint)).assembly, originalSecond.assembly, '默认只套用当前塔')

  await page.mouse.click(point.left, point.top)
  await page.keyboard.press('t')
  await page.waitForSelector(modal + ' ' + list + ':focus')
  await page.keyboard.press('Space')
  await page.keyboard.press('s')
  await waitForPreview('Empty build')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.lo4-tower', {hidden: true})
  assert.deepEqual((await readTower(secondPoint)).assembly.roots, applied.assembly.roots, '空格批量套用到同类塔')

  await page.mouse.click(point.left, point.top)
  await page.click('.g-popup-template')
  await page.waitForSelector(modal)
  await page.click(`${modal} .cx-apply-button:not(:disabled)`)
  await page.waitForSelector('.lo4-tower', {hidden: true})
  assert.deepEqual((await readTower()).assembly.roots, original.assembly.roots, '鼠标一次点击还原装配')
  await page.keyboard.press('/')
  await page.waitForSelector(command + ':focus')
  const commandText = () => page.$eval(command, input => input.value)
  const cdp = await page.createCDPSession()
  await cdp.send('Input.imeSetComposition', { text:'拼音', selectionStart:2, selectionEnd:2 })
  assert.equal(await commandText(), '', '指令输入框不会进入 IME 组字')
  for (const code of ['KeyH', 'KeyE', 'KeyL', 'KeyP']) {
    await page.$eval(command, (input, code) => input.dispatchEvent(new KeyboardEvent('keydown', {
      key:'Process', code, isComposing:true, bubbles:true, cancelable:true,
    })), code)
  }
  assert.equal(await commandText(), 'help', 'IME 拦截键也按英文键位录入')
  await page.keyboard.press('Backspace')
  assert.equal(await commandText(), 'hel')
  const control = async key => {
    await page.keyboard.down('Control')
    await page.keyboard.press(key)
    await page.keyboard.up('Control')
  }
  await control('z')
  assert.equal(await commandText(), 'help', '指令文字可撤销编辑')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => [...document.querySelectorAll('.g-cmd-log .is-cmd')].at(-1)?.textContent.includes('/help'))
  await page.keyboard.type('game time tid')
  await page.keyboard.press('Tab')
  assert.match(await commandText(), /game time tide\s*$/)
  await control('a')
  await page.keyboard.press('Backspace')
  assert.equal(await commandText(), '')
  await page.$eval(command, input => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'game time tide 涨潮')
    input.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles:true, cancelable:true}))
  })
  assert.equal(await commandText(), 'game time tide 涨潮', '粘贴保留指令的中文参数')
  await page.keyboard.press('Escape')
  await page.waitForSelector(command, {hidden: true})
  assert.deepEqual(errors, [])
  console.log('PASS 居中树图、放塔后 T、W/S 与方向键只读预览、空格批量套用、Esc 返回、Enter / 鼠标一次套用、Ctrl+S 命名焦点、英文指令与补全粘贴')
} finally {
  await browser.close()
}
