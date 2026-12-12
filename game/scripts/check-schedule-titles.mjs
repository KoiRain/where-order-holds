import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createLocalServer } from './serve-local.mjs'
import { launchBrowser } from './browser.mjs'

const password = process.env.CX_VERIFY_DEVELOPER_PASSWORD
assert.ok(password, 'Set CX_VERIFY_DEVELOPER_PASSWORD to run the editor checks')
const release = resolve(process.argv[2])
const dataDir = mkdtempSync(resolve('.tmp/schedule-title-data-'))
const dataFile = join(dataDir, 'game-data.json')
copyFileSync(join(release, 'data/game-data.json'), dataFile)
const server = createLocalServer(release, dataDir)
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/?local-files`
const saved = () => JSON.parse(readFileSync(dataFile, 'utf8')).data['cunxu.schedule.v1.0-1'].days[0]
let browser
try {
  browser = await launchBrowser({ defaultViewport: { width: 1440, height: 900 } })
  const page = await browser.newPage()
  let step = 'open level'
  page.on('console', message => { if (message.type() === 'error') console.log(message.text()) })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(12000)
  const clickText = async (selector, label) => {
    const node = await page.waitForFunction((selector, label) => [...document.querySelectorAll(selector)]
      .find(el => el.getClientRects().length && el.textContent.trim() === label), {}, selector, label)
    await node.asElement().click()
  }
  const openLevel = async () => {
    await page.goto(url)
    await clickText('.sh-menu-label', '关卡选择')
    await clickText('button.sh-level:not(:disabled) .sh-level-code', '0-1')
    await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', { visible: true })
    await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
    await page.waitForSelector('.game-stage > .g-hud-deploy', { visible: true })
  }
  const input = '[aria-label="入场标题"]'
  const seconds = 'input[aria-label="显示时长（秒）"]'
  const lines = 'textarea[aria-label="附文"]'
  const notes = ['全体防御塔伤害提升', '时间轴显示', '满朝将尽']
  const tier = '[aria-label="演出等级"]'
  const subtitle = '.spawn-entry-subtitle input'
  const editText = async (text, selector = input) => {
    await page.click(selector)
    await page.keyboard.down('Control')
    await page.keyboard.press('a')
    await page.keyboard.up('Control')
    if (text) await page.keyboard.sendCharacter(text)
    else await page.keyboard.press('Backspace')
  }
  const expectTitle = async (selector, text, caption) => {
    await page.waitForFunction((selector, text, caption) => {
      const overlay = document.querySelector(selector)
      return overlay?.querySelector('.schedule-title__text')?.textContent === text
        && overlay.querySelector('.schedule-title__caption')?.textContent === caption
    }, {}, selector, text, caption)
  }
  try {
    step = 'unlock developer in isolated profile'
    await page.goto(url)
    await clickText('.sh-menu-label', '设置')
    await page.select('#sh-local-role', 'developer')
    await page.type('.sh-settings input[type=password]', password)
    await Promise.all([page.waitForNavigation(), clickText('.sh-settings form button', '解锁')])

    await openLevel()
    step = 'open editor'
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input:focus')
    await page.keyboard.press('1')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.__CX__?.editing)
    step = 'wave tab'
    await page.locator('[data-role=spawn-top-tab][data-tab=cells]').setTimeout(5500).click()
    await clickText('.spawn-tabs-sub button', '波次')
    step = 'day chip'
    await page.locator('[data-chips=day] .spawn-wchip-pick').setTimeout(5500).click()
    await page.waitForSelector('[data-pane=day] ' + input, { visible: true })
    step = 'edit day'
    await page.select(tier, 'brief')
    await editText('长夜将尽')
    await editText('守到第一束光', subtitle)
    await editText('1.5', seconds)
    await clickText('.spawn-entry-title button', '预览')
    await expectTitle('.schedule-title--brief.is-preview[data-scope=day]', '长夜将尽', '守到第一束光')
    assert.equal(await page.$eval('.schedule-title.is-preview', el => getComputedStyle(el).pointerEvents), 'none')
    assert.equal(await page.$eval('.is-preview .title-ink', el => getComputedStyle(el).animationName), 'schedule-title-ink-rise')
    step = 'edit tide'
    await page.locator('[data-chips=tide] [data-chip-id=tide-1-4]').setTimeout(5500).click()
    await page.waitForSelector('[data-pane=tide] ' + input, { visible: true })
    assert.equal(await page.$eval(input, el => el.value), '破晓之时')
    assert.equal(await page.$eval(tier, el => el.value), 'epic')
    await page.select(tier, 'grand')
    await editText('曙光初现')
    await editText('5.5', seconds)
    await editText(notes.join('\n'), lines)
    await editText('让黑夜停在这里', subtitle)
    await clickText('.spawn-entry-title button', '预览')
    await expectTitle('.schedule-title--grand.is-preview[data-scope=tide]', '曙光初现', '让黑夜停在这里')
    assert.equal(await page.$eval('.schedule-title.is-preview .schedule-title__frame', el => getComputedStyle(el).animationName), 'schedule-title-jolt')
    assert.equal(await page.$eval('.schedule-title.is-preview', el => el.querySelectorAll('.schedule-title__shockwave').length), 1)
    assert.equal(await page.$eval('.is-preview .title-engraving', el => getComputedStyle(el).animationName), 'schedule-title-engrave')
    await editText('', subtitle)
    await clickText('.spawn-entry-title button', '预览')
    await expectTitle('.schedule-title--grand.is-preview[data-scope=tide]', '曙光初现', saved().tides.at(-1).name)
    assert.equal(saved().tides.at(-1).title.subtitle, undefined)
    await editText('让黑夜停在这里', subtitle)
    step = 'finish editing'
    await page.locator('.g-editor-done:not(:disabled)').setTimeout(5500).click()
    await page.waitForFunction(() => window.__CX__?.editing === false && window.__CX__.state.deployPending)
    assert.deepEqual(saved().title, { text: '长夜将尽', tier: 'brief', subtitle: '守到第一束光', durationSeconds: 1.5 })
    assert.deepEqual(saved().tides.at(-1).title, { text: '曙光初现', tier: 'grand', subtitle: '让黑夜停在这里', durationSeconds: 5.5, notes })

    step = 'reload and trigger'
    // Fresh page boot loads both titles from the developer's saved file.
    await openLevel()
    await expectTitle('.schedule-title--brief:not(.is-preview)[data-scope=day]', '长夜将尽', '守到第一束光')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !window.__CX__.state.deployPending)
    await page.evaluate(() => { window.__CX__.state.time = 84.85 })
    await expectTitle('.schedule-title--grand:not(.is-preview)[data-scope=tide]', '曙光初现', '让黑夜停在这里')
    const playback = await page.$eval('.schedule-title[data-scope=tide]', el => ({
      duration: el.style.getPropertyValue('--title-time'),
      rows: [...el.querySelectorAll('.schedule-title__notes li')].map(row => ({
        text: row.textContent, delay: parseFloat(getComputedStyle(row).animationDelay),
        start: parseFloat(row.style.getPropertyValue('--drop-from')),
      })),
    }))
    assert.equal(playback.duration, '5500ms')
    assert.deepEqual(playback.rows.map(r => r.text), notes)
    assert.ok(playback.rows.every((r, i, rows) => i === 0 || (r.delay > rows[i-1].delay && r.start < rows[i-1].start)))
    if (process.argv[3]) {
      await page.waitForFunction(() => [...document.querySelectorAll('.schedule-title__notes li')].length === 3 &&
        document.querySelector('.schedule-title__notes li:last-child').getAnimations()[0]?.effect.getComputedTiming().progress === 1)
      await page.screenshot({ path: resolve(process.argv[3]).replace(/\.png$/, '-notes.png') })
    }
    const during = await page.evaluate(() => window.__CX__.state.time)
    await page.waitForFunction(during => window.__CX__.state.time > during + .1, {}, during)
    await page.waitForSelector('.schedule-title', { hidden: true })
    assert.deepEqual(errors, [])
    console.log('PASS: both title editors, previews, file persistence, deployment and live tide trigger')

    if (process.argv[3]) {
      copyFileSync(join(release, 'data/game-data.json'), dataFile)
      await openLevel()
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => !window.__CX__.state.deployPending)
      await page.evaluate(() => { window.__CX__.state.time = 84.85 })
      await expectTitle('.schedule-title--epic:not(.is-preview)[data-scope=tide]', '破晓之时', saved().tides.at(-1).name)
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.schedule-title')).opacity) > .99)
      assert.equal(await page.$eval('.schedule-title--epic', el => el.querySelectorAll('.schedule-title__shockwave').length), 2)
      // Seek the real CSS animations so screenshots compare the lettering, not machine speed.
      const sample = ms => page.$eval('.schedule-title--epic', (el, ms) => {
        el.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = ms })
        const style = selector => getComputedStyle(el.querySelector(selector))
        return {
          outline: style('.title-engraving').clipPath, ink: style('.title-ink').clipPath,
          polish: style('.title-glint').backgroundPositionX, rays: Number(style('.schedule-title__dawn').opacity),
        }
      }, ms)
      const filename = resolve(process.argv[3])
      const outline = await sample(430)
      const word = await page.$('.schedule-title--epic .schedule-title__text')
      await word.screenshot({ path: filename.replace(/\.png$/, '-outline.png') })
      const fill = await sample(760)
      await word.screenshot({ path: filename.replace(/\.png$/, '-inlay.png') })
      const sheen = await sample(1690)
      await page.screenshot({ path: filename })
      const hold = await sample(2200)
      assert.notEqual(outline.outline, hold.outline)
      assert.notEqual(fill.ink, outline.ink)
      assert.notEqual(fill.ink, hold.ink)
      assert.notEqual(sheen.polish, hold.polish)
      assert.ok(hold.rays < outline.rays / 2)
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
      assert.equal(await page.$eval('.schedule-title--epic .schedule-title__frame', el => getComputedStyle(el).animationName), 'none')
      assert.equal(await page.$eval('.schedule-title--epic .schedule-title__impact', el => getComputedStyle(el).display), 'none')
      assert.equal(await page.$eval('.schedule-title--epic .title-ink', el => getComputedStyle(el).clipPath), 'none')
      assert.deepEqual(errors, [])
      console.log('PASS: shipped epic title and visual capture')
    }
  } catch (error) {
    console.error('Failed step:', step)
    await page.screenshot({ path: '.shots/schedule-title-check-failure.png' }).catch(() => {})
    throw error
  }
} finally {
  try { await browser?.close() } finally { await new Promise(resolve => server.close(resolve)) }
}
