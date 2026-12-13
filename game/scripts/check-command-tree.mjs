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
    await page.keyboard.press('1') // Exit persistent placement before the sale and the next build.
  }

  const state = fn => page.evaluate(fn)
  const balances = () => state(() => {
    const { energy, stock } = window.__CX__.state
    return [energy, stock.ore, stock.rare]
  })
  await cmd('game time freeze on', '世界冻结')
  await cmd('resource set energy=1.2M ore=50 rare=8', '序流 = 1200000 · 基础矿物 = 50 · 高阶矿产 = 8')
  await cmd('resource add ore 100', '基础矿物 = 150')
  await cmd('resource sub rare 2', '高阶矿产 = 6')
  await cmd('resource mul all 2', '序流 = 2400000 · 基础矿物 = 300 · 高阶矿产 = 12')
  await cmd('resource set energy=1 ore=bogus', '数值必须有限且非负')
  assert.deepEqual(await balances(), [2400000, 300, 12])
  await cmd('game mode god on', '神模式开')
  await cmd('resource sub all 1', '神模式下资源锁定')
  assert.deepEqual(await balances(), Array(3).fill(2147483647))
  await cmd('god off', '神模式关')
  assert.deepEqual(await balances(), [2400000, 300, 12])
  console.log('PASS 三资源批量、加减乘、失败原子性与神模式')

  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  const input = page.locator('.g-cmd-input')
  await input.fill('attr set tower bolt ar')
  await page.waitForFunction(() => document.querySelector('.g-cmd-sug')?.textContent.includes('armorPen'))
  await page.keyboard.press('Tab')
  assert.equal(await page.$eval('.g-cmd-input', e => e.value), '/attr set tower bolt armorPen ')
  await page.keyboard.press('Escape')
  await cmd('help attr', '/attr reset')
  await place()
  const towerDamage = () => state(() => window.__CX__.state.towers.find(t => t.buildPaid).stats.damage)
  const original = await towerDamage()
  await cmd('attr set tower bolt damage 50', 'tower bolt damage = 50')
  assert((await towerDamage()) > original)
  assert.equal(await state(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).upgrades['towerStat.bolt.damage']), 50)
  await cmd('attr reset tower bolt damage', 'tower bolt damage = ')
  assert.equal(await towerDamage(), original)
  assert.equal(await state(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1') ?? '{}').upgrades?.['towerStat.bolt.damage']), undefined)
  await cmd('attr set global anchorMax 321', 'global anchorMax = 321')
  assert.equal(await state(() => window.__CX__.state.maxIntegrity), 321)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.balance.v1') ?? '{}').globals?.anchorMax === 321)
  await cmd('attr reset global anchorMax', 'global anchorMax = ')
  assert.equal(await state(() => window.__CX__.state.maxIntegrity), await state(() => window.__CX__.state.cfg.region.integrity))
  await cmd('attr set global startEnergy 2K', 'global startEnergy = 2000')
  assert.notEqual((await balances())[0], 2000)
  await cmd('game restart', '本局已重开')
  await page.waitForSelector('.game-stage > .g-hud-deploy')
  assert.equal((await balances())[0], 2000)
  await cmd('attr reset global startEnergy', 'global startEnergy = ')
  console.log('PASS Tab 逐级补全、已建塔立即响应、属性写后回读与重开生效')

  mkdirSync('.shots', { recursive: true })
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await input.fill('attr set global ')
  await page.waitForFunction(() => document.querySelector('.g-cmd-sug')?.textContent.includes('enemyHpMul'))
  await page.screenshot({ path: '.shots/t112-commands.png' })
  assert.deepEqual(errors, [])
  console.log('分层指令专项全部通过')
} finally {
  await browser.close()
}
