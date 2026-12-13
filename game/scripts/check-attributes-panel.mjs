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
  const openEditor = async () => {
    await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
    await page.waitForSelector('.game-stage > .g-hud-deploy')
    await sleep(350)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !window.__CX__.state.deployPending)
    await page.waitForSelector('.g-hud-deploy', { hidden: true })
    await page.keyboard.press('/')
    await page.locator('.g-cmd-input').fill('/1')
    await page.focus('.g-cmd-input')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.tune-panel, [aria-label="游戏属性控制器（收起）"]')
    if (await page.$('[aria-label="游戏属性控制器（收起）"]')) await page.click('[aria-label="游戏属性控制器（收起）"]')
    if (await page.$('.g-cmd-input')) await page.keyboard.press('Escape')
    await page.waitForFunction(() => { const b = document.querySelector('.tune-nav [data-page-id=attributes]'); if (!b) return false; const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) })
  }
  await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: 'load' })
  await openEditor()
  const tab = '.tune-nav [data-page-id="attributes"]'
  await page.waitForSelector('.tune-nav')
  assert.equal(await page.$('.tune-nav [data-page-id="enemies"]'), null)
  assert(await page.$(tab), '控制器应有独立的属性页')
  await page.click(tab)
  const panel = '[data-role="attribute-page"]'
  try { await page.waitForSelector(panel) } catch (e) { console.error(errors, await page.$eval('.tune-panel', el=>el.innerText.slice(0,500))); throw e }
  const select = async group => {
    await page.click(`${panel} [data-attribute-group="${group}"]`)
    await page.waitForSelector(`${panel} [data-attribute-content="${group}"]`)
  }
  const edit = async (selector, value) => {
    await page.locator(selector).click()
    await page.$eval(selector, el => el.select())
    await page.keyboard.type(String(value))
    assert.equal(await page.$eval(selector, el => el.value), String(value))
    await page.keyboard.press('Enter')
  }
  await select('enemy')
  await page.locator(`${panel} .tune-card[data-enemy-id="clot"]`).click()
  await edit(`${panel} [data-field-key="hp"] input`, 321)
  await edit(`${panel} [data-field-key="dps"] input`, 48)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).enemies.clot.dps === 48)
  assert.match(await page.$eval('[data-role="enemy-hit-damage"]', el => el.textContent), /单次攻击伤害：\d/)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).enemies.clot.hp), 321)
  await select('tower')
  await edit(`${panel} .tune-fields input`, 73)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).upgrades['towerStat.bolt.damage']), 73)
  await select('anchor')
  const anchor = `${panel} [data-role="anchor-max"]`
  await edit(`${anchor} input`, 321)
  await page.waitForFunction(() => window.__CX__.state.maxIntegrity === 321)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.balance.v1') ?? '{}').globals?.anchorMax === 321)
  mkdirSync('.shots', { recursive: true })
  await page.screenshot({ path: '.shots/t112-attributes.png' })
  await page.click(`${anchor} .tune-reset`)
  await page.waitForFunction(() => window.__CX__.state.maxIntegrity === window.__CX__.state.cfg.region.integrity)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.balance.v1') ?? '{}').globals?.anchorMax === undefined)
  const partTab = '.tune-nav [data-page-id="parts"]'
  const openPart = async () => {
    await page.locator(partTab).click()
    await page.locator('.tune-card[data-part-id="pmw7iduhgj9q"]').click()
  }
  const damage = '[data-field-key="damageMul"] input'
  const range = '[data-field-key="stats.range"] input'
  const kind = '[data-field-key="damageKind"] select'
  await openPart()
  const originalRange = await page.evaluate(() => window.__CX__.state.towers[0].stats.range)
  await edit(damage, 1.75)
  await edit(range, 2.5)
  await page.select(kind, 'energy')
  await page.waitForFunction(base => window.__CX__.state.towers[0].stats.range === base + 2.5, {}, originalRange)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')))
  assert.equal(saved.mech['训练箭矢'].damageMul, 1.75)
  assert.equal(saved.mech['训练箭矢']['stats.range'], 2.5)
  assert.equal(saved.mechKinds['训练箭矢'], 'energy')
  await page.screenshot({ path: '.shots/t11402-parts.png' })
  await page.reload({ waitUntil: 'load' })
  await openEditor()
  await openPart()
  assert.equal(await page.$eval(damage, el => el.value), '1.75')
  assert.equal(await page.$eval(kind, el => el.value), 'energy')
  await page.click('[data-field-key="damageKind"] .tune-reset')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1')).mechKinds['训练箭矢'] === undefined)
  await page.click(tab)
  await select('enemy')
  await page.locator(`${panel} .tune-card[data-enemy-id="clot"]`).click()
  assert.equal(await page.$eval(`${panel} [data-field-key="dps"] input`, el => el.value), '48')
  assert.deepEqual(errors, [])
  console.log('属性页专项全部通过')
} finally {
  await browser.close()
}
