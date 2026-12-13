import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 1000 } })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(6500)
  await page.goto(pathToFileURL(resolve(process.argv[2])).href)
  await page.evaluate(() => {
    const tiles = [4, 4, 4, 4, 2, 5]
    localStorage.setItem('cunxu.map.0-1', JSON.stringify({ cols: 6, rows: 1, tiles, dirt: tiles.map(() => 0), spawns: [0, 1, 2, 3], anchorCell: 5 }))
  })
  const clickText = async label => {
    const item = await page.waitForFunction(label => [...document.querySelectorAll('button')].filter(b => b.getClientRects().length && b.textContent.replace(/\s/g, '').includes(label)).sort((a,b) => a.textContent.length-b.textContent.length)[0], {}, label)
    await item.asElement().click()
  }
  await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
  await page.waitForSelector('.g-hud-deploy', { visible: true })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__CX__.state.deployPending)
  await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input')
  await page.locator('.g-cmd-input').fill('/game editor')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__.editing)
  await page.waitForSelector('[data-tab=cells]')
  await page.click('[data-tab=cells]')
  const selector = '.spawn-chips button.spawn-chip'
  await page.waitForSelector(selector, { visible: true })
  const visible = await page.evaluateHandle(selector => {
    for (const list of document.querySelectorAll('.spawn-chips')) {
      const buttons = [...list.querySelectorAll(selector)]
      if (buttons.some(b => {
        const r = b.getBoundingClientRect()
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b
      })) return buttons
    }
    return []
  }, selector)
  const buttons = [...(await visible.getProperties()).values()].map(v => v.asElement()).filter(Boolean)
  assert.equal(buttons.length, 4)
  const center = async i => {
    const { x, y, width, height } = await buttons[i].boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const expectSelected = (expected) => page.waitForFunction((all, expected) =>
    all.every((b, i) => b.classList.contains('is-on') === expected.includes(i)),
  { timeout: 1500 }, visible, expected)
  await page.mouse.move(...await center(0))
  await page.mouse.down()
  await page.mouse.move(...await center(3))
  await page.mouse.move(...await center(1))
  await page.mouse.up()
  await expectSelected([0, 1, 2, 3])
  await page.mouse.move(...await center(2))
  await page.mouse.down()
  await page.mouse.move(...await center(0))
  await page.mouse.up()
  await expectSelected([3])
  await buttons[0].click()
  await buttons[1].focus()
  await page.keyboard.press('Space')
  await expectSelected([0, 1, 3])
  const merge = await buttons[0].evaluateHandle(b => b.closest('.spawn-sec').querySelector('.spawn-row button'))
  await merge.asElement().click()
  const plan = await page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.spawn.0-1')))
  assert(plan.groups.some(g => JSON.stringify(g.cells) === '[0,1,3]'), '合并应保存选中的格')
  console.log('PASS: mouse sweep, reverse sweep, click, keyboard, group storage')
} finally {
  await browser.close()
}
