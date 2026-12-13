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
  await page.evaluateOnNewDocument(() => {
    window.actionVoices = []
    const oscillatorParams = new WeakMap()
    const create = BaseAudioContext.prototype.createOscillator
    const set = AudioParam.prototype.setValueAtTime
    const start = OscillatorNode.prototype.start
    BaseAudioContext.prototype.createOscillator = function (...args) {
      const node = create.apply(this, args)
      oscillatorParams.set(node.frequency, null)
      return node
    }
    AudioParam.prototype.setValueAtTime = function (value, ...args) {
      if (oscillatorParams.has(this)) oscillatorParams.set(this, value)
      return set.call(this, value, ...args)
    }
    OscillatorNode.prototype.start = function (...args) {
      window.actionVoices.push([oscillatorParams.get(this.frequency), this.context.state])
      return start.apply(this, args)
    }
  })
  const clickText = async label => {
    await page.waitForFunction(label => [...document.querySelectorAll('button')].some(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)), {}, label)
    const el = await page.evaluateHandle(label => [...document.querySelectorAll('button')].filter(el => el.getClientRects().length && el.textContent.replace(/\s/g, '').includes(label)).sort((a, b) => a.textContent.length - b.textContent.length)[0], label)
    await el.asElement().click()
    await sleep(420)
  }
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'load' })
  await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  await sleep(350)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.waitForSelector('.g-hud-deploy', { hidden: true })
  const cmd = async (text, receipt) => {
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input')
    await page.locator('.g-cmd-input').fill(text)
    assert.equal(await page.$eval('.g-cmd-input', el => el.value), text, `命令输入不完整: ${text}`)
    await page.focus('.g-cmd-input')
    await page.keyboard.press('Enter')
    try {
      await page.waitForFunction(receipt => document.querySelector('.g-cmd-log')?.textContent.includes(receipt), { timeout: 3500 }, receipt)
    } catch (error) {
      const commandState = await page.evaluate(() => ({
        log: document.querySelector('.g-cmd-log')?.textContent,
        input: document.querySelector('.g-cmd-input')?.value,
        focus: document.activeElement?.className,
      }))
      throw new Error(`${text}: ${JSON.stringify(commandState)}`, { cause: error })
    }
    await page.keyboard.press('Escape')
    await page.waitForSelector('.g-cmd-input', { hidden: true })
  }
  await cmd('stop on', '世界冻结')
  await cmd('energy 1234567', '序流 = 1234567')
  assert.equal(await page.evaluate(() => window.__CX__.state.energy), 1234567)
  await page.click('.g-hud-energy')
  await page.waitForSelector('.g-energy-input')
  await page.click('.g-energy-input')
  await page.keyboard.down('Control')
  await page.keyboard.press('a')
  await page.keyboard.up('Control')
  await page.keyboard.type('12345678')
  await page.click('.g-energy-ok')
  assert.equal(await page.evaluate(() => window.__CX__.state.energy), 12345678)
  console.log('PASS /energy 与序流编辑器均不截断到 99999')

  const values = ['.g-hud-energy-value', '.g-hud-stock-value']
  const readHud = () => page.evaluate(selectors => {
    const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] }
    const tide = document.querySelector('.g-hud-tide-track')
    const left = document.querySelector('.g-hud-left')
    const [x, y, w, h] = box(tide)
    const visible = Math.max(0, Math.min(x + w, left.getBoundingClientRect().right) - x)
    const energy = document.querySelector('.g-hud-energy')
    const stock = document.querySelector('.g-hud-stock')
    const valueEls = [...document.querySelectorAll(selectors.join(','))]
    return {
      tide: [x, y, w, h, visible],
      labels: valueEls.map(el => el.textContent),
      titles: [energy.title, ...[...stock.children].map(el => el.title)],
      fit: valueEls.every(el => el.scrollWidth <= el.clientWidth + 1),
    }
  }, values)
  const pushHud = async (numbers, labels) => {
    // Fixture only: inject mineral balances there is no player command for.
    await page.evaluate(([energy, ore, rare]) => {
      const { state } = window.__CX__
      state.energy = energy
      state.stock = { ore, rare }
    }, numbers)
    await page.waitForFunction(labels => [...document.querySelectorAll('.g-hud-energy-value,.g-hud-stock-value')].every((el, i) => el.textContent === labels[i]), {}, labels)
    const hud = await readHud()
    assert.deepEqual(hud.labels, labels)
    assert(hud.fit, `资源文字超出固定宽度: ${JSON.stringify(hud)}`)
    assert.deepEqual(hud.titles, [`序流 ${numbers[0]} · 点击修改`, `基础矿物 ${numbers[1]}`, `高阶矿产 ${numbers[2]}`])
    return hud.tide
  }
  for (const width of [1440, 1280, 1024, 900, 768, 640]) {
    await page.setViewport({ width, height: 900 })
    const small = await pushHud([170, 0, 0], ['170', '0', '0'])
    const large = await pushHud([1234, 2500000, 2147483647], ['1.2K', '2.5M', '2.1B'])
    const exact = await pushHud([1000, 1e120, 999999], ['1000', '1e120', '999K'])
    assert.deepEqual(large, small, `${width}px: 大数使时间轴变形`)
    assert.deepEqual(exact, small, `${width}px: 切换单位使时间轴变形`)
    console.log(`PASS ${width}px 时间轴 [x,y,宽,高,可见宽] ${JSON.stringify(small)}`)
  }
  await page.setViewport({ width: 1440, height: 900 })
  await cmd('god on', '2147483647')
  await page.waitForFunction(() => [...document.querySelectorAll('.g-hud-energy-value,.g-hud-stock-value')].every(el => el.textContent === '2.1B'))
  assert.deepEqual(await page.evaluate(() => {
    const s = window.__CX__.state
    return [s.energy, s.stock.ore, s.stock.rare, s.integrity, s.maxIntegrity]
  }), Array(5).fill(2147483647))
  mkdirSync('.shots', { recursive: true })
  await page.screenshot({ path: '.shots/t11103-hud.png', clip: { x: 0, y: 0, width: 1440, height: 60 } })
  await cmd('god off', '神模式关')
  // Use a fresh ordinary round for successful upgrades; /god off keeps earned levels.
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'load' })
  await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
  await page.waitForSelector('.g-hud-deploy')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.g-hud-deploy', { hidden: true })
  await cmd('stop on', '世界冻结')
  await cmd('energy 0', '序流 = 0')
  const seen = () => page.evaluate(() => window.actionVoices.filter(([hz]) => [680, 1020].includes(hz)))
  // 当前保留的动作音是现有确认音，两颗振荡器组成一声。
  const checkSound = async (action) => {
    await sleep(100)
    const before = (await seen()).length
    await action()
    await page.waitForFunction(n => window.actionVoices.filter(([hz]) => [680, 1020].includes(hz)).length >= n + 2, { timeout: 2500 }, before)
    assert.deepEqual((await seen()).slice(before), [[680, 'running'], [1020, 'running']])
  }
  await sleep(120) // 命令本身也会播放确认音，单独记录升级动作。
  const beforeFailedUpgrade = (await seen()).length
  await page.keyboard.press('r')
  await sleep(120)
  assert.equal((await seen()).length, beforeFailedUpgrade, '升级失败未扣费，也不应播成功音')
  assert.equal(await page.evaluate(() => window.__CX__.state.anchorLevel), 1)
  await cmd('energy 10000', '序流 = 10000')
  await checkSound(() => page.keyboard.press('r'))
  assert.equal(await page.evaluate(() => window.__CX__.state.anchorLevel), 2)
  await sleep(90)
  const anchor = await page.evaluate(() => {
    const { state: s, camera: c } = window.__CX__
    const r = document.querySelector('.game-canvas').getBoundingClientRect()
    return [r.left + c.x + s.anchor.x * c.scale, r.top + c.y + s.anchor.y * c.scale]
  })
  await page.mouse.click(...anchor)
  await checkSound(() => page.keyboard.press('q'))
  assert.equal(await page.evaluate(() => window.__CX__.state.anchorLevel), 3)

  const place = async () => {
    const spot = await page.evaluate(() => {
      const { state: s, camera: c } = window.__CX__
      const canvas = document.querySelector('.game-canvas'), box = canvas.getBoundingClientRect()
      for (let i = 0; i < s.tiles.length; i++) {
        const cx = i % s.cols, cy = Math.floor(i / s.cols)
        if (s.tiles[i] !== 1 || s.dirt[i] > 0.001 || s.towers.some(t => t.cx === cx && t.cy === cy)) continue
        const x = box.left + c.x + (cx + 0.5) * c.scale * s.cell
        const y = box.top + c.y + (cy + 0.5) * c.scale * s.cell
        if (document.elementFromPoint(x, y) === canvas) return { x, y }
      }
    })
    assert(spot)
    await page.keyboard.press('1')
    await page.mouse.click(spot.x, spot.y)
    await page.waitForSelector('.g-popup[data-kind="tower"]')
    await page.mouse.click(spot.x, spot.y, { button: 'right' }) // Exit persistent placement.
  }
  const level = () => page.evaluate(() => window.__CX__.state.towers.find(t => t.buildPaid)?.level)
  const energy = () => page.evaluate(() => window.__CX__.state.energy)
  const firstBalance = await energy()
  await place()
  assert.equal(await level(), 1)
  await checkSound(() => page.keyboard.press('q'))
  assert.equal(await level(), 2)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel')
  await checkSound(() => page.keyboard.press('q'))
  assert.equal(await level(), 3)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lo4-panel', { hidden: true })
  await sleep(100)
  const beforeShortPress = (await seen()).length
  await page.keyboard.press('s')
  await sleep(550)
  assert.equal(await level(), 3, '短按 S 不应出售')
  assert.equal((await seen()).length, beforeShortPress, '短按 S 不应播出售音')
  const beforeSell = await energy()
  await checkSound(() => page.keyboard.down('s'))
  await page.keyboard.up('s')
  assert.equal(await level(), undefined)
  assert.equal(await energy() - beforeSell, (firstBalance - beforeSell) / 2)
  const secondBalance = await energy()
  await place()
  await checkSound(() => page.keyboard.press('q'))
  assert.equal(await level(), 2)
  const beforeSellAll = await energy()
  await checkSound(async () => {
    await page.keyboard.down('Shift')
    await page.keyboard.press('S')
    await page.keyboard.up('Shift')
  })
  assert.equal(await level(), undefined)
  assert.equal(await energy() - beforeSellAll, (secondBalance - beforeSellAll) / 2)
  assert.deepEqual(errors, [])
  console.log('全部通过：序锚与塔升级、两种出售及升级费退款、无效操作不播成功声；Web Audio 已运行')
} finally {
  await browser.close()
}
